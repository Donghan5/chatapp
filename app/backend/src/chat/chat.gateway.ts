import {
	SubscribeMessage,
	WebSocketGateway,
	MessageBody,
	ConnectedSocket,
	WebSocketServer,
	OnGatewayConnection,
	OnGatewayDisconnect,
	WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { ChatService } from './chat.service';
import { WsJwtGuard } from 'src/auth/ws-jwt-guard';
import { HttpException, Logger, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { MessageService } from '../messages/messages.service';
import { Message } from '../messages/entities/message.entity';
import { MessageEventPublisher } from '../messages/message-event.publisher';
import { ChatRoomService } from '../chat-rooms/chat-room.service';

const UUID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIMAL_ID_PATTERN = /^[1-9][0-9]*$/;

export type SendMessageAck =
	| { ok: true; message: Message }
	// retryable: the request was valid but the save failed; resending with the same
	// clientMessageId is safe. Rejections (validation, membership) are not retryable.
	| { ok: false; error: string; retryable: boolean };

export type JoinRoomAck =
	| { ok: true; roomId: number }
	| { ok: false; error: string };

@WebSocketGateway({
	cors: {
		origin: '*',
	},
	namespace: 'chat',
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
	@WebSocketServer()
	server: Server;

	// Map userId to socketId
	private connectedUsers = new Map<number, string>();
	private readonly logger = new Logger(ChatGateway.name);

	constructor(
		private readonly chatService: ChatService,
		private readonly jwtService: JwtService,
		private readonly configService: ConfigService,
		private readonly messagesService: MessageService,
		private readonly chatRoomService: ChatRoomService,
		private readonly messageEventPublisher: MessageEventPublisher,
	) { }

	async handleConnection(client: Socket) {
		console.log(`Client ${client.id} connecting`);

		const token = this.extractToken(client);
		if (!token) {
			return client.disconnect();
		}

		let payload: { sub: number; email?: string };
		try {
			const secret = this.configService.get<string>('JWT_SECRET');
			payload = this.jwtService.verify(token, { secret });
		} catch (error) {
			this.logger.warn(
				`Rejected socket ${client.id}: invalid token`,
				error instanceof Error ? error.message : String(error),
			);
			return client.disconnect();
		}

		// Nest does not await this hook before dispatching the socket's events, and the
		// client emits joinRoom as soon as it sees `connect`. So the user must be attached
		// before any await, or an early joinRoom is rejected as unauthenticated and the
		// socket silently misses live messages until the next reconnect.
		client.data.user = payload;
		const userId = payload.sub;
		this.connectedUsers.set(userId, client.id);
		this.server.emit('userStatus', { userId, status: 'online' });

		// Best-effort, like removeUser on disconnect: nothing reads the Redis session yet,
		// so a Redis outage must not cut the socket off from chat.
		try {
			await this.chatService.addUser(userId, client.id);
		} catch (error) {
			this.logger.warn(
				`Failed to store socket session for user ${userId}`,
				error instanceof Error ? error.message : String(error),
			);
		}
	}

	async handleDisconnect(client: Socket) {
		console.log(`Client ${client.id} disconnecting`);
		const userId = client.data.user?.sub;
		if (!userId) return;

		// Presence must be updated even if Redis is down. Nest does not catch errors from
		// this async hook, so a rejection here would be unhandled and crash the process
		// (e.g. Redis already closed during shutdown); the stale key expires on its own.
		this.connectedUsers.delete(userId);
		this.server.emit('userStatus', { userId, status: 'offline' });
		try {
			await this.chatService.removeUser(userId);
		} catch (error) {
			this.logger.warn(
				`Failed to remove socket session for user ${userId}`,
				error instanceof Error ? error.message : String(error),
			);
		}
	}

	// Acks only after the socket is subscribed, so a client can fetch missed history
	// afterwards without a gap: anything stored later arrives as a live event.
	// (Returning `{ event, ... }` would make Nest emit an event instead of acking.)
	@SubscribeMessage('joinRoom')
	async handleJoinRoom(
		@ConnectedSocket() client: Socket,
		@MessageBody() rawRoomId: unknown,
	): Promise<JoinRoomAck> {
		try {
			const userId = this.getAuthenticatedUserId(client);
			const roomId = this.parseRoomId(rawRoomId);
			await this.assertRoomMember(userId, roomId);

			await client.join(`room-${roomId}`);

			await this.emitToRoomMembers(roomId, 'messagesDelivered', {
				roomId,
				deliveredTo: userId,
			});

			return { ok: true, roomId };
		} catch (error) {
			const ack = this.toErrorAck(error);
			return { ok: false, error: ack.ok ? 'Failed to join room' : ack.error };
		}
	}

	@SubscribeMessage('leaveRoom')
	handleLeaveRoom(
		@ConnectedSocket() client: Socket,
		@MessageBody() roomId: number,
	) {
		client.leave(`room-${roomId}`);
		console.log(`Client: ${client.id} left room ${roomId}`);

		return { event: 'leftRoom', roomId };
	}

	@UseGuards(WsJwtGuard)
	@SubscribeMessage('sendMessage')
	// Order: persist -> publish -> ack. Nothing reaches the room until the row exists,
	// so every broadcast carries a durable id. Saving synchronously (not through Kafka)
	// is what makes the ack possible; Kafka then fans the stored message out to every
	// backend instance (ChatController), which broadcasts to its own sockets.
	//
	// Failures are returned in the ack (not thrown) so a client awaiting the ack always
	// gets an answer it can retry on. Retries reuse clientMessageId and are deduplicated.
	async handleMessage(
		@ConnectedSocket() client: Socket,
		@MessageBody()
		payload: { roomId: unknown; content: unknown; clientMessageId?: unknown },
	): Promise<SendMessageAck> {
		try {
			const senderId = this.getAuthenticatedUserId(client);
			const roomId = this.parseRoomId(payload?.roomId);
			const content = this.parseContent(payload?.content);
			const clientMessageId = this.parseClientMessageId(
				payload?.clientMessageId,
			);
			await this.assertRoomMember(senderId, roomId);

			const { message, created } = await this.messagesService.persistMessage({
				senderId,
				roomId,
				content,
				clientMessageId,
			});
			// Retries never publish: the first attempt's publish may still be in flight, and
			// publishing again would deliver the message twice. If that publish was lost
			// (failure, or the process died after INSERT), the outbox relay re-publishes it.
			if (created) {
				this.publishMessageCreated(message);
			}
			return { ok: true, message };
		} catch (error) {
			return this.toErrorAck(error);
		}
	}

	// Not awaited: the message is already durable, so the ack must not wait on Kafka.
	// On failure this instance's sockets get it now; other instances get it when the
	// outbox relay re-publishes. Clients dedupe by message id.
	private publishMessageCreated(message: Message): void {
		void this.messageEventPublisher.publish(message).then((published) => {
			if (!published) return this.broadcastMessage(message);
		});
	}

	// Never rejects: the message is stored, so clients still get it from history or catch-up.
	async broadcastMessage(message: Message): Promise<void> {
		try {
			await this.emitToRoomMembers(message.roomId, 'newMessage', message);
		} catch (error) {
			this.logger.error(
				`Failed to broadcast message ${message.id}`,
				error instanceof Error ? error.stack : String(error),
			);
		}
	}

	// An edit, deletion or reaction. The state is read here, not taken from the event, so
	// the last broadcast always carries the latest state. Never rejects, like broadcastMessage.
	async broadcastMessageChange(messageId: number): Promise<void> {
		try {
			const change = await this.messagesService.getMessageChange(messageId);
			if (!change) return;
			await this.emitToRoomMembers(change.roomId, 'messageUpdated', change);
		} catch (error) {
			this.logger.error(
				`Failed to broadcast the change of message ${messageId}`,
				error instanceof Error ? error.stack : String(error),
			);
		}
	}

	// The only way to emit to a room. Leaving, being removed or deleting an account happens
	// over HTTP, possibly on another instance, and does not touch the socket's subscription.
	// So membership is checked here; if the check fails, nothing is sent.
	private async emitToRoomMembers(
		roomId: number,
		event: string,
		data: unknown,
		sender?: Socket,
	): Promise<void> {
		const roomName = `room-${roomId}`;
		await this.evictNonMembers(roomId, roomName);
		(sender ?? this.server).to(roomName).emit(event, data);
	}

	private async evictNonMembers(
		roomId: number,
		roomName: string,
	): Promise<void> {
		const sockets = await this.server.in(roomName).fetchSockets();
		if (sockets.length === 0) return;

		const userIds = sockets.map((socket) => Number(socket.data.user?.sub));
		const memberIds = new Set(
			await this.chatRoomService.filterRoomMembers(roomId, [
				...new Set(userIds),
			]),
		);
		sockets.forEach((socket, index) => {
			if (!memberIds.has(userIds[index])) socket.leave(roomName);
		});
	}

	private toErrorAck(error: unknown): SendMessageAck {
		if (error instanceof WsException) {
			return { ok: false, error: String(error.getError()), retryable: false };
		}
		if (error instanceof HttpException) {
			return { ok: false, error: error.message, retryable: false };
		}
		this.logger.error(
			'Failed to send message',
			error instanceof Error ? error.stack : String(error),
		);
		return { ok: false, error: 'Failed to send message', retryable: true };
	}

	private parseContent(value: unknown): string {
		if (typeof value !== 'string' || value.trim().length === 0) {
			throw new WsException('content must be a non-empty string');
		}
		return value;
	}

	private parseClientMessageId(value: unknown): string | undefined {
		if (value === undefined || value === null) return undefined;
		if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
			throw new WsException('clientMessageId must be a UUID');
		}
		return value.toLowerCase();
	}

	private getAuthenticatedUserId(client: Socket): number {
		const userId = Number(client.data.user?.sub);
		if (!Number.isInteger(userId) || userId <= 0) {
			throw new WsException('Unauthorized');
		}
		return userId;
	}

	// Accepts a number or a decimal string (the typing event sends the room id as a string).
	// Other types are rejected rather than coerced, so `true` or `[1]` never becomes room 1.
	private parseRoomId(value: unknown): number {
		const roomId =
			typeof value === 'number' ||
			(typeof value === 'string' && DECIMAL_ID_PATTERN.test(value))
				? Number(value)
				: NaN;
		if (!Number.isSafeInteger(roomId) || roomId <= 0) {
			throw new WsException('roomId must be a positive integer');
		}
		return roomId;
	}

	// Same policy as the HTTP endpoints, reported as a WsException for socket clients.
	private async assertRoomMember(
		userId: number,
		roomId: number,
	): Promise<void> {
		if (!(await this.chatRoomService.isRoomMember(userId, roomId))) {
			throw new WsException('You are not a member of this room');
		}
	}

	private extractToken(client: Socket): string | undefined {
		if (client.handshake.auth && client.handshake.auth.token) {
			return client.handshake.auth.token;
		}

		const authHandler = client.handshake.headers.authorization;
		if (authHandler) {
			return authHandler.split(' ')[1];
		}

		return undefined;
	}

	@SubscribeMessage('getOnlineUsers')
	handleGetOnlineUsers() {
		return Array.from(this.connectedUsers.keys());
	}

	@SubscribeMessage('typing')
	async handleTyping(
		@ConnectedSocket() client: Socket,
		@MessageBody() payload: { roomId: unknown; isTyping: unknown },
	) {
		const userId = this.getAuthenticatedUserId(client);
		const roomId = this.parseRoomId(payload?.roomId);
		const isTyping = payload?.isTyping;
		if (typeof isTyping !== 'boolean') {
			throw new WsException('isTyping must be a boolean');
		}
		await this.assertRoomMember(userId, roomId);

		await this.emitToRoomMembers(
			roomId,
			'userTyping',
			{
				userId,
				userName: client.data.user.email?.split('@')[0] || 'someone',
				roomId,
				isTyping,
			},
			client,
		);
	}

	@SubscribeMessage('markAsRead')
	async handleMarkAsRead(
		@ConnectedSocket() client: Socket,
		@MessageBody() payload: { roomId: unknown; messageIds: unknown },
	) {
		const userId = this.getAuthenticatedUserId(client);
		const roomId = this.parseRoomId(payload?.roomId);
		const messageIds = payload?.messageIds;
		if (
			!Array.isArray(messageIds) ||
			!messageIds.every((id) => Number.isInteger(id) && id > 0)
		) {
			throw new WsException('messageIds must be an array of positive integers');
		}
		await this.assertRoomMember(userId, roomId);

		await this.messagesService.markAsRead(roomId, messageIds);

		await this.emitToRoomMembers(
			roomId,
			'messagesRead',
			{ roomId, messageIds, readBy: userId },
			client,
		);
	}
}

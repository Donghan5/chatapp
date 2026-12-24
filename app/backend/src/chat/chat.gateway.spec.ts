import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WsException } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Socket } from 'socket.io';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { MessageService } from '../messages/messages.service';
import { ChatRoomService } from '../chat-rooms/chat-room.service';
import { MessageEventPublisher } from '../messages/message-event.publisher';

const MEMBER_ID = 1;
const OUTSIDER_ID = 2;
const ROOM_ID = 10;

describe('ChatGateway room membership', () => {
  let gateway: ChatGateway;

  const messageService = { markAsRead: jest.fn(), persistMessage: jest.fn(), getMessageChange: jest.fn() };
  const publisher = { publish: jest.fn().mockResolvedValue(true) };
  const chatService = { addUser: jest.fn(), removeUser: jest.fn() };
  const jwtService = { verify: jest.fn() };
  const configService = { get: jest.fn(() => 'test-secret') };
  const chatRoomService = {
    isRoomMember: jest.fn(
      async (userId: number, roomId: number) =>
        userId === MEMBER_ID && roomId === ROOM_ID,
    ),
    filterRoomMembers: jest.fn(),
  };
  const roomEmitter = { emit: jest.fn() };
  const fetchSockets = jest.fn();
  const subscribed = (userId: number) => ({
    data: { user: { sub: userId } },
    leave: jest.fn(),
  });
  const clientRoomEmitter = { emit: jest.fn() };

  const createClient = (userId?: number) =>
    ({
      id: 'socket-1',
      data: userId
        ? { user: { sub: userId, email: `user${userId}@example.com` } }
        : {},
      join: jest.fn(),
      to: jest.fn(() => clientRoomEmitter),
    }) as unknown as Socket & { join: jest.Mock; to: jest.Mock };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        ChatGateway,
        { provide: ChatService, useValue: chatService },
        { provide: MessageEventPublisher, useValue: publisher },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: MessageService, useValue: messageService },
        { provide: ChatRoomService, useValue: chatRoomService },
      ],
    }).compile();

    gateway = module.get(ChatGateway);
    fetchSockets.mockResolvedValue([]);
    chatRoomService.filterRoomMembers.mockImplementation(
      async (_roomId: number, userIds: number[]) =>
        userIds.filter((id) => id === MEMBER_ID),
    );
    gateway.server = {
      to: jest.fn(() => roomEmitter),
      in: jest.fn(() => ({ fetchSockets })),
    } as unknown as ChatGateway['server'];
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    publisher.publish.mockResolvedValue(true);
  });

  describe('handleConnection', () => {
    const createConnectingClient = (token?: string) =>
      ({
        id: 'socket-1',
        data: {},
        handshake: { auth: token ? { token } : {}, headers: {} },
        disconnect: jest.fn(),
        join: jest.fn(),
        to: jest.fn(() => clientRoomEmitter),
      }) as unknown as Socket & { join: jest.Mock; disconnect: jest.Mock };

    beforeEach(() => {
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      gateway.server = {
        emit: jest.fn(),
        to: jest.fn(() => roomEmitter),
        in: jest.fn(() => ({ fetchSockets })),
      } as unknown as ChatGateway['server'];
    });

    // Nest dispatches socket events without awaiting handleConnection, so a joinRoom sent
    // right after `connect` can run while the Redis write is still pending.
    it('lets joinRoom succeed while the Redis session write is still pending', async () => {
      jwtService.verify.mockReturnValue({ sub: MEMBER_ID });
      let finishRedisWrite!: () => void;
      chatService.addUser.mockReturnValue(
        new Promise<void>((resolve) => (finishRedisWrite = resolve)),
      );
      const client = createConnectingClient('valid-token');

      const connecting = gateway.handleConnection(client);
      const ack = await gateway.handleJoinRoom(client, ROOM_ID);

      expect(ack).toEqual({ ok: true, roomId: ROOM_ID });
      expect(client.join).toHaveBeenCalledWith(`room-${ROOM_ID}`);
      finishRedisWrite();
      await connecting;
      expect(client.disconnect).not.toHaveBeenCalled();
    });

    it('keeps the socket connected and online when the Redis write fails', async () => {
      jwtService.verify.mockReturnValue({ sub: MEMBER_ID });
      chatService.addUser.mockRejectedValue(new Error('Connection is closed.'));
      const client = createConnectingClient('valid-token');

      await expect(gateway.handleConnection(client)).resolves.toBeUndefined();

      expect(client.disconnect).not.toHaveBeenCalled();
      expect(client.data.user).toEqual({ sub: MEMBER_ID });
      expect(gateway.server.emit).toHaveBeenCalledWith('userStatus', {
        userId: MEMBER_ID,
        status: 'online',
      });
      expect(gateway.handleGetOnlineUsers()).toEqual([MEMBER_ID]);
    });

    it('disconnects an invalid token without attaching a user or touching Redis', async () => {
      jwtService.verify.mockImplementation(() => {
        throw new Error('invalid signature');
      });
      const client = createConnectingClient('forged-token');

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalled();
      expect(client.data.user).toBeUndefined();
      expect(chatService.addUser).not.toHaveBeenCalled();
      expect(gateway.server.emit).not.toHaveBeenCalled();
    });

    it('disconnects a socket without a token', async () => {
      const client = createConnectingClient();

      await gateway.handleConnection(client);

      expect(client.disconnect).toHaveBeenCalled();
      expect(jwtService.verify).not.toHaveBeenCalled();
      expect(chatService.addUser).not.toHaveBeenCalled();
    });
  });

  describe('handleDisconnect', () => {
    it('still marks the user offline when Redis cleanup fails, without throwing', async () => {
      chatService.removeUser.mockRejectedValue(
        new Error('Connection is closed.'),
      );
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      const emit = jest.fn();
      gateway.server = { emit } as unknown as ChatGateway['server'];

      await expect(
        gateway.handleDisconnect(createClient(MEMBER_ID)),
      ).resolves.toBeUndefined();
      expect(emit).toHaveBeenCalledWith('userStatus', {
        userId: MEMBER_ID,
        status: 'offline',
      });
    });
  });

  describe('joinRoom', () => {
    // A rejected join must neither subscribe the socket nor announce delivery to the room.
    const expectNotJoined = (client: ReturnType<typeof createClient>) => {
      expect(client.join).not.toHaveBeenCalled();
      expect(gateway.server.to).not.toHaveBeenCalled();
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    };

    it('acks an error for unauthenticated sockets', async () => {
      const client = createClient();
      await expect(gateway.handleJoinRoom(client, ROOM_ID)).resolves.toEqual({
        ok: false,
        error: 'Unauthorized',
      });
      expect(chatRoomService.isRoomMember).not.toHaveBeenCalled();
      expectNotJoined(client);
    });

    it('acks an error for non-members without subscribing', async () => {
      const client = createClient(OUTSIDER_ID);
      await expect(gateway.handleJoinRoom(client, ROOM_ID)).resolves.toEqual({
        ok: false,
        error: 'You are not a member of this room',
      });
      expectNotJoined(client);
    });

    it.each([['abc'], [true], [[ROOM_ID]], ['10.0'], [' 10'], [1.5], [null]])(
      'acks an error for malformed room id %p without coercing it',
      async (rawRoomId) => {
        const client = createClient(MEMBER_ID);
        await expect(
          gateway.handleJoinRoom(client, rawRoomId),
        ).resolves.toEqual({
          ok: false,
          error: 'roomId must be a positive integer',
        });
        expect(chatRoomService.isRoomMember).not.toHaveBeenCalled();
        expectNotJoined(client);
      },
    );

    it('accepts a room id sent as a decimal string', async () => {
      const client = createClient(MEMBER_ID);
      await expect(
        gateway.handleJoinRoom(client, String(ROOM_ID)),
      ).resolves.toEqual({ ok: true, roomId: ROOM_ID });
    });

    it('acks only after the socket has joined the room', async () => {
      const client = createClient(MEMBER_ID);
      let joined = false;
      client.join.mockImplementation(async () => {
        await Promise.resolve();
        joined = true;
      });

      const ack = await gateway.handleJoinRoom(client, ROOM_ID);

      expect(ack).toEqual({ ok: true, roomId: ROOM_ID });
      expect(joined).toBe(true);
      expect(client.join).toHaveBeenCalledWith(`room-${ROOM_ID}`);
    });
  });

  describe('sendMessage', () => {
    const CLIENT_MESSAGE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const savedMessage = {
      id: 100,
      roomId: ROOM_ID,
      senderId: MEMBER_ID,
      content: 'hi',
      clientMessageId: CLIENT_MESSAGE_ID,
      publishedAt: null as Date | null,
    };
    const send = (
      userId: number | undefined,
      payload: Record<string, unknown>,
    ) => gateway.handleMessage(createClient(userId), payload as never);
    const flushPublish = () => new Promise((resolve) => setImmediate(resolve));
    // Publishing is fire-and-forget, so flush before asserting nothing went out.
    const expectNothingSent = async () => {
      await flushPublish();
      expect(messageService.persistMessage).not.toHaveBeenCalled();
      expect(publisher.publish).not.toHaveBeenCalled();
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    };

    it('acks an error for unauthenticated sockets', async () => {
      await expect(
        send(undefined, { roomId: ROOM_ID, content: 'hi' }),
      ).resolves.toEqual({
        ok: false,
        error: 'Unauthorized',
        retryable: false,
      });
      expect(chatRoomService.isRoomMember).not.toHaveBeenCalled();
      await expectNothingSent();
    });

    it('acks an error for non-members without saving or publishing', async () => {
      await expect(
        send(OUTSIDER_ID, { roomId: ROOM_ID, content: 'hi' }),
      ).resolves.toEqual({
        ok: false,
        error: 'You are not a member of this room',
        retryable: false,
      });
      await expectNothingSent();
    });

    it.each([
      [{ roomId: ROOM_ID, content: '   ' }],
      [{ roomId: ROOM_ID, content: 'hi', clientMessageId: 'not-a-uuid' }],
      [{ roomId: 'abc', content: 'hi' }],
      [{ roomId: true, content: 'hi' }],
      [{ roomId: [ROOM_ID], content: 'hi' }],
    ])('acks an error for invalid payload %p', async (payload) => {
      await expect(send(MEMBER_ID, payload)).resolves.toMatchObject({
        ok: false,
        retryable: false,
      });
      expect(chatRoomService.isRoomMember).not.toHaveBeenCalled();
      await expectNothingSent();
    });

    it('saves, then publishes the stored message, then acks it', async () => {
      messageService.persistMessage.mockResolvedValue({
        message: savedMessage,
        created: true,
      });

      await expect(
        send(MEMBER_ID, {
          roomId: ROOM_ID,
          content: 'hi',
          clientMessageId: CLIENT_MESSAGE_ID,
        }),
      ).resolves.toEqual({ ok: true, message: savedMessage });
      await flushPublish();

      expect(messageService.persistMessage).toHaveBeenCalledWith({
        senderId: MEMBER_ID,
        roomId: ROOM_ID,
        content: 'hi',
        clientMessageId: CLIENT_MESSAGE_ID,
      });
      expect(publisher.publish).toHaveBeenCalledWith(savedMessage);
      expect(
        messageService.persistMessage.mock.invocationCallOrder[0],
      ).toBeLessThan(publisher.publish.mock.invocationCallOrder[0]);
      // Fan-out happens in the Kafka consumer, not directly here.
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });

    it('broadcasts locally when publishing fails, and still acks', async () => {
      messageService.persistMessage.mockResolvedValue({
        message: savedMessage,
        created: true,
      });
      publisher.publish.mockResolvedValueOnce(false);

      await expect(
        send(MEMBER_ID, { roomId: ROOM_ID, content: 'hi' }),
      ).resolves.toEqual({
        ok: true,
        message: savedMessage,
      });
      await flushPublish();

      expect(gateway.server.to).toHaveBeenCalledWith(`room-${ROOM_ID}`);
      expect(roomEmitter.emit).toHaveBeenCalledWith('newMessage', savedMessage);
    });

    it('acks a retry without publishing it again, even if not yet marked published', async () => {
      // The first attempt's publish may still be in flight; a lost publish is the
      // outbox relay's job (see MessageEventPublisher), not the retry's.
      messageService.persistMessage.mockResolvedValue({
        message: savedMessage,
        created: false,
      });

      await expect(
        send(MEMBER_ID, {
          roomId: ROOM_ID,
          content: 'hi',
          clientMessageId: CLIENT_MESSAGE_ID,
        }),
      ).resolves.toEqual({ ok: true, message: savedMessage });
      await flushPublish();

      expect(publisher.publish).not.toHaveBeenCalled();
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });

    it('acks a retryable error and publishes nothing when the save fails', async () => {
      messageService.persistMessage.mockRejectedValue(
        new Error('connection refused'),
      );
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      await expect(
        send(MEMBER_ID, { roomId: ROOM_ID, content: 'hi' }),
      ).resolves.toEqual({
        ok: false,
        error: 'Failed to send message',
        retryable: true,
      });
      expect(publisher.publish).not.toHaveBeenCalled();
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('sockets of users who are no longer members', () => {
    const message = { id: 100, roomId: ROOM_ID } as never;

    it('are removed from the room before a message is broadcast', async () => {
      const member = subscribed(MEMBER_ID);
      const removed = subscribed(OUTSIDER_ID);
      fetchSockets.mockResolvedValue([member, removed]);

      await gateway.broadcastMessage(message);

      expect(member.leave).not.toHaveBeenCalled();
      expect(removed.leave).toHaveBeenCalledWith(`room-${ROOM_ID}`);
      expect(removed.leave.mock.invocationCallOrder[0]).toBeLessThan(
        roomEmitter.emit.mock.invocationCallOrder[0],
      );
    });

    it.each([
      [
        'typing',
        () =>
          gateway.handleTyping(createClient(MEMBER_ID), {
            roomId: ROOM_ID,
            isTyping: true,
          }),
      ],
      [
        'read receipts',
        () =>
          gateway.handleMarkAsRead(createClient(MEMBER_ID), {
            roomId: ROOM_ID,
            messageIds: [1],
          }),
      ],
      [
        'delivery receipts',
        () => gateway.handleJoinRoom(createClient(MEMBER_ID), ROOM_ID),
      ],
    ])('are removed before %s are relayed', async (_name, act) => {
      const removed = subscribed(OUTSIDER_ID);
      fetchSockets.mockResolvedValue([removed]);
      await act();
      expect(removed.leave).toHaveBeenCalledWith(`room-${ROOM_ID}`);
    });

    it('receive nothing when membership cannot be checked', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      fetchSockets.mockResolvedValue([subscribed(OUTSIDER_ID)]);
      chatRoomService.filterRoomMembers.mockRejectedValue(new Error('db down'));

      await expect(gateway.broadcastMessage(message)).resolves.toBeUndefined();

      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('broadcastMessageChange', () => {
    const change = {
      id: 100,
      roomId: ROOM_ID,
      content: 'edited',
      deleted: false,
      reactions: [],
    };

    it('sends the stored state to members only', async () => {
      messageService.getMessageChange.mockResolvedValue(change);
      const removed = subscribed(OUTSIDER_ID);
      fetchSockets.mockResolvedValue([removed]);

      await gateway.broadcastMessageChange(100);

      expect(removed.leave).toHaveBeenCalledWith(`room-${ROOM_ID}`);
      expect(gateway.server.to).toHaveBeenCalledWith(`room-${ROOM_ID}`);
      expect(roomEmitter.emit).toHaveBeenCalledWith('messageUpdated', change);
    });

    it('sends nothing when the message no longer exists', async () => {
      messageService.getMessageChange.mockResolvedValue(null);
      await gateway.broadcastMessageChange(100);
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });

    it('does not reject when the state cannot be read', async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      messageService.getMessageChange.mockRejectedValue(new Error('db down'));
      await expect(
        gateway.broadcastMessageChange(100),
      ).resolves.toBeUndefined();
      expect(roomEmitter.emit).not.toHaveBeenCalled();
    });
  });

  describe('typing', () => {
    it('rejects non-members', async () => {
      const client = createClient(OUTSIDER_ID);
      await expect(
        gateway.handleTyping(client, { roomId: ROOM_ID, isTyping: true }),
      ).rejects.toThrow(WsException);
      expect(clientRoomEmitter.emit).not.toHaveBeenCalled();
    });

    it.each([['true'], [1], [undefined]])(
      'rejects a non-boolean isTyping %p without checking membership',
      async (isTyping) => {
        const client = createClient(MEMBER_ID);
        await expect(
          gateway.handleTyping(client, { roomId: ROOM_ID, isTyping }),
        ).rejects.toThrow('isTyping must be a boolean');
        expect(chatRoomService.isRoomMember).not.toHaveBeenCalled();
        expect(clientRoomEmitter.emit).not.toHaveBeenCalled();
      },
    );

    it('relays a stopped-typing state for a room id sent as a string', async () => {
      const client = createClient(MEMBER_ID);
      await gateway.handleTyping(client, {
        roomId: String(ROOM_ID),
        isTyping: false,
      });
      expect(clientRoomEmitter.emit).toHaveBeenCalledWith(
        'userTyping',
        expect.objectContaining({ roomId: ROOM_ID, isTyping: false }),
      );
    });

    it('relays member typing state', async () => {
      const client = createClient(MEMBER_ID);
      await gateway.handleTyping(client, { roomId: ROOM_ID, isTyping: true });
      expect(clientRoomEmitter.emit).toHaveBeenCalledWith(
        'userTyping',
        expect.objectContaining({
          userId: MEMBER_ID,
          roomId: ROOM_ID,
          isTyping: true,
        }),
      );
    });
  });

  describe('markAsRead', () => {
    it('rejects non-members without updating read state', async () => {
      await expect(
        gateway.handleMarkAsRead(createClient(OUTSIDER_ID), {
          roomId: ROOM_ID,
          messageIds: [1],
        }),
      ).rejects.toThrow(WsException);
      expect(messageService.markAsRead).not.toHaveBeenCalled();
    });

    it('rejects malformed message ids', async () => {
      await expect(
        gateway.handleMarkAsRead(createClient(MEMBER_ID), {
          roomId: ROOM_ID,
          messageIds: ['1'],
        }),
      ).rejects.toThrow(WsException);
      expect(messageService.markAsRead).not.toHaveBeenCalled();
    });

    it('marks messages read within the member room', async () => {
      await gateway.handleMarkAsRead(createClient(MEMBER_ID), {
        roomId: ROOM_ID,
        messageIds: [1, 2],
      });
      expect(messageService.markAsRead).toHaveBeenCalledWith(ROOM_ID, [1, 2]);
      expect(clientRoomEmitter.emit).toHaveBeenCalledWith('messagesRead', {
        roomId: ROOM_ID,
        messageIds: [1, 2],
        readBy: MEMBER_ID,
      });
    });
  });
});

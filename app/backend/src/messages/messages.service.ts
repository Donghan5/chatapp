import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThan, Not, QueryFailedError, Repository } from 'typeorm';
import { Message, MessageStatus } from './entities/message.entity';
import { CreateMessageDto } from './dto/create-messages.dto';
import { Reaction } from './entities/reaction.entity';
import { ChatRoomService } from '../chat-rooms/chat-room.service';

const MAX_PAGE_SIZE = 100;
const PG_UNIQUE_VIOLATION = '23505';

export interface PersistMessageInput {
  senderId: number;
  roomId: number;
  content: string;
  clientMessageId?: string;
}

export interface PersistMessageResult {
  message: Message;
  // false when clientMessageId matched an already stored message (a retry).
  created: boolean;
}

// What clients need to refresh a message they already show. Delivery and read status are
// left out: clients track them from other events and the stored value can lag behind.
export interface MessageChange {
  id: number;
  roomId: number;
  content: string;
  deleted: boolean;
  reactions: Pick<Reaction, 'id' | 'emoji' | 'userId'>[];
}

export function clampPageSize(limit: number | undefined, fallback = 20): number {
  if (limit === undefined || !Number.isInteger(limit) || limit <= 0) return fallback;
  return Math.min(limit, MAX_PAGE_SIZE);
}

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(Message)
    private messageRepository: Repository<Message>,
    @InjectRepository(Reaction)
    private reactionRepository: Repository<Reaction>,
    private readonly chatRoomService: ChatRoomService,
  ) {}

  async createMessage(senderId: number, createMessageDto: CreateMessageDto) {
    const { roomId } = createMessageDto;
    await this.chatRoomService.assertRoomMember(senderId, roomId);

    const message = this.messageRepository.create({
      content: createMessageDto.content,
      roomId,
      senderId,
    });
    return this.messageRepository.save(message);
  }

  // Membership is checked by the caller; this owns persistence and idempotency only.
  async persistMessage(input: PersistMessageInput): Promise<PersistMessageResult> {
    const { senderId, roomId, content, clientMessageId } = input;

    if (clientMessageId) {
      const existing = await this.findByClientMessageId(senderId, clientMessageId);
      if (existing) return { message: this.assertSameRoom(existing, roomId), created: false };
    }

    let saved: Message;
    try {
      saved = await this.messageRepository.save(
        this.messageRepository.create({
          content,
          roomId,
          senderId,
          clientMessageId: clientMessageId ?? null,
        }),
      );
    } catch (error) {
      // A concurrent retry with the same key won the insert race.
      if (clientMessageId && isUniqueViolation(error)) {
        const existing = await this.findByClientMessageId(senderId, clientMessageId);
        if (existing) return { message: this.assertSameRoom(existing, roomId), created: false };
      }
      throw error;
    }

    const message = await this.messageRepository.findOne({
      where: { id: saved.id },
      relations: ['sender'],
    });
    if (!message) {
      throw new NotFoundException('Saved message not found');
    }
    return { message, created: true };
  }

  // Timestamps here use the database clock, like createdAt (DEFAULT now()). The columns are
  // `timestamp without time zone`, so comparing them with app-side Dates breaks whenever the
  // app and the database run in different time zones, and app clocks can also drift.
  async markPublished(messageId: number): Promise<void> {
    await this.messageRepository.update({ id: messageId, publishedAt: IsNull() }, { publishedAt: () => 'now()' });
  }

  // Outbox scan: stored messages whose created-event has not reached Kafka yet, created
  // between lookbackMs and graceMs ago.
  findUnpublishedMessages(lookbackMs: number, graceMs: number, limit: number): Promise<Message[]> {
    return this.messageRepository
      .createQueryBuilder('message')
      .leftJoinAndSelect('message.sender', 'sender')
      .where('message.publishedAt IS NULL')
      .andWhere('message.status != :deletedStatus', { deletedStatus: MessageStatus.DELETED })
      .andWhere(
        "message.createdAt BETWEEN now() - (:lookbackMs * interval '1 millisecond') AND now() - (:graceMs * interval '1 millisecond')",
        { lookbackMs, graceMs },
      )
      .orderBy('message.id', 'ASC')
      .take(limit)
      .getMany();
  }

  private findByClientMessageId(senderId: number, clientMessageId: string): Promise<Message | null> {
    return this.messageRepository.findOne({
      where: { senderId, clientMessageId },
      relations: ['sender'],
    });
  }

  private assertSameRoom(message: Message, roomId: number): Message {
    if (message.roomId !== roomId) {
      throw new ConflictException('clientMessageId was already used for another room');
    }
    return message;
  }

  async getMessages(roomId: number): Promise<Message[]> {
    return this.messageRepository.find({
      where: { room: { id: roomId } },
      relations: ['sender'],
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  async getMessagesByRoom(
    requesterId: number,
    roomId: number,
    cursor: number | undefined,
    limit: number,
  ) {
    await this.chatRoomService.assertRoomMember(requesterId, roomId);
    limit = clampPageSize(limit);

    const query = this.messageRepository
      .createQueryBuilder('message')
      .leftJoinAndSelect('message.sender', 'sender')
      .leftJoinAndSelect('message.reactions', 'reaction')
      .where('message.roomId = :roomId', { roomId })
      .andWhere('message.status != :deletedStatus', { deletedStatus: MessageStatus.DELETED })
      .orderBy('message.createdAt', 'DESC')
      .take(limit);

    if (cursor) {
      query.andWhere('message.id < :cursor', { cursor });
    }

    const messages = await query.getMany();

    return {
      data: messages.reverse(),
      nextCursor: messages.length > 0 ? messages[messages.length - 1].id : null,
    };
  }

  // Catch-up after a reconnect: messages newer than the last one the client has, oldest first.
  async getMessagesAfter(
    requesterId: number,
    roomId: number,
    afterMessageId: number,
    limit: number,
  ): Promise<{ data: Message[]; hasMore: boolean }> {
    await this.chatRoomService.assertRoomMember(requesterId, roomId);
    const pageSize = clampPageSize(limit, MAX_PAGE_SIZE);

    const messages = await this.messageRepository.find({
      where: {
        roomId,
        id: MoreThan(afterMessageId),
        status: Not(MessageStatus.DELETED),
      },
      relations: ['sender', 'reactions'],
      order: { id: 'ASC' },
      take: pageSize + 1,
    });

    return {
      data: messages.slice(0, pageSize),
      hasMore: messages.length > pageSize,
    };
  }

  async deleteMessage(userId: number, messageId: number): Promise<Message> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId },
      relations: ['sender'],
    });

    if (!message) {
      throw new NotFoundException('Message not found');
    }

    if (message.sender.id !== userId) {
      throw new UnauthorizedException('You can only delete your own message');
    }

    await this.chatRoomService.assertRoomMember(userId, message.roomId);

    message.status = MessageStatus.DELETED;
    return this.messageRepository.save(message);
  }

  // The content of a deleted message is never sent out.
  async getMessageChange(messageId: number): Promise<MessageChange | null> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId },
      relations: ['reactions'],
    });
    if (!message) return null;

    const deleted = message.status === MessageStatus.DELETED;
    return {
      id: message.id,
      roomId: message.roomId,
      content: deleted ? '' : message.content,
      deleted,
      reactions: deleted
        ? []
        : message.reactions.map(({ id, emoji, userId }) => ({ id, emoji, userId })),
    };
  }

  async markAsDelivered(messageIds: number[]): Promise<void> {
    await this.messageRepository.update(
      { id: In(messageIds), status: MessageStatus.SENT },
      { status: MessageStatus.DELIVERED, deliveredAt: new Date() }
    );
  }

  // Scoped to the room so a member cannot change read state of messages in other rooms.
  // Deleted messages are excluded: overwriting their status would bring them back.
  async markAsRead(roomId: number, messageIds: number[]): Promise<void> {
    if (messageIds.length === 0) return;

    await this.messageRepository.update(
      { id: In(messageIds), roomId, status: In([MessageStatus.SENT, MessageStatus.DELIVERED]) },
      { status: MessageStatus.READ, readAt: new Date() }
    );
  }

  // Matches English word forms, or any substring: the 'english' parser does not split Korean
  // words from their particles. Computed from content because search_vector is filled by a
  // trigger that only exists where the migrations ran, not in a synchronized schema.
  async searchMessages(userId: number, query: string, roomId?: number): Promise<Message[]> {
    const qb = this.messageRepository.createQueryBuilder('msg')
      .innerJoin('msg.room', 'room')
      .innerJoin('room.participants', 'p', 'p.userId = :userId', { userId })
      .where(
        "(to_tsvector('english', msg.content) @@ plainto_tsquery('english', :query) OR msg.content ILIKE :pattern)",
        { query, pattern: `%${escapeLikePattern(query)}%` },
      )
      .andWhere('msg.status != :deletedStatus', { deletedStatus: MessageStatus.DELETED })
      .orderBy("ts_rank(to_tsvector('english', msg.content), plainto_tsquery('english', :query))", 'DESC')
      .addOrderBy('msg.createdAt', 'DESC')
      // Not take(): with joins it cannot order by an expression. The participant join
      // matches at most one row per message, so limit() counts messages.
      .limit(50);

    if (roomId) {
      qb.andWhere('msg.roomId = :roomId', { roomId });
    }

    return qb.getMany();
  }


  async editMessage(userId: number, messageId: number, newContent: string): Promise<Message> {
      const message = await this.messageRepository.findOne({
          where: { id: messageId, senderId: userId, status: Not(MessageStatus.DELETED) },
      });

      if (!message) {
          throw new NotFoundException('Message not found or you are not the sender');
      }

      // Changes are broadcast live, so someone who left must not reach the room this way.
      await this.chatRoomService.assertRoomMember(userId, message.roomId);

      message.content = newContent;
      // searchVector will be updated by the trigger
      return this.messageRepository.save(message);
  }

  async createFileMessage(
      senderId: number,
      roomId: number,
      fileUrl: string,
      fileName: string,
      fileType: 'image' | 'file',
      mimeType: string,
  ): Promise<Message> {
      await this.chatRoomService.assertRoomMember(senderId, roomId);

      const message = this.messageRepository.create({
          senderId,
          roomId,
          content: fileName, // Use filename as content
          fileUrl,
          fileName,
          fileType,
          mimeType,
      });
      return this.messageRepository.save(message);
  }

  // reaction is null when the same emoji was already there and has been removed.
  async addReaction(
    userId: number, 
    messageId: number,
    emoji: string
  ): Promise<{ roomId: number; reaction: Reaction | null }> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId, status: Not(MessageStatus.DELETED) },
      select: ['id', 'roomId'],
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    await this.chatRoomService.assertRoomMember(userId, message.roomId);

    const existing = await this.reactionRepository.findOne({
      where: { userId, messageId, emoji },
    });

    if (existing) {
      await this.reactionRepository.delete(existing.id);
      return { roomId: message.roomId, reaction: null };
    }
    const reaction = this.reactionRepository.create({ userId, messageId, emoji });
    return {
      roomId: message.roomId,
      reaction: await this.reactionRepository.save(reaction),
    };
  }

  async getMessageReaction(messageId: number): Promise<Reaction[]> {
    return this.reactionRepository.find({
      where: { messageId },
      relations: ['user'],
    });
  }
}

function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === PG_UNIQUE_VIOLATION
  );
}

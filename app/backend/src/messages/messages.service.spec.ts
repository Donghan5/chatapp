import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  Between,
  DataSource,
  IsNull,
  MoreThan,
  Not,
  QueryFailedError,
} from 'typeorm';
import { MessageService } from './messages.service';
import { Message, MessageStatus } from './entities/message.entity';
import { Reaction } from './entities/reaction.entity';
import { User } from '../users/entities/user.entity';
import { ChatRoom } from '../chat-rooms/entities/chat-room.entity';
import { RoomParticipant } from '../chat-rooms/entities/room-participant.entity';
import { Friend } from '../friends/entities/friend.entity';
import { ChatRoomService } from '../chat-rooms/chat-room.service';

const SENDER_ID = 1;
const ROOM_ID = 10;
const CLIENT_MESSAGE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function uniqueViolation(): QueryFailedError {
  return new QueryFailedError(
    'INSERT',
    [],
    Object.assign(new Error('duplicate key'), { code: '23505' }),
  );
}

describe('MessageService', () => {
  const messageRepository = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn((message) => message),
    save: jest.fn(),
  };
  const chatRoomService = { assertRoomMember: jest.fn() };
  const service = new MessageService(
    messageRepository as never,
    {} as never,
    chatRoomService as unknown as ChatRoomService,
  );

  afterEach(() => jest.resetAllMocks());

  describe('persistMessage', () => {
    const input = {
      senderId: SENDER_ID,
      roomId: ROOM_ID,
      content: 'hi',
      clientMessageId: CLIENT_MESSAGE_ID,
    };
    const stored = {
      id: 100,
      senderId: SENDER_ID,
      roomId: ROOM_ID,
      content: 'hi',
      sender: { id: SENDER_ID },
    };

    beforeEach(() =>
      messageRepository.create.mockImplementation((message) => message),
    );

    it('saves a new message and returns it with its sender', async () => {
      messageRepository.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(stored);
      messageRepository.save.mockResolvedValue({ id: 100 });

      await expect(service.persistMessage(input)).resolves.toEqual({
        message: stored,
        created: true,
      });
      expect(messageRepository.save).toHaveBeenCalledWith({
        senderId: SENDER_ID,
        roomId: ROOM_ID,
        content: 'hi',
        clientMessageId: CLIENT_MESSAGE_ID,
      });
      expect(messageRepository.findOne).toHaveBeenLastCalledWith({
        where: { id: 100 },
        relations: ['sender'],
      });
    });

    it('returns the stored message for a retried clientMessageId without inserting', async () => {
      messageRepository.findOne.mockResolvedValueOnce(stored);

      await expect(service.persistMessage(input)).resolves.toEqual({
        message: stored,
        created: false,
      });
      expect(messageRepository.save).not.toHaveBeenCalled();
    });

    it('returns the winner when a concurrent retry hits the unique index', async () => {
      messageRepository.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(stored);
      messageRepository.save.mockRejectedValue(uniqueViolation());

      await expect(service.persistMessage(input)).resolves.toEqual({
        message: stored,
        created: false,
      });
    });

    it('propagates other save failures', async () => {
      messageRepository.findOne.mockResolvedValueOnce(null);
      messageRepository.save.mockRejectedValue(new Error('connection refused'));

      await expect(service.persistMessage(input)).rejects.toThrow(
        'connection refused',
      );
    });

    it('marks only a still-unpublished message as published', async () => {
      const update = jest.fn();
      (messageRepository as Record<string, unknown>).update = update;

      await service.markPublished(100);

      expect(update).toHaveBeenCalledWith(
        { id: 100, publishedAt: IsNull() },
        { publishedAt: expect.any(Function) },
      );
    });

    it('rejects a clientMessageId reused for a different room', async () => {
      messageRepository.findOne.mockResolvedValueOnce({
        ...stored,
        roomId: 99,
      });

      await expect(service.persistMessage(input)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('stores messages without a clientMessageId without a dedup lookup', async () => {
      messageRepository.findOne.mockResolvedValueOnce(stored);
      messageRepository.save.mockResolvedValue({ id: 100 });

      await service.persistMessage({
        senderId: SENDER_ID,
        roomId: ROOM_ID,
        content: 'hi',
      });
      expect(messageRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ clientMessageId: null }),
      );
      expect(messageRepository.findOne).toHaveBeenCalledTimes(1);
    });
  });

  describe('getMessagesAfter', () => {
    it('rejects non-members before querying', async () => {
      chatRoomService.assertRoomMember.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        service.getMessagesAfter(2, ROOM_ID, 5, 100),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(messageRepository.find).not.toHaveBeenCalled();
    });

    it('returns newer messages oldest first and reports whether more remain', async () => {
      const messages = [{ id: 6 }, { id: 7 }, { id: 8 }];
      messageRepository.find.mockResolvedValue(messages);

      await expect(
        service.getMessagesAfter(SENDER_ID, ROOM_ID, 5, 2),
      ).resolves.toEqual({
        data: [{ id: 6 }, { id: 7 }],
        hasMore: true,
      });
      expect(messageRepository.find).toHaveBeenCalledWith({
        where: {
          roomId: ROOM_ID,
          id: MoreThan(5),
          status: Not(MessageStatus.DELETED),
        },
        relations: ['sender', 'reactions'],
        order: { id: 'ASC' },
        take: 3,
      });
    });
  });

  describe('getMessageChange', () => {
    const stored = {
      id: 100,
      roomId: ROOM_ID,
      content: 'secret',
      status: MessageStatus.SENT,
      reactions: [{ id: 1, emoji: '👍', userId: 2, messageId: 100 }],
    };

    it('returns the current content and reactions', async () => {
      messageRepository.findOne.mockResolvedValue(stored);
      await expect(service.getMessageChange(100)).resolves.toEqual({
        id: 100,
        roomId: ROOM_ID,
        content: 'secret',
        deleted: false,
        reactions: [{ id: 1, emoji: '👍', userId: 2 }],
      });
    });

    it('withholds the content of a deleted message', async () => {
      messageRepository.findOne.mockResolvedValue({
        ...stored,
        status: MessageStatus.DELETED,
      });
      await expect(service.getMessageChange(100)).resolves.toEqual({
        id: 100,
        roomId: ROOM_ID,
        content: '',
        deleted: true,
        reactions: [],
      });
    });
  });
});

// The migration file is hand-written SQL; keep it in step with the entity metadata.
describe('Message.clientMessageId schema', () => {
  it('matches the column and unique index created by the migration', async () => {
    const dataSource = new DataSource({
      type: 'postgres',
      entities: [User, Message, Reaction, ChatRoom, RoomParticipant, Friend],
    });
    await (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas();
    const metadata = dataSource.getMetadata(Message);

    expect(
      metadata.findColumnWithPropertyName('clientMessageId')?.databaseName,
    ).toBe('client_message_id');
    const index = metadata.indices.find(
      (i) => i.name === 'uq_messages_sender_client_message_id',
    );
    expect(index?.isUnique).toBe(true);
    expect(index?.columns.map((c) => c.databaseName)).toEqual([
      'senderId',
      'client_message_id',
    ]);

    expect(
      metadata.findColumnWithPropertyName('publishedAt')?.databaseName,
    ).toBe('published_at');
    const outboxIndex = metadata.indices.find(
      (i) => i.name === 'idx_messages_unpublished',
    );
    expect(outboxIndex?.where).toBe('published_at IS NULL');
    expect(outboxIndex?.columns.map((c) => c.databaseName)).toEqual([
      'createdAt',
    ]);
  });
});

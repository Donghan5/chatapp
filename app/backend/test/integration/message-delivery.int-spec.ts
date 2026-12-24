import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MessageService } from '../../src/messages/messages.service';
import { Message } from '../../src/messages/entities/message.entity';
import { Reaction } from '../../src/messages/entities/reaction.entity';
import { ChatRoomService } from '../../src/chat-rooms/chat-room.service';
import { ChatRoom } from '../../src/chat-rooms/entities/chat-room.entity';
import { RoomParticipant } from '../../src/chat-rooms/entities/room-participant.entity';
import { User } from '../../src/users/entities/user.entity';
import { createTestDatabase, seedUsersAndRoom } from './support';

// What clients actually receive (HTTP and Socket.IO both serialize to JSON).
const asSent = <T>(value: T): Record<string, any> =>
  JSON.parse(JSON.stringify(value));

describe('Message delivery on a real database', () => {
  let dataSource: DataSource;
  let drop: () => Promise<void>;
  let messageService: MessageService;
  let users: User[];
  let room: ChatRoom;
  const key = (n: number) =>
    `0f8fad5b-d9cb-469f-a165-${String(n).padStart(12, '0')}`;

  beforeAll(async () => {
    const database = await createTestDatabase();
    drop = database.drop;
    dataSource = await new DataSource({
      ...database.options,
      synchronize: true,
    }).initialize();
    const chatRoomService = new ChatRoomService(
      dataSource.getRepository(ChatRoom),
      dataSource.getRepository(User),
      dataSource.getRepository(RoomParticipant),
      dataSource,
    );
    messageService = new MessageService(
      dataSource.getRepository(Message),
      dataSource.getRepository(Reaction),
      chatRoomService,
    );
    ({ users, room } = await seedUsersAndRoom(dataSource));
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await drop?.();
  });

  const countByKey = async (clientMessageId: string) =>
    dataSource.getRepository(Message).count({ where: { clientMessageId } });

  describe('persistMessage idempotency', () => {
    it('stores a retried send once and returns the same message', async () => {
      const input = {
        senderId: users[0].id,
        roomId: room.id,
        content: 'hello',
        clientMessageId: key(1),
      };

      const first = await messageService.persistMessage(input);
      const retry = await messageService.persistMessage(input);

      expect(first.created).toBe(true);
      expect(retry).toMatchObject({
        created: false,
        message: { id: first.message.id },
      });
      expect(await countByKey(key(1))).toBe(1);
    });

    it('stores exactly one row when retries race each other', async () => {
      const input = {
        senderId: users[0].id,
        roomId: room.id,
        content: 'race',
        clientMessageId: key(2),
      };

      const results = await Promise.all(
        Array.from({ length: 8 }, () => messageService.persistMessage(input)),
      );

      expect(new Set(results.map((result) => result.message.id)).size).toBe(1);
      expect(results.filter((result) => result.created)).toHaveLength(1);
      expect(await countByKey(key(2))).toBe(1);
    });

    it('scopes the key to the sender', async () => {
      await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'a',
        clientMessageId: key(3),
      });
      await messageService.persistMessage({
        senderId: users[1].id,
        roomId: room.id,
        content: 'b',
        clientMessageId: key(3),
      });

      expect(await countByKey(key(3))).toBe(2);
    });

    it('returns the sender without its password hash', async () => {
      const { message } = await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'no hash',
        clientMessageId: key(4),
      });

      expect(asSent(message).sender).toMatchObject({
        id: users[0].id,
        email: users[0].email,
      });
      expect(asSent(message).sender).not.toHaveProperty('passwordHash');
    });
  });

  describe('outbox', () => {
    it('lists unpublished messages in the window and stops listing them once marked', async () => {
      const { message } = await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'outbox',
        clientMessageId: key(10),
      });
      const pending = await messageService.findUnpublishedMessages(
        60_000,
        0,
        100,
      );
      expect(pending.map((m) => m.id)).toContain(message.id);
      expect(
        asSent(pending.find((m) => m.id === message.id)).sender,
      ).not.toHaveProperty('passwordHash');

      await messageService.markPublished(message.id);

      const after = await messageService.findUnpublishedMessages(
        60_000,
        0,
        100,
      );
      expect(after.map((m) => m.id)).not.toContain(message.id);
    });

    it('does not move published_at once set', async () => {
      const { message } = await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'twice',
        clientMessageId: key(11),
      });
      await messageService.markPublished(message.id);
      const first = await dataSource
        .getRepository(Message)
        .findOneByOrFail({ id: message.id });

      await new Promise((resolve) => setTimeout(resolve, 20));
      await messageService.markPublished(message.id);
      const second = await dataSource
        .getRepository(Message)
        .findOneByOrFail({ id: message.id });

      expect(second.publishedAt).toEqual(first.publishedAt);
    });

    it('ignores rows outside the relay window', async () => {
      const { message } = await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'old',
        clientMessageId: key(12),
      });
      await dataSource.query(
        `UPDATE messages SET "createdAt" = now() - interval '1 hour' WHERE id = $1`,
        [message.id],
      );

      const pending = await messageService.findUnpublishedMessages(
        15 * 60_000,
        5_000,
        100,
      );
      expect(pending.map((m) => m.id)).not.toContain(message.id);
    });

    it('skips messages still inside the grace period', async () => {
      const { message } = await messageService.persistMessage({
        senderId: users[0].id,
        roomId: room.id,
        content: 'fresh',
        clientMessageId: key(13),
      });

      const pending = await messageService.findUnpublishedMessages(
        15 * 60_000,
        5_000,
        100,
      );
      expect(pending.map((m) => m.id)).not.toContain(message.id);
    });
  });

  describe('reconnect catch-up', () => {
    it('returns only newer messages, oldest first, for members', async () => {
      const ids: number[] = [];
      for (const content of ['c1', 'c2', 'c3']) {
        ids.push(
          (
            await messageService.persistMessage({
              senderId: users[0].id,
              roomId: room.id,
              content,
            })
          ).message.id,
        );
      }

      const page = await messageService.getMessagesAfter(
        users[1].id,
        room.id,
        ids[0],
        100,
      );

      expect(page.data.map((m) => m.content)).toEqual(['c2', 'c3']);
      expect(page.hasMore).toBe(false);
      expect(asSent(page.data[0]).sender).not.toHaveProperty('passwordHash');
    });

    it('rejects non-members', async () => {
      const outsider = users[users.length - 1];
      await expect(
        messageService.getMessagesAfter(outsider.id, room.id, 0, 100),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  it('searches without the search_vector trigger, by word form and by substring', async () => {
    const [english, korean, percent] = await dataSource
      .getRepository(Message)
      .save(
        ['deploying tonight', '내일 회의실에서 만나요', 'sale 50% off'].map(
          (content) => ({ content, senderId: users[0].id, roomId: room.id }),
        ),
      );
    const search = async (userId: number, query: string) =>
      (await messageService.searchMessages(userId, query, room.id)).map(
        (m) => m.id,
      );

    expect(await search(users[1].id, 'deployed')).toEqual([english.id]);
    expect(await search(users[1].id, '회의')).toEqual([korean.id]);
    // LIKE wildcards in the query are literal text.
    expect(await search(users[1].id, '0%')).toEqual([percent.id]);
    expect(await search(users[1].id, '__')).toEqual([]);
    expect(await search(users[2].id, '회의')).toEqual([]);
  });

  it('keeps a deleted message deleted and out of search', async () => {
    const [deleted, kept] = await dataSource.getRepository(Message).save([
      { content: 'pineapple one', senderId: users[0].id, roomId: room.id },
      { content: 'pineapple two', senderId: users[0].id, roomId: room.id },
    ]);
    await messageService.deleteMessage(users[0].id, deleted.id);

    await messageService.markAsRead(room.id, [deleted.id, kept.id]);

    const statusOf = async (id: number) =>
      (await dataSource.getRepository(Message).findOneByOrFail({ id })).status;
    expect(await statusOf(deleted.id)).toBe('deleted');
    expect(await statusOf(kept.id)).toBe('read');
    const found = await messageService.searchMessages(users[1].id, 'pineapple');
    expect(found.map((m) => m.id)).toEqual([kept.id]);
    await expect(
      messageService.editMessage(users[0].id, deleted.id, 'edited'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      messageService.addReaction(users[1].id, deleted.id, '👍'),
    ).rejects.toBeInstanceOf(NotFoundException);
    const unpublished = await messageService.findUnpublishedMessages(
      60_000,
      0,
      100,
    );
    expect(unpublished.map((m) => m.id)).toContain(kept.id);
    expect(unpublished.map((m) => m.id)).not.toContain(deleted.id);
  });
});

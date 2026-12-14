import { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { User } from './user.entity';
import { Message } from '../../messages/entities/message.entity';
import { Reaction } from '../../messages/entities/reaction.entity';
import { ChatRoom } from '../../chat-rooms/entities/chat-room.entity';
import { RoomParticipant } from '../../chat-rooms/entities/room-participant.entity';
import { Friend } from '../../friends/entities/friend.entity';
import { MessageService } from '../../messages/messages.service';
import { ChatRoomService } from '../../chat-rooms/chat-room.service';

// Builds real TypeORM SQL from entity metadata without connecting to any database.
describe('User.passwordHash default selection', () => {
  let dataSource: DataSource;
  let executedSql: string[];

  beforeAll(async () => {
    dataSource = new DataSource({
      type: 'postgres',
      entities: [User, Message, Reaction, ChatRoom, RoomParticipant, Friend],
    });
    await (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas();
  });

  beforeEach(() => {
    executedSql = [];
    jest
      .spyOn(SelectQueryBuilder.prototype, 'getRawAndEntities')
      .mockImplementation(async function (this: SelectQueryBuilder<ObjectLiteral>) {
        executedSql.push(this.getQuery());
        return { entities: [], raw: [] };
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it('is excluded from the column metadata default selection', () => {
    const column = dataSource
      .getMetadata(User)
      .findColumnWithPropertyName('passwordHash');
    expect(column?.isSelect).toBe(false);
  });

  it('is not selected for message senders in room history', async () => {
    const chatRoomService = {
      assertRoomMember: jest.fn().mockResolvedValue(undefined),
    } as unknown as ChatRoomService;
    const messageService = new MessageService(
      dataSource.getRepository(Message),
      dataSource.getRepository(Reaction),
      chatRoomService,
    );

    await messageService.getMessagesByRoom(1, 10, undefined, 20);

    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).toContain('"sender"."email"');
    expect(executedSql[0]).not.toContain('password_hash');
  });

  it('is not selected for room participants and creator in room detail', async () => {
    const chatRoomService = new ChatRoomService(
      dataSource.getRepository(ChatRoom),
      dataSource.getRepository(User),
      dataSource.getRepository(RoomParticipant),
      dataSource,
    );

    await expect(chatRoomService.getChatRoomById(10, 1)).rejects.toThrow(
      'Chat room not found',
    );

    const sql = executedSql.join('\n');
    expect(sql.match(/LEFT JOIN "users"/g)).toHaveLength(2); // participants.user and createdBy
    expect(sql).toContain('"ChatRoom__ChatRoom_createdBy"."email"');
    expect(sql).not.toContain('password_hash');
  });

  it('is still selectable explicitly for credential checks', () => {
    const sql = dataSource
      .getRepository(User)
      .createQueryBuilder('user')
      .select(['user.id', 'user.passwordHash'])
      .getQuery();
    expect(sql).toContain('password_hash');
  });
});

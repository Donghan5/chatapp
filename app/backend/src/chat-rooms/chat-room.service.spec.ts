import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ChatRoomService } from './chat-room.service';

describe('ChatRoomService membership policy', () => {
  const participantRepository = { exists: jest.fn(), find: jest.fn() };
  const chatRoomRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const messageRepository = { count: jest.fn() };
  const queryRunner = {
    connect: jest.fn(),
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    },
  };
  const dataSource = {
    createQueryRunner: jest.fn().mockReturnValue(queryRunner),
    getRepository: jest.fn().mockReturnValue(messageRepository),
  };
  const service = new ChatRoomService(
    chatRoomRepository as never,
    {} as never,
    participantRepository as never,
    dataSource as never,
  );

  afterEach(() => jest.clearAllMocks());

  it('queries participation by user and room', async () => {
    participantRepository.exists.mockResolvedValue(true);
    await expect(service.isRoomMember(1, 10)).resolves.toBe(true);
    expect(participantRepository.exists).toHaveBeenCalledWith({
      where: { userId: 1, roomId: 10 },
    });
  });

  it('throws Forbidden for non-members, including missing rooms', async () => {
    participantRepository.exists.mockResolvedValue(false);
    await expect(service.assertRoomMember(2, 10)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('refuses to add a third person to a direct message room', async () => {
    participantRepository.exists.mockResolvedValue(true);
    chatRoomRepository.findOne.mockResolvedValue({
      id: 10,
      isGroupChat: false,
    });

    await expect(service.inviteUserToChatRoom(1, 3, 10)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('createChatRoom for direct messages', () => {
    it.each([[[]], [[2, 3]], [[1]]])(
      'rejects invitee list %p that is not exactly one other user',
      async (inviteUserIds) => {
        await expect(
          service.createChatRoom({ isGroup: false, inviteUserIds }, 1),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );

    it('reuses the existing room for the same pair instead of creating another', async () => {
      const existing = { id: 10, isGroupChat: false, participants: [] };
      const queryBuilder = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(existing),
      };
      chatRoomRepository.createQueryBuilder.mockReturnValue(queryBuilder);
      chatRoomRepository.findOne.mockResolvedValue(existing);

      await expect(
        service.createChatRoom({ isGroup: false, inviteUserIds: [2] }, 1),
      ).resolves.toBe(existing);
      expect(queryBuilder.where).toHaveBeenCalledWith(
        'room.isGroupChat = :isGroup',
        { isGroup: false },
      );
    });
  });

  it('never changes the room type through an update', async () => {
    chatRoomRepository.findOne.mockResolvedValue({
      id: 10,
      createdBy: { id: 1 },
    });

    await service.updateChatRoom(10, 1, {
      name: 'renamed',
      isGroupChat: true,
    } as never);
    expect(chatRoomRepository.update).toHaveBeenCalledWith(10, {
      name: 'renamed',
      description: undefined,
    });

    chatRoomRepository.update.mockClear();
    await expect(
      service.updateChatRoom(10, 1, { isGroupChat: true } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(chatRoomRepository.update).not.toHaveBeenCalled();
  });

  it('does not add a participant when the inviter is not a member', async () => {
    participantRepository.exists.mockResolvedValue(false);
    await expect(service.inviteUserToChatRoom(2, 3, 10)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(chatRoomRepository.findOne).not.toHaveBeenCalled();
  });

  describe('getMyChatRooms and display name resolution', () => {
    it('returns empty array when user has no rooms', async () => {
      participantRepository.find.mockResolvedValue([]);
      await expect(service.getMyChatRooms(1)).resolves.toEqual([]);
    });

    it('resolves DM display name from the other participant and attaches unreadCount', async () => {
      participantRepository.find.mockResolvedValue([{ roomId: 10 }, { roomId: 11 }]);
      chatRoomRepository.find.mockResolvedValue([
        {
          id: 10,
          name: '',
          isGroupChat: false,
          participants: [
            { userId: 1, lastReadAt: new Date('2026-01-01'), user: { id: 1, username: 'me' } },
            { userId: 2, user: { id: 2, username: null, email: 'alice@example.com' } },
          ],
        },
        {
          id: 11,
          name: 'Team Room',
          isGroupChat: true,
          participants: [{ userId: 1, user: { id: 1, username: 'me' } }],
        },
      ]);
      messageRepository.count.mockResolvedValueOnce(3).mockResolvedValueOnce(0);

      const rooms = await service.getMyChatRooms(1);
      expect(rooms).toEqual([
        expect.objectContaining({ id: 10, name: 'alice', unreadCount: 3 }),
        expect.objectContaining({ id: 11, name: 'Team Room', unreadCount: 0 }),
      ]);
    });

    it('reuses DM display name resolution in getChatRoomById', async () => {
      chatRoomRepository.findOne.mockResolvedValue({
        id: 10,
        name: '',
        isGroupChat: false,
        participants: [
          { userId: 1, user: { id: 1, username: 'me' } },
          { userId: 2, user: { id: 2, username: 'bob', email: 'bob@example.com' } },
        ],
      });

      const room = await service.getChatRoomById(10, 1);
      expect(room.name).toBe('bob');
    });
  });

  describe('createChatRoom for group rooms', () => {
    it('builds a default room name from creator and invited users', async () => {
      queryRunner.manager.findOne.mockResolvedValue({ id: 1, username: 'alice' });
      queryRunner.manager.find.mockResolvedValue([
        { id: 2, username: null, email: 'bob@example.com' },
      ]);
      queryRunner.manager.create.mockImplementation((_entity, data) => data);
      queryRunner.manager.save.mockImplementation((entity) =>
        Promise.resolve({ id: 99, ...entity }),
      );

      const room = await service.createChatRoom(
        { isGroup: true, name: '', inviteUserIds: [2] },
        1,
      );

      expect(room.name).toBe('alice, bob');
      expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.release).toHaveBeenCalledTimes(1);
    });

    it('rolls back transaction and throws InternalServerErrorException on failure', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      queryRunner.manager.create.mockImplementation((_entity, data) => data);
      queryRunner.manager.save.mockRejectedValue(new Error('db write failed'));

      await expect(
        service.createChatRoom({ isGroup: true, name: 'Ops', inviteUserIds: [] }, 1),
      ).rejects.toBeInstanceOf(InternalServerErrorException);

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.release).toHaveBeenCalledTimes(1);
      errorSpy.mockRestore();
    });
  });
});

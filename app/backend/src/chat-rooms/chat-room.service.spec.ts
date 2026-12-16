import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ChatRoomService } from './chat-room.service';

describe('ChatRoomService membership policy', () => {
  const participantRepository = { exists: jest.fn() };
  const chatRoomRepository = {
    findOne: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const service = new ChatRoomService(
    chatRoomRepository as never,
    {} as never,
    participantRepository as never,
    {} as never,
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
});

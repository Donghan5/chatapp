import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { FriendsService } from './friends.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Friend, FriendStatus } from './entities/friend.entity';
import { FRIEND_REQUEST_RESPONSE_STATUSES } from './dto/update-friend.dto';
import { UsersService } from '../users/users.service';


describe('FriendsService', () => {
  let service: FriendsService;

  // Mock repository
  const mockFriendRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };

  // Mock UsersService
  const mockUsersService = {
    findUserById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FriendsService,
        {
          provide: getRepositoryToken(Friend),
          useValue: mockFriendRepository,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    }).compile();

    service = module.get<FriendsService>(FriendsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Test for sendFriendRequest
  describe('sendFriendRequest', () => {
    it('should throw error when sending request to self', async () => {
      await expect(
        service.sendFriendRequest(1, { recipientId: 1 }),
      ).rejects.toThrow('You cannot send a friend request to yourself');
    });

    it('should throw NotFoundException when recipient not found', async () => {
      mockUsersService.findUserById.mockResolvedValue(null);
      
      await expect(
        service.sendFriendRequest(1, { recipientId: 2 }),
      ).rejects.toThrow('Recipient not found');
    });

    it('should create friend request successfully', async () => {
      mockUsersService.findUserById.mockResolvedValue({ id: 2 });
      mockFriendRepository.findOne.mockResolvedValue(null);
      mockFriendRepository.create.mockReturnValue({ id: 1 });
      mockFriendRepository.save.mockResolvedValue({ id: 1 });

      const result = await service.sendFriendRequest(1, { recipientId: 2 });
      
      expect(result).toEqual({ id: 1 });
      expect(mockFriendRepository.remove).not.toHaveBeenCalled();
      expect(mockFriendRepository.create).toHaveBeenCalled();
      expect(mockFriendRepository.save).toHaveBeenCalled();
    });

    it('should throw ConflictException without removing when already accepted', async () => {
      mockUsersService.findUserById.mockResolvedValue({ id: 2 });
      mockFriendRepository.findOne.mockResolvedValue({ id: 10, status: FriendStatus.ACCEPTED });

      await expect(
        service.sendFriendRequest(1, { recipientId: 2 }),
      ).rejects.toThrow('You are already friends with this user');
      expect(mockFriendRepository.remove).not.toHaveBeenCalled();
    });

    it('should throw ConflictException without removing when request is already pending', async () => {
      mockUsersService.findUserById.mockResolvedValue({ id: 2 });
      mockFriendRepository.findOne.mockResolvedValue({ id: 10, status: FriendStatus.PENDING });

      await expect(
        service.sendFriendRequest(1, { recipientId: 2 }),
      ).rejects.toThrow('You have already sent a friend request to this user');
      expect(mockFriendRepository.remove).not.toHaveBeenCalled();
    });

    it('should remove a previously rejected request before creating a new one', async () => {
      const rejected = { id: 10, status: FriendStatus.REJECTED };
      mockUsersService.findUserById.mockResolvedValue({ id: 2 });
      mockFriendRepository.findOne.mockResolvedValue(rejected);
      mockFriendRepository.create.mockReturnValue({ id: 11, status: FriendStatus.PENDING });
      mockFriendRepository.save.mockResolvedValue({ id: 11, status: FriendStatus.PENDING });

      const result = await service.sendFriendRequest(1, { recipientId: 2 });

      expect(mockFriendRepository.remove).toHaveBeenCalledWith(rejected);
      expect(mockFriendRepository.save).toHaveBeenCalled();
      expect(result).toEqual({ id: 11, status: FriendStatus.PENDING });
    });
  });
  
  // Test for receiving friend requests
  describe('getReceivedFriendRequests', () => {
    it('should return pending friend requests received by user', async () => {
      const mockRequestes = [
        { id: 1, status: 'PENDING', requester: { id: 2, username: 'user2'} },
        { id: 2, status: 'PENDING', requester: { id: 3, username: 'user3'} },
      ];
      
      mockFriendRepository.find.mockResolvedValue(mockRequestes);
      const result = await service.getReceivedFriendRequests(1);
      
      expect(mockFriendRepository.find).toHaveBeenCalledWith({
        where: { recipient: { id: 1 }, status: 'PENDING'},
        relations: ['requester']
      });
      expect(result).toEqual(mockRequestes);
    });

    it('should return empty array when no pending requests', async() => {
      mockFriendRepository.find.mockResolvedValue([]);
      const result = await service.getReceivedFriendRequests(1);
      expect(result).toEqual([]);
    });
  }); 

  describe('getSentRequests', () => {
    it('should return pending friend requests sent by user', async () => {
      const mockRequests = [
        { id: 1, status: 'PENDING', recipient: { id: 2, username: 'user2'}},
      ];

      mockFriendRepository.find.mockResolvedValue(mockRequests);

      const result = await service.getSentRequests(1);
      
      expect(mockFriendRepository.find).toHaveBeenCalledWith({
        where: { requester: { id: 1 }, status: 'PENDING'},
        relations: ['recipient']
      });
      expect(result).toEqual(mockRequests);
    });
  });

  describe('getMyFriends', () => {
    it('should return accepted friends (user is requester)', async () => {
      const mockFriends = [
        { id: 1, status: 'ACCEPTED', requester: { id: 1 }, recipient: { id: 2, username: 'friend1'}},
      ];

      mockFriendRepository.find.mockResolvedValue(mockFriends);

      const result = await service.getMyFriends(1);

      expect(result).toEqual([{ id: 2, username: 'friend1'}]);
    });

    it('should return accepted friends (user is recipient', async () => {
      const mockFriends = [
        { id: 1, status: 'ACCEPTED', requester: { id: 2, username: 'friend1'}, recipient: { id: 1 }}
      ];

      mockFriendRepository.find.mockResolvedValue(mockFriends);

      const result = await service.getMyFriends(1);

      expect(result).toEqual([{ id: 2, username: 'friend1'}]);
    });

    it('should return empty array when no friends', async() => {
      mockFriendRepository.find.mockResolvedValue([]);
      const result = await service.getMyFriends(1);
      expect(result).toEqual([]);
    });
  });


  describe('updateStatus', () => {
    it('accepts a pending request as the recipient and sets matchedAt', async () => {
      const mockRequest = {
        id: 1,
        status: FriendStatus.PENDING,
        recipient: { id: 2 },
        matchedAt: null,
      };
      mockFriendRepository.findOne.mockResolvedValue(mockRequest);
      mockFriendRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateStatus(1, 2, { status: FriendStatus.ACCEPTED });

      expect(mockFriendRepository.update).toHaveBeenCalledWith(
        { id: 1, recipient: { id: 2 }, status: FriendStatus.PENDING },
        { status: FriendStatus.ACCEPTED, matchedAt: expect.any(Date) },
      );
      expect(result.status).toBe(FriendStatus.ACCEPTED);
      expect(result.matchedAt).toBeInstanceOf(Date);
    });

    it('rejects a pending request as the recipient without setting matchedAt', async () => {
      const mockRequest = {
        id: 1,
        status: FriendStatus.PENDING,
        recipient: { id: 2 },
        matchedAt: null,
      };
      mockFriendRepository.findOne.mockResolvedValue(mockRequest);
      mockFriendRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateStatus(1, 2, { status: FriendStatus.REJECTED });

      expect(mockFriendRepository.update).toHaveBeenCalledWith(
        { id: 1, recipient: { id: 2 }, status: FriendStatus.PENDING },
        { status: FriendStatus.REJECTED, matchedAt: null },
      );
      expect(result.status).toBe(FriendStatus.REJECTED);
      expect(result.matchedAt).toBeNull();
    });

    it('clears stale matchedAt when rejecting a pending request', async () => {
      const mockRequest = {
        id: 1,
        status: FriendStatus.PENDING,
        recipient: { id: 2 },
        matchedAt: new Date(),
      };
      mockFriendRepository.findOne.mockResolvedValue(mockRequest);
      mockFriendRepository.update.mockResolvedValue({ affected: 1 });

      const result = await service.updateStatus(1, 2, { status: FriendStatus.REJECTED });

      expect(mockFriendRepository.update).toHaveBeenCalledWith(
        { id: 1, recipient: { id: 2 }, status: FriendStatus.PENDING },
        { status: FriendStatus.REJECTED, matchedAt: null },
      );
      expect(result.matchedAt).toBeNull();
    });

    it('throws NotFoundException when the request does not exist', async () => {
      mockFriendRepository.findOne.mockResolvedValue(null);

      await expect(
        service.updateStatus(999, 2, { status: FriendStatus.ACCEPTED }),
      ).rejects.toThrow(NotFoundException);
      expect(mockFriendRepository.update).not.toHaveBeenCalled();
    });

    it.each(FRIEND_REQUEST_RESPONSE_STATUSES)(
      'throws ForbiddenException when requester or stranger submits %s',
      async (status) => {
        mockFriendRepository.findOne.mockResolvedValue({
          id: 1,
          status: FriendStatus.PENDING,
          recipient: { id: 2 },
        });

        await expect(service.updateStatus(1, 1, { status })).rejects.toThrow(
          ForbiddenException,
        );
        await expect(service.updateStatus(1, 3, { status })).rejects.toThrow(
          ForbiddenException,
        );
        expect(mockFriendRepository.update).not.toHaveBeenCalled();
      },
    );

    it('throws ForbiddenException for an unrelated user even on an already resolved request', async () => {
      mockFriendRepository.findOne.mockResolvedValue({
        id: 1,
        status: FriendStatus.ACCEPTED,
        recipient: { id: 2 },
      });

      await expect(
        service.updateStatus(1, 3, { status: FriendStatus.REJECTED }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockFriendRepository.update).not.toHaveBeenCalled();
    });

    it.each([FriendStatus.PENDING, FriendStatus.BLOCKED, 'INVALID'])(
      'throws BadRequestException for disallowed status %s',
      async (status) => {
        await expect(
          service.updateStatus(1, 2, { status: status as any }),
        ).rejects.toThrow(BadRequestException);
        expect(mockFriendRepository.findOne).not.toHaveBeenCalled();
        expect(mockFriendRepository.update).not.toHaveBeenCalled();
      },
    );

    it.each([FriendStatus.ACCEPTED, FriendStatus.REJECTED, FriendStatus.BLOCKED])(
      'throws ConflictException when recipient responds to an already %s request',
      async (existingStatus) => {
        mockFriendRepository.findOne.mockResolvedValue({
          id: 1,
          status: existingStatus,
          recipient: { id: 2 },
        });

        await expect(
          service.updateStatus(1, 2, { status: FriendStatus.ACCEPTED }),
        ).rejects.toThrow(ConflictException);
        expect(mockFriendRepository.update).not.toHaveBeenCalled();
      },
    );

    it('throws ConflictException when a concurrent response wins the conditional update', async () => {
      const mockRequest = {
        id: 1,
        status: FriendStatus.PENDING,
        recipient: { id: 2 },
        matchedAt: null,
      };
      mockFriendRepository.findOne.mockResolvedValue(mockRequest);
      mockFriendRepository.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.updateStatus(1, 2, { status: FriendStatus.ACCEPTED }),
      ).rejects.toThrow(ConflictException);
      expect(mockRequest.status).toBe(FriendStatus.PENDING);
      expect(mockRequest.matchedAt).toBeNull();
    });
  });


  describe('remove', () => {
    it('should remove friend succesfully (as requester)', async () => {
      const mockFriend = {
        id: 1,
        requester: { id: 1 },
        recipient: { id: 2 },
      };
      mockFriendRepository.findOne.mockResolvedValue(mockFriend);
      mockFriendRepository.remove.mockResolvedValue(mockFriend);

      const result = await service.remove(1, 1);
      expect(mockFriendRepository.remove).toHaveBeenCalledWith(mockFriend);
    });

    it('should throw NotFoundException when friend not found', async () => {
      mockFriendRepository.findOne.mockResolvedValue(null);
      await expect(service.remove(999, 1)).rejects.toThrow('Friend not found');
    });
    it('should throw error when user has no permission to delete', async () => {
      const mockFriend = { 
        id: 1, 
        requester: { id: 2 }, 
        recipient: { id: 3 },  // userId 1 is neither requester nor recipient
      };
      mockFriendRepository.findOne.mockResolvedValue(mockFriend);
      await expect(service.remove(1, 1)).rejects.toThrow(
        'You do not have permission to delete this friend',
      );
    });
  })
});

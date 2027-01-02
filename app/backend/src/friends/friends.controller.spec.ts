import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FriendsController } from './friends.controller';
import { FriendsService } from './friends.service';
import { Friend, FriendStatus } from './entities/friend.entity';
import { UsersService } from '../users/users.service';
import { createValidationPipe } from '../common/validation';
import {
  jwtTestImports,
  jwtTestProviders,
  signTestToken,
} from '../auth/testing/jwt-test-auth';

const REQUESTER_ID = 1;
const RECIPIENT_ID = 2;
const STRANGER_ID = 3;
const REQUEST_ID = 10;

describe('FriendsController', () => {
  let app: INestApplication;
  let server: Server;

  const friendRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const usersService = { findUserById: jest.fn() };

  const auth = (userId: number) => ({
    Authorization: `Bearer ${signTestToken(userId)}`,
  });

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: jwtTestImports,
      controllers: [FriendsController],
      providers: [
        ...jwtTestProviders,
        FriendsService,
        { provide: getRepositoryToken(Friend), useValue: friendRepository },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  describe('PATCH /api/friends/request/:id', () => {
    it('returns 401 when unauthenticated', async () => {
      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .send({ status: FriendStatus.ACCEPTED })
        .expect(401);

      expect(friendRepository.findOne).not.toHaveBeenCalled();
    });

    it.each([
      { status: FriendStatus.PENDING },
      { status: FriendStatus.BLOCKED },
      { status: 'UNKNOWN' },
      {},
    ])('returns 400 for invalid body %p', async (body) => {
      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(RECIPIENT_ID))
        .send(body)
        .expect(400);

      expect(friendRepository.findOne).not.toHaveBeenCalled();
      expect(friendRepository.update).not.toHaveBeenCalled();
    });

    it('returns 403 when the requester or a third user attempts to respond', async () => {
      friendRepository.findOne.mockResolvedValue({
        id: REQUEST_ID,
        status: FriendStatus.PENDING,
        recipient: { id: RECIPIENT_ID },
      });

      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(REQUESTER_ID))
        .send({ status: FriendStatus.ACCEPTED })
        .expect(403);

      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(STRANGER_ID))
        .send({ status: FriendStatus.REJECTED })
        .expect(403);

      expect(friendRepository.update).not.toHaveBeenCalled();
    });

    it('returns 404 when the request does not exist', async () => {
      friendRepository.findOne.mockResolvedValue(null);

      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(RECIPIENT_ID))
        .send({ status: FriendStatus.ACCEPTED })
        .expect(404);
    });

    it('returns 409 when the request was already resolved', async () => {
      friendRepository.findOne.mockResolvedValue({
        id: REQUEST_ID,
        status: FriendStatus.ACCEPTED,
        recipient: { id: RECIPIENT_ID },
      });

      await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(RECIPIENT_ID))
        .send({ status: FriendStatus.REJECTED })
        .expect(409);

      expect(friendRepository.update).not.toHaveBeenCalled();
    });

    it('allows the recipient to accept a pending request and ignores extra properties', async () => {
      friendRepository.findOne.mockResolvedValue({
        id: REQUEST_ID,
        status: FriendStatus.PENDING,
        recipient: { id: RECIPIENT_ID },
        matchedAt: null,
      });
      friendRepository.update.mockResolvedValue({ affected: 1 });

      const response = await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(RECIPIENT_ID))
        .send({ status: FriendStatus.ACCEPTED, recipientId: STRANGER_ID })
        .expect(200);

      expect(response.body.status).toBe(FriendStatus.ACCEPTED);
      expect(response.body.matchedAt).toBeTruthy();
      expect(friendRepository.update).toHaveBeenCalledWith(
        { id: REQUEST_ID, recipient: { id: RECIPIENT_ID }, status: FriendStatus.PENDING },
        { status: FriendStatus.ACCEPTED, matchedAt: expect.any(Date) },
      );
    });

    it('allows the recipient to reject a pending request', async () => {
      friendRepository.findOne.mockResolvedValue({
        id: REQUEST_ID,
        status: FriendStatus.PENDING,
        recipient: { id: RECIPIENT_ID },
        matchedAt: null,
      });
      friendRepository.update.mockResolvedValue({ affected: 1 });

      const response = await request(server)
        .patch(`/api/friends/request/${REQUEST_ID}`)
        .set(auth(RECIPIENT_ID))
        .send({ status: FriendStatus.REJECTED })
        .expect(200);

      expect(response.body.status).toBe(FriendStatus.REJECTED);
      expect(response.body.matchedAt).toBeNull();
    });
  });
});

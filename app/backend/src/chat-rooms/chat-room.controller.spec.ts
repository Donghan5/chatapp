import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ChatRoomsController } from './chat-room.controller';
import { ChatRoomService } from './chat-room.service';
import { ChatRoom } from './entities/chat-room.entity';
import { RoomParticipant } from './entities/room-participant.entity';
import { User } from '../users/entities/user.entity';
import {
  jwtTestImports,
  jwtTestProviders,
  signTestToken,
} from '../auth/testing/jwt-test-auth';

const MEMBER_ID = 1;
const OUTSIDER_ID = 2;
const ROOM_ID = 10;

describe('ChatRoomsController access control', () => {
  let app: INestApplication;
  let server: Server;

  const participantRepository = {
    exists: jest.fn(({ where }) =>
      Promise.resolve(where.userId === MEMBER_ID && where.roomId === ROOM_ID),
    ),
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((participant) => participant),
    save: jest.fn((participant) => Promise.resolve(participant)),
  };
  const room = {
    id: ROOM_ID,
    name: 'group',
    isGroupChat: true,
    participants: [
      {
        userId: MEMBER_ID,
        user: { id: MEMBER_ID, email: 'user1@example.com' },
      },
    ],
  };
  const DM_ROOM_ID = 20;
  const dmRoom = {
    id: DM_ROOM_ID,
    name: '',
    isGroupChat: false,
    participants: [
      { userId: MEMBER_ID, user: { id: MEMBER_ID, username: 'one' } },
      { userId: OUTSIDER_ID, user: { id: OUTSIDER_ID, username: 'two' } },
    ],
  };
  const chatRoomRepository = {
    findOne: jest.fn(({ where }) =>
      Promise.resolve(where.id === DM_ROOM_ID ? dmRoom : room),
    ),
  };

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: jwtTestImports,
      controllers: [ChatRoomsController],
      providers: [
        ...jwtTestProviders,
        ChatRoomService,
        { provide: getRepositoryToken(ChatRoom), useValue: chatRoomRepository },
        {
          provide: getRepositoryToken(RoomParticipant),
          useValue: participantRepository,
        },
        { provide: getRepositoryToken(User), useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  describe('GET /api/chat-rooms/:id', () => {
    it('rejects unauthenticated requests', async () => {
      await request(server).get(`/api/chat-rooms/${ROOM_ID}`).expect(401);
      expect(chatRoomRepository.findOne).not.toHaveBeenCalled();
    });

    it('rejects non-members without loading the room', async () => {
      await request(server)
        .get(`/api/chat-rooms/${ROOM_ID}`)
        .set('Authorization', `Bearer ${signTestToken(OUTSIDER_ID)}`)
        .expect(403);
      expect(chatRoomRepository.findOne).not.toHaveBeenCalled();
    });

    it('returns the room to members', async () => {
      const response = await request(server)
        .get(`/api/chat-rooms/${ROOM_ID}`)
        .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
        .expect(200);
      expect(response.body.id).toBe(ROOM_ID);
      expect(participantRepository.exists).toHaveBeenCalledWith({
        where: { userId: MEMBER_ID, roomId: ROOM_ID },
      });
    });
  });

  it('has no self-join route; groups are joined only by invitation', async () => {
    await request(server)
      .post(`/api/chat-rooms/${ROOM_ID}/join`)
      .set('Authorization', `Bearer ${signTestToken(OUTSIDER_ID)}`)
      .expect(404);
    expect(participantRepository.save).not.toHaveBeenCalled();
  });

  describe('POST /api/chat-rooms/dm', () => {
    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(),
    };

    beforeEach(() => {
      Object.assign(chatRoomRepository, {
        createQueryBuilder: jest.fn(() => queryBuilder),
      });
      queryBuilder.getOne.mockResolvedValue({ id: DM_ROOM_ID });
    });

    it('rejects unauthenticated requests', async () => {
      await request(server)
        .post('/api/chat-rooms/dm')
        .send({ targetUserId: OUTSIDER_ID })
        .expect(401);
      expect(queryBuilder.getOne).not.toHaveBeenCalled();
    });

    it('rejects a missing or non-numeric targetUserId', async () => {
      for (const body of [{}, { targetUserId: 'abc' }]) {
        await request(server)
          .post('/api/chat-rooms/dm')
          .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
          .send(body)
          .expect(400);
      }
      expect(queryBuilder.getOne).not.toHaveBeenCalled();
    });

    it('rejects a DM with yourself', async () => {
      await request(server)
        .post('/api/chat-rooms/dm')
        .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
        .send({ targetUserId: MEMBER_ID })
        .expect(400);
      expect(queryBuilder.getOne).not.toHaveBeenCalled();
    });

    it('returns the existing DM room for the pair, named after the other user', async () => {
      const response = await request(server)
        .post('/api/chat-rooms/dm')
        .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
        .send({ targetUserId: OUTSIDER_ID })
        .expect(201);
      expect(response.body).toMatchObject({ id: DM_ROOM_ID, name: 'two' });
      expect(queryBuilder.innerJoin).toHaveBeenCalledWith(
        'room.participants',
        'p2',
        'p2.userId = :userId2',
        { userId2: OUTSIDER_ID },
      );
    });
  });

  describe('POST /api/chat-rooms/:id/invite', () => {
    it('rejects unauthenticated requests', async () => {
      await request(server)
        .post(`/api/chat-rooms/${ROOM_ID}/invite`)
        .send({ targetUserId: 3 })
        .expect(401);
      expect(participantRepository.save).not.toHaveBeenCalled();
    });

    it('rejects invites from non-members', async () => {
      await request(server)
        .post(`/api/chat-rooms/${ROOM_ID}/invite`)
        .set('Authorization', `Bearer ${signTestToken(OUTSIDER_ID)}`)
        .send({ targetUserId: OUTSIDER_ID })
        .expect(403);
      expect(participantRepository.save).not.toHaveBeenCalled();
    });

    it.each([[{}], [{ targetUserId: '3' }], [{ targetUserId: 1.5 }], [{ targetUserId: 0 }]])(
      'rejects malformed body %p with 400 before any membership check',
      async (body) => {
        await request(server)
          .post(`/api/chat-rooms/${ROOM_ID}/invite`)
          .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
          .send(body)
          .expect(400);
        expect(participantRepository.exists).not.toHaveBeenCalled();
        expect(participantRepository.save).not.toHaveBeenCalled();
      },
    );

    it('lets members invite another user', async () => {
      await request(server)
        .post(`/api/chat-rooms/${ROOM_ID}/invite`)
        .set('Authorization', `Bearer ${signTestToken(MEMBER_ID)}`)
        .send({ targetUserId: 3 })
        .expect(201);
      expect(participantRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 3, roomId: ROOM_ID }),
      );
    });
  });
});

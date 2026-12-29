import { ForbiddenException, type INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MessageController } from './messages.controller';
import { MessageService } from './messages.service';
import { MessageEventPublisher } from './message-event.publisher';
import { Message } from './entities/message.entity';
import { Reaction } from './entities/reaction.entity';
import { ChatRoomService } from '../chat-rooms/chat-room.service';
import {
  jwtTestImports,
  jwtTestProviders,
  signTestToken,
} from '../auth/testing/jwt-test-auth';

const MEMBER_ID = 1;
const OUTSIDER_ID = 2;
const ROOM_ID = 10;
const MESSAGE_ID = 100;

describe('MessageController access control', () => {
  let app: INestApplication;
  let server: Server;

  const queryBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };
  const messageRepository = {
    createQueryBuilder: jest.fn(() => queryBuilder),
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn((message) => message),
    save: jest.fn((message) => Promise.resolve({ id: MESSAGE_ID, ...message })),
  };
  const reactionRepository = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((reaction) => reaction),
    save: jest.fn((reaction) => Promise.resolve(reaction)),
  };
  const publisher = { publishChange: jest.fn().mockResolvedValue(undefined) };
  // Stands in for the shared policy; its own behavior is covered by the chat-room specs.
  const chatRoomService = {
    assertRoomMember: jest.fn(async (userId: number, roomId: number) => {
      if (userId !== MEMBER_ID || roomId !== ROOM_ID) {
        throw new ForbiddenException('You are not a member of this room');
      }
    }),
  };

  const auth = (userId: number) => ({
    Authorization: `Bearer ${signTestToken(userId)}`,
  });

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: jwtTestImports,
      controllers: [MessageController],
      providers: [
        ...jwtTestProviders,
        MessageService,
        { provide: MessageEventPublisher, useValue: publisher },
        { provide: getRepositoryToken(Message), useValue: messageRepository },
        { provide: getRepositoryToken(Reaction), useValue: reactionRepository },
        { provide: ChatRoomService, useValue: chatRoomService },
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

  describe('GET /api/messages', () => {
    it('rejects unauthenticated requests', async () => {
      await request(server).get(`/api/messages?roomId=${ROOM_ID}`).expect(401);
      expect(queryBuilder.getMany).not.toHaveBeenCalled();
    });

    it('rejects non-members without querying history', async () => {
      await request(server)
        .get(`/api/messages?roomId=${ROOM_ID}`)
        .set(auth(OUTSIDER_ID))
        .expect(403);
      expect(queryBuilder.getMany).not.toHaveBeenCalled();
    });

    it('returns history to members', async () => {
      const message = {
        id: MESSAGE_ID,
        content: 'hi',
        sender: { id: MEMBER_ID, email: 'user1@example.com' },
      };
      queryBuilder.getMany.mockResolvedValue([message]);

      await request(server)
        .get(`/api/messages?roomId=${ROOM_ID}`)
        .set(auth(MEMBER_ID))
        .expect(200, { data: [message], nextCursor: MESSAGE_ID });
      expect(chatRoomService.assertRoomMember).toHaveBeenCalledWith(
        MEMBER_ID,
        ROOM_ID,
      );
    });
  });

  describe('GET /api/messages?after= (reconnect catch-up)', () => {
    it('rejects non-members', async () => {
      await request(server)
        .get(`/api/messages?roomId=${ROOM_ID}&after=5`)
        .set(auth(OUTSIDER_ID))
        .expect(403);
      expect(messageRepository.find).not.toHaveBeenCalled();
    });

    it('returns messages newer than the given id to members', async () => {
      messageRepository.find.mockResolvedValue([{ id: 6 }]);

      await request(server)
        .get(`/api/messages?roomId=${ROOM_ID}&after=5`)
        .set(auth(MEMBER_ID))
        .expect(200, { data: [{ id: 6 }], hasMore: false });
    });

    it('rejects a non-numeric after id', async () => {
      await request(server)
        .get(`/api/messages?roomId=${ROOM_ID}&after=abc`)
        .set(auth(MEMBER_ID))
        .expect(400);
    });
  });

  describe('POST /api/messages', () => {
    it('rejects unauthenticated requests', async () => {
      await request(server)
        .post('/api/messages')
        .send({ roomId: ROOM_ID, content: 'hi' })
        .expect(401);
      expect(messageRepository.save).not.toHaveBeenCalled();
    });

    it('rejects non-members', async () => {
      await request(server)
        .post('/api/messages')
        .set(auth(OUTSIDER_ID))
        .send({ roomId: ROOM_ID, content: 'hi' })
        .expect(403);
      expect(messageRepository.save).not.toHaveBeenCalled();
    });

    it.each([
      [{ roomId: ROOM_ID, content: '   ' }],
      [{ roomId: ROOM_ID, content: 42 }],
      [{ roomId: ROOM_ID }],
      [{ roomId: 'abc', content: 'hi' }],
      // The contract is a JSON number (frontend SendMessageRequest.roomId: number).
      [{ roomId: String(ROOM_ID), content: 'hi' }],
      [{ roomId: true, content: 'hi' }],
      [{ roomId: -1, content: 'hi' }],
      [{ content: 'hi' }],
    ])('rejects malformed body %p with 400 before any membership check', async (body) => {
      await request(server)
        .post('/api/messages')
        .set(auth(MEMBER_ID))
        .send(body)
        .expect(400);
      expect(chatRoomService.assertRoomMember).not.toHaveBeenCalled();
      expect(messageRepository.save).not.toHaveBeenCalled();
    });

    it('saves member messages with the authenticated sender, ignoring a body senderId', async () => {
      await request(server)
        .post('/api/messages')
        .set(auth(MEMBER_ID))
        .send({ roomId: ROOM_ID, content: 'hi', senderId: OUTSIDER_ID })
        .expect(201);
      expect(messageRepository.save).toHaveBeenCalledWith({
        roomId: ROOM_ID,
        content: 'hi',
        senderId: MEMBER_ID,
      });
    });
  });

  describe('POST /api/messages/:id/reactions', () => {
    beforeEach(() =>
      messageRepository.findOne.mockResolvedValue({
        id: MESSAGE_ID,
        roomId: ROOM_ID,
      }),
    );

    it('rejects unauthenticated requests', async () => {
      await request(server)
        .post(`/api/messages/${MESSAGE_ID}/reactions`)
        .send({ emoji: '👍' })
        .expect(401);
    });

    it('rejects reactions from non-members', async () => {
      await request(server)
        .post(`/api/messages/${MESSAGE_ID}/reactions`)
        .set(auth(OUTSIDER_ID))
        .send({ emoji: '👍' })
        .expect(403);
      expect(reactionRepository.save).not.toHaveBeenCalled();
      expect(publisher.publishChange).not.toHaveBeenCalled();
    });

    it.each([[undefined], [' '], [1], ['x'.repeat(33)]])(
      'rejects emoji %p with 400',
      async (emoji) => {
        await request(server)
          .post(`/api/messages/${MESSAGE_ID}/reactions`)
          .set(auth(MEMBER_ID))
          .send({ emoji })
          .expect(400);
        expect(reactionRepository.save).not.toHaveBeenCalled();
      },
    );

    it('saves reactions from members', async () => {
      await request(server)
        .post(`/api/messages/${MESSAGE_ID}/reactions`)
        .set(auth(MEMBER_ID))
        .send({ emoji: '👍' })
        .expect(201);
      expect(reactionRepository.save).toHaveBeenCalledWith({
        userId: MEMBER_ID,
        messageId: MESSAGE_ID,
        emoji: '👍',
      });
      expect(publisher.publishChange).toHaveBeenCalledWith(MESSAGE_ID, ROOM_ID);
    });
  });

  describe('editing and deleting', () => {
    const own = () => ({
      id: MESSAGE_ID,
      roomId: ROOM_ID,
      content: 'before',
      sender: { id: MEMBER_ID },
    });

    it('announces an edit after saving it', async () => {
      messageRepository.findOne.mockResolvedValue(own());
      await request(server)
        .patch(`/api/messages/${MESSAGE_ID}`)
        .set(auth(MEMBER_ID))
        .send({ content: ' after ' })
        .expect(200);
      expect(messageRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ content: 'after' }),
      );
      expect(publisher.publishChange).toHaveBeenCalledWith(MESSAGE_ID, ROOM_ID);
    });

    it('announces a deletion without returning the message', async () => {
      messageRepository.findOne.mockResolvedValue(own());
      const response = await request(server)
        .delete(`/api/messages/${MESSAGE_ID}`)
        .set(auth(MEMBER_ID))
        .expect(200);
      expect(response.text).toBe('');
      expect(publisher.publishChange).toHaveBeenCalledWith(MESSAGE_ID, ROOM_ID);
    });

    it.each(['patch', 'delete'] as const)(
      'rejects %s by the sender after they left the room',
      async (method) => {
        messageRepository.findOne.mockResolvedValue({
          ...own(),
          sender: { id: OUTSIDER_ID },
        });
        await request(server)
          [method](`/api/messages/${MESSAGE_ID}`)
          .set(auth(OUTSIDER_ID))
          .send({ content: 'after' })
          .expect(403);
        expect(messageRepository.save).not.toHaveBeenCalled();
        expect(publisher.publishChange).not.toHaveBeenCalled();
      },
    );

    it.each([[123], [' '], [undefined]])(
      'rejects content %p with 400',
      async (content) => {
        await request(server)
          .patch(`/api/messages/${MESSAGE_ID}`)
          .set(auth(MEMBER_ID))
          .send({ content })
          .expect(400);
      },
    );

    it('announces nothing when the change is rejected', async () => {
      messageRepository.findOne.mockResolvedValue(null);
      await request(server)
        .patch(`/api/messages/${MESSAGE_ID}`)
        .set(auth(MEMBER_ID))
        .send({ content: 'after' })
        .expect(404);
      messageRepository.findOne.mockResolvedValue(own());
      await request(server)
        .delete(`/api/messages/${MESSAGE_ID}`)
        .set(auth(OUTSIDER_ID))
        .expect(401);
      expect(publisher.publishChange).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['get', '/api/messages/search?q=hello'],
    ['patch', `/api/messages/${MESSAGE_ID}`],
    ['delete', `/api/messages/${MESSAGE_ID}`],
    ['post', '/api/messages/upload'],
  ] as const)('rejects unauthenticated %s %s', async (method, path) => {
    await request(server)[method](path).expect(401);
  });
});

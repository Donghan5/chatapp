import { JwtService } from '@nestjs/jwt';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Message } from '../../src/messages/entities/message.entity';
import { ChatRoom } from '../../src/chat-rooms/entities/chat-room.entity';
import { RoomParticipant } from '../../src/chat-rooms/entities/room-participant.entity';
import { User } from '../../src/users/entities/user.entity';
import { MessageEventPublisher } from '../../src/messages/message-event.publisher';
import {
  ChatTestInstance,
  startChatInstance,
  TEST_JWT_SECRET,
} from './chat-app';
import { createTestDatabase, seedUsersAndRoom, waitFor } from './support';

// End to end across two backend instances sharing Postgres, Kafka and Redis: the
// multi-replica deployment, with Socket.IO clients talking to each instance.
describe('Chat flow across two instances (Postgres + Kafka + Redis)', () => {
  let dataSource: DataSource;
  let drop: () => Promise<void>;
  let instanceA: ChatTestInstance;
  let instanceB: ChatTestInstance;
  let users: User[];
  let room: ChatRoom;
  const sockets: Socket[] = [];
  const jwt = new JwtService({ secret: TEST_JWT_SECRET });
  const tokenFor = (user: User) =>
    jwt.sign({ sub: user.id, email: user.email });
  let keySeq = 0;
  const nextKey = () =>
    `0f8fad5b-d9cb-469f-a165-${String(++keySeq).padStart(12, '0')}`;

  const connect = async (
    instance: ChatTestInstance,
    user: User,
  ): Promise<Socket> => {
    const socket = io(`${instance.url}/chat`, {
      transports: ['websocket'],
      auth: { token: tokenFor(user) },
      reconnection: false,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };
  const received = (socket: Socket) => {
    const messages: Record<string, any>[] = [];
    socket.on('newMessage', (message) => messages.push(message));
    return messages;
  };

  beforeAll(async () => {
    const database = await createTestDatabase();
    drop = database.drop;
    dataSource = await new DataSource({
      ...database.options,
      synchronize: true,
    }).initialize();
    ({ users, room } = await seedUsersAndRoom(dataSource));
    instanceA = await startChatInstance(database.options);
    instanceB = await startChatInstance(database.options);
  });

  afterAll(async () => {
    sockets.forEach((socket) => socket.disconnect());
    await instanceA?.close();
    await instanceB?.close();
    await dataSource?.destroy();
    await drop?.();
  });

  it('acks joinRoom only for members', async () => {
    const member = await connect(instanceA, users[0]);
    const outsider = await connect(instanceA, users[2]);

    await expect(
      member.timeout(5000).emitWithAck('joinRoom', room.id),
    ).resolves.toEqual({ ok: true, roomId: room.id });
    await expect(
      outsider.timeout(5000).emitWithAck('joinRoom', room.id),
    ).resolves.toEqual({
      ok: false,
      error: 'You are not a member of this room',
    });
  });

  it('saves, acks with the persisted id, and delivers to a member on the other instance via Kafka', async () => {
    const sender = await connect(instanceA, users[0]);
    const recipient = await connect(instanceB, users[1]);
    await sender.timeout(5000).emitWithAck('joinRoom', room.id);
    await recipient.timeout(5000).emitWithAck('joinRoom', room.id);
    const inbox = received(recipient);

    const ack = await sender
      .timeout(5000)
      .emitWithAck('sendMessage', {
        roomId: room.id,
        content: 'across instances',
        clientMessageId: nextKey(),
      });

    expect(ack).toMatchObject({
      ok: true,
      message: { roomId: room.id, content: 'across instances' },
    });
    const stored = await dataSource
      .getRepository(Message)
      .findOneByOrFail({ id: ack.message.id });
    expect(stored.content).toBe('across instances');

    const delivered = await waitFor(
      () => inbox.find((m) => m.id === ack.message.id),
      {
        label: 'cross-instance delivery',
      },
    );
    expect(delivered.sender).toMatchObject({ id: users[0].id });
    expect(delivered.sender).not.toHaveProperty('passwordHash');
    await waitFor(
      async () =>
        (
          await dataSource
            .getRepository(Message)
            .findOneByOrFail({ id: ack.message.id })
        ).publishedAt,
      { label: 'published_at to be set' },
    );
  });

  it('stores a retried send once and does not deliver it twice', async () => {
    const sender = await connect(instanceA, users[0]);
    const recipient = await connect(instanceB, users[1]);
    await sender.timeout(5000).emitWithAck('joinRoom', room.id);
    await recipient.timeout(5000).emitWithAck('joinRoom', room.id);
    const inbox = received(recipient);
    const payload = {
      roomId: room.id,
      content: 'retried',
      clientMessageId: nextKey(),
    };

    const first = await sender
      .timeout(5000)
      .emitWithAck('sendMessage', payload);
    const retry = await sender
      .timeout(5000)
      .emitWithAck('sendMessage', payload);

    expect(retry).toEqual(expect.objectContaining({ ok: true }));
    expect(retry.message.id).toBe(first.message.id);
    expect(
      await dataSource
        .getRepository(Message)
        .count({ where: { clientMessageId: payload.clientMessageId } }),
    ).toBe(1);
    await waitFor(() => inbox.some((m) => m.id === first.message.id), {
      label: 'first delivery',
    });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(inbox.filter((m) => m.id === first.message.id)).toHaveLength(1);
  });

  it('rejects sends from non-members without storing anything', async () => {
    const outsider = await connect(instanceA, users[2]);
    const before = await dataSource.getRepository(Message).count();

    const ack = await outsider
      .timeout(5000)
      .emitWithAck('sendMessage', { roomId: room.id, content: 'intrusion' });

    expect(ack).toEqual({
      ok: false,
      error: 'You are not a member of this room',
      retryable: false,
    });
    expect(await dataSource.getRepository(Message).count()).toBe(before);
  });

  it('relays a stored message whose event was never published (outbox recovery)', async () => {
    const recipient = await connect(instanceB, users[1]);
    await recipient.timeout(5000).emitWithAck('joinRoom', room.id);
    const inbox = received(recipient);
    // As if the process died between INSERT and publish.
    const orphan = await dataSource.getRepository(Message).save({
      content: 'orphaned before publish',
      senderId: users[0].id,
      roomId: room.id,
    });
    await dataSource.query(
      `UPDATE messages SET "createdAt" = now() - interval '10 seconds' WHERE id = $1`,
      [orphan.id],
    );

    await instanceA.app.get(MessageEventPublisher).relayPending();

    await waitFor(() => inbox.find((m) => m.id === orphan.id), {
      label: 'relayed delivery',
    });
    const stored = await dataSource
      .getRepository(Message)
      .findOneByOrFail({ id: orphan.id });
    expect(stored.publishedAt).not.toBeNull();
  });

  it('lets a reconnecting client catch up on what it missed over HTTP', async () => {
    const sender = await connect(instanceA, users[0]);
    await sender.timeout(5000).emitWithAck('joinRoom', room.id);
    const before = await sender
      .timeout(5000)
      .emitWithAck('sendMessage', {
        roomId: room.id,
        content: 'seen',
        clientMessageId: nextKey(),
      });
    // The recipient is offline while these are sent.
    const missed: { message: Message }[] = [];
    for (const content of ['missed 1', 'missed 2']) {
      missed.push(
        await sender
          .timeout(5000)
          .emitWithAck('sendMessage', {
            roomId: room.id,
            content,
            clientMessageId: nextKey(),
          }),
      );
    }

    const response = await request(instanceB.app.getHttpServer())
      .get(`/api/messages?roomId=${room.id}&after=${before.message.id}`)
      .set('Authorization', `Bearer ${tokenFor(users[1])}`)
      .expect(200);

    expect(response.body.data.map((m: Message) => m.id)).toEqual(
      missed.map((ack) => ack.message.id),
    );
    expect(response.body.hasMore).toBe(false);

    await request(instanceB.app.getHttpServer())
      .get(`/api/messages?roomId=${room.id}&after=${before.message.id}`)
      .set('Authorization', `Bearer ${tokenFor(users[2])}`)
      .expect(403);
  });

  it('stops live delivery to a member removed over HTTP on another instance', async () => {
    const participants = dataSource.getRepository(RoomParticipant);
    await participants.update(
      { userId: users[0].id, roomId: room.id },
      { role: 'admin' },
    );
    await participants.save({
      userId: users[2].id,
      roomId: room.id,
      role: 'user',
    });
    const sender = await connect(instanceA, users[0]);
    const member = await connect(instanceB, users[1]);
    const removed = await connect(instanceB, users[2]);
    for (const socket of [sender, member, removed]) {
      await socket.timeout(5000).emitWithAck('joinRoom', room.id);
    }
    const memberInbox = received(member);
    const removedInbox = received(removed);
    const send = (content: string) =>
      sender.timeout(5000).emitWithAck('sendMessage', {
        roomId: room.id,
        content,
        clientMessageId: nextKey(),
      });

    const before = await send('before removal');
    await waitFor(
      () => removedInbox.some((m) => m.id === before.message.id),
      { label: 'delivery before removal' },
    );
    await request(instanceA.app.getHttpServer())
      .delete(`/api/chat-rooms/${room.id}/participants/${users[2].id}`)
      .set('Authorization', `Bearer ${tokenFor(users[0])}`)
      .expect(200);
    const after = await send('after removal');
    await waitFor(() => memberInbox.some((m) => m.id === after.message.id), {
      label: 'delivery to the remaining member',
    });

    // Anything emitted to this socket earlier arrives before this ack.
    await removed.timeout(5000).emitWithAck('joinRoom', room.id);
    expect(removedInbox.some((m) => m.id === after.message.id)).toBe(false);
  });

  it('delivers edits, reactions and deletions live to the other instance', async () => {
    const sender = await connect(instanceA, users[0]);
    const recipient = await connect(instanceB, users[1]);
    await sender.timeout(5000).emitWithAck('joinRoom', room.id);
    await recipient.timeout(5000).emitWithAck('joinRoom', room.id);
    const changes: Record<string, any>[] = [];
    recipient.on('messageUpdated', (change) => changes.push(change));
    const { message } = await sender.timeout(5000).emitWithAck('sendMessage', {
      roomId: room.id,
      content: 'draft',
      clientMessageId: nextKey(),
    });
    const as = (user: User) => ({ Authorization: `Bearer ${tokenFor(user)}` });
    const server = instanceA.app.getHttpServer();
    const changeWhere = (match: (change: Record<string, any>) => boolean) =>
      waitFor(() => changes.find((c) => c.id === message.id && match(c)), {
        label: 'messageUpdated',
      });

    await request(server)
      .patch(`/api/messages/${message.id}`)
      .set(as(users[0]))
      .send({ content: 'final' })
      .expect(200);
    await changeWhere((c) => c.content === 'final' && !c.deleted);

    await request(server)
      .post(`/api/messages/${message.id}/reactions`)
      .set(as(users[1]))
      .send({ emoji: '👍' })
      .expect(201);
    const reacted = await changeWhere((c) => c.reactions.length === 1);
    expect(reacted.reactions[0]).toMatchObject({
      emoji: '👍',
      userId: users[1].id,
    });
    const history = await request(server)
      .get(`/api/messages?roomId=${room.id}`)
      .set(as(users[0]))
      .expect(200);
    expect(
      history.body.data.find((m: Message) => m.id === message.id).reactions,
    ).toHaveLength(1);

    await request(server)
      .delete(`/api/messages/${message.id}`)
      .set(as(users[0]))
      .expect(200);
    const deleted = await changeWhere((c) => c.deleted);
    expect(deleted.content).toBe('');
  });

  it('ignores account and room-type columns in update requests', async () => {
    const dm = await dataSource.getRepository(ChatRoom).save({
      name: '',
      isGroupChat: false,
      createdBy: { id: users[0].id },
      description: '',
    });
    const patch = (path: string, body: object) =>
      request(instanceA.app.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${tokenFor(users[0])}`)
        .send(body);

    await patch('/api/users/profile', {
      username: 'renamed',
      email: 'hijacked@example.com',
      passwordHash: 'hijacked',
    }).expect(200);
    await patch(`/api/chat-rooms/${dm.id}`, { isGroupChat: true }).expect(400);

    const user = await dataSource.getRepository(User).findOneOrFail({
      where: { id: users[0].id },
      select: ['id', 'username', 'email', 'passwordHash'],
    });
    expect(user).toMatchObject({
      username: 'renamed',
      email: users[0].email,
      passwordHash: users[0].passwordHash,
    });
    const room = await dataSource
      .getRepository(ChatRoom)
      .findOneByOrFail({ id: dm.id });
    expect(room.isGroupChat).toBe(false);
  });
});

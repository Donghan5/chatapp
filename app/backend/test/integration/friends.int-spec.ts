import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { FriendStatus } from '../../src/friends/entities/friend.entity';
import { User } from '../../src/users/entities/user.entity';
import {
  ChatTestInstance,
  startChatInstance,
  TEST_JWT_SECRET,
} from './chat-app';
import { createTestDatabase, seedUsersAndRoom } from './support';

describe('Friend request authorization (Postgres)', () => {
  let dataSource: DataSource;
  let drop: () => Promise<void>;
  let instance: ChatTestInstance;
  let users: User[];
  const jwt = new JwtService({ secret: TEST_JWT_SECRET });
  const auth = (user: User) => ({
    Authorization: `Bearer ${jwt.sign({ sub: user.id, email: user.email })}`,
  });

  beforeAll(async () => {
    const database = await createTestDatabase();
    drop = database.drop;
    dataSource = await new DataSource({
      ...database.options,
      synchronize: true,
    }).initialize();
    ({ users } = await seedUsersAndRoom(dataSource));
    instance = await startChatInstance(database.options);
  });

  afterAll(async () => {
    await instance?.close();
    await dataSource?.destroy();
    await drop?.();
  });

  it('blocks unauthorized users and disallowed statuses without altering state', async () => {
    const [requester, recipient, stranger] = users;
    const created = await request(instance.url)
      .post('/api/friends/request')
      .set(auth(requester))
      .send({ recipientId: recipient.id })
      .expect(201);
    const requestId = created.body.id as number;

    await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(stranger))
      .send({ status: FriendStatus.BLOCKED })
      .expect(400);

    await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(stranger))
      .send({ status: FriendStatus.ACCEPTED })
      .expect(403);

    await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(requester))
      .send({ status: FriendStatus.ACCEPTED })
      .expect(403);

    const pending = await request(instance.url)
      .get('/api/friends/requests/received')
      .set(auth(recipient))
      .expect(200);
    expect(pending.body.map((r: { id: number }) => r.id)).toContain(requestId);

    const accepted = await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(recipient))
      .send({ status: FriendStatus.ACCEPTED })
      .expect(200);
    expect(accepted.body.status).toBe(FriendStatus.ACCEPTED);
    expect(accepted.body.matchedAt).toBeTruthy();

    await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(recipient))
      .send({ status: FriendStatus.REJECTED })
      .expect(409);

    await request(instance.url)
      .patch(`/api/friends/request/${requestId}`)
      .set(auth(stranger))
      .send({ status: FriendStatus.REJECTED })
      .expect(403);

    const friends = await request(instance.url)
      .get('/api/friends')
      .set(auth(requester))
      .expect(200);
    expect(friends.body.map((u: { id: number }) => u.id)).toContain(recipient.id);
  });

  it('allows only one transition when accept and reject race concurrently', async () => {
    const [, recipient, stranger] = users;
    const created = await request(instance.url)
      .post('/api/friends/request')
      .set(auth(stranger))
      .send({ recipientId: recipient.id })
      .expect(201);
    const requestId = created.body.id as number;

    const [acceptRes, rejectRes] = await Promise.all([
      request(instance.url)
        .patch(`/api/friends/request/${requestId}`)
        .set(auth(recipient))
        .send({ status: FriendStatus.ACCEPTED }),
      request(instance.url)
        .patch(`/api/friends/request/${requestId}`)
        .set(auth(recipient))
        .send({ status: FriendStatus.REJECTED }),
    ]);

    expect([acceptRes.status, rejectRes.status].sort()).toEqual([200, 409]);

    const friends = await request(instance.url)
      .get('/api/friends')
      .set(auth(stranger))
      .expect(200);
    const isFriend = friends.body.some((u: { id: number }) => u.id === recipient.id);
    expect(isFriend).toBe(acceptRes.status === 200);
  });
});

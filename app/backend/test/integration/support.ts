import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { DataSource, DataSourceOptions } from 'typeorm';
import { User } from '../../src/users/entities/user.entity';
import { Message } from '../../src/messages/entities/message.entity';
import { Reaction } from '../../src/messages/entities/reaction.entity';
import { ChatRoom } from '../../src/chat-rooms/entities/chat-room.entity';
import { RoomParticipant } from '../../src/chat-rooms/entities/room-participant.entity';
import { Friend } from '../../src/friends/entities/friend.entity';

export const ENTITIES = [
  User,
  Message,
  Reaction,
  ChatRoom,
  RoomParticipant,
  Friend,
];

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `${name} is not set; run through test/jest-integration.json`,
    );
  return value;
}

// A fresh database per test file inside the throwaway container, so files never share state.
export async function createTestDatabase(): Promise<{
  options: DataSourceOptions & { type: 'postgres' };
  drop: () => Promise<void>;
}> {
  const adminUri = requiredEnv('IT_PG_URI');
  const name = `it_${randomUUID().replace(/-/g, '')}`;
  const admin = new Client({ connectionString: adminUri });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(adminUri);
  url.pathname = `/${name}`;
  return {
    options: { type: 'postgres', url: url.toString(), entities: ENTITIES },
    drop: async () => {
      const client = new Client({ connectionString: adminUri });
      await client.connect();
      await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await client.end();
    },
  };
}

export async function seedUsersAndRoom(
  dataSource: DataSource,
  { isGroupChat = true, memberCount = 2 } = {},
): Promise<{ users: User[]; room: ChatRoom }> {
  const users: User[] = [];
  for (let i = 0; i < memberCount + 1; i++) {
    users.push(
      await dataSource.getRepository(User).save({
        username: `user${i}`,
        email: `user${i}-${randomUUID()}@example.com`,
        passwordHash: 'not-a-real-hash',
        provider: 'local',
      }),
    );
  }
  const room = await dataSource.getRepository(ChatRoom).save({
    name: 'room',
    isGroupChat,
    createdBy: { id: users[0].id },
    description: '',
  });
  // The last user is deliberately left out of the room.
  for (const user of users.slice(0, memberCount)) {
    await dataSource
      .getRepository(RoomParticipant)
      .save({ userId: user.id, roomId: room.id, role: 'user' });
  }
  return { users, room };
}

export async function waitFor<T>(
  probe: () => Promise<T | undefined> | T | undefined,
  { timeoutMs = 30_000, intervalMs = 200, label = 'condition' } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined && value !== null && (value as unknown) !== false)
      return value as T;
    if (Date.now() > deadline)
      throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

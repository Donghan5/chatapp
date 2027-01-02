import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Kafka, logLevel } from 'kafkajs';
import { DataSourceOptions } from 'typeorm';
import { AuthModule } from '../../src/auth/auth.module';
import { ChatModule } from '../../src/chat/chat.module';
import { ChatRoomModule } from '../../src/chat-rooms/chat-rooms.module';
import { FriendsModule } from '../../src/friends/friends.module';
import { MessageModule } from '../../src/messages/messages.module';
import { UsersModule } from '../../src/users/users.module';
import { createBroadcastConsumerGroupId } from '../../src/chat/chat-events';
import { createValidationPipe } from '../../src/common/validation';
import { waitFor } from './support';

export const TEST_JWT_SECRET = 'integration-test-only-secret';

export interface ChatTestInstance {
  app: INestApplication;
  url: string;
  close: () => Promise<void>;
}

// Boots the chat stack the way main.ts does (HTTP + Socket.IO + Kafka consumer), but with
// test-only configuration: ignoreEnvFile keeps any real .env out of the process.
export async function startChatInstance(
  database: DataSourceOptions,
): Promise<ChatTestInstance> {
  const brokers = process.env.IT_KAFKA_BROKERS!;
  // ChatService reads Redis settings straight from process.env.
  process.env.REDIS_HOST = process.env.IT_REDIS_HOST;
  process.env.REDIS_PORT = process.env.IT_REDIS_PORT;

  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ JWT_SECRET: TEST_JWT_SECRET, KAFKA_BROKERS: brokers })],
      }),
      TypeOrmModule.forRoot({
        ...database,
        synchronize: false,
        autoLoadEntities: true,
      }),
      AuthModule,
      UsersModule,
      FriendsModule,
      ChatRoomModule,
      MessageModule,
      ChatModule,
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  const groupId = createBroadcastConsumerGroupId();
  app.connectMicroservice<MicroserviceOptions>({
    transport: Transport.KAFKA,
    options: { client: { brokers: [brokers] }, consumer: { groupId } },
  });
  await app.startAllMicroservices();
  await app.listen(0);
  await waitForConsumerReady(brokers, `${groupId}-server`);

  return {
    app,
    url: await app.getUrl(),
    close: () => app.close(),
  };
}

// A new consumer group starts at the latest offset, so events published before it has
// its partitions would be missed. Wait until the group is stable before sending.
async function waitForConsumerReady(
  brokers: string,
  groupId: string,
): Promise<void> {
  const admin = new Kafka({
    brokers: [brokers],
    logLevel: logLevel.NOTHING,
  }).admin();
  await admin.connect();
  try {
    await waitFor(
      async () => {
        const { groups } = await admin.describeGroups([groupId]);
        return groups[0]?.state === 'Stable' && groups[0].members.length > 0;
      },
      {
        timeoutMs: 60_000,
        intervalMs: 500,
        label: `Kafka consumer group ${groupId}`,
      },
    );
  } finally {
    await admin.disconnect();
  }
}

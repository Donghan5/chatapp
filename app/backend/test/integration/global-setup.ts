import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { KafkaContainer } from '@testcontainers/kafka';
import { GenericContainer } from 'testcontainers';
import { Kafka, logLevel } from 'kafkajs';
import { MESSAGE_CREATED_TOPIC } from '../../src/chat/chat-events';

// Throwaway Postgres, Redis and Kafka for the integration suite. Nothing here reads a
// .env file or touches an existing database: every service is created and destroyed by
// this run, and connection details reach the tests only through IT_* variables.
export default async function globalSetup(): Promise<void> {
  const [postgres, redis, kafka] = await Promise.all([
    new PostgreSqlContainer('docker.io/library/postgres:15-alpine').start(),
    new GenericContainer('docker.io/library/redis:7-alpine')
      .withExposedPorts(6379)
      .start(),
    new KafkaContainer('docker.io/confluentinc/cp-kafka:7.6.1')
      .withKraft()
      .start(),
  ]);
  (globalThis as Record<string, unknown>).__IT_CONTAINERS__ = [
    kafka,
    redis,
    postgres,
  ];

  process.env.IT_PG_URI = postgres.getConnectionUri();
  process.env.IT_REDIS_HOST = redis.getHost();
  process.env.IT_REDIS_PORT = String(redis.getMappedPort(6379));
  process.env.IT_KAFKA_BROKERS = `${kafka.getHost()}:${kafka.getMappedPort(9093)}`;

  // Created up front so consumers never race topic auto-creation.
  const admin = new Kafka({
    brokers: [process.env.IT_KAFKA_BROKERS],
    logLevel: logLevel.NOTHING,
  }).admin();
  await admin.connect();
  await admin.createTopics({
    topics: [{ topic: MESSAGE_CREATED_TOPIC, numPartitions: 3 }],
    waitForLeaders: true,
  });
  await admin.disconnect();
}

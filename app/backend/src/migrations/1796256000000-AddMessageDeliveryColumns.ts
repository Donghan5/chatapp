import { MigrationInterface, QueryRunner } from 'typeorm';

// Adds the idempotency key used to deduplicate retried socket sends, and the outbox
// marker (published_at) used to re-publish stored messages whose event was lost.
// IF [NOT] EXISTS keeps this safe on databases where `synchronize: true` already created them.
export class AddMessageDeliveryColumns1796256000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE messages
      ADD COLUMN IF NOT EXISTS client_message_id uuid
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_sender_client_message_id
      ON messages ("senderId", client_message_id)
    `);
    await queryRunner.query(`
      ALTER TABLE messages
      ADD COLUMN IF NOT EXISTS published_at timestamp
    `);
    // Existing history must not be re-broadcast by the relay.
    await queryRunner.query(`
      UPDATE messages SET published_at = "createdAt" WHERE published_at IS NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_messages_unpublished
      ON messages ("createdAt") WHERE published_at IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_messages_unpublished`);
    await queryRunner.query(`ALTER TABLE messages DROP COLUMN IF EXISTS published_at`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_messages_sender_client_message_id`);
    await queryRunner.query(`ALTER TABLE messages DROP COLUMN IF EXISTS client_message_id`);
  }
}

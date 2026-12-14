import { DataSource } from 'typeorm';
import { AddMessageDeliveryColumns1796256000000 } from '../../src/migrations/1796256000000-AddMessageDeliveryColumns';
import { createTestDatabase, seedUsersAndRoom } from './support';

describe('AddMessageDeliveryColumns migration (real Postgres)', () => {
  let dataSource: DataSource;
  let drop: () => Promise<void>;
  const migration = new AddMessageDeliveryColumns1796256000000();

  const columns = async () =>
    (
      await dataSource.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'messages'`,
      )
    ).map((row: { column_name: string }) => row.column_name);
  const indexDef = async (name: string) =>
    (
      await dataSource.query(
        `SELECT indexdef FROM pg_indexes WHERE indexname = $1`,
        [name],
      )
    )[0]?.indexdef;
  const run = async (direction: 'up' | 'down') => {
    const queryRunner = dataSource.createQueryRunner();
    try {
      await migration[direction](queryRunner);
    } finally {
      await queryRunner.release();
    }
  };

  beforeAll(async () => {
    const database = await createTestDatabase();
    drop = database.drop;
    // The app runs with synchronize: true, so this is the schema the migration will meet.
    dataSource = await new DataSource({
      ...database.options,
      synchronize: true,
    }).initialize();
  });

  afterAll(async () => {
    await dataSource?.destroy();
    await drop?.();
  });

  it('is a no-op on a schema synchronize already created', async () => {
    await expect(run('up')).resolves.toBeUndefined();
    expect(await columns()).toEqual(
      expect.arrayContaining(['client_message_id', 'published_at']),
    );
  });

  it('down removes the columns and indexes', async () => {
    await run('down');

    expect(await columns()).not.toContain('client_message_id');
    expect(await columns()).not.toContain('published_at');
    expect(
      await indexDef('uq_messages_sender_client_message_id'),
    ).toBeUndefined();
    expect(await indexDef('idx_messages_unpublished')).toBeUndefined();
  });

  it('up on a pre-migration schema adds both columns, the indexes, and backfills history', async () => {
    const { users, room } = await seedUsersAndRoom(dataSource);
    await dataSource.query(
      `INSERT INTO messages (content, "senderId", "roomId", "createdAt") VALUES ('legacy', $1, $2, now() - interval '1 day')`,
      [users[0].id, room.id],
    );

    await run('up');

    const [legacy] = await dataSource.query(
      `SELECT published_at, "createdAt", client_message_id FROM messages WHERE content = 'legacy'`,
    );
    // Backfilled so the outbox relay never re-broadcasts existing history.
    expect(legacy.published_at).toEqual(legacy.createdAt);
    expect(legacy.client_message_id).toBeNull();
    expect(await indexDef('uq_messages_sender_client_message_id')).toMatch(
      /UNIQUE INDEX .* \("senderId", client_message_id\)/,
    );
    expect(await indexDef('idx_messages_unpublished')).toMatch(
      /\("createdAt"\) WHERE \(published_at IS NULL\)/,
    );
  });

  it('enforces one row per (sender, clientMessageId) but allows many NULL keys', async () => {
    const { users, room } = await seedUsersAndRoom(dataSource);
    const insert = (key: string | null) =>
      dataSource.query(
        `INSERT INTO messages (content, "senderId", "roomId", client_message_id) VALUES ('x', $1, $2, $3)`,
        [users[0].id, room.id, key],
      );
    const key = '0f8fad5b-d9cb-469f-a165-70867728950e';

    await insert(null);
    await insert(null);
    await insert(key);
    await expect(insert(key)).rejects.toMatchObject({
      driverError: { code: '23505' },
    });
  });

  it('is repeatable: up after up does not fail', async () => {
    await expect(run('up')).resolves.toBeUndefined();
  });
});

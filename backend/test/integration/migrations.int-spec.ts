import type { DataSource } from 'typeorm';
import { createTestDatabase } from '../support/test-database';

const TABLES = [
  'auth_sessions',
  'idempotency_keys',
  'ledger_accounts',
  'ledger_entries',
  'refresh_tokens',
  'roles',
  'transactions',
  'user_roles',
  'users',
  'wallets',
];

describe('migrations', () => {
  let db: DataSource;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(() => db.destroy());

  async function listTables(): Promise<string[]> {
    const rows = await db.query<{ name: string }[]>(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> 'migrations' ORDER BY 1`,
    );
    return rows.map((row) => row.name);
  }

  async function listFunctions(): Promise<unknown[]> {
    return db.query(`SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace`);
  }

  it('applies, rolls back completely and applies again', async () => {
    await db.runMigrations();
    expect(await listTables()).toEqual(TABLES);

    for (let remaining = db.migrations.length; remaining > 0; remaining -= 1) {
      await db.undoLastMigration();
    }
    expect(await listTables()).toEqual([]);
    expect(await listFunctions()).toEqual([]);

    await db.runMigrations();
    expect(await listTables()).toEqual(TABLES);
    expect(await db.showMigrations()).toBe(false);
  });

  it('matches the entity definitions', async () => {
    const pending = await db.driver.createSchemaBuilder().log();

    expect(pending.upQueries.map((query) => query.query)).toEqual([]);
  });

  it('declares the same check constraints in entities and migrations', async () => {
    const rows = await db.query<{ name: string }[]>(
      `SELECT conname AS name FROM pg_constraint
       WHERE contype = 'c' AND connamespace = 'public'::regnamespace`,
    );
    const declared = db.entityMetadatas.flatMap((entity) => entity.checks.map((c) => c.name));

    expect(rows.map((row) => row.name).sort()).toEqual(declared.sort());
  });

  it('seeds roles and system accounts once', async () => {
    expect(await db.query(`SELECT name FROM roles ORDER BY name`)).toEqual([
      { name: 'ADMIN' },
      { name: 'USER' },
    ]);
    expect(
      await db.query(
        `SELECT system_code, normal_balance FROM ledger_accounts ORDER BY system_code`,
      ),
    ).toEqual([
      { system_code: 'DEPOSIT_CLEARING', normal_balance: 'DEBIT' },
      { system_code: 'WITHDRAWAL_CLEARING', normal_balance: 'CREDIT' },
    ]);
  });
});

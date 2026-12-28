import type { DataSource } from 'typeorm';

/** Waits until queries matching a LIKE pattern are blocked, so that tests overlap for certain. */
export async function waitForLockWaiters(
  db: DataSource,
  queryPattern: string,
  expected: number,
): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const [row] = await db.query<{ waiting: number }[]>(
      `SELECT count(*)::int AS waiting FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1`,
      [queryPattern],
    );
    if (row?.waiting === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Expected ${expected} queries to wait for a lock: ${queryPattern}`);
}

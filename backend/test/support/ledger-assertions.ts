import type { DataSource } from 'typeorm';

/** Checks the books of the given wallets: stored balance = ledger balance = expected balance. */
export async function expectBalances(
  db: DataSource,
  expected: Record<string, bigint>,
): Promise<void> {
  const rows = await db.query<{ id: string; stored: string; ledger: string }[]>(
    `SELECT w.id, w.balance_paise AS stored,
            coalesce(sum(CASE e.direction WHEN 'CREDIT' THEN e.amount_paise
                                          WHEN 'DEBIT' THEN -e.amount_paise END), 0) AS ledger
       FROM wallets w
       JOIN ledger_accounts a ON a.wallet_id = w.id
       LEFT JOIN ledger_entries e ON e.ledger_account_id = a.id
      WHERE w.id = ANY($1)
      GROUP BY w.id`,
    [Object.keys(expected)],
  );
  const actual = Object.fromEntries(rows.map((row) => [row.id, [row.stored, row.ledger]]));
  expect(actual).toEqual(
    Object.fromEntries(
      Object.entries(expected).map(([id, value]) => [id, [value.toString(), value.toString()]]),
    ),
  );
}

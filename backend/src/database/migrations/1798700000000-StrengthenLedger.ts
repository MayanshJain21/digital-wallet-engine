import type { MigrationInterface, QueryRunner } from 'typeorm';

export class StrengthenLedger1798700000000 implements MigrationInterface {
  name = 'StrengthenLedger1798700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // The ledger migration already creates this account; this restores it if it was removed.
    await queryRunner.query(`
      INSERT INTO ledger_accounts (type, system_code, normal_balance)
      VALUES ('SYSTEM', 'DEPOSIT_CLEARING', 'DEBIT')
      ON CONFLICT (system_code) DO NOTHING
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_ledger_accounts_immutable
        BEFORE UPDATE OR DELETE ON ledger_accounts
        FOR EACH ROW EXECUTE FUNCTION reject_change();
      CREATE TRIGGER trg_ledger_accounts_no_truncate
        BEFORE TRUNCATE ON ledger_accounts
        FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
    `);

    // The temporary default gives existing rows a reference without firing the update trigger.
    await queryRunner.query(`
      ALTER TABLE transactions
        ADD COLUMN reference varchar(20) NOT NULL
          DEFAULT 'TXN-' || upper(right(replace(uuidv4()::text, '-', ''), 16)),
        ADD CONSTRAINT uq_transactions_reference UNIQUE (reference),
        ADD CONSTRAINT chk_transactions_reference CHECK (reference ~ '^TXN-[0-9A-Z]{16}$')
    `);
    await queryRunner.query(`ALTER TABLE transactions ALTER COLUMN reference DROP DEFAULT`);

    await queryRunner.query(guardTransactionUpdate({ withReference: true }));
    await queryRunner.query(checkTransactionLedger({ withAccounts: true }));
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(checkTransactionLedger({ withAccounts: false }));
    await queryRunner.query(guardTransactionUpdate({ withReference: false }));
    await queryRunner.query(`ALTER TABLE transactions DROP COLUMN reference`);
    await queryRunner.query(`DROP TRIGGER trg_ledger_accounts_no_truncate ON ledger_accounts`);
    await queryRunner.query(`DROP TRIGGER trg_ledger_accounts_immutable ON ledger_accounts`);
  }
}

/** The function from CreateLedgerSchema, optionally protecting the reference as well. */
function guardTransactionUpdate({ withReference }: { withReference: boolean }): string {
  const reference = (row: string) => (withReference ? `, ${row}.reference` : '');
  return `
    CREATE OR REPLACE FUNCTION guard_transaction_update() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.status <> 'PENDING_REVIEW' THEN
        RAISE EXCEPTION 'Transaction % is final and cannot be changed', OLD.id
          USING ERRCODE = 'restrict_violation';
      END IF;
      IF (NEW.id, NEW.type, NEW.source_wallet_id, NEW.destination_wallet_id,
          NEW.initiated_by_user_id, NEW.amount_paise, NEW.currency, NEW.description,
          NEW.reverses_transaction_id, NEW.created_at${reference('NEW')})
        IS DISTINCT FROM
         (OLD.id, OLD.type, OLD.source_wallet_id, OLD.destination_wallet_id,
          OLD.initiated_by_user_id, OLD.amount_paise, OLD.currency, OLD.description,
          OLD.reverses_transaction_id, OLD.created_at${reference('OLD')}) THEN
        RAISE EXCEPTION 'Only the outcome of transaction % can be changed', OLD.id
          USING ERRCODE = 'restrict_violation';
      END IF;
      RETURN NEW;
    END $$
  `;
}

/**
 * The function from CreateLedgerSchema, optionally also requiring that the debit is posted to the
 * source wallet's account and the credit to the destination's. A missing wallet means a system
 * account.
 */
function checkTransactionLedger({ withAccounts }: { withAccounts: boolean }): string {
  const accountCheck = `
        IF EXISTS (
          SELECT 1
            FROM ledger_entries e
            JOIN ledger_accounts a ON a.id = e.ledger_account_id
           WHERE e.transaction_id = target_id
             AND a.wallet_id IS DISTINCT FROM
               CASE e.direction WHEN 'DEBIT' THEN target_source ELSE target_destination END
        ) THEN
          RAISE EXCEPTION 'Transaction % is posted to accounts of other wallets', target_id
            USING ERRCODE = 'check_violation';
        END IF;`;
  return `
    CREATE OR REPLACE FUNCTION check_transaction_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      target_id uuid;
      target_status text;
      target_amount bigint;
      target_source uuid;
      target_destination uuid;
      debits numeric;
      credits numeric;
    BEGIN
      IF TG_TABLE_NAME = 'transactions' THEN
        target_id := NEW.id;
      ELSE
        target_id := NEW.transaction_id;
      END IF;

      SELECT status, amount_paise, source_wallet_id, destination_wallet_id
        INTO target_status, target_amount, target_source, target_destination
        FROM transactions WHERE id = target_id;
      SELECT coalesce(sum(amount_paise) FILTER (WHERE direction = 'DEBIT'), 0),
             coalesce(sum(amount_paise) FILTER (WHERE direction = 'CREDIT'), 0)
        INTO debits, credits
        FROM ledger_entries WHERE transaction_id = target_id;

      IF target_status = 'POSTED' THEN
        IF debits <> target_amount OR credits <> target_amount THEN
          RAISE EXCEPTION 'Transaction % is unbalanced: amount %, debits %, credits %',
            target_id, target_amount, debits, credits
            USING ERRCODE = 'check_violation';
        END IF;${withAccounts ? accountCheck : ''}
      ELSIF debits <> 0 OR credits <> 0 THEN
        RAISE EXCEPTION 'Transaction % has status % and must not have ledger entries',
          target_id, target_status
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NULL;
    END $$
  `;
}

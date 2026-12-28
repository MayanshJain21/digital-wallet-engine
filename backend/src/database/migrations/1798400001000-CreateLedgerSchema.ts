import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLedgerSchema1798400001000 implements MigrationInterface {
  name = 'CreateLedgerSchema1798400001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await this.createTables(queryRunner);
    await this.createIndexes(queryRunner);
    await this.createImmutabilityTriggers(queryRunner);
    await this.createBalanceTriggers(queryRunner);

    await queryRunner.query(`
      INSERT INTO ledger_accounts (type, system_code, normal_balance) VALUES
        ('SYSTEM', 'DEPOSIT_CLEARING', 'DEBIT'),
        ('SYSTEM', 'WITHDRAWAL_CLEARING', 'CREDIT')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE ledger_entries`);
    await queryRunner.query(`DROP TABLE transactions`);
    await queryRunner.query(`DROP TABLE ledger_accounts`);
    await queryRunner.query(`DROP TABLE wallets`);
    await queryRunner.query(`DROP FUNCTION check_transaction_ledger()`);
    await queryRunner.query(`DROP FUNCTION guard_transaction_update()`);
    await queryRunner.query(`DROP FUNCTION reject_change()`);
  }

  private async createTables(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE wallets (
        id uuid NOT NULL DEFAULT uuidv7(),
        user_id uuid NOT NULL,
        wallet_number varchar(14) NOT NULL,
        currency varchar(3) NOT NULL DEFAULT 'INR',
        balance_paise bigint NOT NULL DEFAULT 0,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_wallets PRIMARY KEY (id),
        CONSTRAINT uq_wallets_user_id UNIQUE (user_id),
        CONSTRAINT uq_wallets_wallet_number UNIQUE (wallet_number),
        CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
        CONSTRAINT chk_wallets_wallet_number CHECK (wallet_number ~ '^DW[0-9]{12}$'),
        CONSTRAINT chk_wallets_currency CHECK (currency = 'INR'),
        CONSTRAINT chk_wallets_balance_non_negative CHECK (balance_paise >= 0),
        CONSTRAINT chk_wallets_status CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
        CONSTRAINT chk_wallets_closed_is_empty CHECK (status <> 'CLOSED' OR balance_paise = 0)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE ledger_accounts (
        id uuid NOT NULL DEFAULT uuidv7(),
        type varchar(20) NOT NULL,
        wallet_id uuid,
        system_code varchar(40),
        normal_balance varchar(6) NOT NULL,
        currency varchar(3) NOT NULL DEFAULT 'INR',
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_ledger_accounts PRIMARY KEY (id),
        CONSTRAINT uq_ledger_accounts_wallet_id UNIQUE (wallet_id),
        CONSTRAINT uq_ledger_accounts_system_code UNIQUE (system_code),
        CONSTRAINT fk_ledger_accounts_wallet
          FOREIGN KEY (wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT,
        CONSTRAINT chk_ledger_accounts_currency CHECK (currency = 'INR'),
        CONSTRAINT chk_ledger_accounts_shape CHECK (
          (type = 'CUSTOMER' AND wallet_id IS NOT NULL AND system_code IS NULL
            AND normal_balance = 'CREDIT')
          OR (type = 'SYSTEM' AND wallet_id IS NULL AND system_code IS NOT NULL
            AND (system_code, normal_balance) IN
              (('DEPOSIT_CLEARING', 'DEBIT'), ('WITHDRAWAL_CLEARING', 'CREDIT')))
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE transactions (
        id uuid NOT NULL DEFAULT uuidv7(),
        type varchar(20) NOT NULL,
        status varchar(20) NOT NULL,
        source_wallet_id uuid,
        destination_wallet_id uuid,
        initiated_by_user_id uuid NOT NULL,
        amount_paise bigint NOT NULL,
        currency varchar(3) NOT NULL DEFAULT 'INR',
        description varchar(255),
        failure_code varchar(64),
        reverses_transaction_id uuid,
        posted_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_transactions PRIMARY KEY (id),
        CONSTRAINT fk_transactions_source_wallet
          FOREIGN KEY (source_wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT,
        CONSTRAINT fk_transactions_destination_wallet
          FOREIGN KEY (destination_wallet_id) REFERENCES wallets (id) ON DELETE RESTRICT,
        CONSTRAINT fk_transactions_initiated_by
          FOREIGN KEY (initiated_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_transactions_reverses
          FOREIGN KEY (reverses_transaction_id) REFERENCES transactions (id) ON DELETE RESTRICT,
        CONSTRAINT chk_transactions_type
          CHECK (type IN ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER', 'REVERSAL')),
        CONSTRAINT chk_transactions_status
          CHECK (status IN ('PENDING_REVIEW', 'POSTED', 'FAILED', 'BLOCKED', 'REJECTED')),
        CONSTRAINT chk_transactions_amount CHECK (amount_paise BETWEEN 1 AND 100000000000),
        CONSTRAINT chk_transactions_currency CHECK (currency = 'INR'),
        CONSTRAINT chk_transactions_wallets CHECK (
          CASE type
            WHEN 'DEPOSIT' THEN source_wallet_id IS NULL AND destination_wallet_id IS NOT NULL
            WHEN 'WITHDRAWAL' THEN source_wallet_id IS NOT NULL AND destination_wallet_id IS NULL
            WHEN 'TRANSFER' THEN source_wallet_id IS NOT NULL AND destination_wallet_id IS NOT NULL
              AND source_wallet_id <> destination_wallet_id
            ELSE source_wallet_id IS DISTINCT FROM destination_wallet_id
          END
        ),
        CONSTRAINT chk_transactions_reversal CHECK (
          (type = 'REVERSAL') = (reverses_transaction_id IS NOT NULL)
          AND reverses_transaction_id IS DISTINCT FROM id
        ),
        CONSTRAINT chk_transactions_posted_at
          CHECK ((status = 'POSTED') = (posted_at IS NOT NULL)),
        CONSTRAINT chk_transactions_failure_code
          CHECK ((status IN ('FAILED', 'BLOCKED')) = (failure_code IS NOT NULL))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE ledger_entries (
        id uuid NOT NULL DEFAULT uuidv7(),
        entry_number bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
        transaction_id uuid NOT NULL,
        ledger_account_id uuid NOT NULL,
        direction varchar(6) NOT NULL,
        amount_paise bigint NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT pk_ledger_entries PRIMARY KEY (id),
        CONSTRAINT uq_ledger_entries_entry_number UNIQUE (entry_number),
        CONSTRAINT uq_ledger_entries_transaction_account
          UNIQUE (transaction_id, ledger_account_id),
        CONSTRAINT fk_ledger_entries_transaction
          FOREIGN KEY (transaction_id) REFERENCES transactions (id) ON DELETE RESTRICT,
        CONSTRAINT fk_ledger_entries_account
          FOREIGN KEY (ledger_account_id) REFERENCES ledger_accounts (id) ON DELETE RESTRICT,
        CONSTRAINT chk_ledger_entries_direction CHECK (direction IN ('DEBIT', 'CREDIT')),
        CONSTRAINT chk_ledger_entries_amount CHECK (amount_paise > 0)
      )
    `);
  }

  private async createIndexes(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX idx_transactions_source_wallet
        ON transactions (source_wallet_id, created_at, id);
      CREATE INDEX idx_transactions_destination_wallet
        ON transactions (destination_wallet_id, created_at, id);
      CREATE INDEX idx_transactions_initiated_by ON transactions (initiated_by_user_id);
      CREATE INDEX idx_transactions_pending_review
        ON transactions (created_at) WHERE status = 'PENDING_REVIEW';
      CREATE UNIQUE INDEX uq_transactions_posted_reversal
        ON transactions (reverses_transaction_id) WHERE status = 'POSTED';
      CREATE INDEX idx_ledger_entries_account_entry_number
        ON ledger_entries (ledger_account_id, entry_number);
    `);
  }

  private async createImmutabilityTriggers(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION '% on % is not allowed: financial records are immutable', TG_OP, TG_TABLE_NAME
          USING ERRCODE = 'restrict_violation';
      END $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_ledger_entries_immutable
        BEFORE UPDATE OR DELETE ON ledger_entries
        FOR EACH ROW EXECUTE FUNCTION reject_change();
      CREATE TRIGGER trg_ledger_entries_no_truncate
        BEFORE TRUNCATE ON ledger_entries
        FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
      CREATE TRIGGER trg_transactions_no_delete
        BEFORE DELETE ON transactions
        FOR EACH ROW EXECUTE FUNCTION reject_change();
      CREATE TRIGGER trg_transactions_no_truncate
        BEFORE TRUNCATE ON transactions
        FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
    `);

    // A review may only settle a pending transaction; it can never alter what was requested.
    await queryRunner.query(`
      CREATE FUNCTION guard_transaction_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status <> 'PENDING_REVIEW' THEN
          RAISE EXCEPTION 'Transaction % is final and cannot be changed', OLD.id
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF (NEW.id, NEW.type, NEW.source_wallet_id, NEW.destination_wallet_id,
            NEW.initiated_by_user_id, NEW.amount_paise, NEW.currency, NEW.description,
            NEW.reverses_transaction_id, NEW.created_at)
          IS DISTINCT FROM
           (OLD.id, OLD.type, OLD.source_wallet_id, OLD.destination_wallet_id,
            OLD.initiated_by_user_id, OLD.amount_paise, OLD.currency, OLD.description,
            OLD.reverses_transaction_id, OLD.created_at) THEN
          RAISE EXCEPTION 'Only the outcome of transaction % can be changed', OLD.id
            USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_transactions_guard_update
        BEFORE UPDATE ON transactions
        FOR EACH ROW EXECUTE FUNCTION guard_transaction_update()
    `);
  }

  /** Deferred to commit, because a transaction and its entries are written by several statements. */
  private async createBalanceTriggers(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION check_transaction_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        target_id uuid;
        target_status text;
        target_amount bigint;
        debits numeric;
        credits numeric;
      BEGIN
        IF TG_TABLE_NAME = 'transactions' THEN
          target_id := NEW.id;
        ELSE
          target_id := NEW.transaction_id;
        END IF;

        SELECT status, amount_paise INTO target_status, target_amount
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
          END IF;
        ELSIF debits <> 0 OR credits <> 0 THEN
          RAISE EXCEPTION 'Transaction % has status % and must not have ledger entries',
            target_id, target_status
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $$
    `);
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER trg_transactions_balanced
        AFTER INSERT OR UPDATE ON transactions
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION check_transaction_ledger();
      CREATE CONSTRAINT TRIGGER trg_ledger_entries_balanced
        AFTER INSERT ON ledger_entries
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION check_transaction_ledger();
    `);
  }
}

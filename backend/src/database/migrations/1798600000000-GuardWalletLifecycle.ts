import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GuardWalletLifecycle1798600000000 implements MigrationInterface {
  name = 'GuardWalletLifecycle1798600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE FUNCTION guard_wallet_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.balance_paise <> 0 OR NEW.status <> 'ACTIVE' THEN
          RAISE EXCEPTION 'A new wallet must be active with a zero balance'
            USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `);
    await queryRunner.query(`
      CREATE FUNCTION guard_wallet_update() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (NEW.id, NEW.user_id, NEW.wallet_number, NEW.currency, NEW.created_at)
          IS DISTINCT FROM
           (OLD.id, OLD.user_id, OLD.wallet_number, OLD.currency, OLD.created_at) THEN
          RAISE EXCEPTION 'The owner, number and currency of wallet % cannot be changed', OLD.id
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD.status = 'CLOSED' THEN
          RAISE EXCEPTION 'Wallet % is closed and cannot be changed', OLD.id
            USING ERRCODE = 'restrict_violation';
        END IF;
        IF OLD.status = 'FROZEN' AND NEW.status = 'CLOSED' THEN
          RAISE EXCEPTION 'Wallet % must be unfrozen before it is closed', OLD.id
            USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
      END $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_wallets_guard_insert
        BEFORE INSERT ON wallets
        FOR EACH ROW EXECUTE FUNCTION guard_wallet_insert();
      CREATE TRIGGER trg_wallets_guard_update
        BEFORE UPDATE ON wallets
        FOR EACH ROW EXECUTE FUNCTION guard_wallet_update();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER trg_wallets_guard_update ON wallets`);
    await queryRunner.query(`DROP TRIGGER trg_wallets_guard_insert ON wallets`);
    await queryRunner.query(`DROP FUNCTION guard_wallet_update()`);
    await queryRunner.query(`DROP FUNCTION guard_wallet_insert()`);
  }
}

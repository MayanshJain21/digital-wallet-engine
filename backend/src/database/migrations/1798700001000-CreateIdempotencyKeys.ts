import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdempotencyKeys1798700001000 implements MigrationInterface {
  name = 'CreateIdempotencyKeys1798700001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE idempotency_keys (
        id uuid NOT NULL DEFAULT uuidv7(),
        user_id uuid NOT NULL,
        operation varchar(40) NOT NULL,
        key varchar(128) NOT NULL,
        request_fingerprint varchar(64) NOT NULL,
        transaction_id uuid,
        response json,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_idempotency_keys PRIMARY KEY (id),
        CONSTRAINT uq_idempotency_keys_user_operation_key UNIQUE (user_id, operation, key),
        CONSTRAINT uq_idempotency_keys_transaction_id UNIQUE (transaction_id),
        CONSTRAINT fk_idempotency_keys_user
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_idempotency_keys_transaction
          FOREIGN KEY (transaction_id) REFERENCES transactions (id) ON DELETE RESTRICT,
        CONSTRAINT chk_idempotency_keys_fingerprint
          CHECK (request_fingerprint ~ '^[0-9a-f]{64}$')
      )
    `);

    // A key is reserved first and completed last, so completeness can only be checked at commit.
    await queryRunner.query(`
      CREATE FUNCTION check_idempotency_key_complete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM idempotency_keys
           WHERE id = NEW.id AND (transaction_id IS NULL OR response IS NULL)
        ) THEN
          RAISE EXCEPTION 'Idempotency key % was saved without a result', NEW.id
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $$
    `);
    await queryRunner.query(`
      CREATE CONSTRAINT TRIGGER trg_idempotency_keys_complete
        AFTER INSERT OR UPDATE ON idempotency_keys
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION check_idempotency_key_complete()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE idempotency_keys`);
    await queryRunner.query(`DROP FUNCTION check_idempotency_key_complete()`);
  }
}

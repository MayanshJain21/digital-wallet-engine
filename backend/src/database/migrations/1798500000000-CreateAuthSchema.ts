import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuthSchema1798500000000 implements MigrationInterface {
  name = 'CreateAuthSchema1798500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // The identity migration already creates the roles; this restores any that were removed.
    await queryRunner.query(
      `INSERT INTO roles (name) VALUES ('USER'), ('ADMIN') ON CONFLICT (name) DO NOTHING`,
    );

    await queryRunner.query(`
      CREATE TABLE auth_sessions (
        id uuid NOT NULL DEFAULT uuidv7(),
        user_id uuid NOT NULL,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        revocation_reason varchar(20),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_auth_sessions PRIMARY KEY (id),
        CONSTRAINT fk_auth_sessions_user
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT chk_auth_sessions_revocation
          CHECK ((revoked_at IS NULL) = (revocation_reason IS NULL)),
        CONSTRAINT chk_auth_sessions_reason
          CHECK (revocation_reason IN ('LOGOUT', 'TOKEN_REUSE'))
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_auth_sessions_user_id ON auth_sessions (user_id)`);

    await queryRunner.query(`
      CREATE TABLE refresh_tokens (
        id uuid NOT NULL DEFAULT uuidv7(),
        session_id uuid NOT NULL,
        token_hash varchar(64) NOT NULL,
        used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_refresh_tokens PRIMARY KEY (id),
        CONSTRAINT uq_refresh_tokens_token_hash UNIQUE (token_hash),
        CONSTRAINT fk_refresh_tokens_session
          FOREIGN KEY (session_id) REFERENCES auth_sessions (id) ON DELETE CASCADE,
        CONSTRAINT chk_refresh_tokens_token_hash CHECK (token_hash ~ '^[0-9a-f]{64}$')
      )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_refresh_tokens_session_id ON refresh_tokens (session_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE refresh_tokens`);
    await queryRunner.query(`DROP TABLE auth_sessions`);
  }
}

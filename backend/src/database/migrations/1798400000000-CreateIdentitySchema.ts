import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdentitySchema1798400000000 implements MigrationInterface {
  name = 'CreateIdentitySchema1798400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id uuid NOT NULL DEFAULT uuidv7(),
        email varchar(254) NOT NULL,
        password_hash varchar(255) NOT NULL,
        full_name varchar(120) NOT NULL,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_users PRIMARY KEY (id),
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT chk_users_email_normalized CHECK (email = lower(btrim(email)) AND email <> ''),
        CONSTRAINT chk_users_status CHECK (status IN ('ACTIVE', 'SUSPENDED'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE roles (
        id uuid NOT NULL DEFAULT uuidv7(),
        name varchar(20) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_roles PRIMARY KEY (id),
        CONSTRAINT uq_roles_name UNIQUE (name),
        CONSTRAINT chk_roles_name CHECK (name IN ('USER', 'ADMIN'))
      )
    `);
    await queryRunner.query(`INSERT INTO roles (name) VALUES ('USER'), ('ADMIN')`);

    await queryRunner.query(`
      CREATE TABLE user_roles (
        user_id uuid NOT NULL,
        role_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id),
        CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_user_roles_role_id ON user_roles (role_id)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE user_roles`);
    await queryRunner.query(`DROP TABLE roles`);
    await queryRunner.query(`DROP TABLE users`);
  }
}

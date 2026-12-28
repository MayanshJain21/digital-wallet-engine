import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

export enum UserStatus {
  Active = 'ACTIVE',
  Suspended = 'SUSPENDED',
}

@Entity('users')
@Unique('uq_users_email', ['email'])
@Check('chk_users_email_normalized', `email = lower(btrim(email)) AND email <> ''`)
@Check('chk_users_status', `status IN ('ACTIVE', 'SUSPENDED')`)
export class User {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_users',
  })
  id: string;

  /** Always stored trimmed and in lower case, so uniqueness ignores case. */
  @Column({ type: 'varchar', length: 254 })
  email: string;

  /** Excluded from queries unless selected explicitly. */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName: string;

  @Column({ type: 'varchar', length: 20, default: UserStatus.Active })
  status: UserStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

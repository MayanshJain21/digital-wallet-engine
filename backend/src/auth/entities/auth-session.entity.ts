import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum SessionRevocationReason {
  Logout = 'LOGOUT',
  TokenReuse = 'TOKEN_REUSE',
}

/** One sign-in on one device. Every refresh token issued after that sign-in belongs to it. */
@Entity('auth_sessions')
@Index('idx_auth_sessions_user_id', ['userId'])
@Check('chk_auth_sessions_revocation', `(revoked_at IS NULL) = (revocation_reason IS NULL)`)
@Check('chk_auth_sessions_reason', `revocation_reason IN ('LOGOUT', 'TOKEN_REUSE')`)
export class AuthSession {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_auth_sessions',
  })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_auth_sessions_user' })
  user?: User;

  /** Fixed at sign-in. Refreshing does not extend it. */
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ name: 'revocation_reason', type: 'varchar', length: 20, nullable: true })
  revocationReason: SessionRevocationReason | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

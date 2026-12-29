import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { Transaction } from '../../transactions/entities/transaction.entity';
import { User } from '../../users/entities/user.entity';

export enum IdempotentOperation {
  Deposit = 'DEPOSIT',
  Transfer = 'TRANSFER',
  Withdrawal = 'WITHDRAWAL',
}

/** Committed only together with the result it stands for, which a deferred trigger enforces. */
@Entity('idempotency_keys')
@Unique('uq_idempotency_keys_user_operation_key', ['userId', 'operation', 'key'])
@Unique('uq_idempotency_keys_transaction_id', ['transactionId'])
@Check('chk_idempotency_keys_fingerprint', `request_fingerprint ~ '^[0-9a-f]{64}$'`)
export class IdempotencyKey {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_idempotency_keys',
  })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_idempotency_keys_user' })
  user?: User;

  @Column({ type: 'varchar', length: 40 })
  operation: IdempotentOperation;

  @Column({ type: 'varchar', length: 128 })
  key: string;

  /** SHA-256 of the canonical request, in hexadecimal. */
  @Column({ name: 'request_fingerprint', type: 'varchar', length: 64 })
  requestFingerprint: string;

  @Column({ name: 'transaction_id', type: 'uuid', nullable: true })
  transactionId: string | null;

  @ManyToOne(() => Transaction, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'transaction_id',
    foreignKeyConstraintName: 'fk_idempotency_keys_transaction',
  })
  transaction?: Transaction | null;

  /** The original response body. JSON rather than JSONB, so that it is returned unchanged. */
  @Column({ type: 'json', nullable: true })
  response: object | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

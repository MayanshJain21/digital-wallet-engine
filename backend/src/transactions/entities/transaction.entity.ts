import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CURRENCY, type Currency } from '../../common/currency';
import { paiseTransformer } from '../../common/money/paise';
import { User } from '../../users/entities/user.entity';
import { Wallet } from '../../wallets/entities/wallet.entity';

export enum TransactionType {
  Deposit = 'DEPOSIT',
  Withdrawal = 'WITHDRAWAL',
  Transfer = 'TRANSFER',
  Reversal = 'REVERSAL',
}

/** Only PENDING_REVIEW can change; every other status is final. Only POSTED moves money. */
export enum TransactionStatus {
  PendingReview = 'PENDING_REVIEW',
  Posted = 'POSTED',
  Failed = 'FAILED',
  Blocked = 'BLOCKED',
  Rejected = 'REJECTED',
}

@Entity('transactions')
@Unique('uq_transactions_reference', ['reference'])
@Index('idx_transactions_source_wallet', ['sourceWalletId', 'createdAt', 'id'])
@Index('idx_transactions_destination_wallet', ['destinationWalletId', 'createdAt', 'id'])
@Index('idx_transactions_initiated_by', ['initiatedByUserId'])
@Index('idx_transactions_pending_review', ['createdAt'], { where: `status = 'PENDING_REVIEW'` })
@Index('uq_transactions_posted_reversal', ['reversesTransactionId'], {
  unique: true,
  where: `status = 'POSTED'`,
})
@Check('chk_transactions_reference', `reference ~ '^TXN-[0-9A-Z]{16}$'`)
@Check('chk_transactions_type', `type IN ('DEPOSIT', 'WITHDRAWAL', 'TRANSFER', 'REVERSAL')`)
@Check(
  'chk_transactions_status',
  `status IN ('PENDING_REVIEW', 'POSTED', 'FAILED', 'BLOCKED', 'REJECTED')`,
)
@Check('chk_transactions_amount', `amount_paise BETWEEN 1 AND 100000000000`)
@Check('chk_transactions_currency', `currency = 'INR'`)
@Check(
  'chk_transactions_wallets',
  `CASE type
     WHEN 'DEPOSIT' THEN source_wallet_id IS NULL AND destination_wallet_id IS NOT NULL
     WHEN 'WITHDRAWAL' THEN source_wallet_id IS NOT NULL AND destination_wallet_id IS NULL
     WHEN 'TRANSFER' THEN source_wallet_id IS NOT NULL AND destination_wallet_id IS NOT NULL
       AND source_wallet_id <> destination_wallet_id
     ELSE source_wallet_id IS DISTINCT FROM destination_wallet_id
   END`,
)
@Check(
  'chk_transactions_reversal',
  `(type = 'REVERSAL') = (reverses_transaction_id IS NOT NULL) AND reverses_transaction_id IS DISTINCT FROM id`,
)
@Check('chk_transactions_posted_at', `(status = 'POSTED') = (posted_at IS NOT NULL)`)
@Check(
  'chk_transactions_failure_code',
  `(status IN ('FAILED', 'BLOCKED')) = (failure_code IS NOT NULL)`,
)
export class Transaction {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_transactions',
  })
  id: string;

  /** Public identifier for receipts and support. */
  @Column({ type: 'varchar', length: 20 })
  reference: string;

  @Column({ type: 'varchar', length: 20 })
  type: TransactionType;

  @Column({ type: 'varchar', length: 20 })
  status: TransactionStatus;

  /** The wallet that pays. Null for deposits. */
  @Column({ name: 'source_wallet_id', type: 'uuid', nullable: true })
  sourceWalletId: string | null;

  @ManyToOne(() => Wallet, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'source_wallet_id',
    foreignKeyConstraintName: 'fk_transactions_source_wallet',
  })
  sourceWallet?: Wallet | null;

  /** The wallet that receives. Null for withdrawals. */
  @Column({ name: 'destination_wallet_id', type: 'uuid', nullable: true })
  destinationWalletId: string | null;

  @ManyToOne(() => Wallet, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'destination_wallet_id',
    foreignKeyConstraintName: 'fk_transactions_destination_wallet',
  })
  destinationWallet?: Wallet | null;

  @Column({ name: 'initiated_by_user_id', type: 'uuid' })
  initiatedByUserId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'initiated_by_user_id',
    foreignKeyConstraintName: 'fk_transactions_initiated_by',
  })
  initiatedByUser?: User;

  @Column({ name: 'amount_paise', type: 'bigint', transformer: paiseTransformer })
  amountPaise: bigint;

  @Column({ type: 'varchar', length: 3, default: CURRENCY })
  currency: Currency;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  /** Machine-readable reason. Set only for FAILED and BLOCKED. */
  @Column({ name: 'failure_code', type: 'varchar', length: 64, nullable: true })
  failureCode: string | null;

  /** The original transaction that a REVERSAL compensates. */
  @Column({ name: 'reverses_transaction_id', type: 'uuid', nullable: true })
  reversesTransactionId: string | null;

  @ManyToOne(() => Transaction, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'reverses_transaction_id',
    foreignKeyConstraintName: 'fk_transactions_reverses',
  })
  reversesTransaction?: Transaction | null;

  @Column({ name: 'posted_at', type: 'timestamptz', nullable: true })
  postedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

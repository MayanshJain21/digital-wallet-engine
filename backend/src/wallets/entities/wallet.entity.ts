import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CURRENCY, type Currency } from '../../common/currency';
import { paiseTransformer } from '../../common/money/paise';
import { User } from '../../users/entities/user.entity';

/**
 * ACTIVE can become FROZEN or CLOSED, and FROZEN can become ACTIVE. CLOSED is final. A trigger
 * enforces this, along with an unchangeable owner, number and currency.
 */
export enum WalletStatus {
  Active = 'ACTIVE',
  Frozen = 'FROZEN',
  Closed = 'CLOSED',
}

@Entity('wallets')
@Unique('uq_wallets_user_id', ['userId'])
@Unique('uq_wallets_wallet_number', ['walletNumber'])
@Check('chk_wallets_wallet_number', `wallet_number ~ '^DW[0-9]{12}$'`)
@Check('chk_wallets_currency', `currency = 'INR'`)
@Check('chk_wallets_balance_non_negative', `balance_paise >= 0`)
@Check('chk_wallets_status', `status IN ('ACTIVE', 'FROZEN', 'CLOSED')`)
@Check('chk_wallets_closed_is_empty', `status <> 'CLOSED' OR balance_paise = 0`)
export class Wallet {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_wallets',
  })
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** One wallet per user, enforced by uq_wallets_user_id. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_wallets_user' })
  user?: User;

  /** Public identifier used to address transfers. */
  @Column({ name: 'wallet_number', type: 'varchar', length: 14 })
  walletNumber: string;

  @Column({ type: 'varchar', length: 3, default: CURRENCY })
  currency: Currency;

  /** Must always equal the credits minus debits of the wallet's ledger account. */
  @Column({ name: 'balance_paise', type: 'bigint', default: 0, transformer: paiseTransformer })
  balancePaise: bigint;

  @Column({ type: 'varchar', length: 20, default: WalletStatus.Active })
  status: WalletStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

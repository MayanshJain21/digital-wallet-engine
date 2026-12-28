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
import { CURRENCY, type Currency } from '../../common/currency';
import { Wallet } from '../../wallets/entities/wallet.entity';
import { EntryDirection } from './entry-direction';

export enum LedgerAccountType {
  Customer = 'CUSTOMER',
  System = 'SYSTEM',
}

export enum SystemAccountCode {
  DepositClearing = 'DEPOSIT_CLEARING',
  WithdrawalClearing = 'WITHDRAWAL_CLEARING',
}

/** System accounts are created by the migration. Balances are derived from entries, not stored. */
@Entity('ledger_accounts')
@Unique('uq_ledger_accounts_wallet_id', ['walletId'])
@Unique('uq_ledger_accounts_system_code', ['systemCode'])
@Check('chk_ledger_accounts_currency', `currency = 'INR'`)
@Check(
  'chk_ledger_accounts_shape',
  `(type = 'CUSTOMER' AND wallet_id IS NOT NULL AND system_code IS NULL AND normal_balance = 'CREDIT')
   OR (type = 'SYSTEM' AND wallet_id IS NULL AND system_code IS NOT NULL
       AND (system_code, normal_balance) IN (('DEPOSIT_CLEARING', 'DEBIT'), ('WITHDRAWAL_CLEARING', 'CREDIT')))`,
)
export class LedgerAccount {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_ledger_accounts',
  })
  id: string;

  @Column({ type: 'varchar', length: 20 })
  type: LedgerAccountType;

  /** Set for customer accounts only. */
  @Column({ name: 'wallet_id', type: 'uuid', nullable: true })
  walletId: string | null;

  @ManyToOne(() => Wallet, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'wallet_id', foreignKeyConstraintName: 'fk_ledger_accounts_wallet' })
  wallet?: Wallet | null;

  /** Set for system accounts only. */
  @Column({ name: 'system_code', type: 'varchar', length: 40, nullable: true })
  systemCode: SystemAccountCode | null;

  /** The side that increases this account's balance. */
  @Column({ name: 'normal_balance', type: 'varchar', length: 6 })
  normalBalance: EntryDirection;

  @Column({ type: 'varchar', length: 3, default: CURRENCY })
  currency: Currency;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

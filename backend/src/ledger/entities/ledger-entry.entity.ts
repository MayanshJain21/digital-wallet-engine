import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
} from 'typeorm';
import { paiseTransformer } from '../../common/money/paise';
import { Transaction } from '../../transactions/entities/transaction.entity';
import { EntryDirection } from './entry-direction';
import { LedgerAccount } from './ledger-account.entity';

/**
 * Append-only. Triggers reject UPDATE, DELETE and TRUNCATE, and verify at commit that the entries
 * of each transaction balance.
 */
@Entity('ledger_entries')
@Unique('uq_ledger_entries_transaction_account', ['transactionId', 'ledgerAccountId'])
@Unique('uq_ledger_entries_entry_number', ['entryNumber'])
@Index('idx_ledger_entries_account_entry_number', ['ledgerAccountId', 'entryNumber'])
@Check('chk_ledger_entries_direction', `direction IN ('DEBIT', 'CREDIT')`)
@Check('chk_ledger_entries_amount', `amount_paise > 0`)
export class LedgerEntry {
  @PrimaryColumn({
    type: 'uuid',
    default: () => 'uuidv7()',
    primaryKeyConstraintName: 'pk_ledger_entries',
  })
  id: string;

  /** Database-assigned. Orders an account's entries, because its wallet is locked while posting. */
  @Column({
    name: 'entry_number',
    type: 'bigint',
    generated: 'identity',
    generatedIdentity: 'ALWAYS',
    insert: false,
    update: false,
  })
  entryNumber: string;

  @Column({ name: 'transaction_id', type: 'uuid', update: false })
  transactionId: string;

  @ManyToOne(() => Transaction, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'transaction_id',
    foreignKeyConstraintName: 'fk_ledger_entries_transaction',
  })
  transaction?: Transaction;

  @Column({ name: 'ledger_account_id', type: 'uuid', update: false })
  ledgerAccountId: string;

  @ManyToOne(() => LedgerAccount, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'ledger_account_id',
    foreignKeyConstraintName: 'fk_ledger_entries_account',
  })
  ledgerAccount?: LedgerAccount;

  @Column({ type: 'varchar', length: 6, update: false })
  direction: EntryDirection;

  @Column({ name: 'amount_paise', type: 'bigint', transformer: paiseTransformer, update: false })
  amountPaise: bigint;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'clock_timestamp()',
    update: false,
  })
  createdAt: Date;
}

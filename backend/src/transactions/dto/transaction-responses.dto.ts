import { ApiProperty } from '@nestjs/swagger';
import { CURRENCY, type Currency } from '../../common/currency';
import { EntryDirection } from '../../ledger/entities/entry-direction';
import {
  type Transaction,
  TransactionStatus,
  TransactionType,
} from '../entities/transaction.entity';

export class TransactionResponse {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TXN-7K2M9QX4T0BWZ3HD', description: 'Quote this to support' })
  reference: string;

  @ApiProperty({ enum: TransactionType })
  type: TransactionType;

  @ApiProperty({
    enum: TransactionStatus,
    description: 'Only POSTED transactions have moved money.',
  })
  status: TransactionStatus;

  @ApiProperty({
    enum: EntryDirection,
    description: 'Effect on your wallet: CREDIT adds money and DEBIT takes it away.',
  })
  direction: EntryDirection;

  @ApiProperty({
    type: String,
    example: '50000',
    description: 'Whole paise as a decimal string. "50000" is ₹500.00.',
  })
  amountMinor: string;

  @ApiProperty({ enum: [CURRENCY] })
  currency: Currency;

  @ApiProperty({ type: String, nullable: true, example: 'Simulated deposit' })
  description: string | null;

  @ApiProperty({ enum: [true], description: 'Always true: no real money is ever moved.' })
  simulated: true;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  postedAt: string | null;

  static from(transaction: Transaction, walletId: string): TransactionResponse {
    return {
      id: transaction.id,
      reference: transaction.reference,
      type: transaction.type,
      status: transaction.status,
      direction:
        transaction.destinationWalletId === walletId ? EntryDirection.Credit : EntryDirection.Debit,
      amountMinor: transaction.amountPaise.toString(),
      currency: transaction.currency,
      description: transaction.description,
      simulated: true,
      createdAt: transaction.createdAt.toISOString(),
      postedAt: transaction.postedAt?.toISOString() ?? null,
    };
  }
}

export class DepositResponse extends TransactionResponse {
  @ApiProperty({
    type: String,
    example: '150000',
    description:
      'Wallet balance right after this deposit, in paise. A replay returns the same value.',
  })
  resultingBalanceMinor: string;
}

export class TransactionPage {
  @ApiProperty({ type: [TransactionResponse] })
  items: TransactionResponse[];

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Pass as "cursor" to get the next page. Null on the last page.',
  })
  nextCursor: string | null;
}

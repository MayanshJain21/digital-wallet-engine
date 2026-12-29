import { IsTransactionAmount } from '../transaction-limits';

export class WithdrawalRequest {
  @IsTransactionAmount()
  amountMinor: string;
}

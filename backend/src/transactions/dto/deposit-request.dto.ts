import { IsTransactionAmount } from '../transaction-limits';

export class DepositRequest {
  @IsTransactionAmount()
  amountMinor: string;
}

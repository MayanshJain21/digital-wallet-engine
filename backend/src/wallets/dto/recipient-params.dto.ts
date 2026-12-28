import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { WALLET_NUMBER_PATTERN } from '../wallet-number.generator';

export class RecipientParams {
  @ApiProperty({ pattern: WALLET_NUMBER_PATTERN.source, example: 'DW004217783095' })
  @Matches(WALLET_NUMBER_PATTERN, { message: 'walletNumber must be DW followed by 12 digits' })
  walletNumber: string;
}

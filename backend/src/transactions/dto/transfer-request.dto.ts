import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { WALLET_NUMBER_PATTERN } from '../../wallets/wallet-number.generator';
import { IsTransactionAmount } from '../transaction-limits';

export const TRANSFER_NOTE_MAX_LENGTH = 140;

export class TransferRequest {
  @ApiProperty({
    pattern: WALLET_NUMBER_PATTERN.source,
    example: 'DW004217783095',
    description: 'The public wallet number of the recipient',
  })
  @Matches(WALLET_NUMBER_PATTERN, {
    message: 'recipientWalletIdentifier must be DW followed by 12 digits',
  })
  recipientWalletIdentifier: string;

  @IsTransactionAmount()
  amountMinor: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: TRANSFER_NOTE_MAX_LENGTH,
    example: 'Dinner on Friday',
    description: 'A note that both customers can see',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(TRANSFER_NOTE_MAX_LENGTH)
  @Matches(/^[^\p{Cc}<>]*$/u, { message: 'description contains characters that are not allowed' })
  description?: string | null;
}

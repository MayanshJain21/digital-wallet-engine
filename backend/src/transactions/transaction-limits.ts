import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { ValidateBy } from 'class-validator';
import { parseAmountPaise } from '../common/money/paise';

/** ₹1 to ₹1,00,000 for one transaction. */
export const MIN_TRANSACTION_PAISE = 100n;
export const MAX_TRANSACTION_PAISE = 10_000_000n;

/** ₹1 crore. Far below the BIGINT limit, so adding a permitted amount can never overflow. */
export const MAX_WALLET_BALANCE_PAISE = 1_000_000_000n;

function isTransactionAmount(value: unknown): boolean {
  try {
    const amount = parseAmountPaise(value);
    return amount >= MIN_TRANSACTION_PAISE && amount <= MAX_TRANSACTION_PAISE;
  } catch {
    return false;
  }
}

/** Validates an amount in paise sent as a decimal string. */
export function IsTransactionAmount(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      type: String,
      pattern: '^[1-9][0-9]*$',
      example: '50000',
      description: `Whole paise as a decimal string, from ${MIN_TRANSACTION_PAISE} to ${MAX_TRANSACTION_PAISE}. "50000" is ₹500.00.`,
    }),
    ValidateBy({
      name: 'isTransactionAmount',
      validator: {
        validate: isTransactionAmount,
        defaultMessage: (args) =>
          `${args?.property} must be a string of whole paise from ${MIN_TRANSACTION_PAISE} to ${MAX_TRANSACTION_PAISE}`,
      },
    }),
  );
}

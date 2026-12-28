import type { ValueTransformer } from 'typeorm';

export const MIN_AMOUNT_PAISE = 1n;

/**
 * Hard ceiling for one transaction (₹100 crore), also enforced by a database constraint.
 * Business limits are lower and configurable; this only guards against absurd input.
 */
export const MAX_AMOUNT_PAISE = 100_000_000_000n;

const CANONICAL_INTEGER = /^[1-9][0-9]{0,11}$/;

/**
 * Parses a client-supplied amount. Only canonical decimal strings are accepted: JSON numbers,
 * signs, decimals, exponents, whitespace and leading zeros are all rejected.
 */
export function parseAmountPaise(value: unknown): bigint {
  if (typeof value === 'string' && CANONICAL_INTEGER.test(value)) {
    const amount = BigInt(value);
    if (amount >= MIN_AMOUNT_PAISE && amount <= MAX_AMOUNT_PAISE) return amount;
  }
  throw new RangeError(
    `Amount must be a whole number of paise from ${MIN_AMOUNT_PAISE} to ${MAX_AMOUNT_PAISE}, sent as a string`,
  );
}

/** Maps BIGINT columns to bigint. The driver returns strings, so no precision is lost. */
export const paiseTransformer: ValueTransformer = {
  to: (value: bigint | null | undefined) => value?.toString() ?? value,
  from: (value: string | null) => (value === null ? null : BigInt(value)),
};

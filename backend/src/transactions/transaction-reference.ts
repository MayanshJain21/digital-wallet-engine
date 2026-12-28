import { randomBytes } from 'node:crypto';

/** Crockford Base32: no I, L, O or U, so a reference survives being read aloud. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 80 random bits. A collision is practically impossible, and the database would reject it. */
export function generateTransactionReference(): string {
  const characters = [...randomBytes(16)].map((byte) => ALPHABET.charAt(byte % 32));
  return `TXN-${characters.join('')}`;
}

import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export const WALLET_NUMBER_PATTERN = /^DW[0-9]{12}$/;

/** Random rather than sequential, so that a number reveals nothing about its neighbours. */
@Injectable()
export class WalletNumberGenerator {
  next(): string {
    return `DW${String(randomInt(10 ** 12)).padStart(12, '0')}`;
  }
}

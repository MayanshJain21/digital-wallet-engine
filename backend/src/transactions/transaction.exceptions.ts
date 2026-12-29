import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { WalletStatus } from '../wallets/entities/wallet.entity';

export class TransactionNotFoundException extends NotFoundException {
  constructor() {
    super({ code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found' });
  }
}

export class SelfTransferException extends BadRequestException {
  constructor() {
    super({ code: 'SELF_TRANSFER', message: 'You cannot transfer money to your own wallet' });
  }
}

/**
 * Used when another customer's wallet is restricted or would exceed its balance limit. The sender
 * is not told which, because both are private to the recipient.
 */
export class RecipientUnavailableException extends ConflictException {
  constructor() {
    super({
      code: 'RECIPIENT_UNAVAILABLE',
      message: 'The recipient cannot receive this transfer',
    });
  }
}

export class WalletNotActiveException extends ConflictException {
  constructor(status: WalletStatus) {
    super(
      status === WalletStatus.Frozen
        ? { code: 'WALLET_FROZEN', message: 'The wallet is frozen' }
        : { code: 'WALLET_CLOSED', message: 'The wallet is closed' },
    );
  }
}

export class InsufficientFundsException extends ConflictException {
  constructor() {
    super({ code: 'INSUFFICIENT_FUNDS', message: 'The wallet balance is too low' });
  }
}

export class BalanceLimitExceededException extends ConflictException {
  constructor() {
    super({
      code: 'BALANCE_LIMIT_EXCEEDED',
      message: 'The wallet balance would exceed the maximum allowed',
    });
  }
}

import { ConflictException, NotFoundException } from '@nestjs/common';
import { WalletStatus } from '../wallets/entities/wallet.entity';

export class TransactionNotFoundException extends NotFoundException {
  constructor() {
    super({ code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found' });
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

import { NotFoundException } from '@nestjs/common';

export class WalletNotFoundException extends NotFoundException {
  constructor() {
    super({ code: 'WALLET_NOT_FOUND', message: 'You do not have a wallet' });
  }
}

/** Used for every reason a recipient is unavailable, so the reason stays private. */
export class RecipientNotFoundException extends NotFoundException {
  constructor() {
    super({ code: 'RECIPIENT_NOT_FOUND', message: 'No recipient has this wallet number' });
  }
}

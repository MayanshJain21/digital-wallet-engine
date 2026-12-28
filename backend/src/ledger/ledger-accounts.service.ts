import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { EntryDirection } from './entities/entry-direction';
import { LedgerAccount, LedgerAccountType } from './entities/ledger-account.entity';

@Injectable()
export class LedgerAccountsService {
  /** Opens the account that records a wallet's entries. Does nothing if it is already open. */
  async openCustomerAccount(manager: EntityManager, walletId: string): Promise<void> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(LedgerAccount)
      .values({
        type: LedgerAccountType.Customer,
        walletId,
        normalBalance: EntryDirection.Credit,
      })
      .orIgnore()
      .execute();
  }
}

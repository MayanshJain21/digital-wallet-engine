import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { EntryDirection } from './entities/entry-direction';
import { LedgerAccount, type SystemAccountCode } from './entities/ledger-account.entity';
import { LedgerEntry } from './entities/ledger-entry.entity';

/** Either a customer's wallet or one of the platform's own accounts. */
export type LedgerParty = { walletId: string } | { system: SystemAccountCode };

export interface LedgerPosting {
  transactionId: string;
  amountPaise: bigint;
  debit: LedgerParty;
  credit: LedgerParty;
}

/** Append-only by design: there is no method to change or remove an entry. */
@Injectable()
export class LedgerService {
  /**
   * Records one debit and one credit of the same amount, so a posting is balanced by construction.
   * Must run inside the transaction that also creates the transaction record.
   */
  async record(manager: EntityManager, posting: LedgerPosting): Promise<void> {
    const { transactionId, amountPaise } = posting;
    if (amountPaise <= 0n) throw new RangeError('Ledger entries must have a positive amount');

    const debitAccountId = await this.findAccountId(manager, posting.debit);
    const creditAccountId = await this.findAccountId(manager, posting.credit);

    await manager.insert(LedgerEntry, [
      {
        transactionId,
        ledgerAccountId: debitAccountId,
        direction: EntryDirection.Debit,
        amountPaise,
      },
      {
        transactionId,
        ledgerAccountId: creditAccountId,
        direction: EntryDirection.Credit,
        amountPaise,
      },
    ]);
  }

  private async findAccountId(manager: EntityManager, party: LedgerParty): Promise<string> {
    const account = await manager.findOneOrFail(LedgerAccount, {
      select: { id: true },
      where: 'system' in party ? { systemCode: party.system } : { walletId: party.walletId },
    });
    return account.id;
  }
}

import { Module } from '@nestjs/common';
import { LedgerAccountsService } from './ledger-accounts.service';
import { LedgerService } from './ledger.service';

@Module({
  providers: [LedgerAccountsService, LedgerService],
  exports: [LedgerAccountsService, LedgerService],
})
export class LedgerModule {}

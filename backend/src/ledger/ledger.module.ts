import { Module } from '@nestjs/common';
import { LedgerAccountsService } from './ledger-accounts.service';

@Module({ providers: [LedgerAccountsService], exports: [LedgerAccountsService] })
export class LedgerModule {}

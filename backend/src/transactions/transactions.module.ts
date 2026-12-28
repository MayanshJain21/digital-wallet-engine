import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { LedgerModule } from '../ledger/ledger.module';
import { WalletsModule } from '../wallets/wallets.module';
import { PostingService } from './posting.service';
import { TransactionsController } from './transactions.controller';
import { TransactionsService } from './transactions.service';

@Module({
  imports: [IdempotencyModule, LedgerModule, WalletsModule],
  controllers: [TransactionsController],
  providers: [TransactionsService, PostingService],
})
export class TransactionsModule {}

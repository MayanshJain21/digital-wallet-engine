import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { WalletNumberGenerator } from './wallet-number.generator';
import { WalletsController } from './wallets.controller';
import { WalletsService } from './wallets.service';

@Module({
  imports: [LedgerModule],
  controllers: [WalletsController],
  providers: [WalletsService, WalletNumberGenerator],
  exports: [WalletsService],
})
export class WalletsModule {}

import { LedgerAccountsService } from '../ledger/ledger-accounts.service';
import { WalletNumberGenerator } from '../wallets/wallet-number.generator';
import { WalletsService } from '../wallets/wallets.service';
import { runWithDatabase } from './run-with-database';

/** Usage: npm run wallets:backfill */
void runWithDatabase(async (dataSource) => {
  const wallets = new WalletsService(
    dataSource,
    new LedgerAccountsService(),
    new WalletNumberGenerator(),
  );
  return `Wallets completed: ${await wallets.backfill()}`;
});

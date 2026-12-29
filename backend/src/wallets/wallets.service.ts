import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In, Not } from 'typeorm';
import { LedgerAccountsService } from '../ledger/ledger-accounts.service';
import { RoleName } from '../users/entities/role.entity';
import { UserStatus } from '../users/entities/user.entity';
import { Wallet, WalletStatus } from './entities/wallet.entity';
import { WalletNumberGenerator } from './wallet-number.generator';
import { RecipientNotFoundException, WalletNotFoundException } from './wallet.exceptions';

/** What one customer may learn about another. The name is abbreviated before it is returned. */
export interface WalletHolder {
  walletId: string;
  walletNumber: string;
  fullName: string;
}

const HOLDER_COLUMNS = {
  id: true,
  walletNumber: true,
  user: { id: true, fullName: true },
} as const;

const NUMBER_ATTEMPTS = 5;
const BACKFILL_BATCH_SIZE = 500;

@Injectable()
export class WalletsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ledgerAccounts: LedgerAccountsService,
    private readonly numbers: WalletNumberGenerator,
  ) {}

  /**
   * Ensures that a user has a wallet with a ledger account, inside the caller's transaction.
   * Safe to repeat and to run concurrently: the unique constraints decide which call creates it.
   */
  async provision(manager: EntityManager, userId: string): Promise<Wallet> {
    for (let attempt = 0; attempt < NUMBER_ATTEMPTS; attempt += 1) {
      // The balance is not set here: the column default is zero, and a trigger allows nothing else.
      await manager
        .createQueryBuilder()
        .insert()
        .into(Wallet)
        .values({ userId, walletNumber: this.numbers.next() })
        .orIgnore()
        .execute();

      const wallet = await manager.findOneBy(Wallet, { userId });
      if (wallet) {
        await this.ledgerAccounts.openCustomerAccount(manager, wallet.id);
        return wallet;
      }
      // Nothing was inserted and the user has no wallet, so the number belongs to someone else.
    }
    throw new Error(`No free wallet number found in ${NUMBER_ATTEMPTS} attempts`);
  }

  /** Provisions customers who registered before wallets existed. Returns how many were completed. */
  async backfill(): Promise<number> {
    let completed = 0;
    for (;;) {
      const users = await this.dataSource.query<{ id: string }[]>(
        `SELECT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id AND r.name = $1
           LEFT JOIN wallets w ON w.user_id = u.id
           LEFT JOIN ledger_accounts a ON a.wallet_id = w.id
          WHERE a.id IS NULL
          ORDER BY u.id
          LIMIT $2`,
        [RoleName.User, BACKFILL_BATCH_SIZE],
      );
      if (users.length === 0) return completed;

      // One transaction per user, so an interrupted run keeps its progress.
      for (const { id } of users) {
        await this.dataSource.transaction((manager) => this.provision(manager, id));
        completed += 1;
      }
    }
  }

  /** Pass the manager of an active transaction to read inside it. */
  async getByOwner(userId: string, manager = this.dataSource.manager): Promise<Wallet> {
    const wallet = await manager.findOneBy(Wallet, { userId });
    if (!wallet) throw new WalletNotFoundException();
    return wallet;
  }

  /** Finds a wallet that can be named as a recipient. Closed wallets and inactive owners cannot. */
  async findRecipient(
    walletNumber: string,
    manager = this.dataSource.manager,
  ): Promise<WalletHolder> {
    const wallet = await manager.findOne(Wallet, {
      select: HOLDER_COLUMNS,
      where: {
        walletNumber,
        status: Not(WalletStatus.Closed),
        user: { status: UserStatus.Active },
      },
      relations: { user: true },
    });
    if (!wallet?.user) throw new RecipientNotFoundException();
    return toHolder(wallet, wallet.user.fullName);
  }

  /** Names the other side of past transactions, whatever the current status of their wallets. */
  async findHolders(walletIds: string[]): Promise<ReadonlyMap<string, WalletHolder>> {
    if (walletIds.length === 0) return new Map();
    const wallets = await this.dataSource.getRepository(Wallet).find({
      select: HOLDER_COLUMNS,
      where: { id: In(walletIds) },
      relations: { user: true },
    });
    return new Map(
      wallets.map((wallet) => [wallet.id, toHolder(wallet, wallet.user?.fullName ?? '')]),
    );
  }
}

function toHolder(wallet: Wallet, fullName: string): WalletHolder {
  return { walletId: wallet.id, walletNumber: wallet.walletNumber, fullName };
}

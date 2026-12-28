import type { DataSource } from 'typeorm';
import { LedgerAccount } from '../../src/ledger/entities/ledger-account.entity';
import { LedgerAccountsService } from '../../src/ledger/ledger-accounts.service';
import { RoleName } from '../../src/users/entities/role.entity';
import { UsersService } from '../../src/users/users.service';
import { Wallet } from '../../src/wallets/entities/wallet.entity';
import { WalletNumberGenerator } from '../../src/wallets/wallet-number.generator';
import { WalletsService } from '../../src/wallets/wallets.service';
import { waitForLockWaiters } from '../support/lock-waiters';
import { createTestDatabase } from '../support/test-database';

describe('wallet provisioning', () => {
  let db: DataSource;
  let wallets: WalletsService;
  const numbers = new WalletNumberGenerator();
  const ledgerAccounts = new LedgerAccountsService();
  let sequence = 0;

  beforeEach(async () => {
    db = await createTestDatabase();
    await db.runMigrations();
    wallets = new WalletsService(db, ledgerAccounts, numbers);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.destroy();
  });

  /** A user from before wallets existed. */
  async function createUser(role = RoleName.User): Promise<string> {
    sequence += 1;
    const user = await db.transaction((manager) =>
      new UsersService(db).create(
        manager,
        { email: `user${sequence}@example.com`, fullName: 'Test User', passwordHash: 'hash' },
        role,
      ),
    );
    return user.id;
  }

  const provision = (userId: string) =>
    db.transaction((manager) => wallets.provision(manager, userId));

  async function expectOneCompleteWallet(userId: string): Promise<void> {
    const owned = await db.getRepository(Wallet).findBy({ userId });
    expect(owned).toHaveLength(1);
    expect(owned[0]).toMatchObject({ balancePaise: 0n, currency: 'INR', status: 'ACTIVE' });
    expect(await db.getRepository(LedgerAccount).findBy({ walletId: owned[0]?.id })).toEqual([
      expect.objectContaining({ type: 'CUSTOMER', normalBalance: 'CREDIT', systemCode: null }),
    ]);
  }

  it('returns the existing wallet when repeated', async () => {
    const userId = await createUser();
    const first = await provision(userId);
    const second = await provision(userId);

    expect(second).toEqual(first);
    await expectOneCompleteWallet(userId);
  });

  it.each(['commits', 'rolls back'])(
    'creates one wallet when a concurrent attempt %s',
    async (ending) => {
      const userId = await createUser();
      const first = db.createQueryRunner();
      await first.startTransaction();
      let second: Promise<Wallet>;
      try {
        await wallets.provision(first.manager, userId);
        second = provision(userId);
        await waitForLockWaiters(db, 'INSERT INTO "wallets"%', 1);
      } finally {
        if (ending === 'commits') await first.commitTransaction();
        else await first.rollbackTransaction();
        await first.release();
      }

      expect((await second).userId).toBe(userId);
      await expectOneCompleteWallet(userId);
    },
  );

  it('chooses another number when one is taken, and gives up eventually', async () => {
    const taken = (await provision(await createUser())).walletNumber;
    const userId = await createUser();

    const next = jest.spyOn(numbers, 'next').mockReturnValue(taken);
    await expect(provision(userId)).rejects.toThrow('No free wallet number');
    next.mockReset().mockReturnValueOnce(taken).mockReturnValueOnce('DW000000000042');

    expect((await provision(userId)).walletNumber).toBe('DW000000000042');
  });

  it('backfills only customers who need it, and repeats safely', async () => {
    const [missing, partial, complete, admin] = [
      await createUser(),
      await createUser(),
      await createUser(),
      await createUser(RoleName.Admin),
    ];
    await db.getRepository(Wallet).insert({ userId: partial, walletNumber: 'DW000000000001' });
    const untouched = await provision(complete);

    expect(await wallets.backfill()).toBe(2);
    expect(await wallets.backfill()).toBe(0);

    for (const userId of [missing, partial, complete]) await expectOneCompleteWallet(userId);
    expect((await db.getRepository(Wallet).findOneByOrFail({ userId: partial })).walletNumber).toBe(
      'DW000000000001',
    );
    expect(await db.getRepository(Wallet).findOneBy({ userId: complete })).toEqual(untouched);
    expect(await db.getRepository(Wallet).countBy({ userId: admin })).toBe(0);
  });

  it('survives several backfills running at once', async () => {
    const users = [await createUser(), await createUser(), await createUser()];

    await Promise.all([wallets.backfill(), wallets.backfill(), wallets.backfill()]);

    for (const userId of users) await expectOneCompleteWallet(userId);
  });

  it('generates numbers in the public format', () => {
    for (let i = 0; i < 100; i += 1) expect(numbers.next()).toMatch(/^DW\d{12}$/);
  });
});

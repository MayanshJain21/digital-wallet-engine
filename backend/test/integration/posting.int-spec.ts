import type { DataSource } from 'typeorm';
import { SystemAccountCode } from '../../src/ledger/entities/ledger-account.entity';
import { LedgerEntry } from '../../src/ledger/entities/ledger-entry.entity';
import { LedgerAccountsService } from '../../src/ledger/ledger-accounts.service';
import { type LedgerParty, LedgerService } from '../../src/ledger/ledger.service';
import { TransactionType } from '../../src/transactions/entities/transaction.entity';
import { PostingService } from '../../src/transactions/posting.service';
import { RoleName } from '../../src/users/entities/role.entity';
import { UsersService } from '../../src/users/users.service';
import { WalletNumberGenerator } from '../../src/wallets/wallet-number.generator';
import { WalletsService } from '../../src/wallets/wallets.service';
import { expectBalances } from '../support/ledger-assertions';
import { createTestDatabase } from '../support/test-database';

/** Checks the engine that later operations will reuse, including rules deposits cannot reach. */
describe('posting service', () => {
  let db: DataSource;
  let wallets: WalletsService;
  const ledger = new LedgerService();
  const posting = new PostingService(ledger);
  const outside: LedgerParty = { system: SystemAccountCode.DepositClearing };
  let sequence = 0;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.runMigrations();
    wallets = new WalletsService(db, new LedgerAccountsService(), new WalletNumberGenerator());
  });

  afterAll(() => db.destroy());

  async function createWallet(balance = 0n): Promise<{ userId: string; walletId: string }> {
    sequence += 1;
    const owner = await db.transaction(async (manager) => {
      const user = await new UsersService(db).create(
        manager,
        { email: `user${sequence}@example.com`, fullName: 'Test', passwordHash: 'hash' },
        RoleName.User,
      );
      return { userId: user.id, walletId: (await wallets.provision(manager, user.id)).id };
    });
    if (balance > 0n) {
      await post(TransactionType.Deposit, owner.userId, balance, outside, owner);
    }
    return owner;
  }

  const post = (
    type: TransactionType,
    initiatedByUserId: string,
    amountPaise: bigint,
    from: LedgerParty,
    to: LedgerParty,
  ) =>
    db.transaction((manager) =>
      posting.post(manager, {
        type,
        initiatedByUserId,
        amountPaise,
        from: 'walletId' in from ? { walletId: from.walletId } : from,
        to: 'walletId' in to ? { walletId: to.walletId } : to,
        description: null,
      }),
    );

  it('refuses to run outside a database transaction', async () => {
    const owner = await createWallet();

    await expect(
      posting.post(db.manager, {
        type: TransactionType.Deposit,
        initiatedByUserId: owner.userId,
        amountPaise: 100n,
        from: outside,
        to: { walletId: owner.walletId },
        description: null,
      }),
    ).rejects.toThrow('active database transaction');
  });

  it('never lets a balance go below zero', async () => {
    const [payer, payee] = [await createWallet(100n), await createWallet()];

    await expect(
      post(TransactionType.Transfer, payer.userId, 101n, payer, payee),
    ).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_FUNDS' } });
    await post(TransactionType.Transfer, payer.userId, 100n, payer, payee);
    await expectBalances(db, { [payer.walletId]: 0n, [payee.walletId]: 100n });
  });

  it('refuses the same wallet on both sides and amounts that are not positive', async () => {
    const owner = await createWallet(100n);

    await expect(post(TransactionType.Transfer, owner.userId, 1n, owner, owner)).rejects.toThrow(
      'two different parties',
    );
    for (const amount of [0n, -1n]) {
      await expect(
        post(TransactionType.Deposit, owner.userId, amount, outside, owner),
      ).rejects.toThrow('chk_transactions_amount');
      await expect(
        ledger.record(db.manager, {
          transactionId: owner.walletId,
          amountPaise: amount,
          debit: outside,
          credit: owner,
        }),
      ).rejects.toThrow('positive amount');
    }
    await expectBalances(db, { [owner.walletId]: 100n });
  });

  it('completes opposing postings without deadlock and conserves money', async () => {
    const [a, b] = [await createWallet(10_000n), await createWallet(10_000n)];

    await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        index % 2 === 0
          ? post(TransactionType.Transfer, a.userId, 10n, a, b)
          : post(TransactionType.Transfer, b.userId, 7n, b, a),
      ),
    );

    await expectBalances(db, { [a.walletId]: 9_940n, [b.walletId]: 10_060n });
  });

  it('keeps total debits and credits equal across the ledger', async () => {
    const [totals] = await db.query<{ debits: string; credits: string }[]>(
      `SELECT sum(amount_paise) FILTER (WHERE direction = 'DEBIT') AS debits,
              sum(amount_paise) FILTER (WHERE direction = 'CREDIT') AS credits FROM ledger_entries`,
    );
    expect(BigInt(totals?.debits ?? 0)).toBeGreaterThan(0n);
    expect(totals?.debits).toBe(totals?.credits);
  });

  it('gives the ORM no way to update an entry', async () => {
    await createWallet(100n);
    const [entry] = await db.getRepository(LedgerEntry).find({ take: 1 });

    await expect(
      db.getRepository(LedgerEntry).update(entry?.id ?? '', { amountPaise: 1n }),
    ).rejects.toThrow();
    expect(await db.getRepository(LedgerEntry).findOneBy({ id: entry?.id })).toEqual(entry);
  });
});

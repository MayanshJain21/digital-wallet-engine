import type { DataSource, EntityManager } from 'typeorm';
import {
  IdempotencyKey,
  IdempotentOperation,
} from '../../src/idempotency/entities/idempotency-key.entity';
import { EntryDirection } from '../../src/ledger/entities/entry-direction';
import {
  LedgerAccount,
  LedgerAccountType,
  SystemAccountCode,
} from '../../src/ledger/entities/ledger-account.entity';
import { LedgerEntry } from '../../src/ledger/entities/ledger-entry.entity';
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../../src/transactions/entities/transaction.entity';
import { generateTransactionReference } from '../../src/transactions/transaction-reference';
import { User } from '../../src/users/entities/user.entity';
import { Wallet, WalletStatus } from '../../src/wallets/entities/wallet.entity';
import { createTestDatabase } from '../support/test-database';

const { Debit, Credit } = EntryDirection;

describe('database schema', () => {
  let db: DataSource;
  let sequence = 0;
  let depositClearingId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.runMigrations();
    const clearing = await db
      .getRepository(LedgerAccount)
      .findOneByOrFail({ systemCode: SystemAccountCode.DepositClearing });
    depositClearingId = clearing.id;
  });

  afterAll(() => db.destroy());

  async function createUser(): Promise<User> {
    sequence += 1;
    return db
      .getRepository(User)
      .save({ email: `user${sequence}@example.com`, passwordHash: 'hash', fullName: 'Test User' });
  }

  async function createWallet(): Promise<{ user: User; wallet: Wallet; account: LedgerAccount }> {
    const user = await createUser();
    const wallet = await db.getRepository(Wallet).save({
      userId: user.id,
      walletNumber: `DW${String(sequence).padStart(12, '0')}`,
    });
    const account = await db.getRepository(LedgerAccount).save({
      type: LedgerAccountType.Customer,
      walletId: wallet.id,
      normalBalance: Credit,
    });
    return { user, wallet, account };
  }

  type Owner = Awaited<ReturnType<typeof createWallet>>;

  function depositRow(owner: Owner, amountPaise: bigint): Partial<Transaction> {
    return {
      reference: generateTransactionReference(),
      type: TransactionType.Deposit,
      status: TransactionStatus.Posted,
      destinationWalletId: owner.wallet.id,
      initiatedByUserId: owner.user.id,
      amountPaise,
      postedAt: new Date(),
    };
  }

  async function insertEntries(
    manager: EntityManager,
    transactionId: string,
    entries: [accountId: string, direction: EntryDirection, amountPaise: bigint][],
  ): Promise<void> {
    await manager.insert(
      LedgerEntry,
      entries.map(([ledgerAccountId, direction, amountPaise]) => ({
        transactionId,
        ledgerAccountId,
        direction,
        amountPaise,
      })),
    );
  }

  /** Writes rows directly; the posting service arrives with the ledger feature. */
  async function postDeposit(owner: Owner, amountPaise: bigint): Promise<Transaction> {
    return db.transaction(async (manager) => {
      const transaction = await manager.save(Transaction, depositRow(owner, amountPaise));
      await insertEntries(manager, transaction.id, [
        [depositClearingId, Debit, amountPaise],
        [owner.account.id, Credit, amountPaise],
      ]);
      return transaction;
    });
  }

  describe('users and wallets', () => {
    it('generates time-ordered UUIDs and hides the password hash by default', async () => {
      const user = await createUser();
      const loaded = await db.getRepository(User).findOneByOrFail({ id: user.id });

      expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      expect(loaded.passwordHash).toBeUndefined();
      expect(loaded.createdAt).toBeInstanceOf(Date);
    });

    it('rejects duplicate and unnormalized emails', async () => {
      const { email } = await createUser();
      const insert = (value: string) =>
        db.getRepository(User).insert({ email: value, passwordHash: 'x', fullName: 'x' });

      await expect(insert(email)).rejects.toThrow('uq_users_email');
      await expect(insert('Mixed@Example.com')).rejects.toThrow('chk_users_email_normalized');
    });

    it('stores the full BIGINT range without losing precision', async () => {
      const { wallet } = await createWallet();
      const wallets = db.getRepository(Wallet);
      expect((await wallets.findOneByOrFail({ id: wallet.id })).balancePaise).toBe(0n);

      for (const value of [9_007_199_254_740_993n, 9_223_372_036_854_775_807n]) {
        await wallets.update(wallet.id, { balancePaise: value });
        expect((await wallets.findOneByOrFail({ id: wallet.id })).balancePaise).toBe(value);
      }
      await expect(
        wallets.update(wallet.id, { balancePaise: 9_223_372_036_854_775_808n }),
      ).rejects.toThrow('out of range');
    });

    it.each([
      ['chk_wallets_balance_non_negative', { balancePaise: -1n }],
      ['chk_wallets_status', { status: 'LOCKED' as WalletStatus }],
      ['chk_wallets_closed_is_empty', { status: WalletStatus.Closed, balancePaise: 1n }],
    ])('enforces %s', async (constraint, change) => {
      const { wallet } = await createWallet();

      await expect(db.getRepository(Wallet).update(wallet.id, change)).rejects.toThrow(constraint);
    });

    it('accepts only INR and well-formed wallet numbers', async () => {
      const { id: userId } = await createUser();
      const wallets = db.getRepository(Wallet);

      await expect(
        wallets.insert({ userId, walletNumber: 'DW666666666666', currency: 'USD' as 'INR' }),
      ).rejects.toThrow('chk_wallets_currency');
      await expect(wallets.insert({ userId, walletNumber: '123' })).rejects.toThrow(
        'chk_wallets_wallet_number',
      );
    });

    it('allows one wallet per user and keeps owners of wallets', async () => {
      const { user } = await createWallet();

      await expect(
        db.getRepository(Wallet).insert({ userId: user.id, walletNumber: 'DW999999999999' }),
      ).rejects.toThrow('uq_wallets_user_id');
      await expect(db.getRepository(User).delete(user.id)).rejects.toThrow('fk_wallets_user');
    });
  });

  describe('wallet lifecycle', () => {
    const { Active, Frozen, Closed } = WalletStatus;

    it.each([
      [Active, Frozen, true],
      [Active, Closed, true],
      [Frozen, Active, true],
      [Frozen, Closed, false],
      [Closed, Active, false],
      [Closed, Frozen, false],
    ])('%s to %s is allowed: %s', async (from, to, allowed) => {
      const { wallet } = await createWallet();
      const wallets = db.getRepository(Wallet);
      if (from !== Active) await wallets.update(wallet.id, { status: from });

      const change = wallets.update(wallet.id, { status: to });
      if (allowed) await expect(change).resolves.toMatchObject({ affected: 1 });
      else await expect(change).rejects.toThrow(/is closed|must be unfrozen/);
    });

    it('starts every wallet active with a zero balance', async () => {
      const user = await createUser();
      const wallet = { userId: user.id, walletNumber: 'DW888888888888' };

      for (const change of [{ balancePaise: 1n }, { status: Frozen }]) {
        await expect(db.getRepository(Wallet).insert({ ...wallet, ...change })).rejects.toThrow(
          'must be active with a zero balance',
        );
      }
    });

    it('never changes the owner or number', async () => {
      const { wallet } = await createWallet();
      const stranger = await createUser();

      for (const change of [{ userId: stranger.id }, { walletNumber: 'DW777777777777' }]) {
        await expect(db.getRepository(Wallet).update(wallet.id, change)).rejects.toThrow(
          'cannot be changed',
        );
      }
    });
  });

  describe('ledger accounts', () => {
    it('requires customer accounts to have a wallet and a credit balance', async () => {
      const accounts = db.getRepository(LedgerAccount);
      const { wallet } = await createWallet();

      await expect(
        accounts.insert({ type: LedgerAccountType.Customer, normalBalance: Credit }),
      ).rejects.toThrow('chk_ledger_accounts_shape');
      await expect(
        accounts.insert({
          type: LedgerAccountType.Customer,
          walletId: wallet.id,
          normalBalance: Debit,
        }),
      ).rejects.toThrow('chk_ledger_accounts_shape');
    });

    it('allows each system account once', async () => {
      await expect(
        db.getRepository(LedgerAccount).insert({
          type: LedgerAccountType.System,
          systemCode: SystemAccountCode.DepositClearing,
          normalBalance: Debit,
        }),
      ).rejects.toThrow('uq_ledger_accounts_system_code');
    });
  });

  describe('transactions', () => {
    it.each([0n, -100n, 100_000_000_001n])('rejects an amount of %s paise', async (amount) => {
      const owner = await createWallet();

      await expect(db.getRepository(Transaction).insert(depositRow(owner, amount))).rejects.toThrow(
        'chk_transactions_amount',
      );
    });

    it('rejects self-transfers and wallets that do not fit the type', async () => {
      const owner = await createWallet();
      const transactions = db.getRepository(Transaction);

      await expect(
        transactions.insert({
          ...depositRow(owner, 100n),
          type: TransactionType.Transfer,
          sourceWalletId: owner.wallet.id,
        }),
      ).rejects.toThrow('chk_transactions_wallets');
      await expect(
        transactions.insert({ ...depositRow(owner, 100n), type: TransactionType.Withdrawal }),
      ).rejects.toThrow('chk_transactions_wallets');
    });

    it('requires outcome details that match the status', async () => {
      const owner = await createWallet();
      const transactions = db.getRepository(Transaction);

      await expect(
        transactions.insert({ ...depositRow(owner, 100n), postedAt: null }),
      ).rejects.toThrow('chk_transactions_posted_at');
      await expect(
        transactions.insert({
          ...depositRow(owner, 100n),
          status: TransactionStatus.Failed,
          postedAt: null,
        }),
      ).rejects.toThrow('chk_transactions_failure_code');
    });

    it('lets a review settle a pending transaction without changing the request', async () => {
      const owner = await createWallet();
      const transactions = db.getRepository(Transaction);
      const { id } = await transactions.save({
        ...depositRow(owner, 100n),
        status: TransactionStatus.PendingReview,
        postedAt: null,
      });

      await expect(transactions.update(id, { amountPaise: 200n })).rejects.toThrow(
        'Only the outcome',
      );
      await transactions.update(id, { status: TransactionStatus.Rejected });
      await expect(
        transactions.update(id, { status: TransactionStatus.PendingReview }),
      ).rejects.toThrow('is final');
    });

    it('allows only one posted reversal, and retries after a failed one', async () => {
      const owner = await createWallet();
      const original = await postDeposit(owner, 500n);
      const reversal: Partial<Transaction> = {
        type: TransactionType.Reversal,
        sourceWalletId: owner.wallet.id,
        initiatedByUserId: owner.user.id,
        amountPaise: 500n,
        reversesTransactionId: original.id,
      };
      const postReversal = () =>
        db.transaction(async (manager) => {
          const { id } = await manager.save(Transaction, {
            ...reversal,
            reference: generateTransactionReference(),
            status: TransactionStatus.Posted,
            postedAt: new Date(),
          });
          await insertEntries(manager, id, [
            [owner.account.id, Debit, 500n],
            [depositClearingId, Credit, 500n],
          ]);
        });

      await db.getRepository(Transaction).insert({
        ...reversal,
        reference: generateTransactionReference(),
        status: TransactionStatus.Failed,
        failureCode: 'INSUFFICIENT_FUNDS',
      });
      await postReversal();
      await expect(postReversal()).rejects.toThrow('uq_transactions_posted_reversal');
    });
  });

  describe('transaction references', () => {
    it('are unique, well formed and permanent', async () => {
      const owner = await createWallet();
      const pending = () => ({
        ...depositRow(owner, 100n),
        status: TransactionStatus.PendingReview,
        postedAt: null,
      });
      const transactions = db.getRepository(Transaction);
      const { id, reference } = await transactions.save(pending());

      await expect(transactions.insert({ ...pending(), reference })).rejects.toThrow(
        'uq_transactions_reference',
      );
      await expect(transactions.insert({ ...pending(), reference: 'TXN-1' })).rejects.toThrow(
        'chk_transactions_reference',
      );
      await expect(
        transactions.update(id, { reference: generateTransactionReference() }),
      ).rejects.toThrow('Only the outcome');
    });
  });

  describe('idempotency keys', () => {
    it('cannot be committed without a result', async () => {
      const { id: userId } = await createUser();

      await expect(
        db.getRepository(IdempotencyKey).insert({
          userId,
          operation: IdempotentOperation.Deposit,
          key: 'incomplete-key',
          requestFingerprint: 'a'.repeat(64),
        }),
      ).rejects.toThrow('saved without a result');
    });
  });

  describe('ledger entries', () => {
    it('accepts a balanced transaction', async () => {
      const owner = await createWallet();
      const { id } = await postDeposit(owner, 12_345n);

      const entries = await db.getRepository(LedgerEntry).findBy({ transactionId: id });
      expect(entries.map((entry) => entry.amountPaise)).toEqual([12_345n, 12_345n]);
    });

    it.each<[string, bigint, bigint]>([
      ['debits and credits differ', 100n, 99n],
      ['entries do not match the amount', 50n, 50n],
    ])('rolls back everything when %s', async (_name, debit, credit) => {
      const owner = await createWallet();

      await expect(
        db.transaction(async (manager) => {
          const { id } = await manager.save(Transaction, depositRow(owner, 100n));
          await insertEntries(manager, id, [
            [depositClearingId, Debit, debit],
            [owner.account.id, Credit, credit],
          ]);
        }),
      ).rejects.toThrow('is unbalanced');
      expect(
        await db.getRepository(Transaction).countBy({ destinationWalletId: owner.wallet.id }),
      ).toBe(0);
    });

    it('rejects balanced entries that touch another wallet', async () => {
      const [owner, other] = [await createWallet(), await createWallet()];

      await expect(
        db.transaction(async (manager) => {
          const { id } = await manager.save(Transaction, depositRow(owner, 100n));
          await insertEntries(manager, id, [
            [depositClearingId, Debit, 100n],
            [other.account.id, Credit, 100n],
          ]);
        }),
      ).rejects.toThrow('posted to accounts of other wallets');
    });

    it('rejects a posted transaction without entries', async () => {
      const owner = await createWallet();

      await expect(db.getRepository(Transaction).insert(depositRow(owner, 100n))).rejects.toThrow(
        'is unbalanced',
      );
    });

    it('rejects entries for a transaction that did not post', async () => {
      const owner = await createWallet();

      await expect(
        db.transaction(async (manager) => {
          const { id } = await manager.save(Transaction, {
            ...depositRow(owner, 100n),
            status: TransactionStatus.PendingReview,
            postedAt: null,
          });
          await insertEntries(manager, id, [
            [depositClearingId, Debit, 100n],
            [owner.account.id, Credit, 100n],
          ]);
        }),
      ).rejects.toThrow('must not have ledger entries');
    });

    it('rejects new entries on an already posted transaction', async () => {
      const [owner, other] = [await createWallet(), await createWallet()];
      const { id } = await postDeposit(owner, 100n);

      await expect(
        db.transaction((manager) => insertEntries(manager, id, [[other.account.id, Credit, 1n]])),
      ).rejects.toThrow('is unbalanced');
    });

    it('cannot be changed or removed after posting', async () => {
      const owner = await createWallet();
      const { id } = await postDeposit(owner, 100n);

      for (const statement of [
        `UPDATE ledger_entries SET amount_paise = 1 WHERE transaction_id = '${id}'`,
        `DELETE FROM ledger_entries WHERE transaction_id = '${id}'`,
        `TRUNCATE ledger_entries`,
        `DELETE FROM transactions WHERE id = '${id}'`,
        `TRUNCATE transactions CASCADE`,
        `UPDATE ledger_accounts SET created_at = now()`,
        `DELETE FROM ledger_accounts WHERE system_code IS NOT NULL`,
        `TRUNCATE ledger_accounts CASCADE`,
      ]) {
        await expect(db.query(statement)).rejects.toThrow('financial records are immutable');
      }
      await expect(db.query(`UPDATE transactions SET description = 'x'`)).rejects.toThrow(
        'is final',
      );
    });
  });
});

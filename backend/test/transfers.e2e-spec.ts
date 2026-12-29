import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { DataSource, In } from 'typeorm';
import type { ErrorResponse } from '../src/common/filters/error-response.dto';
import { IdempotencyKey } from '../src/idempotency/entities/idempotency-key.entity';
import { LedgerEntry } from '../src/ledger/entities/ledger-entry.entity';
import { LedgerService } from '../src/ledger/ledger.service';
import { Transaction } from '../src/transactions/entities/transaction.entity';
import { PostingService } from '../src/transactions/posting.service';
import { User, UserStatus } from '../src/users/entities/user.entity';
import { Wallet, WalletStatus } from '../src/wallets/entities/wallet.entity';
import { createTestApp } from './support/create-test-app';
import { expectBalances } from './support/ledger-assertions';
import { waitForLockWaiters } from './support/lock-waiters';
import { code, createWalletClient, type Customer, posted, replayed } from './support/wallet-client';

const LOCKING_WALLETS = '%"wallets"%FOR UPDATE%';
const statuses = (responses: Response[]) => responses.map((response) => response.status);

describe('transfers and withdrawals', () => {
  let app: NestExpressApplication;
  let db: DataSource;
  let client: ReturnType<typeof createWalletClient>;

  beforeAll(async () => {
    app = await createTestApp({ config: { SWAGGER_ENABLED: true } });
    db = app.get(DataSource);
    client = createWalletClient(app);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const setStatus = (customer: Customer, status: WalletStatus) =>
    db.getRepository(Wallet).update(customer.walletId, { status });

  /** Transactions that take money out of a wallet, whatever their status. */
  const outgoing = (customer: Customer) =>
    db.getRepository(Transaction).findBy({ sourceWalletId: customer.walletId });

  async function entriesOf(transactionId: string) {
    const entries = await db.getRepository(LedgerEntry).find({
      where: { transactionId },
      relations: { ledgerAccount: true },
      order: { entryNumber: 'ASC' },
    });
    return entries.map((entry) => ({
      direction: entry.direction,
      amount: entry.amountPaise,
      account: entry.ledgerAccount?.systemCode ?? entry.ledgerAccount?.walletId,
    }));
  }

  /** Balances are unchanged, and neither a transaction nor an idempotency key was saved. */
  async function expectNoEffect(
    payer: Customer,
    balances: Record<string, bigint>,
    keysBefore = 1,
  ): Promise<void> {
    await expectBalances(db, balances);
    expect(await outgoing(payer)).toEqual([]);
    // The funding deposit used one key, unless the payer started with nothing.
    expect(await db.getRepository(IdempotencyKey).countBy({ userId: payer.userId })).toBe(
      keysBefore,
    );
  }

  describe('a successful transfer', () => {
    it('moves the money and returns the sender’s view of it', async () => {
      const asha = await client.createCustomer(50_000);
      const ravi = await client.createCustomer(1_000, 'Ravi Rao');
      const response = await client
        .transfer(asha.token, ravi.walletNumber, '20000', { description: '  Dinner  ' })
        .expect(201);

      expect(response.body).toEqual({
        id: expect.any(String) as string,
        reference: expect.stringMatching(/^TXN-[0-9A-Z]{16}$/) as string,
        type: 'TRANSFER',
        status: 'POSTED',
        direction: 'DEBIT',
        amountMinor: '20000',
        currency: 'INR',
        description: 'Dinner',
        counterparty: { walletNumber: ravi.walletNumber, displayName: 'Ravi R.' },
        simulated: true,
        createdAt: expect.any(String) as string,
        postedAt: expect.any(String) as string,
        resultingBalanceMinor: '30000',
      });
      expect(replayed(response)).toBe('false');
      await expectBalances(db, { [asha.walletId]: 30_000n, [ravi.walletId]: 21_000n });
      expect(await entriesOf(posted(response).id)).toEqual([
        { direction: 'DEBIT', amount: 20_000n, account: asha.walletId },
        { direction: 'CREDIT', amount: 20_000n, account: ravi.walletId },
      ]);
    });

    it.each([undefined, null, '', '   '])('stores no note for %j', async (description) => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      const response = await client
        .transfer(asha.token, ravi.walletNumber, '500', { description })
        .expect(201);
      expect(posted(response).description).toBeNull();
      await expectBalances(db, { [asha.walletId]: 0n, [ravi.walletId]: 500n });
    });
  });

  describe('a rejected transfer', () => {
    it('refuses more than the balance', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      const response = await client.transfer(asha.token, ravi.walletNumber, '501').expect(409);

      expect(code(response)).toBe('INSUFFICIENT_FUNDS');
      await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });
    });

    it('refuses a transfer to the sender’s own wallet', async () => {
      const asha = await client.createCustomer(500);
      const response = await client.transfer(asha.token, asha.walletNumber, '100').expect(400);

      expect(code(response)).toBe('SELF_TRANSFER');
      await expectNoEffect(asha, { [asha.walletId]: 500n });
    });

    it('answers identically for unknown, closed and suspended recipients', async () => {
      const asha = await client.createCustomer(500);
      const [closed, suspended] = [await client.createCustomer(), await client.createCustomer()];
      await setStatus(closed, WalletStatus.Closed);
      await db.getRepository(User).update(suspended.userId, { status: UserStatus.Suspended });

      const bodies: ErrorResponse[] = [];
      for (const number of ['DW999999999999', closed.walletNumber, suspended.walletNumber]) {
        const response = await client.transfer(asha.token, number, '100').expect(404);
        bodies.push(response.body as ErrorResponse);
      }
      expect(new Set(bodies.map((body) => `${body.code} ${body.message}`)).size).toBe(1);
      expect(bodies[0]?.code).toBe('RECIPIENT_NOT_FOUND');
      await expectNoEffect(asha, {
        [asha.walletId]: 500n,
        [closed.walletId]: 0n,
        [suspended.walletId]: 0n,
      });
    });

    it('gives one neutral answer for a frozen recipient and one at the balance limit', async () => {
      const asha = await client.createCustomer(1_000);
      const [frozen, full] = [await client.createCustomer(), await client.createCustomer()];
      await setStatus(frozen, WalletStatus.Frozen);
      await db.getRepository(Wallet).update(full.walletId, { balancePaise: 1_000_000_000n - 499n });

      for (const recipient of [frozen, full]) {
        const response = await client
          .transfer(asha.token, recipient.walletNumber, '500')
          .expect(409);
        expect(code(response)).toBe('RECIPIENT_UNAVAILABLE');
        expect(response.text).not.toMatch(/frozen|limit|balance/i);
      }
      await expectNoEffect(asha, { [asha.walletId]: 1_000n, [frozen.walletId]: 0n });

      // One paisa less fits exactly.
      await client.transfer(asha.token, full.walletNumber, '499').expect(201);
      const { balancePaise } = await db
        .getRepository(Wallet)
        .findOneByOrFail({ id: full.walletId });
      expect(balancePaise).toBe(1_000_000_000n);
    });

    it('refuses frozen and closed senders', async () => {
      const [frozen, closed] = [await client.createCustomer(500), await client.createCustomer()];
      const ravi = await client.createCustomer();
      await setStatus(frozen, WalletStatus.Frozen);
      await setStatus(closed, WalletStatus.Closed);

      expect(code(await client.transfer(frozen.token, ravi.walletNumber, '100').expect(409))).toBe(
        'WALLET_FROZEN',
      );
      expect(code(await client.transfer(closed.token, ravi.walletNumber, '100').expect(409))).toBe(
        'WALLET_CLOSED',
      );
      await expectNoEffect(frozen, { [frozen.walletId]: 500n, [ravi.walletId]: 0n });
      await expectNoEffect(closed, { [closed.walletId]: 0n }, 0);
    });

    it.each([
      ['0'],
      ['-100'],
      ['99'],
      ['100.5'],
      ['1e5'],
      ['0500'],
      ['10000001'],
      ['9223372036854775808'],
      [500],
      [null],
      [undefined],
    ])('refuses the amount %j for transfers and withdrawals', async (amount) => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];

      for (const response of [
        await client.transfer(asha.token, ravi.walletNumber, amount).expect(400),
        await client.withdraw(asha.token, amount).expect(400),
      ]) {
        expect(code(response)).toBe('VALIDATION_FAILED');
        expect((response.body as ErrorResponse).details?.[0]?.field).toBe('amountMinor');
      }
      await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });
    });

    it('refuses malformed recipients, notes and unknown fields', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];

      for (const recipient of [undefined, '', 'DW1', ravi.walletId, ravi.walletNumber.slice(2)]) {
        await client.transfer(asha.token, recipient, '100').expect(400);
      }
      for (const description of ['x'.repeat(141), 'a\u0000b', '<b>hi</b>', 7, { a: 1 }]) {
        await client.transfer(asha.token, ravi.walletNumber, '100', { description }).expect(400);
      }
      await request(app.getHttpServer())
        .post('/api/v1/transactions/transfer')
        .set('Authorization', `Bearer ${asha.token}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          recipientWalletIdentifier: ravi.walletNumber,
          amountMinor: '100',
          senderWalletId: ravi.walletId,
        })
        .expect(400);
      await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });
    });

    it.each(['transfer', 'withdraw'])('protects %s with sign-in and a key', async (path) => {
      const asha = await client.createCustomer(500);
      const send = () => request(app.getHttpServer()).post(`/api/v1/transactions/${path}`);
      const body = {
        amountMinor: '100',
        ...(path === 'transfer' && { recipientWalletIdentifier: 'DW999999999999' }),
      };

      const anonymous = await send().set('Idempotency-Key', randomUUID()).send(body).expect(401);
      expect(code(anonymous)).toBe('UNAUTHENTICATED');
      const keyless = await send()
        .set('Authorization', `Bearer ${asha.token}`)
        .send(body)
        .expect(400);
      expect(code(keyless)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });
  });

  describe('withdrawals', () => {
    it('debits the customer and credits the withdrawal clearing account', async () => {
      const asha = await client.createCustomer(50_000);
      const response = await client.withdraw(asha.token, '20000').expect(201);

      expect(response.body).toMatchObject({
        type: 'WITHDRAWAL',
        status: 'POSTED',
        direction: 'DEBIT',
        amountMinor: '20000',
        description: 'Simulated withdrawal',
        counterparty: null,
        simulated: true,
        resultingBalanceMinor: '30000',
      });
      expect(await entriesOf(posted(response).id)).toEqual([
        { direction: 'DEBIT', amount: 20_000n, account: asha.walletId },
        { direction: 'CREDIT', amount: 20_000n, account: 'WITHDRAWAL_CLEARING' },
      ]);
      await expectBalances(db, { [asha.walletId]: 30_000n });
    });

    it('can empty the wallet but not go further', async () => {
      const asha = await client.createCustomer(500);

      expect(code(await client.withdraw(asha.token, '501').expect(409))).toBe('INSUFFICIENT_FUNDS');
      await expectNoEffect(asha, { [asha.walletId]: 500n });
      const all = await client.withdraw(asha.token, '500').expect(201);
      expect(posted(all).resultingBalanceMinor).toBe('0');
      expect(code(await client.withdraw(asha.token, '100').expect(409))).toBe('INSUFFICIENT_FUNDS');
      await expectBalances(db, { [asha.walletId]: 0n });
    });

    it('refuses frozen and closed wallets', async () => {
      const [frozen, closed] = [await client.createCustomer(500), await client.createCustomer()];
      await setStatus(frozen, WalletStatus.Frozen);
      await setStatus(closed, WalletStatus.Closed);

      expect(code(await client.withdraw(frozen.token, '100').expect(409))).toBe('WALLET_FROZEN');
      expect(code(await client.withdraw(closed.token, '100').expect(409))).toBe('WALLET_CLOSED');
      await expectNoEffect(frozen, { [frozen.walletId]: 500n });
      await expectNoEffect(closed, { [closed.walletId]: 0n }, 0);
    });
  });

  describe('atomicity', () => {
    /** Fails after the ledger entries, or after every balance has been changed as well. */
    function injectFailure(point: 'entries' | 'balances'): void {
      const failAfter =
        <A extends unknown[], R>(original: (...args: A) => Promise<R>) =>
        async (...args: A): Promise<R> => {
          await original(...args);
          throw new Error('injected failure');
        };
      if (point === 'entries') {
        const ledger = app.get(LedgerService);
        jest.spyOn(ledger, 'record').mockImplementationOnce(failAfter(ledger.record.bind(ledger)));
      } else {
        const posting = app.get(PostingService);
        jest.spyOn(posting, 'post').mockImplementationOnce(failAfter(posting.post.bind(posting)));
      }
    }

    it.each(['entries', 'balances'] as const)(
      'undoes a transfer that fails after writing its %s, and the key can be retried',
      async (point) => {
        const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
        const key = randomUUID();
        injectFailure(point);

        const failed = await client
          .transfer(asha.token, ravi.walletNumber, '300', { key })
          .expect(500);
        expect(failed.text).not.toContain('injected');
        await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });

        const retry = await client
          .transfer(asha.token, ravi.walletNumber, '300', { key })
          .expect(201);
        expect(replayed(retry)).toBe('false');
        await expectBalances(db, { [asha.walletId]: 200n, [ravi.walletId]: 300n });
      },
    );

    it.each(['entries', 'balances'] as const)(
      'undoes a withdrawal that fails after writing its %s',
      async (point) => {
        const asha = await client.createCustomer(500);
        injectFailure(point);

        await client.withdraw(asha.token, '300').expect(500);
        await expectNoEffect(asha, { [asha.walletId]: 500n });
      },
    );

    it('reports a lost database connection as temporary and keeps the key usable', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      const key = randomUUID();
      let pending: Promise<Response | null> = Promise.resolve(null);

      await client.holdingWallet(asha.walletId, async () => {
        pending = Promise.resolve(client.transfer(asha.token, ravi.walletNumber, '300', { key }));
        await waitForLockWaiters(db, LOCKING_WALLETS, 1);
        await db.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1`,
          [LOCKING_WALLETS],
        );
        const response = await pending;
        expect(response?.status).toBe(503);
        expect((response?.body as ErrorResponse).code).toBe('TEMPORARILY_UNAVAILABLE');
        expect(response?.text).not.toMatch(/terminat|administrator|postgres/i);
      });

      await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });
      await client.transfer(asha.token, ravi.walletNumber, '300', { key }).expect(201);
      await expectBalances(db, { [asha.walletId]: 200n, [ravi.walletId]: 300n });
    });
  });

  describe('concurrency', () => {
    it('lets exactly 10 of 20 simultaneous ₹100 transfers spend ₹1,000', async () => {
      const asha = await client.createCustomer(100_000);
      const recipients = [await client.createCustomer(), await client.createCustomer()];

      const responses = await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          client.transfer(asha.token, recipients[index % 2]?.walletNumber, '10000'),
        ),
      );

      const succeeded = responses.filter((response) => response.status === 201);
      const failed = responses.filter((response) => response.status !== 201);
      expect(succeeded).toHaveLength(10);
      expect(failed.map((response) => [response.status, code(response)])).toEqual(
        Array.from({ length: 10 }, () => [409, 'INSUFFICIENT_FUNDS']),
      );

      // Each success saw a different balance, so none overwrote another.
      expect(
        succeeded.map((r) => Number(posted(r).resultingBalanceMinor)).sort((a, b) => b - a),
      ).toEqual([90_000, 80_000, 70_000, 60_000, 50_000, 40_000, 30_000, 20_000, 10_000, 0]);

      const received = recipients.map(
        (recipient) =>
          succeeded.filter((r) => posted(r).counterparty?.walletNumber === recipient.walletNumber)
            .length * 10_000,
      );
      expect(received.reduce((sum, amount) => sum + amount, 0)).toBe(100_000);
      await expectBalances(db, {
        [asha.walletId]: 0n,
        ...Object.fromEntries(recipients.map((r, i) => [r.walletId, BigInt(received[i] ?? 0)])),
      });

      // Only the successes left a transaction, and each has one debit and one equal credit.
      const ids = succeeded.map((response) => posted(response).id).sort();
      expect((await outgoing(asha)).map((transaction) => transaction.id).sort()).toEqual(ids);
      const entries = await db.getRepository(LedgerEntry).findBy({ transactionId: In(ids) });
      for (const id of ids) {
        const own = entries.filter((entry) => entry.transactionId === id);
        expect(own.map((entry) => [entry.direction, entry.amountPaise]).sort()).toEqual([
          ['CREDIT', 10_000n],
          ['DEBIT', 10_000n],
        ]);
      }
    });

    it('never overspends when transfers and withdrawals compete', async () => {
      const [asha, ravi] = [await client.createCustomer(1_000), await client.createCustomer()];

      const responses = await Promise.all(
        Array.from({ length: 16 }, (_, index) =>
          index % 2 === 0
            ? client.transfer(asha.token, ravi.walletNumber, '100')
            : client.withdraw(asha.token, '100'),
        ),
      );

      const succeeded = responses.filter((response) => response.status === 201);
      expect(succeeded).toHaveLength(10);
      expect(statuses(responses.filter((r) => r.status !== 201))).toEqual(
        Array.from({ length: 6 }, () => 409),
      );
      const transferred = succeeded.filter((r) => posted(r).counterparty !== null).length;
      await expectBalances(db, {
        [asha.walletId]: 0n,
        [ravi.walletId]: BigInt(transferred * 100),
      });
    });

    it('makes a withdrawal wait for a transfer that is still running', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      let pending: Promise<Response[]> = Promise.resolve([]);

      await client.holdingWallet(asha.walletId, async () => {
        pending = Promise.all([
          client.transfer(asha.token, ravi.walletNumber, '500'),
          client.withdraw(asha.token, '500'),
        ]);
        await waitForLockWaiters(db, LOCKING_WALLETS, 2);
      });

      // Both could afford it when they arrived, but only one may spend the money.
      expect(statuses(await pending).sort()).toEqual([201, 409]);
      expect(await outgoing(asha)).toHaveLength(1);
    });

    it('checks the recipient again after waiting for the lock', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      const freezer = db.createQueryRunner();
      await freezer.startTransaction();
      try {
        await freezer.manager.update(Wallet, ravi.walletId, { status: WalletStatus.Frozen });
        const pending = Promise.all([client.transfer(asha.token, ravi.walletNumber, '100')]);
        await waitForLockWaiters(db, LOCKING_WALLETS, 1);
        await freezer.commitTransaction();
        expect(code((await pending)[0])).toBe('RECIPIENT_UNAVAILABLE');
      } finally {
        if (freezer.isTransactionActive) await freezer.rollbackTransaction();
        await freezer.release();
      }

      await expectNoEffect(asha, { [asha.walletId]: 500n, [ravi.walletId]: 0n });
    });

    it('completes opposite transfers without deadlock and conserves money', async () => {
      const [asha, ravi] = [
        await client.createCustomer(10_000),
        await client.createCustomer(10_000),
      ];

      const responses = await Promise.all(
        Array.from({ length: 30 }, (_, index) =>
          index % 2 === 0
            ? client.transfer(asha.token, ravi.walletNumber, '300')
            : client.transfer(ravi.token, asha.walletNumber, '100'),
        ),
      );

      expect(statuses(responses)).toEqual(responses.map(() => 201));
      await expectBalances(db, { [asha.walletId]: 7_000n, [ravi.walletId]: 13_000n });
    });
  });

  describe('idempotency', () => {
    it('returns the original result, even after the recipient closes the wallet', async () => {
      const [asha, ravi] = [await client.createCustomer(500), await client.createCustomer()];
      const key = randomUUID();
      const send = () =>
        client.transfer(asha.token, ravi.walletNumber, '300', { key, description: 'Tea' });
      const original = await send().expect(201);
      await client.withdraw(ravi.token, '300').expect(201);
      await setStatus(ravi, WalletStatus.Closed);

      const retry = await send().expect(201);
      expect(retry.text).toBe(original.text);
      expect(replayed(retry)).toBe('true');
      await expectBalances(db, { [asha.walletId]: 200n, [ravi.walletId]: 0n });
    });

    it('refuses the same key with another recipient, amount or note', async () => {
      const asha = await client.createCustomer(1_000);
      const [ravi, meera] = [await client.createCustomer(), await client.createCustomer()];
      const key = randomUUID();
      await client.transfer(asha.token, ravi.walletNumber, '300', { key }).expect(201);

      for (const response of [
        await client.transfer(asha.token, meera.walletNumber, '300', { key }).expect(409),
        await client.transfer(asha.token, ravi.walletNumber, '301', { key }).expect(409),
        await client
          .transfer(asha.token, ravi.walletNumber, '300', { key, description: 'x' })
          .expect(409),
      ]) {
        expect(code(response)).toBe('IDEMPOTENCY_KEY_REUSED');
      }
      await expectBalances(db, {
        [asha.walletId]: 700n,
        [ravi.walletId]: 300n,
        [meera.walletId]: 0n,
      });
    });

    it('treats the same key as separate for each operation', async () => {
      const [asha, ravi] = [await client.createCustomer(), await client.createCustomer()];
      const key = randomUUID();

      for (const response of [
        await client.deposit(asha.token, '500', key).expect(201),
        await client.transfer(asha.token, ravi.walletNumber, '100', { key }).expect(201),
        await client.withdraw(asha.token, '100', key).expect(201),
      ]) {
        expect(replayed(response)).toBe('false');
      }
      await expectBalances(db, { [asha.walletId]: 300n, [ravi.walletId]: 100n });
    });

    it('debits once when duplicates arrive together', async () => {
      const [asha, ravi] = [await client.createCustomer(1_000), await client.createCustomer()];
      const [transferKey, withdrawalKey] = [randomUUID(), randomUUID()];

      const [transfers, withdrawals] = await Promise.all([
        Promise.all(
          Array.from({ length: 8 }, () =>
            client.transfer(asha.token, ravi.walletNumber, '300', { key: transferKey }),
          ),
        ),
        Promise.all(
          Array.from({ length: 8 }, () => client.withdraw(asha.token, '200', withdrawalKey)),
        ),
      ]);

      for (const responses of [transfers, withdrawals]) {
        expect(statuses(responses)).toEqual(responses.map(() => 201));
        expect(new Set(responses.map((response) => response.text)).size).toBe(1);
        expect(responses.filter((response) => replayed(response) === 'false')).toHaveLength(1);
      }
      expect(await outgoing(asha)).toHaveLength(2);
      await expectBalances(db, { [asha.walletId]: 500n, [ravi.walletId]: 300n });
    });
  });

  describe('history', () => {
    it('shows a transfer to both customers from their own side', async () => {
      const asha = await client.createCustomer(500);
      const [ravi, meera] = [
        await client.createCustomer(0, 'Ravi Rao'),
        await client.createCustomer(),
      ];
      const { resultingBalanceMinor, ...sent } = posted(
        await client
          .transfer(asha.token, ravi.walletNumber, '300', { description: 'Tea' })
          .expect(201),
      );

      expect(resultingBalanceMinor).toBe('200');
      const forSender = await client.get(`transactions/${sent.id}`, asha.token).expect(200);
      const forRecipient = await client.get(`transactions/${sent.id}`, ravi.token).expect(200);
      expect(forSender.body).toEqual(sent);
      expect(forRecipient.body).toEqual({
        ...sent,
        direction: 'CREDIT',
        counterparty: { walletNumber: asha.walletNumber, displayName: 'Asha V.' },
      });
      expect((await client.list(ravi.token)).items).toEqual([forRecipient.body]);

      // The recipient learns nothing else about the sender.
      expect(forRecipient.text).not.toMatch(
        /ledger|clearing|account|walletId|userId|email|resultingBalance|Verma/i,
      );
      expect(forRecipient.text).not.toContain(asha.walletId);
      expect(forRecipient.text).not.toContain(asha.userId);
      await client.get(`transactions/${sent.id}`, meera.token).expect(404);
      expect((await client.list(meera.token)).items).toEqual([]);
    });

    it('filters by direction and type, and pages through mixed activity', async () => {
      const [asha, ravi] = [
        await client.createCustomer(1_000),
        await client.createCustomer(1_000, 'Ravi Rao'),
      ];
      await client.transfer(asha.token, ravi.walletNumber, '300').expect(201);
      await client.transfer(ravi.token, asha.walletNumber, '200').expect(201);
      await client.withdraw(asha.token, '100').expect(201);
      const summary = async (query: Record<string, string>) =>
        (await client.list(asha.token, query)).items.map(
          (item) =>
            `${item.type} ${item.direction} ${item.amountMinor} ${item.counterparty?.displayName ?? '-'}`,
        );

      const all = [
        'WITHDRAWAL DEBIT 100 -',
        'TRANSFER CREDIT 200 Ravi R.',
        'TRANSFER DEBIT 300 Ravi R.',
        'DEPOSIT CREDIT 1000 -',
      ];
      expect(await summary({})).toEqual(all);
      expect(await summary({ direction: 'CREDIT' })).toEqual([all[1], all[3]]);
      expect(await summary({ direction: 'DEBIT' })).toEqual([all[0], all[2]]);
      expect(await summary({ direction: 'CREDIT', type: 'TRANSFER' })).toEqual([all[1]]);
      const { nextCursor } = await client.list(asha.token, { direction: 'DEBIT', limit: '1' });
      expect(await summary({ direction: 'DEBIT', cursor: nextCursor ?? '' })).toEqual([all[2]]);
      await client.get('transactions?direction=SIDEWAYS', asha.token).expect(400);
    });
  });

  it('documents both operations', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    const { paths, components } = response.body as {
      paths: Record<string, { post?: { parameters: object[]; responses: object } }>;
      components: { schemas: Record<string, { required?: string[] }> };
    };

    for (const path of ['transfer', 'withdraw']) {
      const operation = paths[`/api/v1/transactions/${path}`]?.post;
      expect(operation?.parameters).toEqual([
        expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
      ]);
      expect(Object.keys(operation?.responses ?? {})).toEqual(
        expect.arrayContaining(['201', '400', '401', '404', '409', '503']),
      );
    }
    expect(components.schemas.TransferRequest?.required).toEqual([
      'recipientWalletIdentifier',
      'amountMinor',
    ]);
  });
});

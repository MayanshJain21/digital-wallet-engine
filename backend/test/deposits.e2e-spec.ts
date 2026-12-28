import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { DataSource, type EntityManager } from 'typeorm';
import type { TokenResponse } from '../src/auth/dto/token-response.dto';
import type { ErrorResponse } from '../src/common/filters/error-response.dto';
import { IdempotencyKey } from '../src/idempotency/entities/idempotency-key.entity';
import { EntryDirection } from '../src/ledger/entities/entry-direction';
import { LedgerEntry } from '../src/ledger/entities/ledger-entry.entity';
import { LedgerService } from '../src/ledger/ledger.service';
import type {
  DepositResponse,
  TransactionPage,
  TransactionResponse,
} from '../src/transactions/dto/transaction-responses.dto';
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../src/transactions/entities/transaction.entity';
import { generateTransactionReference } from '../src/transactions/transaction-reference';
import type { WalletResponse } from '../src/wallets/dto/wallet-responses.dto';
import { Wallet, WalletStatus } from '../src/wallets/entities/wallet.entity';
import { createTestApp } from './support/create-test-app';
import { expectBalances } from './support/ledger-assertions';
import { waitForLockWaiters } from './support/lock-waiters';

const PASSWORD = 'correct horse battery';
const code = (response: Response) => (response.body as ErrorResponse).code;
const replayed = (response: Response) => response.headers['idempotent-replayed'];

describe('deposits and history', () => {
  let app: NestExpressApplication;
  let db: DataSource;

  beforeAll(async () => {
    app = await createTestApp({ config: { SWAGGER_ENABLED: true } });
    db = app.get(DataSource);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const get = (path: string, token: string) =>
    request(app.getHttpServer()).get(`/api/v1/${path}`).set('Authorization', `Bearer ${token}`);

  async function createCustomer() {
    const server = app.getHttpServer();
    const credentials = {
      email: `deposit-${randomBytes(6).toString('hex')}@example.com`,
      password: PASSWORD,
    };
    await request(server)
      .post('/api/v1/auth/register')
      .send({ ...credentials, fullName: 'Asha Verma' })
      .expect(201);
    const login = await request(server).post('/api/v1/auth/login').send(credentials).expect(200);
    const { accessToken: token, user } = login.body as TokenResponse;
    const wallet = (await get('wallets/me', token).expect(200)).body as WalletResponse;
    return { token, userId: user.id, walletId: wallet.id };
  }

  const deposit = (token: string, amountMinor: unknown, key: string = randomUUID()) =>
    request(app.getHttpServer())
      .post('/api/v1/transactions/deposit')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ amountMinor });

  const countTransactions = (walletId: string) =>
    db.getRepository(Transaction).countBy({ destinationWalletId: walletId });

  async function expectNothingRecorded(walletId: string, userId: string): Promise<void> {
    await expectBalances(db, { [walletId]: 0n });
    expect(await countTransactions(walletId)).toBe(0);
    expect(await db.getRepository(IdempotencyKey).countBy({ userId })).toBe(0);
  }

  /** Holds the wallet's row lock while `whileLocked` runs, then releases it. */
  async function holdingWallet(walletId: string, whileLocked: () => Promise<void>): Promise<void> {
    const blocker = db.createQueryRunner();
    await blocker.startTransaction();
    try {
      await blocker.query(`SELECT 1 FROM wallets WHERE id = $1 FOR UPDATE`, [walletId]);
      await whileLocked();
    } finally {
      await blocker.rollbackTransaction();
      await blocker.release();
    }
  }

  describe('a successful deposit', () => {
    it('credits the wallet and returns the committed transaction', async () => {
      const { token, walletId } = await createCustomer();
      const response = await deposit(token, '50000').expect(201);

      expect(response.body).toEqual({
        id: expect.any(String) as string,
        reference: expect.stringMatching(/^TXN-[0-9A-Z]{16}$/) as string,
        type: 'DEPOSIT',
        status: 'POSTED',
        direction: 'CREDIT',
        amountMinor: '50000',
        currency: 'INR',
        description: 'Simulated deposit',
        simulated: true,
        createdAt: expect.any(String) as string,
        postedAt: expect.any(String) as string,
        resultingBalanceMinor: '50000',
      });
      expect(replayed(response)).toBe('false');
      const second = (await deposit(token, '100').expect(201)).body as DepositResponse;
      expect(second.resultingBalanceMinor).toBe('50100');
      expect((await get('wallets/me/balance', token)).body).toMatchObject({
        balancePaise: '50100',
      });
      await expectBalances(db, { [walletId]: 50_100n });
    });

    it('debits the clearing account and credits the customer', async () => {
      const { token, walletId } = await createCustomer();
      const { id } = (await deposit(token, '12345').expect(201)).body as DepositResponse;

      const entries = await db.getRepository(LedgerEntry).find({
        where: { transactionId: id },
        relations: { ledgerAccount: true },
        order: { entryNumber: 'ASC' },
      });
      expect(
        entries.map((entry) => ({
          direction: entry.direction,
          amount: entry.amountPaise,
          account: entry.ledgerAccount?.systemCode ?? entry.ledgerAccount?.walletId,
        })),
      ).toEqual([
        { direction: 'DEBIT', amount: 12_345n, account: 'DEPOSIT_CLEARING' },
        { direction: 'CREDIT', amount: 12_345n, account: walletId },
      ]);
    });
  });

  describe('rejected requests', () => {
    it.each([
      '0',
      '-100',
      '99',
      '100.5',
      '1e5',
      ' 500',
      '0500',
      '+500',
      '10000001',
      '9223372036854775808',
      '9'.repeat(400),
      '',
      'abc',
      50000,
      null,
      undefined,
      ['500'],
      { $gt: '1' },
    ])('refuses the amount %j', async (amount) => {
      const { token, walletId, userId } = await createCustomer();
      const response = await deposit(token, amount).expect(400);

      expect(code(response)).toBe('VALIDATION_FAILED');
      expect((response.body as ErrorResponse).details?.[0]?.field).toBe('amountMinor');
      await expectNothingRecorded(walletId, userId);
    });

    it('accepts the smallest and largest amounts', async () => {
      const { token, walletId } = await createCustomer();
      await deposit(token, '100').expect(201);
      await deposit(token, '10000000').expect(201);
      await expectBalances(db, { [walletId]: 10_000_100n });
    });

    it('refuses unknown fields such as another wallet', async () => {
      const [mallory, victim] = [await createCustomer(), await createCustomer()];

      for (const extra of [
        { walletId: victim.walletId },
        { userId: victim.userId },
        { currency: 'USD' },
        { status: 'POSTED' },
      ]) {
        await request(app.getHttpServer())
          .post('/api/v1/transactions/deposit')
          .set('Authorization', `Bearer ${mallory.token}`)
          .set('Idempotency-Key', randomUUID())
          .send({ amountMinor: '500', ...extra })
          .expect(400);
      }
      await expectNothingRecorded(victim.walletId, victim.userId);
    });

    it('requires authentication', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/transactions/deposit')
        .set('Idempotency-Key', randomUUID())
        .send({ amountMinor: '500' })
        .expect(401);
      expect(code(response)).toBe('UNAUTHENTICATED');
    });

    it('requires a valid idempotency key', async () => {
      const { token } = await createCustomer();
      const missing = await request(app.getHttpServer())
        .post('/api/v1/transactions/deposit')
        .set('Authorization', `Bearer ${token}`)
        .send({ amountMinor: '500' })
        .expect(400);

      expect(code(missing)).toBe('IDEMPOTENCY_KEY_REQUIRED');
      for (const key of ['short', 'has spaces inside', 'x'.repeat(129)]) {
        expect(code(await deposit(token, '500', key).expect(400))).toBe('IDEMPOTENCY_KEY_INVALID');
      }
    });

    it.each([
      [WalletStatus.Frozen, 'WALLET_FROZEN'],
      [WalletStatus.Closed, 'WALLET_CLOSED'],
    ])('refuses a %s wallet', async (status, expectedCode) => {
      const { token, walletId, userId } = await createCustomer();
      await db.getRepository(Wallet).update(walletId, { status });

      expect(code(await deposit(token, '500').expect(409))).toBe(expectedCode);
      await expectNothingRecorded(walletId, userId);
    });

    it('refuses a deposit that would exceed the balance limit', async () => {
      const { token, walletId } = await createCustomer();
      const setBalance = (balancePaise: bigint) =>
        db.getRepository(Wallet).update(walletId, { balancePaise });

      await setBalance(1_000_000_000n - 499n);
      expect(code(await deposit(token, '500').expect(409))).toBe('BALANCE_LIMIT_EXCEEDED');
      expect(await countTransactions(walletId)).toBe(0);

      await setBalance(1_000_000_000n - 500n);
      const accepted = (await deposit(token, '500').expect(201)).body as DepositResponse;
      expect(accepted.resultingBalanceMinor).toBe('1000000000');
    });
  });

  describe('atomicity', () => {
    it('rolls everything back when posting fails, and the key can be retried', async () => {
      const { token, walletId, userId } = await createCustomer();
      const ledger = app.get(LedgerService);
      const record = ledger.record.bind(ledger);
      jest.spyOn(ledger, 'record').mockImplementationOnce(async (manager, posting) => {
        await record(manager, posting);
        throw new Error('injected failure after the entries were written');
      });
      const key = randomUUID();

      const failed = await deposit(token, '500', key).expect(500);
      expect(failed.text).not.toContain('injected');
      await expectNothingRecorded(walletId, userId);

      const retried = await deposit(token, '500', key).expect(201);
      expect(replayed(retried)).toBe('false');
      await expectBalances(db, { [walletId]: 500n });
    });

    it('cannot commit an unbalanced posting even if the code is wrong', async () => {
      const { token, walletId, userId } = await createCustomer();
      jest
        .spyOn(app.get(LedgerService), 'record')
        .mockImplementationOnce(async (manager: EntityManager, posting) => {
          const [clearing] = await manager.query<{ id: string }[]>(
            `SELECT id FROM ledger_accounts WHERE system_code = 'DEPOSIT_CLEARING'`,
          );
          await manager.insert(LedgerEntry, {
            transactionId: posting.transactionId,
            ledgerAccountId: clearing?.id,
            direction: EntryDirection.Debit,
            amountPaise: posting.amountPaise,
          });
        });

      await deposit(token, '500').expect(500);
      await expectNothingRecorded(walletId, userId);
    });
  });

  describe('concurrency', () => {
    it('loses no update when many deposits arrive together', async () => {
      const { token, walletId } = await createCustomer();
      const amounts = Array.from({ length: 25 }, (_, index) => 100 + index);

      const responses = await Promise.all(amounts.map((amount) => deposit(token, String(amount))));

      expect(responses.map((r) => r.status)).toEqual(amounts.map(() => 201));
      const total = amounts.reduce((sum, amount) => sum + amount, 0);
      await expectBalances(db, { [walletId]: BigInt(total) });
      const balances = responses.map((r) =>
        Number((r.body as DepositResponse).resultingBalanceMinor),
      );
      expect(new Set(balances).size).toBe(25);
      expect(Math.max(...balances)).toBe(total);
    });

    it('makes overlapping deposits take turns on the wallet', async () => {
      const { token, walletId } = await createCustomer();
      let pending: Promise<Response[]> = Promise.resolve([]);

      await holdingWallet(walletId, async () => {
        pending = Promise.all([deposit(token, '100'), deposit(token, '200')]);
        await waitForLockWaiters(db, '%"wallets"%FOR UPDATE%', 2);
      });

      expect((await pending).map((r) => r.status)).toEqual([201, 201]);
      await expectBalances(db, { [walletId]: 300n });
    });
  });

  describe('idempotency', () => {
    it('returns the original response for a retry', async () => {
      const { token, walletId } = await createCustomer();
      const key = randomUUID();
      const original = await deposit(token, '500', key).expect(201);
      await deposit(token, '700').expect(201);

      const retry = await deposit(token, '500', key).expect(201);
      expect(retry.text).toBe(original.text);
      expect(replayed(retry)).toBe('true');
      await expectBalances(db, { [walletId]: 1200n });

      await db.getRepository(Wallet).update(walletId, { status: WalletStatus.Frozen });
      expect((await deposit(token, '500', key).expect(201)).text).toBe(original.text);
    });

    it('refuses the same key with a different amount', async () => {
      const { token, walletId } = await createCustomer();
      const key = randomUUID();
      await deposit(token, '500', key).expect(201);

      expect(code(await deposit(token, '501', key).expect(409))).toBe('IDEMPOTENCY_KEY_REUSED');
      await expectBalances(db, { [walletId]: 500n });
    });

    it('keeps the keys of different users apart', async () => {
      const [asha, ravi] = [await createCustomer(), await createCustomer()];
      const key = randomUUID();

      await deposit(asha.token, '500', key).expect(201);
      expect(replayed(await deposit(ravi.token, '900', key).expect(201))).toBe('false');
      await expectBalances(db, { [asha.walletId]: 500n, [ravi.walletId]: 900n });
    });

    it('credits once when duplicates arrive together', async () => {
      const { token, walletId } = await createCustomer();
      const key = randomUUID();
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => deposit(token, '500', key)),
      );

      expect(responses.map((r) => r.status)).toEqual(responses.map(() => 201));
      expect(new Set(responses.map((r) => r.text)).size).toBe(1);
      expect(responses.filter((r) => replayed(r) === 'false')).toHaveLength(1);
      expect(await countTransactions(walletId)).toBe(1);
      await expectBalances(db, { [walletId]: 500n });
    });

    it('makes a duplicate wait for the request that is still running', async () => {
      const { token, walletId } = await createCustomer();
      const key = randomUUID();
      let pending: Promise<Response[]> = Promise.resolve([]);

      await holdingWallet(walletId, async () => {
        pending = Promise.all([deposit(token, '500', key), deposit(token, '500', key)]);
        await waitForLockWaiters(db, '%"wallets"%FOR UPDATE%', 1);
        await waitForLockWaiters(db, 'INSERT INTO "idempotency_keys"%', 1);
      });

      const responses = await pending;
      expect(responses.map(replayed).sort()).toEqual(['false', 'true']);
      expect(responses[0]?.text).toBe(responses[1]?.text);
      await expectBalances(db, { [walletId]: 500n });
    });
  });

  describe('history', () => {
    const list = async (token: string, query: Record<string, string> = {}) =>
      (await get('transactions', token).query(query).expect(200)).body as TransactionPage;

    it('pages through every transaction once, newest first', async () => {
      const { token } = await createCustomer();
      const ids: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        ids.unshift(((await deposit(token, '100')).body as DepositResponse).id);
      }

      const first = await list(token, { limit: '2' });
      await deposit(token, '999').expect(201);
      const second = await list(token, { limit: '2', cursor: first.nextCursor ?? '' });
      const third = await list(token, { limit: '2', cursor: second.nextCursor ?? '' });

      expect([first, second, third].map((page) => page.items.length)).toEqual([2, 2, 1]);
      expect([first, second, third].flatMap((page) => page.items.map((t) => t.id))).toEqual(ids);
      expect(third.nextCursor).toBeNull();
    });

    it('orders transactions with the same timestamp consistently', async () => {
      const { userId, walletId, token } = await createCustomer();
      const createdAt = new Date();
      await db.getRepository(Transaction).insert(
        Array.from({ length: 5 }, () => ({
          reference: generateTransactionReference(),
          type: TransactionType.Deposit,
          status: TransactionStatus.Rejected,
          destinationWalletId: walletId,
          initiatedByUserId: userId,
          amountPaise: 100n,
          createdAt,
        })),
      );

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: TransactionPage = await list(token, { limit: '2', ...(cursor && { cursor }) });
        seen.push(...page.items.map((t) => t.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(new Set(seen).size).toBe(5);
      expect(seen).toEqual([...seen].sort().reverse());
    });

    it('filters by type and status', async () => {
      const { token } = await createCustomer();
      await deposit(token, '100').expect(201);

      expect((await list(token, { type: 'DEPOSIT', status: 'POSTED' })).items).toHaveLength(1);
      expect((await list(token, { type: 'TRANSFER' })).items).toEqual([]);
      expect((await list(token, { status: 'FAILED' })).items).toEqual([]);
    });

    it.each<Record<string, string>>([
      { type: 'GIFT' },
      { status: 'DONE' },
      { limit: '0' },
      { limit: '101' },
      { limit: 'ten' },
      { cursor: 'abc' },
      { userId: 'someone' },
    ])('refuses the query %j', async (query) => {
      const { token } = await createCustomer();
      await get('transactions', token).query(query).expect(400);
    });

    it('returns one transaction without internal account details', async () => {
      const { token } = await createCustomer();
      const { resultingBalanceMinor, ...created } = (await deposit(token, '500').expect(201))
        .body as DepositResponse;
      const response = await get(`transactions/${created.id}`, token).expect(200);

      expect(resultingBalanceMinor).toBe('500');
      expect(response.body).toEqual(created satisfies TransactionResponse);
      expect(response.text).not.toMatch(/ledger|clearing|account|walletId|userId/i);
      await get('transactions/not-a-uuid', token).expect(400);
    });

    it('hides the transactions of other users', async () => {
      const [asha, ravi] = [await createCustomer(), await createCustomer()];
      const { id } = (await deposit(asha.token, '500').expect(201)).body as DepositResponse;

      expect((await list(ravi.token)).items).toEqual([]);
      const foreign = await get(`transactions/${id}`, ravi.token).expect(404);
      const unknown = await get(`transactions/${randomUUID()}`, ravi.token).expect(404);
      expect(code(foreign)).toBe('TRANSACTION_NOT_FOUND');
      expect(code(unknown)).toBe('TRANSACTION_NOT_FOUND');
      expect(code(await get(`transactions?cursor=${id}`, ravi.token).expect(400))).toBe(
        'INVALID_CURSOR',
      );
      await request(app.getHttpServer()).get('/api/v1/transactions').expect(401);
    });
  });

  it('documents the required header and string amounts', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    const { paths, components } = response.body as {
      paths: Record<string, { post?: { parameters: object[]; responses: object } }>;
      components: { schemas: Record<string, { properties: Record<string, { type?: string }> }> };
    };
    const operation = paths['/api/v1/transactions/deposit']?.post;

    expect(operation?.parameters).toEqual([
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
    ]);
    expect(Object.keys(operation?.responses ?? {})).toEqual(
      expect.arrayContaining(['201', '400', '401', '404', '409']),
    );
    expect(components.schemas.DepositRequest?.properties.amountMinor?.type).toBe('string');
  });
});

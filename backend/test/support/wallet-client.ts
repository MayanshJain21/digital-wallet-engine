import { randomBytes, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { DataSource } from 'typeorm';
import type { TokenResponse } from '../../src/auth/dto/token-response.dto';
import type { ErrorResponse } from '../../src/common/filters/error-response.dto';
import type {
  PostedTransactionResponse,
  TransactionPage,
} from '../../src/transactions/dto/transaction-responses.dto';
import type { WalletResponse } from '../../src/wallets/dto/wallet-responses.dto';

export interface Customer {
  token: string;
  userId: string;
  walletId: string;
  walletNumber: string;
}

export const code = (response: Response) => (response.body as ErrorResponse).code;
export const replayed = (response: Response) => response.headers['idempotent-replayed'] as string;
export const posted = (response: Response) => response.body as PostedTransactionResponse;

/** Drives the wallet and transaction APIs the way a client would. */
export function createWalletClient(app: NestExpressApplication) {
  const db = app.get(DataSource);

  const get = (path: string, token: string) =>
    request(app.getHttpServer()).get(`/api/v1/${path}`).set('Authorization', `Bearer ${token}`);

  const post = (path: string, token: string, body: object, key: string = randomUUID()) =>
    request(app.getHttpServer())
      .post(`/api/v1/transactions/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send(body);

  const deposit = (token: string, amountMinor: unknown, key?: string) =>
    post('deposit', token, { amountMinor }, key);

  const withdraw = (token: string, amountMinor: unknown, key?: string) =>
    post('withdraw', token, { amountMinor }, key);

  const transfer = (
    token: string,
    recipientWalletIdentifier: unknown,
    amountMinor: unknown,
    options: { key?: string; description?: unknown } = {},
  ) =>
    post(
      'transfer',
      token,
      { recipientWalletIdentifier, amountMinor, description: options.description },
      options.key,
    );

  const list = async (token: string, query: Record<string, string> = {}) =>
    (await get('transactions', token).query(query).expect(200)).body as TransactionPage;

  /** Registers a customer, optionally with money in the wallet. */
  async function createCustomer(balance = 0, fullName = 'Asha Verma'): Promise<Customer> {
    const server = app.getHttpServer();
    const credentials = {
      email: `customer-${randomBytes(6).toString('hex')}@example.com`,
      password: 'correct horse battery',
    };
    await request(server)
      .post('/api/v1/auth/register')
      .send({ ...credentials, fullName })
      .expect(201);
    const login = await request(server).post('/api/v1/auth/login').send(credentials).expect(200);
    const { accessToken: token, user } = login.body as TokenResponse;
    const wallet = (await get('wallets/me', token).expect(200)).body as WalletResponse;
    if (balance > 0) await deposit(token, String(balance)).expect(201);
    return { token, userId: user.id, walletId: wallet.id, walletNumber: wallet.walletNumber };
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

  return { get, deposit, withdraw, transfer, list, createCustomer, holdingWallet };
}

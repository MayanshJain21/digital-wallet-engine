import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createAdmin } from '../src/auth/create-admin';
import type { TokenResponse } from '../src/auth/dto/token-response.dto';
import type { ErrorResponse } from '../src/common/filters/error-response.dto';
import { LedgerAccount } from '../src/ledger/entities/ledger-account.entity';
import { LedgerAccountsService } from '../src/ledger/ledger-accounts.service';
import { User, UserStatus } from '../src/users/entities/user.entity';
import type { RecipientResponse, WalletResponse } from '../src/wallets/dto/wallet-responses.dto';
import { Wallet, WalletStatus } from '../src/wallets/entities/wallet.entity';
import { createTestApp } from './support/create-test-app';

const PASSWORD = 'correct horse battery';
const newEmail = () => `wallet-${randomBytes(6).toString('hex')}@example.com`;

describe('wallets', () => {
  let app: NestExpressApplication;
  let db: DataSource;

  beforeAll(async () => {
    app = await createTestApp({ config: { SWAGGER_ENABLED: true } });
    db = app.get(DataSource);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const get = (path: string, token?: string) => {
    const call = request(app.getHttpServer()).get(`/api/v1/wallets/${path}`);
    return token ? call.set('Authorization', `Bearer ${token}`) : call;
  };
  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(`/api/v1/auth/${path}`).send(body);

  async function signIn(email: string): Promise<TokenResponse> {
    return (await post('login', { email, password: PASSWORD }).expect(200)).body as TokenResponse;
  }

  async function createCustomer(fullName = 'Asha Verma') {
    const email = newEmail();
    await post('register', { email, password: PASSWORD, fullName }).expect(201);
    const { user, accessToken } = await signIn(email);
    const wallet = (await get('me', accessToken).expect(200)).body as WalletResponse;
    return { user, token: accessToken, wallet };
  }

  describe('registration', () => {
    it('creates an empty INR wallet with its ledger account', async () => {
      const { user, wallet } = await createCustomer();

      expect(wallet).toEqual({
        id: expect.any(String) as string,
        walletNumber: expect.stringMatching(/^DW\d{12}$/) as string,
        currency: 'INR',
        balancePaise: '0',
        status: 'ACTIVE',
        createdAt: expect.any(String) as string,
        updatedAt: expect.any(String) as string,
      });
      expect(await db.getRepository(Wallet).countBy({ userId: user.id })).toBe(1);
      expect(await db.getRepository(LedgerAccount).countBy({ walletId: wallet.id })).toBe(1);
    });

    it('leaves nothing behind when provisioning fails, and can be retried', async () => {
      const account = { email: newEmail(), password: PASSWORD, fullName: 'Asha' };
      const countWallets = () =>
        db.getRepository(Wallet).countBy({ user: { email: account.email } });
      // Fails after the user, role and wallet have been written.
      jest
        .spyOn(app.get(LedgerAccountsService), 'openCustomerAccount')
        .mockRejectedValueOnce(new Error('ledger unavailable'));

      const failed = await post('register', account).expect(500);
      expect(failed.text).not.toContain('ledger unavailable');
      expect(await db.getRepository(User).countBy({ email: account.email })).toBe(0);
      expect(await countWallets()).toBe(0);

      await post('register', account).expect(201);
      expect(await countWallets()).toBe(1);
    });

    it.each(['balancePaise', 'walletNumber', 'currency'])(
      'refuses a client-supplied %s',
      async (field) => {
        await post('register', {
          email: newEmail(),
          password: PASSWORD,
          fullName: 'Asha',
          [field]: '1000000',
        }).expect(400);
      },
    );
  });

  describe('reading a wallet', () => {
    it('returns the balance as an exact decimal string', async () => {
      const { token, wallet } = await createCustomer();
      // 2^53 + 1, which a JavaScript number cannot represent.
      await db.getRepository(Wallet).update(wallet.id, { balancePaise: 9_007_199_254_740_993n });

      const response = await get('me/balance', token).expect(200);
      expect(response.body).toEqual({
        walletNumber: wallet.walletNumber,
        currency: 'INR',
        balancePaise: '9007199254740993',
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(((await get('me', token)).body as WalletResponse).balancePaise).toBe(
        '9007199254740993',
      );
    });

    it('returns the current status', async () => {
      const { token, wallet } = await createCustomer();
      await db.getRepository(Wallet).update(wallet.id, { status: WalletStatus.Frozen });

      const response = await get('me/status', token).expect(200);
      expect(response.body).toEqual({ walletNumber: wallet.walletNumber, status: 'FROZEN' });
    });

    it.each(['me', 'me/balance', 'me/status', 'recipients/DW000000000000'])(
      'requires authentication for %s',
      async (path) => {
        expect((await get(path).expect(401)).body).toMatchObject({ code: 'UNAUTHENTICATED' });
      },
    );

    it('only ever returns the caller’s wallet', async () => {
      const [asha, ravi] = [await createCustomer('Asha Verma'), await createCustomer('Ravi Rao')];
      expect(asha.wallet.id).not.toBe(ravi.wallet.id);

      const response = await get('me', asha.token)
        .query({ userId: ravi.user.id, walletId: ravi.wallet.id })
        .set('X-User-Id', ravi.user.id)
        .expect(200);
      expect(response.body).toEqual(asha.wallet);
      for (const path of [ravi.wallet.id, ravi.wallet.walletNumber, `${ravi.wallet.id}/balance`]) {
        await get(path, asha.token).expect(404);
      }
    });

    it('offers no way to change a wallet', async () => {
      const { token, wallet } = await createCustomer();

      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        for (const path of ['me', 'me/balance', 'me/status']) {
          await request(app.getHttpServer())
            [method](`/api/v1/wallets/${path}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ balancePaise: '1', status: 'CLOSED' })
            .expect(404);
        }
      }
      expect((await get('me', token)).body).toEqual(wallet);
    });

    it('tells an administrator that they have no wallet', async () => {
      const email = newEmail();
      await createAdmin(db, { email, password: PASSWORD, fullName: 'Administrator' });
      const { accessToken } = await signIn(email);

      expect((await get('me', accessToken).expect(404)).body).toMatchObject({
        code: 'WALLET_NOT_FOUND',
      });
    });
  });

  describe('recipient lookup', () => {
    it('reveals only an abbreviated name', async () => {
      const [sender, recipient] = [await createCustomer(), await createCustomer('Ravi Kumar Rao')];
      const response = await get(
        `recipients/${recipient.wallet.walletNumber}`,
        sender.token,
      ).expect(200);

      expect(response.body).toEqual({
        walletNumber: recipient.wallet.walletNumber,
        displayName: 'Ravi R.',
      } satisfies RecipientResponse);
    });

    it('answers identically for unknown, closed and suspended recipients', async () => {
      const [sender, closed, suspended] = [
        await createCustomer(),
        await createCustomer(),
        await createCustomer(),
      ];
      await db.getRepository(Wallet).update(closed.wallet.id, { status: WalletStatus.Closed });
      await db.getRepository(User).update(suspended.user.id, { status: UserStatus.Suspended });

      for (const number of [
        'DW000000000000',
        closed.wallet.walletNumber,
        suspended.wallet.walletNumber,
      ]) {
        const { body } = (await get(`recipients/${number}`, sender.token).expect(404)) as {
          body: ErrorResponse;
        };
        expect([body.code, body.message]).toEqual([
          'RECIPIENT_NOT_FOUND',
          'No recipient has this wallet number',
        ]);
      }
    });

    it('does not reveal that a recipient is frozen', async () => {
      const [sender, frozen] = [await createCustomer(), await createCustomer('Ravi Rao')];
      await db.getRepository(Wallet).update(frozen.wallet.id, { status: WalletStatus.Frozen });

      const response = await get(`recipients/${frozen.wallet.walletNumber}`, sender.token);
      expect(response.body).toEqual({
        walletNumber: frozen.wallet.walletNumber,
        displayName: 'Ravi R.',
      });
    });

    it.each(['DW123', 'dw000000000001', '%25', 'DW00000000000%25', 'asha@example.com'])(
      'requires an exact wallet number, not %s',
      async (value) => {
        const { token } = await createCustomer();
        expect((await get(`recipients/${value}`, token).expect(400)).body).toMatchObject({
          code: 'VALIDATION_FAILED',
        });
      },
    );
  });

  it('documents money as strings and requires a bearer token', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    const { paths, components } = response.body as {
      paths: Record<string, { get?: { security?: object[]; responses: object } }>;
      components: { schemas: Record<string, { properties: Record<string, { type?: string }> }> };
    };
    const documented = Object.entries(paths).filter(([path]) => path.includes('/wallets/'));

    expect(documented.map(([path]) => path).sort()).toEqual([
      '/api/v1/wallets/me',
      '/api/v1/wallets/me/balance',
      '/api/v1/wallets/me/status',
      '/api/v1/wallets/recipients/{walletNumber}',
    ]);
    for (const [, operations] of documented) {
      expect(operations.get?.security).toEqual([{ bearer: [] }]);
      expect(Object.keys(operations.get?.responses ?? {})).toEqual(
        expect.arrayContaining(['200', '401', '404']),
      );
    }
    expect(components.schemas.WalletBalanceResponse?.properties.balancePaise?.type).toBe('string');
  });
});

describe('recipient lookup rate limit', () => {
  it('counts each user separately', async () => {
    const app = await createTestApp({ config: { RECIPIENT_LOOKUP_RATE_LIMIT: 3 } });
    try {
      const server = app.getHttpServer();
      const createToken = async () => {
        const credentials = { email: newEmail(), password: PASSWORD };
        await request(server)
          .post('/api/v1/auth/register')
          .send({ ...credentials, fullName: 'Asha' });
        const login = await request(server).post('/api/v1/auth/login').send(credentials);
        return (login.body as TokenResponse).accessToken;
      };
      const lookUp = (token: string) =>
        request(server)
          .get('/api/v1/wallets/recipients/DW000000000000')
          .set('Authorization', `Bearer ${token}`);
      const [first, second] = [await createToken(), await createToken()];

      for (let attempt = 0; attempt < 3; attempt += 1) await lookUp(first).expect(404);
      const blocked = await lookUp(first).expect(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      await lookUp(second).expect(404);
    } finally {
      await app.close();
    }
  });
});

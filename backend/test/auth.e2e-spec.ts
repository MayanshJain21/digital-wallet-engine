import { randomBytes, randomUUID } from 'node:crypto';
import { Controller, Get } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Redis } from 'ioredis';
import request, { type Response } from 'supertest';
import { DataSource } from 'typeorm';
import { createAdmin } from '../src/auth/create-admin';
import { Roles } from '../src/auth/decorators/roles.decorator';
import type { TokenResponse } from '../src/auth/dto/token-response.dto';
import { AuthSession } from '../src/auth/entities/auth-session.entity';
import { RefreshToken } from '../src/auth/entities/refresh-token.entity';
import type { ErrorResponse } from '../src/common/filters/error-response.dto';
import type { UserProfile } from '../src/users/dto/user-profile.dto';
import { RoleName } from '../src/users/entities/role.entity';
import { User, UserStatus } from '../src/users/entities/user.entity';
import { createTestApp } from './support/create-test-app';

const PASSWORD = 'correct horse battery';
const ORIGIN = 'http://localhost:5173';

/** Admin endpoints arrive with later features, so the guard is tested on its own route. */
@Controller('test-only')
class AdminOnlyController {
  @Get('admin')
  @Roles(RoleName.Admin)
  admin(): { ok: true } {
    return { ok: true };
  }
}

const newEmail = () => `user-${randomBytes(6).toString('hex')}@example.com`;
const code = (response: Response) => (response.body as ErrorResponse).code;

function readCookie(response: Response): { header: string; pair: string; value: string } {
  const header = (response.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) =>
    c.startsWith('refresh_token='),
  );
  if (!header) throw new Error('No refresh cookie was set');
  const pair = header.split(';')[0] ?? '';
  return { header, pair, value: pair.slice('refresh_token='.length) };
}

describe('authentication', () => {
  let app: NestExpressApplication;
  let db: DataSource;

  beforeAll(async () => {
    app = await createTestApp({
      controllers: [AdminOnlyController],
      config: { SWAGGER_ENABLED: true },
    });
    db = app.get(DataSource);
  });

  afterAll(() => app.close());

  const post = (path: string, body?: object) =>
    request(app.getHttpServer()).post(`/api/v1/auth/${path}`).set('Origin', ORIGIN).send(body);
  const refresh = (cookie: string) => post('refresh').set('Cookie', cookie);
  const me = (token: string) =>
    request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

  async function register(email = newEmail()): Promise<UserProfile> {
    const response = await post('register', { email, password: PASSWORD, fullName: 'Asha Verma' });
    expect(response.status).toBe(201);
    return response.body as UserProfile;
  }

  async function signIn(email?: string) {
    const user = email ? { email } : await register();
    const response = await post('login', { email: user.email, password: PASSWORD }).expect(200);
    const body = response.body as TokenResponse;
    return { user: body.user, accessToken: body.accessToken, cookie: readCookie(response) };
  }

  const sessionIdOf = (accessToken: string) =>
    app.get(JwtService).decode<{ sid: string }>(accessToken).sid;

  /** Moves the last use of every token of a session outside the concurrent-use window. */
  const ageUsedTokens = (sessionId: string) =>
    db.query(
      `UPDATE refresh_tokens SET used_at = used_at - interval '1 minute' WHERE session_id = $1`,
      [sessionId],
    );

  async function waitForLockWaiters(expected: number): Promise<void> {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      const [row] = await db.query<{ waiting: number }[]>(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND query LIKE '%auth_sessions%FOR UPDATE%'`,
      );
      if (row?.waiting === expected) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Expected ${expected} requests to wait for the session lock`);
  }

  describe('registration', () => {
    it('creates a USER with a normalized email and a hashed password', async () => {
      const email = newEmail();
      const response = await post('register', {
        email: `  ${email.toUpperCase()} `,
        password: PASSWORD,
        fullName: '  Asha   Verma ',
      }).expect(201);

      expect(response.body).toEqual({
        id: expect.any(String) as string,
        email,
        fullName: 'Asha Verma',
        roles: ['USER'],
        createdAt: expect.any(String) as string,
      });
      const stored = await db
        .getRepository(User)
        .findOneOrFail({ where: { email }, select: { id: true, passwordHash: true } });
      expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('rejects a duplicate email regardless of case', async () => {
      const { email } = await register();
      const response = await post('register', {
        email: email.toUpperCase(),
        password: PASSWORD,
        fullName: 'Someone Else',
      }).expect(409);

      expect(code(response)).toBe('EMAIL_ALREADY_REGISTERED');
      expect(response.text).not.toContain(email);
    });

    it('creates one account when identical requests arrive together', async () => {
      const body = { email: newEmail(), password: PASSWORD, fullName: 'Asha' };
      const responses = await Promise.all(Array.from({ length: 5 }, () => post('register', body)));

      expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
      expect(await db.getRepository(User).countBy({ email: body.email })).toBe(1);
    });

    it.each([
      ['email', { email: 'not-an-email' }],
      ['email', { email: 'üser@example.com' }],
      ['email', { email: ['a@example.com'] }],
      ['password', { password: 'too short' }],
      ['password', { password: 'x'.repeat(129) }],
      ['fullName', { fullName: '   ' }],
      ['fullName', { fullName: 'Null\u0000Byte' }],
      ['fullName', { fullName: '<script>' }],
      ['fullName', { fullName: undefined }],
    ])('rejects an invalid %s: %j', async (field, change) => {
      const response = await post('register', {
        email: newEmail(),
        password: PASSWORD,
        fullName: 'Asha',
        ...change,
      }).expect(400);

      expect((response.body as ErrorResponse).details?.map((d) => d.field)).toEqual([field]);
    });

    it.each([{ role: 'ADMIN' }, { roles: ['ADMIN'] }, { status: 'ACTIVE' }, { id: randomUUID() }])(
      'rejects an attempt to set %j',
      async (extra) => {
        const email = newEmail();
        await post('register', { email, password: PASSWORD, fullName: 'Mallory', ...extra }).expect(
          400,
        );

        expect(await db.getRepository(User).countBy({ email })).toBe(0);
      },
    );
  });

  describe('login', () => {
    it('returns an access token and a protected refresh cookie', async () => {
      const { email } = await register();
      const response = await post('login', { email, password: PASSWORD }).expect(200);
      const { header, value } = readCookie(response);

      expect(response.body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: 900,
        user: { email, roles: ['USER'] },
      });
      expect(response.headers['cache-control']).toBe('no-store');
      for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/v1/auth']) {
        expect(header).toContain(attribute);
      }
      const days =
        (Date.parse(/Expires=([^;]+)/.exec(header)?.[1] ?? '') - Date.now()) / 86_400_000;
      expect(days).toBeCloseTo(7, 1);

      expect(response.text).not.toContain(value);
      expect(response.text).not.toMatch(/password|argon2/i);
      expect(await db.getRepository(RefreshToken).countBy({ tokenHash: value.slice(0, 64) })).toBe(
        0,
      );
    });

    it('answers identically for a wrong password, unknown email and suspended user', async () => {
      const [active, suspended] = [await register(), await register()];
      await db.getRepository(User).update(suspended.id, { status: UserStatus.Suspended });

      const responses = await Promise.all([
        post('login', { email: active.email, password: 'wrong password!' }),
        post('login', { email: newEmail(), password: PASSWORD }),
        post('login', { email: suspended.email, password: PASSWORD }),
      ]);
      for (const response of responses) {
        expect(response.status).toBe(401);
        expect(response.headers['set-cookie']).toBeUndefined();
        expect(response.body).toMatchObject({
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect',
        });
      }
    });
  });

  describe('access tokens', () => {
    it('identifies the user', async () => {
      const { user, accessToken } = await signIn();
      const response = await me(accessToken).expect(200);

      expect(response.body).toEqual(user);
      expect(Object.keys(response.body as object).sort()).toEqual([
        'createdAt',
        'email',
        'fullName',
        'id',
        'roles',
      ]);
    });

    it('requires a token', async () => {
      const response = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
      expect(code(response)).toBe('UNAUTHENTICATED');
    });

    it('rejects expired, foreign and forged tokens', async () => {
      const { user, accessToken } = await signIn();
      const jwt = app.get(JwtService);
      const payload = { sub: user.id, sid: sessionIdOf(accessToken) };
      const unsigned = [
        { alg: 'none', typ: 'JWT' },
        { ...payload, exp: 9_999_999_999 },
      ]
        .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
        .join('.');

      // Proves that the payload is acceptable, so each case below fails for its own reason.
      await me(jwt.sign(payload)).expect(200);

      expect(code(await me(jwt.sign(payload, { expiresIn: -1 })).expect(401))).toBe(
        'ACCESS_TOKEN_EXPIRED',
      );
      for (const token of [
        jwt.sign(payload, { issuer: 'someone-else' }),
        jwt.sign(payload, { audience: 'another-app' }),
        jwt.sign(payload, { secret: 'another-secret-that-is-long-enough' }),
        jwt.sign(payload, { algorithm: 'HS512' }),
        jwt.sign({ ...payload, sub: randomUUID() }),
        `${unsigned}.`,
        'garbage',
      ]) {
        expect(code(await me(token).expect(401))).toBe('UNAUTHENTICATED');
      }
    });

    it('stops working as soon as the user is suspended', async () => {
      const { user, accessToken, cookie } = await signIn();
      await db.getRepository(User).update(user.id, { status: UserStatus.Suspended });

      await me(accessToken).expect(401);
      await refresh(cookie.pair).expect(401);
    });
  });

  describe('refresh', () => {
    it('rotates the token without extending the session', async () => {
      const { user, accessToken, cookie } = await signIn();
      const response = await refresh(cookie.pair).expect(200);
      const next = readCookie(response);

      expect(next.value).not.toBe(cookie.value);
      const expiry = (header: string) => /Expires=[^;]+/.exec(header)?.[0];
      expect(expiry(next.header)).toBeDefined();
      expect(expiry(next.header)).toBe(expiry(cookie.header));
      expect((response.body as TokenResponse).user).toEqual(user);
      expect(sessionIdOf((response.body as TokenResponse).accessToken)).toBe(
        sessionIdOf(accessToken),
      );
      await me((response.body as TokenResponse).accessToken).expect(200);
      await refresh(next.pair).expect(200);
    });

    it('revokes the session when an old token is reused', async () => {
      const [victim, otherDevice] = await (async () => {
        const first = await signIn();
        return [first, await signIn(first.user.email)] as const;
      })();
      const next = readCookie(await refresh(victim.cookie.pair).expect(200));
      await ageUsedTokens(sessionIdOf(victim.accessToken));

      const replay = await refresh(victim.cookie.pair).expect(401);
      expect(code(replay)).toBe('INVALID_REFRESH_TOKEN');
      expect(readCookie(replay).value).toBe('');

      await refresh(next.pair).expect(401);
      await me(victim.accessToken).expect(401);
      const session = await db
        .getRepository(AuthSession)
        .findOneByOrFail({ id: sessionIdOf(victim.accessToken) });
      expect(session.revocationReason).toBe('TOKEN_REUSE');

      await me(otherDevice.accessToken).expect(200);
    });

    it('lets exactly one of many concurrent requests succeed', async () => {
      const { accessToken, cookie } = await signIn();
      const responses = await Promise.all(Array.from({ length: 10 }, () => refresh(cookie.pair)));

      const winners = responses.filter((r) => r.status === 200);
      const losers = responses.filter((r) => r.status === 409);
      expect([winners.length, losers.length]).toEqual([1, 9]);
      for (const loser of losers) {
        expect(code(loser)).toBe('REFRESH_TOKEN_ALREADY_USED');
        expect(loser.headers['set-cookie']).toBeUndefined();
      }
      expect(
        await db.getRepository(RefreshToken).countBy({ sessionId: sessionIdOf(accessToken) }),
      ).toBe(2);
      await refresh(readCookie(winners[0] as Response).pair).expect(200);
    });

    it('makes overlapping requests take turns on the session', async () => {
      const { accessToken, cookie } = await signIn();
      const blocker = db.createQueryRunner();
      await blocker.startTransaction();
      let responses: Response[];
      try {
        // Hold the session until both requests are waiting for it, so that they truly overlap.
        await blocker.query(`SELECT 1 FROM auth_sessions WHERE id = $1 FOR UPDATE`, [
          sessionIdOf(accessToken),
        ]);
        const pending = Promise.all([refresh(cookie.pair), refresh(cookie.pair)]);
        await waitForLockWaiters(2);
        await blocker.commitTransaction();
        responses = await pending;
      } finally {
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }

      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    });

    it('rejects missing, unknown and expired tokens', async () => {
      const { accessToken, cookie } = await signIn();
      await db
        .getRepository(AuthSession)
        .update(sessionIdOf(accessToken), { expiresAt: new Date(Date.now() - 1000) });

      await post('refresh').expect(401);
      await refresh('refresh_token=unknown').expect(401);
      await refresh(cookie.pair).expect(401);
      await me(accessToken).expect(401);
    });
  });

  describe('logout', () => {
    it('ends only the current session, immediately', async () => {
      const first = await signIn();
      const second = await signIn(first.user.email);

      const response = await post('logout').set('Cookie', first.cookie.pair).expect(204);
      expect(readCookie(response).value).toBe('');

      await refresh(first.cookie.pair).expect(401);
      await me(first.accessToken).expect(401);
      await me(second.accessToken).expect(200);
    });

    it('succeeds without a session', async () => {
      await post('logout').expect(204);
      await post('logout').set('Cookie', 'refresh_token=unknown').expect(204);
    });
  });

  describe('CSRF protection', () => {
    it.each(['login', 'refresh', 'logout'])('rejects a foreign origin on %s', async (path) => {
      const { user, accessToken, cookie } = await signIn();

      for (const headers of [
        { Origin: 'https://evil.example' },
        { Origin: 'null' },
        { 'Sec-Fetch-Site': 'cross-site' },
      ]) {
        const response = await request(app.getHttpServer())
          .post(`/api/v1/auth/${path}`)
          .set(headers)
          .set('Cookie', cookie.pair)
          .send({ email: user.email, password: PASSWORD })
          .expect(403);
        expect(code(response)).toBe('UNTRUSTED_ORIGIN');
      }
      await me(accessToken).expect(200);
    });

    it('allows same-origin pages and non-browser clients', async () => {
      const server = app.getHttpServer();

      await request(server).post('/api/v1/auth/logout').expect(204);
      await request(server)
        .post('/api/v1/auth/logout')
        .set({ Origin: 'http://localhost:3000', 'Sec-Fetch-Site': 'same-origin' })
        .expect(204);
    });
  });

  describe('roles', () => {
    const adminRoute = (token?: string) => {
      const call = request(app.getHttpServer()).get('/api/v1/test-only/admin');
      return token ? call.set('Authorization', `Bearer ${token}`) : call;
    };

    it('admits administrators and refuses everyone else', async () => {
      const email = newEmail();
      const details = { email, password: PASSWORD, fullName: 'Administrator' };
      expect(await createAdmin(db, details)).toBe('created');
      expect(await createAdmin(db, details)).toBe('already-exists');
      const admin = await signIn(email);
      const user = await signIn();

      expect(admin.user.roles).toEqual(['ADMIN']);
      await adminRoute(admin.accessToken).expect(200);
      expect(code(await adminRoute(user.accessToken).expect(403))).toBe('INSUFFICIENT_ROLE');
      await adminRoute().expect(401);

      await db.query(`DELETE FROM user_roles WHERE user_id = $1`, [admin.user.id]);
      await adminRoute(admin.accessToken).expect(403);
    });

    it('ignores roles claimed inside a token', async () => {
      const { user, accessToken } = await signIn();
      const token = app
        .get(JwtService)
        .sign({ sub: user.id, sid: sessionIdOf(accessToken), roles: ['ADMIN'] });

      await adminRoute(token).expect(403);
    });

    it('never promotes an existing account or accepts a weak admin password', async () => {
      const { email } = await register();

      await expect(
        createAdmin(db, { email, password: PASSWORD, fullName: 'Admin' }),
      ).rejects.toThrow('will not be promoted');
      await expect(
        createAdmin(db, { email: newEmail(), password: 'admin', fullName: 'Admin' }),
      ).rejects.toThrow('password must be longer');
      await expect(createAdmin(db, {})).rejects.toThrow('Invalid administrator details');
    });
  });

  it('documents the endpoints and their security', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    const { paths, components } = response.body as {
      paths: Record<string, Record<string, { security?: object[]; responses: object }>>;
      components: { securitySchemes: object };
    };

    expect(
      Object.keys(paths)
        .filter((path) => path.includes('/auth/'))
        .sort(),
    ).toEqual([
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/refresh',
      '/api/v1/auth/register',
    ]);
    expect(paths['/api/v1/auth/me']?.get?.security).toEqual([{ bearer: [] }]);
    expect(Object.keys(paths['/api/v1/auth/register']?.post?.responses ?? {})).toEqual(
      expect.arrayContaining(['201', '400', '409', '429']),
    );
    expect(Object.keys(components.securitySchemes)).toEqual(['bearer', 'refresh_token']);
  });
});

describe('authentication rate limiting', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({
      config: { AUTH_RATE_LIMIT_PER_CLIENT: 3, AUTH_RATE_LIMIT_PER_ACCOUNT: 5 },
    });
  });

  afterAll(() => app.close());

  const randomAddress = () => `10.${[...randomBytes(3)].join('.')}`;
  const login = (address: string, email = newEmail()) =>
    request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', address)
      .send({ email, password: 'wrong password!' });

  async function expectClientLimit(): Promise<void> {
    const address = randomAddress();
    for (let attempt = 0; attempt < 3; attempt += 1) await login(address).expect(401);

    const blocked = await login(address).expect(429);
    expect(code(blocked)).toBe('TOO_MANY_REQUESTS');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    await login(randomAddress()).expect(401);
  }

  it('limits attempts per client address', expectClientLimit);

  it('limits attempts per account across addresses', async () => {
    const email = newEmail();
    for (let attempt = 0; attempt < 5; attempt += 1)
      await login(randomAddress(), email).expect(401);

    await login(randomAddress(), email.toUpperCase()).expect(429);
  });

  it('stores expiring counters in Redis without email addresses', async () => {
    const redis = app.get(Redis);
    const email = newEmail();
    await login(randomAddress(), email).expect(401);

    const keys = await redis.keys('throttle:*');
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.some((key) => key.includes(email))).toBe(false);
    for (const key of keys) expect(await redis.pttl(key)).toBeGreaterThan(0);
  });

  it('keeps limiting when Redis is unavailable', async () => {
    app.get(Redis).disconnect();
    await expectClientLimit();
  });
});

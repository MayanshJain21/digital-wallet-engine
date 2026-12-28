import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager, IsNull, MoreThan } from 'typeorm';
import type { EnvironmentVariables } from '../config/environment';
import { UserStatus } from '../users/entities/user.entity';
import { toProfile, UsersService } from '../users/users.service';
import type { AuthenticatedUser } from './authenticated-user';
import { AuthSession, SessionRevocationReason } from './entities/auth-session.entity';
import { RefreshToken } from './entities/refresh-token.entity';

/**
 * Two tabs, or a retry after a lost response, can present the same token twice. Within this window
 * the second request is refused without ending the session. It never receives a token.
 */
const CONCURRENT_USE_WINDOW_MS = 10_000;
const DAY_MS = 86_400_000;

export interface IssuedRefreshToken {
  token: string;
  sessionId: string;
  expiresAt: Date;
}

export type RotationResult =
  | { outcome: 'rotated'; issued: IssuedRefreshToken; userId: string }
  | { outcome: 'already-used' }
  | { outcome: 'invalid' };

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async start(userId: string): Promise<IssuedRefreshToken> {
    const lifetimeMs = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * DAY_MS;

    return this.dataSource.transaction(async (manager) => {
      const session = await manager.save(AuthSession, {
        userId,
        expiresAt: new Date(Date.now() + lifetimeMs),
      });
      return this.issueToken(manager, session);
    });
  }

  /**
   * Exchanges a token for its successor. Locking the session makes concurrent requests take turns,
   * so exactly one of them can use a token. Failures are returned, not thrown, because throwing
   * would roll back the revocation of a compromised session.
   */
  async rotate(token: string): Promise<RotationResult> {
    return this.dataSource.transaction(async (manager): Promise<RotationResult> => {
      const tokenHash = hashToken(token);
      const known = await manager.findOneBy(RefreshToken, { tokenHash });
      if (!known) return { outcome: 'invalid' };

      const session = await manager.findOneOrFail(AuthSession, {
        where: { id: known.sessionId },
        lock: { mode: 'pessimistic_write' },
      });
      if (session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        return { outcome: 'invalid' };
      }

      // Read again: another request may have used the token while this one waited for the lock.
      const current = await manager.findOneByOrFail(RefreshToken, { id: known.id });
      if (current.usedAt) {
        if (Date.now() - current.usedAt.getTime() < CONCURRENT_USE_WINDOW_MS) {
          return { outcome: 'already-used' };
        }
        await manager.update(AuthSession, session.id, {
          revokedAt: new Date(),
          revocationReason: SessionRevocationReason.TokenReuse,
        });
        this.logger.warn({
          msg: 'Refresh token reuse detected, session revoked',
          userId: session.userId,
          sessionId: session.id,
        });
        return { outcome: 'invalid' };
      }

      await manager.update(RefreshToken, current.id, { usedAt: new Date() });
      const issued = await this.issueToken(manager, session);
      return { outcome: 'rotated', issued, userId: session.userId };
    });
  }

  /** Accepts any token of the session, including a used one. Unknown tokens are ignored. */
  async revoke(token: string): Promise<void> {
    const known = await this.dataSource
      .getRepository(RefreshToken)
      .findOneBy({ tokenHash: hashToken(token) });
    if (!known) return;

    await this.dataSource
      .getRepository(AuthSession)
      .update(
        { id: known.sessionId, revokedAt: IsNull() },
        { revokedAt: new Date(), revocationReason: SessionRevocationReason.Logout },
      );
  }

  /**
   * Loads the user of a live session. Checking on every request makes logout, suspension and role
   * changes take effect immediately instead of when the access token expires.
   */
  async findActiveUser(sessionId: string, userId: string): Promise<AuthenticatedUser | null> {
    const session = await this.dataSource.getRepository(AuthSession).findOne({
      where: {
        id: sessionId,
        userId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
        user: { status: UserStatus.Active },
      },
      relations: { user: true },
    });
    if (!session?.user) return null;

    const roles = await this.users.findRoles(userId);
    return { profile: toProfile(session.user, roles), sessionId };
  }

  private async issueToken(
    manager: EntityManager,
    session: Pick<AuthSession, 'id' | 'expiresAt'>,
  ): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    await manager.insert(RefreshToken, { sessionId: session.id, tokenHash: hashToken(token) });
    return { token, sessionId: session.id, expiresAt: session.expiresAt };
  }
}

/** A fast hash is enough here: the token has 256 random bits, so it cannot be guessed. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

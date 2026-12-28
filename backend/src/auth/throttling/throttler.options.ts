import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { minutes, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request } from 'express';
import type { EnvironmentVariables } from '../../config/environment';

/** Refreshing and signing out are routine, so they get a more generous limit than guessing. */
const SESSION_ROUTE_LIMIT_FACTOR = 6;

/** The library hashes trackers, so email addresses never appear in Redis keys. */
export function buildThrottlerOptions(
  config: ConfigService<EnvironmentVariables, true>,
  storage: ThrottlerStorage,
): ThrottlerModuleOptions {
  const isRoute = (context: ExecutionContext, ...names: string[]) =>
    names.includes(context.getHandler().name);

  return {
    storage,
    setHeaders: false,
    throttlers: [
      {
        name: 'client',
        ttl: minutes(1),
        limit: (context) => {
          const limit = config.get('AUTH_RATE_LIMIT_PER_CLIENT', { infer: true });
          return isRoute(context, 'refresh', 'logout') ? limit * SESSION_ROUTE_LIMIT_FACTOR : limit;
        },
      },
      {
        // Slows guessing against one account from many addresses.
        name: 'account',
        ttl: minutes(15),
        limit: () => config.get('AUTH_RATE_LIMIT_PER_ACCOUNT', { infer: true }),
        skipIf: (context) => !isRoute(context, 'login'),
        getTracker: (request) => {
          const { email } = ((request as Request).body ?? {}) as { email?: unknown };
          return typeof email === 'string' ? email.trim().toLowerCase() : 'invalid';
        },
      },
    ],
  };
}

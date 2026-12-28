import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { minutes, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import type { EnvironmentVariables } from '../config/environment';
import { RATE_LIMIT_POLICY, type RateLimitPolicy } from './rate-limited.decorator';

/** Refreshing and signing out are routine, so they get a more generous limit than guessing. */
const SESSION_LIMIT_FACTOR = 6;

const reflector = new Reflector();

function policyOf(context: ExecutionContext): RateLimitPolicy {
  return reflector.get<RateLimitPolicy>(RATE_LIMIT_POLICY, context.getHandler());
}

/** The library hashes trackers, so email addresses never appear in Redis keys. */
export function buildRateLimitOptions(
  config: ConfigService<EnvironmentVariables, true>,
  storage: ThrottlerStorage,
): ThrottlerModuleOptions {
  return {
    storage,
    setHeaders: false,
    throttlers: [
      {
        // Counts by client address, because the caller is not signed in yet.
        name: 'client',
        ttl: minutes(1),
        limit: (context) => {
          const limit = config.get('AUTH_RATE_LIMIT_PER_CLIENT', { infer: true });
          return policyOf(context) === 'session' ? limit * SESSION_LIMIT_FACTOR : limit;
        },
        skipIf: (context) => policyOf(context) === 'recipient-lookup',
      },
      {
        // Slows guessing against one account from many addresses.
        name: 'account',
        ttl: minutes(15),
        limit: () => config.get('AUTH_RATE_LIMIT_PER_ACCOUNT', { infer: true }),
        skipIf: (context) => policyOf(context) !== 'sign-in',
        getTracker: (request) => {
          const { email } = ((request as Request).body ?? {}) as { email?: unknown };
          return typeof email === 'string' ? email.trim().toLowerCase() : 'invalid';
        },
      },
      {
        // Stops a signed-in user from collecting the names behind wallet numbers.
        name: 'user',
        ttl: minutes(1),
        limit: () => config.get('RECIPIENT_LOOKUP_RATE_LIMIT', { infer: true }),
        skipIf: (context) => policyOf(context) !== 'recipient-lookup',
        getTracker: (request) => (request.user as AuthenticatedUser).profile.id,
      },
    ],
  };
}

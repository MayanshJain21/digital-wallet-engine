import { applyDecorators, HttpStatus, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiErrors } from '../common/filters/api-errors.decorator';
import { RateLimitGuard } from './rate-limit.guard';

export type RateLimitPolicy = 'registration' | 'sign-in' | 'session' | 'recipient-lookup';

export const RATE_LIMIT_POLICY = 'rate-limiting:policy';

/** Applies a policy defined in rate-limit.options.ts. */
export const RateLimited = (policy: RateLimitPolicy) =>
  applyDecorators(
    SetMetadata(RATE_LIMIT_POLICY, policy),
    UseGuards(RateLimitGuard),
    ApiErrors(HttpStatus.TOO_MANY_REQUESTS),
  );

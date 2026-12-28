import { Injectable, Logger } from '@nestjs/common';
import { type ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { Redis } from 'ioredis';

type ThrottlerRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/** Counting and setting the expiry in one script means a counter can never be left to live forever. */
const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {hits, redis.call('PTTL', KEYS[1])}
`;

/**
 * Fixed-window counters shared by all API processes. If Redis is unavailable, each process counts
 * in its own memory, so rate limiting never disappears and an outage never blocks sign-in.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private fallbackActive = false;

  constructor(
    private readonly redis: Redis,
    private readonly fallback: ThrottlerStorageService,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerRecord> {
    try {
      const [totalHits, remainingMs] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        1,
        `throttle:${throttlerName}:${key}`,
        ttl,
      )) as [number, number];
      this.fallbackActive = false;

      const secondsLeft = Math.ceil(remainingMs / 1000);
      const isBlocked = totalHits > limit;
      return {
        totalHits,
        timeToExpire: secondsLeft,
        isBlocked,
        timeToBlockExpire: isBlocked ? secondsLeft : 0,
      };
    } catch (error) {
      if (!this.fallbackActive) {
        this.fallbackActive = true;
        const reason = error instanceof Error ? error.message : 'unknown error';
        this.logger.warn(`Counting rate limits in memory because Redis failed: ${reason}`);
      }
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }
}

import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { EnvironmentVariables } from '../config/environment';

/**
 * Redis holds disposable data only, such as rate limits and cached analytics. It must never hold
 * balances or decide whether money can be spent. The API therefore starts and keeps running
 * without Redis: commands fail immediately while the client reconnects in the background.
 */
@Global()
@Module({
  providers: [
    {
      provide: Redis,
      inject: [ConfigService],
      useFactory: createRedisClient,
    },
  ],
  exports: [Redis],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(Redis) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.redis.status === 'end') return;
    if (this.redis.status !== 'ready') {
      this.redis.disconnect();
      return;
    }
    // quit() resolves on the server's reply, slightly before the socket closes.
    const ended = new Promise<void>((resolve) => this.redis.once('end', resolve));
    await this.redis.quit().catch(() => this.redis.disconnect());
    await ended;
  }
}

export function createRedisClient(config: ConfigService<EnvironmentVariables, true>): Redis {
  const logger = new Logger('Redis');
  const redis = new Redis({
    host: config.get('REDIS_HOST', { infer: true }),
    port: config.get('REDIS_PORT', { infer: true }),
    password: config.get('REDIS_PASSWORD', { infer: true }),
    connectionName: 'digital-wallet-api',
    connectTimeout: 5_000,
    commandTimeout: 2_000,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });

  // The client emits an error for every reconnection attempt; log once per outage.
  let outageLogged = false;
  redis.on('error', (error: Error) => {
    if (outageLogged) return;
    outageLogged = true;
    logger.error(`Connection problem, retrying in the background: ${error.message}`);
  });
  redis.on('ready', () => {
    outageLogged = false;
    logger.log('Connected');
  });

  return redis;
}

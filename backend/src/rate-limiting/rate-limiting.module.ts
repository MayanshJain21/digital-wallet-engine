import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { buildRateLimitOptions } from './rate-limit.options';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { ThrottlerStorageModule } from './throttler-storage.module';

/** ThrottlerModule is global, so importing this once makes @RateLimited() work everywhere. */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ThrottlerStorageModule],
      inject: [ConfigService, RedisThrottlerStorage],
      useFactory: buildRateLimitOptions,
    }),
  ],
})
export class RateLimitingModule {}

import { Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import type { DependencyStatus, ReadinessResponse } from './readiness-response.dto';

const CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly redis: Redis,
  ) {}

  async checkReadiness(): Promise<ReadinessResponse> {
    const [postgres, redis] = await Promise.all([
      this.check('PostgreSQL', () => this.dataSource.query('SELECT 1')),
      this.check('Redis', () => this.redis.ping()),
    ]);

    return {
      status: postgres === 'up' && redis === 'up' ? 'ok' : 'unavailable',
      checks: { postgres, redis },
      timestamp: new Date().toISOString(),
    };
  }

  /** The reason for a failure is logged but never returned, because it can reveal host names. */
  private async check(name: string, probe: () => Promise<unknown>): Promise<DependencyStatus> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS);
    });

    try {
      await Promise.race([probe(), timeout]);
      return 'up';
    } catch (error) {
      this.logger.warn(
        `${name} check failed: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}

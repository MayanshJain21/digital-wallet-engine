import type { Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import type { EnvironmentVariables } from '../../src/config/environment';

/** Starts the real application, optionally with test-only routes and changed settings. */
export async function createTestApp(
  options: {
    controllers?: Type[];
    config?: Partial<
      Pick<
        EnvironmentVariables,
        | 'SWAGGER_ENABLED'
        | 'AUTH_RATE_LIMIT_PER_CLIENT'
        | 'AUTH_RATE_LIMIT_PER_ACCOUNT'
        | 'RECIPIENT_LOOKUP_RATE_LIMIT'
      >
    >;
  } = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });

  // These settings are read after the application has been created, so they can still change here.
  const config = app.get<ConfigService<Record<string, unknown>>>(ConfigService);
  for (const [name, value] of Object.entries(options.config ?? {})) config.set(name, value);

  configureApp(app);
  return app.init();
}

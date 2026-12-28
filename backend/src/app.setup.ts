import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { REFRESH_COOKIE } from './auth/refresh-cookie';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { REQUEST_ID_HEADER } from './common/logging/logger.options';
import { createValidationPipe } from './common/validation/validation.pipe';
import type { EnvironmentVariables } from './config/environment';
import { REPLAYED_HEADER } from './idempotency/idempotency-key.decorator';

/** Shared by main.ts and the end-to-end tests, so tests exercise the real HTTP configuration. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  app.useLogger(app.get(Logger));
  app.set('trust proxy', config.get('TRUST_PROXY_HOPS', { infer: true }));
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
    exposedHeaders: [REQUEST_ID_HEADER, REPLAYED_HEADER, 'Retry-After'],
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Digital Wallet API')
        .setDescription('Simulated INR wallet platform. No real money is involved.')
        .setVersion('0.1.0')
        .addBearerAuth()
        .addCookieAuth(REFRESH_COOKIE, { type: 'apiKey', in: 'cookie' }, REFRESH_COOKIE)
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document);
  }
}

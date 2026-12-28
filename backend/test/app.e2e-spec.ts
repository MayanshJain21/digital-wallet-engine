import { Body, Controller, Get, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import { Redis } from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { EnvironmentVariables } from '../src/config/environment';

const ALLOWED_ORIGIN = 'http://localhost:5173';

class EchoDto {
  @IsString()
  name: string;
}

/** Test-only routes that trigger failures the real API does not expose. */
@Controller('test-only')
class FailureController {
  @Get('crash')
  crash(): never {
    throw new Error('connection string postgres://secret');
  }

  @Post('echo')
  echo(@Body() body: EchoDto): EchoDto {
    return body;
  }
}

async function createApp(swaggerEnabled: boolean): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [FailureController],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  app
    .get<ConfigService<EnvironmentVariables, true>>(ConfigService)
    .set('SWAGGER_ENABLED', swaggerEnabled);
  configureApp(app);
  return app.init();
}

describe('HTTP application', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createApp(true);
  });

  afterAll(() => app.close());

  it('reports liveness', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      uptimeSeconds: expect.any(Number) as number,
      timestamp: expect.any(String) as string,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('reports readiness of PostgreSQL and Redis', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);

    expect(response.body).toEqual({
      status: 'ok',
      checks: { postgres: 'up', redis: 'up' },
      timestamp: expect.any(String) as string,
    });
  });

  it('sets security headers and hides the framework', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('allows configured origins only', async () => {
    const allowed = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Origin', ALLOWED_ORIGIN);
    const denied = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Origin', 'https://evil.example');

    expect(allowed.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns the standard error shape with the request ID', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/missing?token=abc')
      .set('X-Request-Id', 'client-request-1')
      .expect(404);

    expect(response.headers['x-request-id']).toBe('client-request-1');
    expect(response.body).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      path: '/api/v1/missing',
      requestId: 'client-request-1',
    });
  });

  it('does not leak internal error details', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/test-only/crash').expect(500);

    expect(response.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    expect(response.text).not.toContain('postgres');
  });

  it('rejects invalid and unknown fields', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/test-only/echo')
      .send({ name: 1, role: 'ADMIN' })
      .expect(400);

    const body = response.body as { code: string; details: { field: string }[] };
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.details.map((detail) => detail.field).sort()).toEqual(['name', 'role']);
  });

  it('handles malformed and oversized bodies as client errors', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/test-only/echo')
      .set('Content-Type', 'application/json')
      .send('{"name":')
      .expect(400);

    const oversized = await request(app.getHttpServer())
      .post('/api/v1/test-only/echo')
      .send({ name: 'x'.repeat(200_000) })
      .expect(413);
    expect(oversized.body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('documents the health endpoint', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(200);
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    expect((response.body as { paths: object }).paths).toHaveProperty(['/api/v1/health/live']);
  });
});

describe('readiness with a failed dependency', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    app = await createApp(false);
  });

  afterEach(() => app.close());

  it('reports Redis as down', async () => {
    app.get(Redis).disconnect();

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(response.body).toMatchObject({
      status: 'unavailable',
      checks: { postgres: 'up', redis: 'down' },
    });
  });

  it('reports PostgreSQL as down while liveness stays healthy', async () => {
    await app.get(DataSource).destroy();

    const response = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(503);
    expect(response.body).toMatchObject({
      status: 'unavailable',
      checks: { postgres: 'down', redis: 'up' },
    });
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
  });
});

describe('shutdown', () => {
  it('closes the PostgreSQL pool and the Redis connection', async () => {
    const app = await createApp(false);
    const [dataSource, redis] = [app.get(DataSource), app.get(Redis)];
    await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);

    await app.close();

    expect(dataSource.isInitialized).toBe(false);
    expect(redis.status).toBe('end');
  });
});

describe('with Swagger disabled', () => {
  it('does not serve the API documentation', async () => {
    const app = await createApp(false);
    await request(app.getHttpServer()).get('/api/docs').expect(404);
    await app.close();
  });
});

import { NodeEnvironment, validateEnvironment } from './environment';

const CORS_ORIGINS = 'http://localhost:5173';
const REQUIRED = {
  CORS_ORIGINS,
  DATABASE_NAME: 'wallet',
  DATABASE_USER: 'wallet',
  DATABASE_PASSWORD: 'database-password',
  REDIS_PASSWORD: 'redis-password',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('validateEnvironment', () => {
  it('applies defaults when only required variables are set', () => {
    expect(validateEnvironment(REQUIRED)).toMatchObject({
      NODE_ENV: NodeEnvironment.Development,
      PORT: 3000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: [CORS_ORIGINS],
      SWAGGER_ENABLED: false,
      DATABASE_HOST: 'localhost',
      DATABASE_PORT: 5432,
      DATABASE_POOL_MAX: 10,
      REDIS_HOST: 'localhost',
      REDIS_PORT: 6379,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
      COOKIE_SECURE: true,
    });
  });

  it('converts strings to typed values', () => {
    const environment = validateEnvironment({
      ...REQUIRED,
      NODE_ENV: 'production',
      PORT: '8080',
      SWAGGER_ENABLED: 'true',
      CORS_ORIGINS: 'https://wallet.example.com, http://localhost:5173',
    });

    expect(environment.NODE_ENV).toBe(NodeEnvironment.Production);
    expect(environment.PORT).toBe(8080);
    expect(environment.SWAGGER_ENABLED).toBe(true);
    expect(environment.CORS_ORIGINS).toEqual([
      'https://wallet.example.com',
      'http://localhost:5173',
    ]);
  });

  it.each([
    ['NODE_ENV', { NODE_ENV: 'staging' }],
    ['PORT', { PORT: '70000' }],
    ['PORT', { PORT: '30x' }],
    ['PORT', { PORT: '' }],
    ['LOG_LEVEL', { LOG_LEVEL: 'verbose' }],
    ['SWAGGER_ENABLED', { SWAGGER_ENABLED: 'yes' }],
    ['DATABASE_PORT', { DATABASE_PORT: 'abc' }],
    ['DATABASE_NAME', { DATABASE_NAME: undefined }],
    ['DATABASE_USER', { DATABASE_USER: '' }],
    ['DATABASE_PASSWORD', { DATABASE_PASSWORD: '' }],
    ['DATABASE_POOL_MAX', { DATABASE_POOL_MAX: '0' }],
    ['REDIS_PORT', { REDIS_PORT: '0' }],
    ['REDIS_PASSWORD', { REDIS_PASSWORD: undefined }],
    ['JWT_ACCESS_SECRET', { JWT_ACCESS_SECRET: undefined }],
    ['JWT_ACCESS_SECRET', { JWT_ACCESS_SECRET: 'x'.repeat(31) }],
    ['JWT_ACCESS_TTL_SECONDS', { JWT_ACCESS_TTL_SECONDS: '86400' }],
    ['COOKIE_SECURE', { NODE_ENV: 'production', COOKIE_SECURE: 'false' }],
    ['CORS_ORIGINS', { CORS_ORIGINS: undefined }],
    ['CORS_ORIGINS', { CORS_ORIGINS: '*' }],
    ['CORS_ORIGINS', { CORS_ORIGINS: ' , ' }],
  ])('rejects an invalid %s: %j', (name, overrides) => {
    expect(() => validateEnvironment({ ...REQUIRED, ...overrides })).toThrow(name);
  });

  it('does not reveal rejected values', () => {
    let message = '';
    try {
      validateEnvironment({ ...REQUIRED, CORS_ORIGINS: 'super-secret-value' });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('CORS_ORIGINS');
    expect(message).not.toContain('super-secret-value');
  });
});

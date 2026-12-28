import { NodeEnvironment, validateEnvironment } from './environment';

const CORS_ORIGINS = 'http://localhost:5173';

describe('validateEnvironment', () => {
  it('applies defaults when only required variables are set', () => {
    expect(validateEnvironment({ CORS_ORIGINS })).toMatchObject({
      NODE_ENV: NodeEnvironment.Development,
      PORT: 3000,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: [CORS_ORIGINS],
      SWAGGER_ENABLED: false,
    });
  });

  it('converts strings to typed values', () => {
    const environment = validateEnvironment({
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
    ['CORS_ORIGINS', { CORS_ORIGINS: undefined }],
    ['CORS_ORIGINS', { CORS_ORIGINS: '*' }],
    ['CORS_ORIGINS', { CORS_ORIGINS: ' , ' }],
  ])('rejects an invalid %s: %j', (name, overrides) => {
    expect(() => validateEnvironment({ CORS_ORIGINS, ...overrides })).toThrow(name);
  });

  it('does not reveal rejected values', () => {
    let message = '';
    try {
      validateEnvironment({ CORS_ORIGINS: 'super-secret-value' });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('CORS_ORIGINS');
    expect(message).not.toContain('super-secret-value');
  });
});

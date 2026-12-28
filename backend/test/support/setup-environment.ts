/** Fixed configuration for tests, independent of any local .env file. */
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-only-secret-that-is-long-enough',
  // Tests share one address, so limits are lowered only where they are tested.
  AUTH_RATE_LIMIT_PER_CLIENT: '100000',
  AUTH_RATE_LIMIT_PER_ACCOUNT: '100000',
  RECIPIENT_LOOKUP_RATE_LIMIT: '100000',
  TRUST_PROXY_HOPS: '1',
});

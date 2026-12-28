import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';

declare global {
  var testContainers: StartedTestContainer[] | undefined;
}

/** Tests use the image versions from docker-compose.yml, so the two cannot drift apart. */
function composeImage(name: string): string {
  const compose = readFileSync(resolve(__dirname, '../../../docker-compose.yml'), 'utf8');
  const image = new RegExp(`image: (${name}:\\S+)`).exec(compose)?.[1];
  if (!image) throw new Error(`No ${name} image found in docker-compose.yml`);
  return image;
}

export default async function startContainers(): Promise<void> {
  const password = randomBytes(16).toString('hex');

  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer(composeImage('postgres')).withPassword(password).start(),
    new GenericContainer(composeImage('redis'))
      .withCommand(['redis-server', '--requirepass', password])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage('Ready to accept connections'))
      .start(),
  ]);
  globalThis.testContainers = [postgres, redis];

  // Test workers start after this function and inherit these variables.
  Object.assign(process.env, {
    DATABASE_HOST: postgres.getHost(),
    DATABASE_PORT: String(postgres.getPort()),
    DATABASE_NAME: postgres.getDatabase(),
    DATABASE_USER: postgres.getUsername(),
    DATABASE_PASSWORD: password,
    REDIS_HOST: redis.getHost(),
    REDIS_PORT: String(redis.getMappedPort(6379)),
    REDIS_PASSWORD: password,
  });
}

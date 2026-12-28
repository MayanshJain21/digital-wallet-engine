import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { validateEnvironment } from '../../src/config/environment';
import { buildDatabaseOptions } from '../../src/database/database.options';

/** Creates an empty database, so that test files can run in parallel without sharing state. */
export async function createTestDatabase(): Promise<DataSource> {
  const environment = validateEnvironment(process.env);
  const name = `test_${randomBytes(8).toString('hex')}`;

  const admin = await new DataSource(buildDatabaseOptions(environment)).initialize();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.destroy();

  return new DataSource(buildDatabaseOptions({ ...environment, DATABASE_NAME: name })).initialize();
}

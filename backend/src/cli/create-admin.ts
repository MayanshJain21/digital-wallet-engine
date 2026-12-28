import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { createAdmin } from '../auth/create-admin';
import { loadEnvironment } from '../config/load-environment';
import { buildDatabaseOptions } from '../database/database.options';

/** Usage: npm run admin:create, with ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_FULL_NAME set. */
async function main(): Promise<void> {
  const dataSource = new DataSource(buildDatabaseOptions(loadEnvironment()));
  await dataSource.initialize();
  try {
    const result = await createAdmin(dataSource, {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      fullName: process.env.ADMIN_FULL_NAME,
    });
    console.log(
      result === 'created'
        ? 'Administrator created.'
        : 'This administrator already exists. Nothing was changed.',
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  // The message only: a full database error would print the bound values.
  console.error(error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});

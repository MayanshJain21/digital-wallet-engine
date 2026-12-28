import { createAdmin } from '../auth/create-admin';
import { runWithDatabase } from './run-with-database';

/** Usage: npm run admin:create, with ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_FULL_NAME set. */
void runWithDatabase(async (dataSource) => {
  const result = await createAdmin(dataSource, {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    fullName: process.env.ADMIN_FULL_NAME,
  });
  return result === 'created'
    ? 'Administrator created.'
    : 'This administrator already exists. Nothing was changed.';
});

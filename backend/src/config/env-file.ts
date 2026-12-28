import { resolve } from 'node:path';

/** The .env file lives at the repository root; both src/config and dist/config are 3 levels deep. */
export const ENV_FILE = resolve(__dirname, '../../../.env');

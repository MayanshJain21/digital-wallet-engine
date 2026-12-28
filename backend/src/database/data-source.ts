import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { ENV_FILE } from '../config/env-file';
import { validateEnvironment } from '../config/environment';
import { buildDatabaseOptions } from './database.options';

/** Used only by the TypeORM command line. Existing variables take precedence over the .env file. */
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

export default new DataSource(buildDatabaseOptions(validateEnvironment(process.env)));

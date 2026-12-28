import { existsSync } from 'node:fs';
import { ENV_FILE } from './env-file';
import { type EnvironmentVariables, validateEnvironment } from './environment';

/** For command-line tools only. Existing variables take precedence over the .env file. */
export function loadEnvironment(): EnvironmentVariables {
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  return validateEnvironment(process.env);
}

import type { DataSourceOptions } from 'typeorm';
import { AuthSession } from '../auth/entities/auth-session.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import type { EnvironmentVariables } from '../config/environment';
import { IdempotencyKey } from '../idempotency/entities/idempotency-key.entity';
import { LedgerAccount } from '../ledger/entities/ledger-account.entity';
import { LedgerEntry } from '../ledger/entities/ledger-entry.entity';
import { Transaction } from '../transactions/entities/transaction.entity';
import { Role } from '../users/entities/role.entity';
import { UserRole } from '../users/entities/user-role.entity';
import { User } from '../users/entities/user.entity';
import { Wallet } from '../wallets/entities/wallet.entity';
import { CreateIdentitySchema1798400000000 } from './migrations/1798400000000-CreateIdentitySchema';
import { CreateLedgerSchema1798400001000 } from './migrations/1798400001000-CreateLedgerSchema';
import { CreateAuthSchema1798500000000 } from './migrations/1798500000000-CreateAuthSchema';
import { GuardWalletLifecycle1798600000000 } from './migrations/1798600000000-GuardWalletLifecycle';
import { StrengthenLedger1798700000000 } from './migrations/1798700000000-StrengthenLedger';
import { CreateIdempotencyKeys1798700001000 } from './migrations/1798700001000-CreateIdempotencyKeys';

type DatabaseEnvironment = Pick<
  EnvironmentVariables,
  | 'DATABASE_HOST'
  | 'DATABASE_PORT'
  | 'DATABASE_NAME'
  | 'DATABASE_USER'
  | 'DATABASE_PASSWORD'
  | 'DATABASE_POOL_MAX'
>;

/** Entities and migrations are listed explicitly, so stale build output is never picked up. */
export function buildDatabaseOptions(environment: DatabaseEnvironment): DataSourceOptions {
  return {
    type: 'postgres',
    host: environment.DATABASE_HOST,
    port: environment.DATABASE_PORT,
    database: environment.DATABASE_NAME,
    username: environment.DATABASE_USER,
    password: environment.DATABASE_PASSWORD,
    applicationName: 'digital-wallet-api',
    poolSize: environment.DATABASE_POOL_MAX,
    connectTimeoutMS: 5_000,
    extra: { idleTimeoutMillis: 30_000 },
    entities: [
      User,
      Role,
      UserRole,
      Wallet,
      LedgerAccount,
      Transaction,
      LedgerEntry,
      AuthSession,
      RefreshToken,
      IdempotencyKey,
    ],
    migrations: [
      CreateIdentitySchema1798400000000,
      CreateLedgerSchema1798400001000,
      CreateAuthSchema1798500000000,
      GuardWalletLifecycle1798600000000,
      StrengthenLedger1798700000000,
      CreateIdempotencyKeys1798700001000,
    ],
    // The schema changes only through migrations, which are run as an explicit step.
    synchronize: false,
    migrationsRun: false,
    // TypeORM's own logger would print bound parameters. Failures reach the application logger.
    logging: false,
  };
}

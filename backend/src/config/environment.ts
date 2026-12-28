import { Transform, plainToInstance } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUrl,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnvironment {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Converts numeric strings only, so that values such as "" or "30x" fail validation. */
function toInteger(value: unknown): unknown {
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
}

/** Accepts only "true" and "false", so that typos fail instead of silently becoming false. */
function toBoolean(value: unknown): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function toList(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export class EnvironmentVariables {
  @IsEnum(NodeEnvironment)
  NODE_ENV: NodeEnvironment = NodeEnvironment.Development;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsIn(LOG_LEVELS)
  LOG_LEVEL: LogLevel = 'info';

  /** Required: there is no safe default for which origins may call the API. */
  @Transform(({ value }) => toList(value))
  @IsArray()
  @ArrayNotEmpty()
  @IsUrl(
    {
      protocols: ['http', 'https'],
      require_protocol: true,
      require_tld: false,
      allow_query_components: false,
      allow_fragments: false,
    },
    { each: true },
  )
  CORS_ORIGINS: string[];

  @Transform(({ value }) => toBoolean(value))
  @IsBoolean()
  SWAGGER_ENABLED: boolean = false;

  @IsString()
  @IsNotEmpty()
  DATABASE_HOST: string = 'localhost';

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(65535)
  DATABASE_PORT: number = 5432;

  @IsString()
  @IsNotEmpty()
  DATABASE_NAME: string;

  @IsString()
  @IsNotEmpty()
  DATABASE_USER: string;

  @IsString()
  @IsNotEmpty()
  DATABASE_PASSWORD: string;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(100)
  DATABASE_POOL_MAX: number = 10;

  @IsString()
  @IsNotEmpty()
  REDIS_HOST: string = 'localhost';

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(65535)
  REDIS_PORT: number = 6379;

  @IsString()
  @IsNotEmpty()
  REDIS_PASSWORD: string;

  /** Signs access tokens. Has no default, so that nobody runs with a publicly known secret. */
  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET: string;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(60)
  @Max(3600)
  JWT_ACCESS_TTL_SECONDS: number = 900;

  @IsString()
  @IsNotEmpty()
  JWT_ISSUER: string = 'digital-wallet-api';

  @IsString()
  @IsNotEmpty()
  JWT_AUDIENCE: string = 'digital-wallet-web';

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  @Max(30)
  REFRESH_TOKEN_TTL_DAYS: number = 7;

  @Transform(({ value }) => toBoolean(value))
  @IsBoolean()
  COOKIE_SECURE: boolean = true;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  AUTH_RATE_LIMIT_PER_CLIENT: number = 10;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  AUTH_RATE_LIMIT_PER_ACCOUNT: number = 20;

  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(1)
  RECIPIENT_LOOKUP_RATE_LIMIT: number = 20;

  /** Number of reverse proxies in front of the API. Client addresses are wrong if this is wrong. */
  @Transform(({ value }) => toInteger(value))
  @IsInt()
  @Min(0)
  @Max(5)
  TRUST_PROXY_HOPS: number = 0;
}

/** Validates the environment at startup. Reports variable names and rules, never values. */
export function validateEnvironment(raw: Record<string, unknown>): EnvironmentVariables {
  const environment = plainToInstance(EnvironmentVariables, raw, { exposeDefaultValues: true });
  const errors = validateSync(environment);

  const problems = errors.flatMap((error) => Object.values(error.constraints ?? {}));

  if (environment.NODE_ENV === NodeEnvironment.Production && environment.COOKIE_SECURE === false) {
    problems.push('COOKIE_SECURE must be true in production');
  }

  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${list}`);
  }

  return environment;
}

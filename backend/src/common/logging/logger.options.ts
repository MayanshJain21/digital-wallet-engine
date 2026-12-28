import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import { type LogLevel, NodeEnvironment } from '../../config/environment';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const SENSITIVE_FIELDS = [
  'password',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
];

export const REDACT_OPTIONS = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    // TypeORM query errors carry bound values, and PostgreSQL details quote the offending row.
    ...['parameters', 'detail'].flatMap((field) => [`err.${field}`, `err.driverError.${field}`]),
    ...SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
  ],
  censor: '[REDACTED]',
};

/** Reuses a well-formed caller ID for tracing; anything else is replaced to prevent log injection. */
export function resolveRequestId(header: string | string[] | undefined): string {
  return typeof header === 'string' && SAFE_REQUEST_ID.test(header) ? header : randomUUID();
}

export function buildLoggerOptions(environment: NodeEnvironment, level: LogLevel): Params {
  return {
    pinoHttp: {
      level,
      redact: REDACT_OPTIONS,
      genReqId: (request: IncomingMessage, response: ServerResponse) => {
        const requestId = resolveRequestId(request.headers[REQUEST_ID_HEADER]);
        response.setHeader(REQUEST_ID_HEADER, requestId);
        return requestId;
      },
      autoLogging: {
        ignore: (request: IncomingMessage) => request.url?.startsWith('/api/v1/health') ?? false,
      },
      transport:
        environment === NodeEnvironment.Development
          ? { target: 'pino-pretty', options: { singleLine: true } }
          : undefined,
    },
  };
}

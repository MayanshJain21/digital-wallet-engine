import { QueryFailedError } from 'typeorm';

/** PostgreSQL error codes for conditions that can disappear on their own. */
const TEMPORARY_SQL_STATES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '53300', // too_many_connections
  '55P03', // lock_not_available
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
]);
const CONNECTION_EXCEPTION_CLASS = /^08[0-9A-Z]{3}$/;

const NETWORK_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT']);

/** The driver reports a lost or unavailable connection only through these messages. */
const CONNECTION_MESSAGE =
  /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/;

/**
 * Tells whether a request failed for a reason unrelated to its content. If the connection was lost
 * during COMMIT, the outcome is unknown, so clients must repeat the request with the same
 * idempotency key.
 */
export function isTemporaryDatabaseError(error: unknown): boolean {
  const cause: unknown = error instanceof QueryFailedError ? error.driverError : error;
  if (!(cause instanceof Error)) return false;

  const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : '';
  return (
    TEMPORARY_SQL_STATES.has(code) ||
    CONNECTION_EXCEPTION_CLASS.test(code) ||
    NETWORK_CODES.has(code) ||
    CONNECTION_MESSAGE.test(cause.message)
  );
}

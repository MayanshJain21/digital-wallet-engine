import { createHash } from 'node:crypto';

/** Hashes a request so that property order does not matter. Values must already be canonical. */
export function fingerprintRequest(request: Readonly<Record<string, string>>): string {
  const canonical = JSON.stringify(
    Object.entries(request).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return createHash('sha256').update(canonical).digest('hex');
}

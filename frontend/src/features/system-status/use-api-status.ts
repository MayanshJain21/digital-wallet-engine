import { useCallback, useEffect, useState } from 'react';

export type ApiStatus = 'checking' | 'online' | 'offline';

const REQUEST_TIMEOUT_MS = 5000;

async function fetchStatus(signal: AbortSignal): Promise<ApiStatus> {
  try {
    const response = await fetch('/api/v1/health/live', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
    if (!response.ok) return 'offline';
    const body = (await response.json()) as { status?: unknown };
    return body.status === 'ok' ? 'online' : 'offline';
  } catch {
    return 'offline';
  }
}

export function useApiStatus(): { status: ApiStatus; recheck: () => void } {
  const [status, setStatus] = useState<ApiStatus>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetchStatus(controller.signal).then((result) => {
      if (!controller.signal.aborted) setStatus(result);
    });
    return () => controller.abort();
  }, [attempt]);

  const recheck = useCallback(() => {
    setStatus('checking');
    setAttempt((current) => current + 1);
  }, []);

  return { status, recheck };
}

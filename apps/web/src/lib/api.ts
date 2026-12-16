import type { HealthResponse } from '@pulse/shared';

/** Minimal JSON fetch helper for same-origin API calls. Cookies are same-origin; no tokens in JS. */
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

export const getHealth = (signal?: AbortSignal) => getJson<HealthResponse>('/api/health', signal);

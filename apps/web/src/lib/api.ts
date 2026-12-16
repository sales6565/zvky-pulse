import type { ApiError as ApiErrorBody, HealthResponse } from '@pulse/shared';

/**
 * Same-origin JSON API client.
 * - The session lives in an HttpOnly cookie the browser sends automatically; no token is ever readable by JS
 *   or kept in browser storage.
 * - State-changing requests carry the per-session CSRF token from GET /api/me in X-CSRF-Token (kept in memory
 *   only, for the life of the page).
 * - A 401 tells the auth layer that the session ended (expired, revoked or signed out elsewhere).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => {
  csrfToken = t;
};

type UnauthHandler = (code: string) => void;
let onUnauthenticated: UnauthHandler | null = null;
export const setUnauthenticatedHandler = (h: UnauthHandler | null) => {
  onUnauthenticated = h;
};

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  opts: { signal?: AbortSignal; quiet401?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'The server could not be reached. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;
  if (!res.ok) {
    const err = data?.error;
    const e = new ApiError(
      res.status,
      err?.code ?? `HTTP_${res.status}`,
      err?.message ?? `Request failed (${res.status}).`,
      err?.details,
    );
    if (res.status === 401 && !opts.quiet401) onUnauthenticated?.(e.code);
    throw e;
  }
  return data as T;
}

export const getJson = <T>(path: string, signal?: AbortSignal) => api<T>('GET', path, undefined, { signal });
export const getHealth = (signal?: AbortSignal) => getJson<HealthResponse>('/api/health', signal);

/** The sign-in URL: a full-page navigation to the server, which redirects to Google (or the dev mock). */
export const loginUrl = (returnTo?: string) =>
  `/api/auth/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`;

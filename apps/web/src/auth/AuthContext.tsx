import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { MeResponse, Permission, Preferences, Theme } from '@pulse/shared';
import { api, ApiError, setCsrfToken, setUnauthenticatedHandler } from '../lib/api';
import { applyTheme, nextTheme } from '../lib/theme';

/**
 * Client-side view of the session. It only decides what to SHOW; every permission is enforced again by the
 * server on each request (hiding a button is never the control).
 */
export type AuthState =
  | { kind: 'loading' }
  | { kind: 'anonymous'; signedOut?: boolean }
  | { kind: 'expired' }
  | { kind: 'error'; message: string }
  | { kind: 'authenticated'; me: MeResponse };

interface AuthApi {
  state: AuthState;
  me: MeResponse | null;
  can: (p: Permission) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  logoutEverywhere: () => Promise<void>;
  /** Switches theme (or sets `to`), applies it at once and saves it for the signed-in user. */
  toggleTheme: (to?: Theme) => Promise<void>;
  /** Saves preferences on the server (never in browser storage); the screen updates at once. */
  setPreferences: (p: Partial<Omit<Preferences, 'theme'>>) => void;
}

const Ctx = createContext<AuthApi | null>(null);

/** Reads GET /api/me and turns the answer into an AuthState (also applies the saved theme). */
async function fetchState(): Promise<AuthState> {
  try {
    const me = await api<MeResponse>('GET', '/api/me', undefined, { quiet401: true });
    setCsrfToken(me.csrfToken);
    applyTheme(me.preferences.theme);
    return { kind: 'authenticated', me };
  } catch (e) {
    setCsrfToken(null);
    if (e instanceof ApiError && e.status === 401)
      return { kind: e.code === 'SESSION_EXPIRED' ? 'expired' : 'anonymous' };
    return { kind: 'error', message: (e as Error).message };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ kind: 'loading' });

  const load = useCallback(async () => setState(await fetchState()), []);

  useEffect(() => {
    let live = true;
    void fetchState().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, []);

  // Any API call that comes back 401 ends the client session at once (expired, revoked, user deactivated).
  useEffect(() => {
    setUnauthenticatedHandler(() => {
      setCsrfToken(null);
      setState((s) => (s.kind === 'authenticated' ? { kind: 'expired' } : s));
    });
    return () => setUnauthenticatedHandler(null);
  }, []);

  const value = useMemo<AuthApi>(() => {
    const me = state.kind === 'authenticated' ? state.me : null;
    const perms = new Set(me?.permissions ?? []);
    return {
      state,
      me,
      can: (p) => perms.has(p),
      refresh: load,
      logout: async () => {
        await api('POST', '/api/auth/logout').catch(() => undefined);
        setCsrfToken(null);
        setState({ kind: 'anonymous', signedOut: true });
      },
      logoutEverywhere: async () => {
        await api('POST', '/api/me/sessions/revoke').catch(() => undefined);
        setCsrfToken(null);
        setState({ kind: 'anonymous', signedOut: true });
      },
      toggleTheme: async (to?: Theme) => {
        const theme: Theme = to ?? nextTheme();
        applyTheme(theme);
        if (!me) return;
        setState({ kind: 'authenticated', me: { ...me, preferences: { ...me.preferences, theme } } });
        await api('PUT', '/api/me/preferences', { theme }).catch(() => undefined);
      },
      setPreferences: (p) => {
        setState((s) =>
          s.kind === 'authenticated'
            ? { kind: 'authenticated', me: { ...s.me, preferences: { ...s.me.preferences, ...p } } }
            : s,
        );
        void api('PUT', '/api/me/preferences', p).catch(() => undefined);
      },
    };
  }, [state, load]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

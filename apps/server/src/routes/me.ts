/**
 *  GET /api/me              the signed-in user, effective permissions, scopes, CSRF token, preferences
 *  PUT /api/me/preferences  partial: theme (light/dark/null = OS), workingDate, chartStyle, sound
 *  POST /api/me/sessions/revoke  sign out everywhere (own sessions)
 */
import { Router } from 'express';
import {
  PERMISSIONS,
  PreferencesInput,
  type ChartStyle,
  type MeResponse,
  type Preferences,
  type Theme,
} from '@pulse/shared';
import type { Db } from '../db.js';
import { ah, requireAuth } from '../auth/middleware.js';
import type { SessionKeys } from '../auth/session.js';
import { clearCookie } from '../auth/session.js';
import { revokeSessions } from '../services/users.js';

type PrefRow = { theme: string | null; workingDate: Date | null; chartStyle: string | null; sound: boolean };
const prefsOf = (p: PrefRow | null): Preferences => ({
  theme: (p?.theme as Theme | null) ?? null,
  workingDate: p?.workingDate ? p.workingDate.toISOString().slice(0, 10) : null,
  chartStyle: (p?.chartStyle as ChartStyle | null) ?? null,
  sound: p?.sound ?? false,
});

export function meRouter(deps: { db: Db; keys: SessionKeys; idleMinutes: number }): Router {
  const r = Router();
  r.get(
    '/me',
    requireAuth,
    ah(async (req, res) => {
      const a = req.auth!;
      const pref = await deps.db.userPreference.findUnique({ where: { userId: a.user.id } });
      const body: MeResponse = {
        user: {
          id: a.user.id,
          name: a.user.name,
          email: a.user.email,
          role: a.user.role,
          resourceId: a.user.resourceId,
        },
        permissions: PERMISSIONS.filter((p) => a.access.permissions.has(p)),
        resourceScope: a.access.resourceScope,
        projectIds: a.access.projectIds,
        teams: a.access.teams,
        executiveAccess: a.access.executiveAccess,
        csrfToken: a.csrfToken,
        preferences: prefsOf(pref),
        session: { idleTimeoutMinutes: deps.idleMinutes, expiresAt: a.expiresAt.toISOString() },
      };
      res.setHeader('Cache-Control', 'no-store');
      res.json(body);
    }),
  );
  r.put(
    '/me/preferences',
    requireAuth,
    ah(async (req, res) => {
      const p = PreferencesInput.parse(req.body);
      const userId = req.auth!.user.id;
      const data = {
        ...(p.theme !== undefined ? { theme: p.theme } : {}),
        ...(p.workingDate !== undefined
          ? { workingDate: p.workingDate ? new Date(p.workingDate + 'T00:00:00Z') : null }
          : {}),
        ...(p.chartStyle !== undefined ? { chartStyle: p.chartStyle } : {}),
        ...(p.sound !== undefined ? { sound: p.sound } : {}),
      };
      const saved = await deps.db.userPreference.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
      res.json({ preferences: prefsOf(saved) });
    }),
  );
  r.post(
    '/me/sessions/revoke',
    requireAuth,
    ah(async (req, res) => {
      await revokeSessions(
        deps.db,
        { user: req.auth!.user, access: req.auth!.access, requestId: String(req.id ?? '') },
        req.auth!.user.id,
      );
      clearCookie(res, deps.keys, deps.keys.cookieName);
      res.status(204).end();
    }),
  );
  return r;
}

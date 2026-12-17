/**
 * Route-level refusal auditing (Phase 7, closes the Phase 4 gap). Every 403 the API returns is recorded in the
 * activity log as `access.denied` unless the service that refused it already wrote its own `denied` row for the
 * same request. Bodies, cookies, tokens and query strings are never recorded — only the route, the refusal code,
 * the missing permission (when known) and the client IP.
 *
 * Abuse protection (the log must not become a storage sink): identical refusals (same user or IP, same code, same
 * route) are recorded at most once per DEDUP_WINDOW_MS, and at most GLOBAL_CAP_PER_MINUTE refusal rows are written
 * per minute in total. Suppressed refusals still go to the application log with a counter.
 */
import type { Request } from 'express';
import type { Db } from '../db.js';
import { ANONYMOUS_ACTOR, clearDeniedAudited, takeDeniedAudited, writeAudit } from './audit.js';

export const DEDUP_WINDOW_MS = 60_000;
export const GLOBAL_CAP_PER_MINUTE = 300;
const MAX_TRACKED = 5000;

const recent = new Map<string, number>();
let minuteStart = 0;
let minuteCount = 0;
let suppressed = 0;

/** Route pattern without ids or query, e.g. "PUT /api/admin/users/:id". */
export function routeLabel(req: Request): string {
  const p = (req.originalUrl.split('?')[0] ?? '')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, '/:date');
  return `${req.method} ${p}`.slice(0, 255);
}

/** For tests. */
export function resetRefusalAudit(): void {
  clearDeniedAudited();
  recent.clear();
  minuteStart = 0;
  minuteCount = 0;
  suppressed = 0;
}

export async function auditRefusal(
  db: Db,
  req: Request,
  info: { code: string; status: number; permission?: string },
  nowMs = Date.now(),
): Promise<'written' | 'already' | 'suppressed'> {
  const rid = String(req.id ?? '');
  if (rid && takeDeniedAudited(rid)) return 'already';
  const route = routeLabel(req);
  const who = req.auth ? `u${req.auth.user.id}` : `ip${req.ip ?? ''}`;
  const key = `${who}|${info.code}|${route}`;
  const last = recent.get(key);
  if (nowMs - minuteStart >= 60_000) {
    if (suppressed) req.log?.warn({ suppressed }, 'refusal audit rows suppressed in the last minute');
    minuteStart = nowMs;
    minuteCount = 0;
    suppressed = 0;
  }
  if ((last !== undefined && nowMs - last < DEDUP_WINDOW_MS) || minuteCount >= GLOBAL_CAP_PER_MINUTE) {
    suppressed++;
    return 'suppressed';
  }
  if (recent.size >= MAX_TRACKED) {
    for (const [k, t] of recent) if (nowMs - t >= DEDUP_WINDOW_MS) recent.delete(k);
    if (recent.size >= MAX_TRACKED) recent.clear();
  }
  recent.set(key, nowMs);
  minuteCount++;
  const u = req.auth?.user;
  await writeAudit(db, {
    actor: u ? { id: u.id, name: u.name } : ANONYMOUS_ACTOR,
    action: 'access.denied',
    outcome: 'denied',
    entityType: 'route',
    target: route,
    newValue: { code: info.code, status: info.status, permission: info.permission, ip: req.ip },
    requestId: rid || null,
  });
  return 'written';
}

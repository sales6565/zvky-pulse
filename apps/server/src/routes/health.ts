import { Router } from 'express';
import type { HealthResponse, ReadyResponse } from '@pulse/shared';
import { checkDb, type Db } from '../db.js';

export const APP_VERSION = process.env.npm_package_version || '0.1.0';

/**
 * Health endpoints (no authentication, no sensitive detail):
 *  GET /api/health        liveness — the process is up
 *  GET /api/health/ready  readiness — database reachable and migrations applied (503 otherwise)
 */
export function healthRouter(deps: { db?: Db; startedAt: Date }): Router {
  const r = Router();
  r.get('/health', (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      version: APP_VERSION,
      uptimeSeconds: Math.round((Date.now() - deps.startedAt.getTime()) / 1000),
    };
    res.set('Cache-Control', 'no-store').json(body);
  });
  r.get('/health/ready', async (_req, res) => {
    let body: ReadyResponse;
    if (!deps.db) body = { status: 'unavailable', database: 'not_configured' };
    else {
      const h = await checkDb(deps.db);
      body = h.ok
        ? { status: 'ready', database: 'ok', migrationsApplied: h.migrations?.applied }
        : { status: 'unavailable', database: h.migrations ? 'migrations_incomplete' : 'unreachable' };
    }
    res
      .set('Cache-Control', 'no-store')
      .status(body.status === 'ready' ? 200 : 503)
      .json(body);
  });
  return r;
}

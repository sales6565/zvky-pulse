/**
 * Request pipeline for authentication and authorisation:
 *   attachSession  → resolves the session cookie (fresh user + access on every request)
 *   requireAuth    → 401 UNAUTHENTICATED / SESSION_EXPIRED
 *   requirePermission(p) → 403 FORBIDDEN (server-side; hiding UI is never relied on)
 *   csrfProtection → state-changing requests need the session's CSRF token in X-CSRF-Token and, when the
 *                    browser sends one, an Origin equal to APP_BASE_URL
 *   apiRateLimit   → DB-backed per-IP limit
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Permission } from '@pulse/shared';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { safeEqual } from './crypto.js';
import { hitRateLimit } from './rate-limit.js';
import { lookupSession, type ActiveSession, type SessionKeys } from './session.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: ActiveSession;
    authState?: 'none' | 'expired' | 'revoked' | 'active';
  }
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function attachSession(db: Db, keys: SessionKeys): RequestHandler {
  return (req, _res, next) => {
    lookupSession(db, keys, req)
      .then((r) => {
        req.authState = r.state;
        if (r.state === 'active') {
          req.auth = r.session;
          req.log = req.log?.child({ userId: r.session.user.id });
        }
        next();
      })
      .catch(next);
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (req.auth) return next();
  if (req.authState === 'expired' || req.authState === 'revoked')
    return next(new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please sign in again.'));
  next(new AppError(401, 'UNAUTHENTICATED', 'Please sign in.'));
};

export function requirePermission(...perms: Permission[]): RequestHandler {
  return (req, res, next) => {
    if (!req.auth) return requireAuth(req, res, next);
    const missing = perms.find((p) => !req.auth!.access.permissions.has(p));
    if (missing) {
      req.log?.warn({ permission: missing }, 'permission denied');
      res.locals.deniedPermission = missing;
      return next(new AppError(403, 'FORBIDDEN', 'You don’t have permission to do this.'));
    }
    next();
  };
}

export function csrfProtection(config: Config): RequestHandler {
  const origin = new URL(config.APP_BASE_URL).origin;
  return (req, _res, next) => {
    if (SAFE.has(req.method)) return next();
    const o = req.headers.origin;
    if (o && o !== origin) return next(new AppError(403, 'BAD_ORIGIN', 'Cross-site request refused.'));
    if (!req.auth) return requireAuth(req, _res, next);
    const token = req.headers['x-csrf-token'];
    if (typeof token !== 'string' || !safeEqual(token, req.auth.csrfToken))
      return next(new AppError(403, 'CSRF_FAILED', 'Security check failed. Reload the page and try again.'));
    next();
  };
}

export function apiRateLimit(db: Db, config: Config): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health' || req.path === '/health/ready') return next();
    hitRateLimit(db, `api:${req.ip}`, config.RATE_LIMIT_API_MAX, config.RATE_LIMIT_WINDOW_MINUTES)
      .then((r) => {
        if (r.allowed) return next();
        res.setHeader('Retry-After', String(r.retryAfterSeconds));
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.'));
      })
      .catch(next);
  };
}

/** Wrap async route handlers so rejections reach the error handler. */
export const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

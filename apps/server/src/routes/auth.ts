/**
 * Sign-in endpoints.
 *  GET  /api/auth/login?returnTo=/path   start Google sign-in (302)
 *  GET  /api/auth/callback               finish sign-in, create session (302 to returnTo or /access-denied)
 *  POST /api/auth/logout                 end the session (CSRF-protected)
 */
import { Router, type Request, type Response } from 'express';
import * as oidc from 'openid-client';
import type { LoginFailure } from '@pulse/shared';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { safeEqual, sha256 } from '../auth/crypto.js';
import { ah } from '../auth/middleware.js';
import { LoginError, type OidcClient } from '../auth/oidc.js';
import { hitRateLimit } from '../auth/rate-limit.js';
import {
  clearCookie,
  createSession,
  destroySessionByCookie,
  readCookie,
  setCookie,
  type SessionKeys,
} from '../auth/session.js';
import { resolveSignIn } from '../services/auth-service.js';
import { ANONYMOUS_ACTOR, writeAudit } from '../services/audit.js';

const FLOW_TTL_MS = 10 * 60_000;

/** Only same-site, non-API paths are allowed as post-login destinations (no open redirects). */
export function safeReturnTo(v: unknown): string {
  if (typeof v !== 'string' || v.length > 500) return '/dashboard';
  if (!/^\/(?![/\\])/.test(v) || /^\/api(\/|$)/.test(v) || /[\r\n]/.test(v)) return '/dashboard';
  return v;
}

export function authRouter(deps: { db: Db; config: Config; keys: SessionKeys; oidc: OidcClient }): Router {
  const { db, config, keys } = deps;
  const r = Router();

  const deny = (res: Response, reason: LoginFailure) =>
    res.redirect(302, `/access-denied?reason=${encodeURIComponent(reason)}`);

  const limited = async (req: Request) =>
    !(await hitRateLimit(db, `auth:${req.ip}`, config.RATE_LIMIT_AUTH_MAX, config.RATE_LIMIT_WINDOW_MINUTES))
      .allowed;

  r.get(
    '/auth/login',
    ah(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (await limited(req)) return deny(res, 'rate_limited');
      if (!deps.oidc.enabled) return deny(res, 'provider_error');
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const codeVerifier = oidc.randomPKCECodeVerifier();
      const now = Date.now();
      let url: URL;
      try {
        url = await deps.oidc.authorizationUrl({ state, nonce, codeVerifier });
      } catch (e) {
        req.log?.error({ err: e }, 'identity provider discovery failed');
        return deny(res, 'provider_error');
      }
      await db.authFlow.create({
        data: {
          stateHash: sha256(state),
          nonce,
          codeVerifier,
          returnTo: safeReturnTo(req.query.returnTo),
          createdAt: new Date(now),
          expiresAt: new Date(now + FLOW_TTL_MS),
        },
      });
      setCookie(res, keys, keys.authCookieName, state, FLOW_TTL_MS / 1000);
      res.redirect(302, url.toString());
    }),
  );

  r.get(
    '/auth/callback',
    ah(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = String(req.id ?? '');
      const fail = async (reason: LoginFailure, raw: Record<string, unknown> = {}) => {
        // Data minimisation: keep the e-mail only for identities from approved domains (our own staff);
        // for anyone else record just the domain.
        const detail = { ...raw };
        if (typeof detail.email === 'string') {
          const domain = detail.email.split('@')[1] ?? '';
          if (!config.GOOGLE_ALLOWED_DOMAINS.includes(domain)) {
            delete detail.email;
            detail.domain = domain;
          }
        }
        await writeAudit(db, {
          actor: ANONYMOUS_ACTOR,
          action: 'auth.login',
          outcome: reason === 'invalid_response' || reason === 'provider_error' ? 'failure' : 'denied',
          entityType: 'auth',
          target: typeof detail.email === 'string' ? detail.email : null,
          newValue: { reason, ...detail },
          requestId,
        });
        req.log?.warn({ reason }, 'sign-in rejected');
        clearCookie(res, keys, keys.authCookieName);
        deny(res, reason);
      };

      if (await limited(req)) return fail('rate_limited');
      const state = typeof req.query.state === 'string' ? req.query.state : '';
      const cookieState = readCookie(req, keys.authCookieName);
      // One-time flow: delete it whatever happens next.
      const flow = state ? await db.authFlow.findUnique({ where: { stateHash: sha256(state) } }) : null;
      if (flow) await db.authFlow.deleteMany({ where: { stateHash: flow.stateHash } });
      if (typeof req.query.error === 'string')
        return fail('provider_error', { error: req.query.error.slice(0, 64) });
      if (!flow || !safeEqual(state, cookieState) || flow.expiresAt.getTime() <= Date.now()) {
        return fail('flow_expired');
      }

      try {
        const currentUrl = new URL(req.originalUrl, config.APP_BASE_URL);
        const identity = await deps.oidc.verifyCallback(currentUrl, {
          state,
          nonce: flow.nonce,
          codeVerifier: flow.codeVerifier,
        });
        const user = await resolveSignIn(db, identity, {
          bootstrapEmails: config.BOOTSTRAP_ADMIN_EMAILS,
          requestId,
        });
        // Session fixation: destroy whatever session came with this request, then issue a brand-new id.
        await destroySessionByCookie(db, keys, req);
        const s = await db.$transaction(async (tx) => {
          const created = await createSession(tx, keys, user.id, {
            ip: req.ip,
            userAgent: req.headers['user-agent'],
          });
          await writeAudit(tx, {
            actor: { id: user.id, name: user.name },
            action: 'auth.login',
            entityType: 'user',
            entityId: user.id,
            newValue: { method: 'google_oidc', bootstrap: user.bootstrapped },
            requestId,
          });
          return created;
        });
        clearCookie(res, keys, keys.authCookieName);
        setCookie(res, keys, keys.cookieName, s.cookieValue, Math.floor(keys.absoluteMs / 1000));
        res.redirect(302, flow.returnTo);
      } catch (e) {
        if (e instanceof LoginError) return fail(e.reason, e.detail);
        throw e;
      }
    }),
  );

  r.post(
    '/auth/logout',
    ah(async (req, res) => {
      if (req.auth) {
        await db.$transaction(async (tx) => {
          await tx.session.deleteMany({ where: { sid: req.auth!.sid } });
          await writeAudit(tx, {
            actor: { id: req.auth!.user.id, name: req.auth!.user.name },
            action: 'auth.logout',
            entityType: 'user',
            entityId: req.auth!.user.id,
            requestId: String(req.id ?? ''),
          });
        });
      }
      clearCookie(res, keys, keys.cookieName);
      res.status(204).end();
    }),
  );

  return r;
}

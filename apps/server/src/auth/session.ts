/**
 * MariaDB-backed sessions.
 *  - Cookie: random 256-bit id, HttpOnly, SameSite=Lax, Secure + `__Host-` prefix in production.
 *  - At rest: only HMAC(SESSION_SECRET, id) is stored.
 *  - A new id is issued at every sign-in (any session presented with the callback is destroyed first), which
 *    prevents session fixation.
 *  - Expiry: absolute lifetime and idle timeout, both configurable; expired rows are purged periodically.
 *  - Every request re-reads the user, so deactivation, role and permission changes apply immediately.
 */
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { parseCookie, stringifySetCookie } from 'cookie';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { Tx } from '../services/audit.js';
import { hmac, randomToken } from './crypto.js';
import { loadAccess, type Access, type AuthUser } from './subject.js';

export interface SessionKeys {
  cookieName: string;
  authCookieName: string;
  secure: boolean;
  secret: string;
  idleMs: number;
  absoluteMs: number;
}

export function sessionKeys(config: Config): SessionKeys {
  const secure = config.NODE_ENV === 'production' || config.APP_BASE_URL.startsWith('https://');
  return {
    cookieName: secure ? '__Host-pulse_sid' : 'pulse_sid',
    authCookieName: secure ? '__Host-pulse_auth' : 'pulse_auth',
    secure,
    // Production requires SESSION_SECRET (config.ts). Elsewhere a per-process key: sessions end on restart.
    secret: config.SESSION_SECRET ?? randomBytes(32).toString('hex'),
    idleMs: config.SESSION_IDLE_TIMEOUT_MINUTES * 60_000,
    absoluteMs: config.SESSION_ABSOLUTE_TIMEOUT_HOURS * 3_600_000,
  };
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const v = parseCookie(header)[name];
  return v && /^[A-Za-z0-9_-]{20,128}$/.test(v) ? v : undefined;
}

export function setCookie(res: Response, k: SessionKeys, name: string, value: string, maxAgeSeconds: number) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name,
      value,
      httpOnly: true,
      secure: k.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: maxAgeSeconds,
    }),
  );
}
export function clearCookie(res: Response, k: SessionKeys, name: string) {
  res.append(
    'Set-Cookie',
    stringifySetCookie({
      name,
      value: '',
      httpOnly: true,
      secure: k.secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    }),
  );
}

export interface ActiveSession {
  sid: string; // stored (hashed) id
  csrfToken: string;
  expiresAt: Date;
  user: AuthUser;
  access: Access;
}

export async function createSession(
  tx: Tx,
  k: SessionKeys,
  userId: number,
  meta: { ip?: string; userAgent?: string },
): Promise<{ cookieValue: string; csrfToken: string; expiresAt: Date }> {
  const cookieValue = randomToken(32);
  const csrfToken = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + k.absoluteMs);
  await tx.session.create({
    data: {
      sid: hmac(k.secret, cookieValue),
      userId,
      csrfToken,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      ip: meta.ip?.slice(0, 64) ?? null,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
    },
  });
  return { cookieValue, csrfToken, expiresAt };
}

export type SessionLookup =
  | { state: 'none' }
  | { state: 'expired' }
  | { state: 'revoked' }
  | { state: 'active'; session: ActiveSession };

export async function lookupSession(db: Db, k: SessionKeys, req: Request): Promise<SessionLookup> {
  const value = readCookie(req, k.cookieName);
  if (!value) return { state: 'none' };
  const sid = hmac(k.secret, value);
  const row = await db.session.findUnique({ where: { sid }, include: { user: true } });
  if (!row) return { state: 'revoked' };
  const now = Date.now();
  if (row.expiresAt.getTime() <= now || row.lastSeenAt.getTime() + k.idleMs <= now) {
    await db.session.deleteMany({ where: { sid } });
    return { state: 'expired' };
  }
  if (row.user.status !== 'active') {
    await db.session.deleteMany({ where: { userId: row.userId } });
    return { state: 'revoked' };
  }
  if (now - row.lastSeenAt.getTime() > 60_000) {
    await db.session.updateMany({ where: { sid }, data: { lastSeenAt: new Date(now) } });
  }
  const user: AuthUser = {
    id: row.user.id,
    email: row.user.email,
    name: row.user.name,
    role: row.user.role,
    status: row.user.status,
    resourceId: row.user.resourceId,
    version: row.user.version,
  };
  return {
    state: 'active',
    session: {
      sid,
      csrfToken: row.csrfToken,
      expiresAt: row.expiresAt,
      user,
      access: await loadAccess(db, user),
    },
  };
}

export async function destroySessionByCookie(db: Db, k: SessionKeys, req: Request): Promise<void> {
  const value = readCookie(req, k.cookieName);
  if (value) await db.session.deleteMany({ where: { sid: hmac(k.secret, value) } });
}

export async function purgeExpired(db: Db, k: SessionKeys): Promise<void> {
  const now = new Date();
  await db.session.deleteMany({
    where: { OR: [{ expiresAt: { lte: now } }, { lastSeenAt: { lte: new Date(now.getTime() - k.idleMs) } }] },
  });
  await db.authFlow.deleteMany({ where: { expiresAt: { lte: now } } });
}

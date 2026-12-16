/**
 * Test harness: a real MariaDB test database + the mock identity provider on an ephemeral port + the Pulse app
 * (driven with supertest). The full openid-client flow runs: discovery, PKCE, state, nonce, signed ID tokens.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDb, type Db } from '../../src/db.js';
import { createLogger } from '../../src/logger.js';
import { createMockIdp, type MockIdentity } from '../../src/auth/mock-idp.js';
import { sessionKeys } from '../../src/auth/session.js';

export const DOMAIN = 'example.test';
export const CLIENT_ID = 'pulse-test-client';
export const CLIENT_SECRET = 'pulse-test-secret-not-real';
export const BOOTSTRAP = ['first.admin@example.test', 'second.candidate@example.test'];

export async function startIdp(): Promise<{ issuer: string; close: () => Promise<void> }> {
  const app = express();
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  app.use(createMockIdp({ issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, nodeEnv: 'test' }));
  return { issuer, close: () => new Promise((r) => server.close(() => r())) };
}

export function makeApp(
  db: Db,
  issuer: string,
  env: Record<string, string> = {},
  opts: { now?: () => Date } = {},
) {
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_BASE_URL: 'http://pulse.test',
    OIDC_ISSUER: issuer,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    GOOGLE_ALLOWED_DOMAINS: DOMAIN,
    BOOTSTRAP_ADMIN_EMAILS: BOOTSTRAP.join(','),
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    RATE_LIMIT_AUTH_MAX: '10000',
    RATE_LIMIT_API_MAX: '100000',
    ...env,
  });
  const keys = sessionKeys(config);
  return {
    app: createApp({ config, logger: createLogger('silent'), db, keys, now: opts.now }),
    config,
    keys,
  };
}

export function cookiesFrom(res: { headers: Record<string, unknown> }): Record<string, string> {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const out: Record<string, string> = {};
  for (const c of list) {
    const [pair] = String(c).split(';');
    const i = pair!.indexOf('=');
    out[pair!.slice(0, i)] = pair!.slice(i + 1);
  }
  return out;
}

export interface LoginResult {
  location: string;
  sid?: string;
  reason?: string;
}

/** Run the whole sign-in flow for one test identity. `existingSid` simulates a cookie already in the browser. */
export async function login(
  app: Parameters<typeof request>[0],
  identity: MockIdentity,
  opts: { returnTo?: string; existingSid?: string; dropAuthCookie?: boolean; replay?: boolean } = {},
): Promise<LoginResult & { callbackPath?: string; authCookie?: string }> {
  const start = await request(app)
    .get('/api/auth/login')
    .query(opts.returnTo ? { returnTo: opts.returnTo } : {});
  if (start.status !== 302) throw new Error(`login start: ${start.status}`);
  const authUrl = new URL(start.headers.location as string);
  if (authUrl.pathname.startsWith('/access-denied'))
    return { location: authUrl.pathname + authUrl.search, reason: authUrl.searchParams.get('reason') ?? '' };
  const authCookie = cookiesFrom(start).pulse_auth;
  const form = new URLSearchParams({
    client_id: authUrl.searchParams.get('client_id')!,
    redirect_uri: authUrl.searchParams.get('redirect_uri')!,
    state: authUrl.searchParams.get('state')!,
    nonce: authUrl.searchParams.get('nonce') ?? '',
    code_challenge: authUrl.searchParams.get('code_challenge')!,
    email: identity.email,
    name: identity.name ?? 'Test User',
    tamper: identity.tamper ?? 'none',
  });
  if (identity.sub) form.set('sub', identity.sub);
  if (identity.hd !== undefined) form.set('hd', identity.hd ?? '');
  if (identity.emailVerified !== false) form.set('email_verified', 'true');
  const approve = await fetch(new URL('authorize', authUrl.toString().replace(/authorize.*$/, '')), {
    method: 'POST',
    body: form,
    redirect: 'manual',
  });
  const cb = new URL(approve.headers.get('location')!);
  const callbackPath = cb.pathname + cb.search;
  const cookies = [
    opts.dropAuthCookie ? '' : `pulse_auth=${authCookie}`,
    opts.existingSid ? `pulse_sid=${opts.existingSid}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  const done = await request(app).get(callbackPath).set('Cookie', cookies);
  const loc = done.headers.location as string;
  const reason = loc?.startsWith('/access-denied')
    ? (new URL(loc, 'http://x').searchParams.get('reason') ?? '')
    : undefined;
  return { location: loc, sid: cookiesFrom(done).pulse_sid || undefined, reason, callbackPath, authCookie };
}

export async function me(app: Parameters<typeof request>[0], sid: string) {
  return request(app).get('/api/me').set('Cookie', `pulse_sid=${sid}`);
}

/** Authenticated JSON call with the session's CSRF token. */
export async function call(
  app: Parameters<typeof request>[0],
  sid: string,
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  path: string,
  body?: unknown,
) {
  const m = await me(app, sid);
  const csrf = m.body?.csrfToken ?? '';
  const req = request(app)[method](path).set('Cookie', `pulse_sid=${sid}`).set('X-CSRF-Token', csrf);
  return body === undefined ? req : req.send(body as object);
}

export async function resetAuthTables(db: Db) {
  // One connection (interactive transaction) so FOREIGN_KEY_CHECKS applies to every statement.
  await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of [
      'sessions',
      'auth_flows',
      'user_permissions',
      'user_project_scopes',
      'user_team_scopes',
      'report_access',
      'user_preferences',
      'activity_log',
      'rate_limits',
    ])
      await tx.$executeRawUnsafe(`DELETE FROM ${t}`);
    await tx.$executeRawUnsafe(
      'UPDATE projects SET producer_user_id = NULL WHERE producer_user_id IS NOT NULL',
    );
    await tx.$executeRawUnsafe('UPDATE project_owners SET user_id = NULL WHERE user_id IS NOT NULL');
    await tx.$executeRawUnsafe('DELETE FROM users');
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  });
  await db.meta.upsert({
    where: { key: 'admin_bootstrap' },
    update: { value: 'pending' },
    create: { key: 'admin_bootstrap', value: 'pending' },
  });
}

/** Test client + projects for scope tests (synthetic ids, created once). */
export async function ensureScopeFixtures(db: Db) {
  await db.client.upsert({
    where: { id: 'c-authz-test' },
    update: {},
    create: { id: 'c-authz-test', name: 'Authz Test Client', color: '#3E5BD8' },
  });
  for (const id of ['p-authz-alpha', 'p-authz-beta'])
    await db.project.upsert({
      where: { id },
      update: {},
      create: { id, name: id, clientId: 'c-authz-test', edited: {} },
    });
}

export { createDb };

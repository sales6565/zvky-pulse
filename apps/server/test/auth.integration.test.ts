/**
 * Phase 2 security tests: authentication, sessions, CSRF, RBAC, scopes, escalation, bootstrap, last-admin
 * protection, audit and preferences. Real MariaDB (TEST_DATABASE_URL, a migrated _test database) and the mock
 * identity provider; skipped when TEST_DATABASE_URL is not set.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { resolveSignIn } from '../src/services/auth-service.js';
import {
  call,
  createDb,
  DOMAIN,
  ensureScopeFixtures,
  login,
  makeApp,
  me,
  resetAuthTables,
  startIdp,
  BOOTSTRAP,
} from './support/auth-harness.js';

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('authentication and authorisation (MariaDB + mock IdP)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  const ADMIN = { email: BOOTSTRAP[0]!, name: 'First Admin' };

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer).app;
    await ensureScopeFixtures(db);
  });
  afterAll(async () => {
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
  });

  /** Bootstrap the first admin and return its session id. */
  async function adminSession() {
    const r = await login(app, ADMIN);
    expect(r.reason).toBeUndefined();
    return r.sid!;
  }
  /** Admin creates (approves) a user, who then signs in. */
  async function userSession(adminSid: string, email: string, role: string, name = 'Test User') {
    const c = await call(app, adminSid, 'post', '/api/admin/users', { email, name, role });
    expect(c.status).toBe(201);
    const r = await login(app, { email, name });
    expect(r.reason).toBeUndefined();
    return { sid: r.sid!, id: c.body.user.id as number };
  }
  const detail = async (adminSid: string, id: number) =>
    (await call(app, adminSid, 'get', `/api/admin/users/${id}`)).body.user;
  const auditActions = async () =>
    (await db.activityLog.findMany({ orderBy: { id: 'asc' } })).map((a) => `${a.action}:${a.outcome}`);

  describe('sign-in', () => {
    it('bootstraps the first administrator through Google sign-in, audited, and returns to the requested page', async () => {
      const r = await login(app, ADMIN, { returnTo: '/reports' });
      expect(r.location).toBe('/reports');
      expect(r.sid).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const m = await me(app, r.sid!);
      expect(m.status).toBe(200);
      expect(m.body.user).toMatchObject({ email: ADMIN.email, role: 'admin' });
      expect(m.body.permissions).toContain('users.manage');
      expect(m.body.executiveAccess).toBe(true);
      expect(await auditActions()).toEqual(['admin.bootstrap:success', 'auth.login:success']);
      expect((await db.meta.findUnique({ where: { key: 'admin_bootstrap' } }))?.value).toBe('done');
    });

    it('rejects identities from unapproved domains and consumer accounts (no hd claim)', async () => {
      expect((await login(app, { email: 'someone@other.test' })).reason).toBe('domain');
      expect((await login(app, { email: 'someone@other.test', hd: DOMAIN })).reason).toBe('domain');
      expect((await login(app, { email: `x@${DOMAIN}`, hd: null })).reason).toBe('domain');
      // Data minimisation: other-domain identities are audited by domain only.
      const rows = await db.activityLog.findMany();
      expect(rows.every((r) => r.outcome === 'denied')).toBe(true);
      expect(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain(
        'someone@other.test',
      );
    });

    it('rejects unverified e-mail addresses', async () => {
      expect((await login(app, { ...ADMIN, emailVerified: false })).reason).toBe('unverified');
    });

    it.each(['aud', 'iss', 'exp', 'nonce', 'signature', 'no_id_token'] as const)(
      'rejects an invalid OAuth response (%s)',
      async (tamper) => {
        const r = await login(app, { ...ADMIN, tamper });
        expect(r.reason).toBe('invalid_response');
        expect(r.sid).toBeUndefined();
        expect(await auditActions()).toEqual(['auth.login:failure']);
      },
    );

    it('rejects a wrong state, a missing flow cookie and a replayed callback', async () => {
      expect((await login(app, { ...ADMIN, tamper: 'state' })).reason).toBe('flow_expired');
      expect((await login(app, ADMIN, { dropAuthCookie: true })).reason).toBe('flow_expired');
      const ok = await login(app, ADMIN);
      expect(ok.reason).toBeUndefined();
      const replay = await request(app).get(ok.callbackPath!).set('Cookie', `pulse_auth=${ok.authCookie}`);
      expect(replay.headers.location).toBe('/access-denied?reason=flow_expired');
    });

    it('rejects provider errors and unknown callbacks', async () => {
      const r = await request(app).get('/api/auth/callback?error=access_denied&state=abc');
      expect(r.headers.location).toBe('/access-denied?reason=provider_error');
      const r2 = await request(app).get('/api/auth/callback?code=x&state=y');
      expect(r2.headers.location).toBe('/access-denied?reason=flow_expired');
    });

    it('rejects approved-domain identities that were never approved (no public registration)', async () => {
      await adminSession();
      expect((await login(app, { email: `stranger@${DOMAIN}` })).reason).toBe('not_approved');
      expect(await db.user.count()).toBe(1);
    });

    it('activates an invited user on first sign-in and binds the Google subject; a different subject is refused', async () => {
      const adminSid = await adminSession();
      const c = await call(app, adminSid, 'post', '/api/admin/users', {
        email: `producer.one@${DOMAIN}`,
        name: 'Producer One',
        role: 'producer',
      });
      expect(c.body.user.status).toBe('invited');
      const r = await login(app, { email: `producer.one@${DOMAIN}`, sub: 'google-sub-1' });
      expect(r.reason).toBeUndefined();
      const u = await db.user.findUniqueOrThrow({ where: { id: c.body.user.id } });
      expect(u).toMatchObject({ status: 'active', googleSub: 'google-sub-1' });
      expect((await login(app, { email: `producer.one@${DOMAIN}`, sub: 'google-sub-OTHER' })).reason).toBe(
        'identity_mismatch',
      );
    });

    it('rejects deactivated accounts', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `lead.one@${DOMAIN}`, 'lead');
      const d = await detail(adminSid, u.id);
      expect(
        (await call(app, adminSid, 'post', `/api/admin/users/${u.id}/deactivate`, { version: d.version }))
          .status,
      ).toBe(200);
      expect((await login(app, { email: `lead.one@${DOMAIN}` })).reason).toBe('inactive');
    });

    it('only allows same-site return paths (no open redirect)', async () => {
      for (const bad of ['https://evil.test/', '//evil.test', '/\\evil.test', '/api/admin/users']) {
        expect((await login(app, ADMIN, { returnTo: bad })).location).toBe('/dashboard');
        await resetAuthTables(db);
      }
    });

    it('rate-limits sign-in attempts per client', async () => {
      const limited = makeApp(db, idp.issuer, { RATE_LIMIT_AUTH_MAX: '3' }).app;
      for (let i = 0; i < 3; i++) await request(limited).get('/api/auth/login');
      const r = await request(limited).get('/api/auth/login');
      expect(r.headers.location).toBe('/access-denied?reason=rate_limited');
    });
  });

  describe('sessions', () => {
    it('stores only a hash of the session id and sets HttpOnly SameSite=Lax cookies', async () => {
      const start = await request(app).get('/api/auth/login');
      expect(String(start.headers['set-cookie'])).toMatch(/HttpOnly/);
      expect(String(start.headers['set-cookie'])).toMatch(/SameSite=Lax/);
      const sid = await adminSession();
      const rows = await db.session.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.sid).not.toBe(sid);
      expect(rows[0]!.sid).toMatch(/^[0-9a-f]{64}$/);
    });

    it('expires idle sessions and sessions past their absolute lifetime', async () => {
      const sid = await adminSession();
      await db.session.updateMany({ data: { lastSeenAt: new Date(Date.now() - 9 * 3600_000) } });
      const r = await me(app, sid);
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('SESSION_EXPIRED');
      expect(await db.session.count()).toBe(0);

      await resetAuthTables(db);
      const sid2 = await adminSession();
      await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await me(app, sid2)).body.error.code).toBe('SESSION_EXPIRED');
    });

    it('issues a new session id at sign-in and destroys the one presented (session fixation)', async () => {
      const first = await adminSession();
      const again = await login(app, ADMIN, { existingSid: first });
      expect(again.sid).toBeDefined();
      expect(again.sid).not.toBe(first);
      expect((await me(app, first)).status).toBe(401);
      expect((await me(app, again.sid!)).status).toBe(200);
    });

    it('logs out (CSRF-protected) and audits it', async () => {
      const sid = await adminSession();
      expect((await request(app).post('/api/auth/logout').set('Cookie', `pulse_sid=${sid}`)).status).toBe(
        403,
      );
      const out = await call(app, sid, 'post', '/api/auth/logout');
      expect(out.status).toBe(204);
      expect((await me(app, sid)).status).toBe(401);
      expect(await auditActions()).toContain('auth.logout:success');
    });

    it('lets an administrator revoke a user’s sessions, effective immediately', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `viewer.one@${DOMAIN}`, 'viewer');
      expect((await me(app, u.sid)).status).toBe(200);
      expect((await call(app, adminSid, 'post', `/api/admin/users/${u.id}/revoke-sessions`)).status).toBe(
        200,
      );
      expect((await me(app, u.sid)).body.error.code).toBe('SESSION_EXPIRED');
      expect(await auditActions()).toContain('session.revoked:success');
    });

    it('ends access immediately when a user is deactivated', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `viewer.two@${DOMAIN}`, 'viewer');
      const d = await detail(adminSid, u.id);
      await call(app, adminSid, 'post', `/api/admin/users/${u.id}/deactivate`, { version: d.version });
      expect((await me(app, u.sid)).status).toBe(401);
      expect(await db.session.count({ where: { userId: u.id } })).toBe(0);
    });

    it('applies role and permission changes to existing sessions immediately', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `viewer.three@${DOMAIN}`, 'viewer');
      expect((await me(app, u.sid)).body.permissions).toEqual(['studio.view', 'idle.view']);
      const d = await detail(adminSid, u.id);
      await call(app, adminSid, 'patch', `/api/admin/users/${u.id}`, {
        version: d.version,
        role: 'producer',
      });
      expect((await me(app, u.sid)).body.permissions).toContain('bookings.edit');
    });
  });

  describe('CSRF and origin checks', () => {
    it('refuses state-changing requests without the session CSRF token or from another origin', async () => {
      const sid = await adminSession();
      const put = (h: Record<string, string>) =>
        request(app)
          .put('/api/me/preferences')
          .set('Cookie', `pulse_sid=${sid}`)
          .set(h)
          .send({ theme: 'dark' });
      expect((await put({})).body.error.code).toBe('CSRF_FAILED');
      expect((await put({ 'X-CSRF-Token': 'wrong-token-value' })).body.error.code).toBe('CSRF_FAILED');
      const csrf = (await me(app, sid)).body.csrfToken;
      expect((await put({ 'X-CSRF-Token': csrf, Origin: 'https://evil.test' })).body.error.code).toBe(
        'BAD_ORIGIN',
      );
      expect((await put({ 'X-CSRF-Token': csrf, Origin: 'http://pulse.test' })).status).toBe(200);
    });
  });

  describe('role-based authorisation', () => {
    it('requires authentication for /api/me and admin endpoints', async () => {
      expect((await request(app).get('/api/me')).body.error.code).toBe('UNAUTHENTICATED');
      expect((await request(app).get('/api/admin/users')).status).toBe(401);
    });

    it('refuses direct API access without permission (viewer, producer, lead, MIS, management)', async () => {
      const adminSid = await adminSession();
      for (const role of ['viewer', 'producer', 'lead', 'mis', 'manager']) {
        const u = await userSession(adminSid, `${role}.rbac@${DOMAIN}`, role);
        expect((await call(app, u.sid, 'get', '/api/admin/users')).status).toBe(403);
        expect((await call(app, u.sid, 'get', '/api/admin/audit')).status).toBe(403);
        expect(
          (
            await call(app, u.sid, 'post', '/api/admin/users', {
              email: `x.${role}@${DOMAIN}`,
              name: 'X',
              role: 'admin',
            })
          ).status,
        ).toBe(403);
      }
    });

    it('returns each role’s default permissions', async () => {
      const adminSid = await adminSession();
      const seen = new Map<string, string[]>();
      const perms = async (role: string) => {
        if (!seen.has(role))
          seen.set(
            role,
            (await me(app, (await userSession(adminSid, `${role}.defaults@${DOMAIN}`, role)).sid)).body
              .permissions,
          );
        return seen.get(role)!;
      };
      expect(await perms('viewer')).toEqual(['studio.view', 'idle.view']);
      expect(await perms('manager')).toEqual(['studio.view', 'idle.view', 'reports.view']);
      const producer = await perms('producer');
      expect(producer).toContain('bookings.edit');
      expect(producer).not.toContain('bookings.override');
      expect(producer).not.toContain('bookings.edit_any');
      expect(await perms('lead')).not.toContain('bookings.override');
      expect(await perms('mis')).toEqual(
        expect.arrayContaining(['mis.import', 'mis.export', 'mis.reconcile']),
      );
      expect(await perms('mis')).not.toContain('users.manage');
    });

    it('applies individual grants and denies (incl. the conflict-override permission, B-21)', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `producer.perm@${DOMAIN}`, 'producer');
      let d = await detail(adminSid, u.id);
      const r = await call(app, adminSid, 'put', `/api/admin/users/${u.id}/permissions`, {
        version: d.version,
        grants: ['bookings.override', 'audit.view'],
        denies: ['clients_projects.edit'],
      });
      expect(r.status).toBe(200);
      const p = (await me(app, u.sid)).body.permissions;
      expect(p).toEqual(expect.arrayContaining(['bookings.override', 'audit.view']));
      expect(p).not.toContain('clients_projects.edit');
      expect((await call(app, u.sid, 'get', '/api/admin/audit')).status).toBe(200);
      // Revocation is immediate.
      d = await detail(adminSid, u.id);
      await call(app, adminSid, 'put', `/api/admin/users/${u.id}/permissions`, {
        version: d.version,
        grants: [],
        denies: [],
      });
      expect((await me(app, u.sid)).body.permissions).not.toContain('bookings.override');
      expect((await call(app, u.sid, 'get', '/api/admin/audit')).status).toBe(403);
      const actions = await auditActions();
      expect(actions).toEqual(
        expect.arrayContaining([
          'permission.granted:success',
          'permission.denied:success',
          'permission.revoked:success',
        ]),
      );
    });

    it('never grants admin-only permissions individually', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `mis.settings@${DOMAIN}`, 'mis');
      const d = await detail(adminSid, u.id);
      await call(app, adminSid, 'put', `/api/admin/users/${u.id}/permissions`, {
        version: d.version,
        grants: ['settings.manage'],
        denies: [],
      });
      expect((await me(app, u.sid)).body.permissions).not.toContain('settings.manage');
    });

    it('rejects unknown permissions and malformed input', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `viewer.bad@${DOMAIN}`, 'viewer');
      const d = await detail(adminSid, u.id);
      const r = await call(app, adminSid, 'put', `/api/admin/users/${u.id}/permissions`, {
        version: d.version,
        grants: ['everything.all'],
        denies: [],
      });
      expect(r.status).toBe(400);
      expect(
        (
          await call(app, adminSid, 'patch', `/api/admin/users/${u.id}`, {
            version: d.version,
            isAdmin: true,
          })
        ).status,
      ).toBe(400);
    });
  });

  describe('project and team scopes', () => {
    it('assigns projects and teams; linked projects (producer) count as assigned', async () => {
      const adminSid = await adminSession();
      const lead = await userSession(adminSid, `lead.scope@${DOMAIN}`, 'lead');
      let d = await detail(adminSid, lead.id);
      await call(app, adminSid, 'put', `/api/admin/users/${lead.id}/project-scopes`, {
        version: d.version,
        projectIds: ['p-authz-alpha'],
      });
      d = await detail(adminSid, lead.id);
      await call(app, adminSid, 'put', `/api/admin/users/${lead.id}/team-scopes`, {
        version: d.version,
        teams: ['Animation'],
      });
      const m = (await me(app, lead.sid)).body;
      expect(m.projectIds).toEqual(['p-authz-alpha']);
      expect(m.teams).toEqual(['Animation']);
      expect(m.resourceScope).toBe('teams');

      const producer = await userSession(adminSid, `producer.scope@${DOMAIN}`, 'producer');
      await db.project.update({ where: { id: 'p-authz-beta' }, data: { producerUserId: producer.id } });
      const pm = (await me(app, producer.sid)).body;
      expect(pm.projectIds).toEqual(['p-authz-beta']);
      expect(pm.resourceScope).toBe('all');
      expect(await auditActions()).toEqual(
        expect.arrayContaining(['user.project_scope_changed:success', 'user.team_scope_changed:success']),
      );
    });

    it('rejects unknown projects', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `lead.unknown@${DOMAIN}`, 'lead');
      const d = await detail(adminSid, u.id);
      const r = await call(app, adminSid, 'put', `/api/admin/users/${u.id}/project-scopes`, {
        version: d.version,
        projectIds: ['p-does-not-exist'],
      });
      expect(r.status).toBe(400);
    });
  });

  describe('privilege escalation', () => {
    async function delegatedManager(adminSid: string) {
      const m = await userSession(adminSid, `mis.delegate@${DOMAIN}`, 'mis');
      const d = await detail(adminSid, m.id);
      await call(app, adminSid, 'put', `/api/admin/users/${m.id}/permissions`, {
        version: d.version,
        grants: ['users.manage'],
        denies: [],
      });
      return m;
    }

    it('a user cannot change their own role or permissions', async () => {
      const adminSid = await adminSession();
      const v = await userSession(adminSid, `viewer.self@${DOMAIN}`, 'viewer');
      const own = await db.user.findUniqueOrThrow({ where: { id: v.id } });
      expect(
        (await call(app, v.sid, 'patch', `/api/admin/users/${v.id}`, { version: own.version, role: 'admin' }))
          .status,
      ).toBe(403);
      const dm = await delegatedManager(adminSid);
      const self = await db.user.findUniqueOrThrow({ where: { id: dm.id } });
      const r = await call(app, dm.sid, 'put', `/api/admin/users/${dm.id}/permissions`, {
        version: self.version,
        grants: ['users.manage', 'bookings.override'],
        denies: [],
      });
      expect(r.status).toBe(403);
    });

    it('a delegated user manager cannot create or modify administrators, grant what they lack, delegate, or change executive access', async () => {
      const adminSid = await adminSession();
      const dm = await delegatedManager(adminSid);
      expect(
        (
          await call(app, dm.sid, 'post', '/api/admin/users', {
            email: `new.admin@${DOMAIN}`,
            name: 'N',
            role: 'admin',
          })
        ).status,
      ).toBe(403);
      const adminRow = await db.user.findFirstOrThrow({ where: { role: 'admin' } });
      expect(
        (
          await call(app, dm.sid, 'post', `/api/admin/users/${adminRow.id}/deactivate`, {
            version: adminRow.version,
          })
        ).status,
      ).toBe(403);
      // Allowed: create a viewer (MIS holds studio.view).
      const created = await call(app, dm.sid, 'post', '/api/admin/users', {
        email: `ok.viewer@${DOMAIN}`,
        name: 'V',
        role: 'viewer',
      });
      expect(created.status).toBe(201);
      const t = created.body.user;
      for (const grants of [['bookings.override'], ['users.manage'], ['audit.view']]) {
        const cur = await db.user.findUniqueOrThrow({ where: { id: t.id } });
        const r = await call(app, dm.sid, 'put', `/api/admin/users/${t.id}/permissions`, {
          version: cur.version,
          grants,
          denies: [],
        });
        expect(r.status).toBe(403);
      }
      const cur = await db.user.findUniqueOrThrow({ where: { id: t.id } });
      expect(
        (
          await call(app, dm.sid, 'put', `/api/admin/users/${t.id}/executive-access`, {
            version: cur.version,
            access: true,
          })
        ).status,
      ).toBe(403);
      // Removing a deny is treated like a grant.
      await call(app, adminSid, 'put', `/api/admin/users/${t.id}/permissions`, {
        version: cur.version,
        grants: [],
        denies: ['studio.view'],
      });
      const cur2 = await db.user.findUniqueOrThrow({ where: { id: t.id } });
      expect(
        (
          await call(app, dm.sid, 'put', `/api/admin/users/${t.id}/permissions`, {
            version: cur2.version,
            grants: [],
            denies: [],
          })
        ).status,
      ).toBe(200); // MIS holds studio.view, so lifting that deny is within its own rights…
      await call(app, adminSid, 'put', `/api/admin/users/${dm.id}/permissions`, {
        version: (await db.user.findUniqueOrThrow({ where: { id: dm.id } })).version,
        grants: ['users.manage'],
        denies: ['studio.view'],
      });
      const cur3 = await db.user.findUniqueOrThrow({ where: { id: t.id } });
      await call(app, adminSid, 'put', `/api/admin/users/${t.id}/permissions`, {
        version: cur3.version,
        grants: [],
        denies: ['studio.view'],
      });
      const cur4 = await db.user.findUniqueOrThrow({ where: { id: t.id } });
      expect(
        (
          await call(app, dm.sid, 'put', `/api/admin/users/${t.id}/permissions`, {
            version: cur4.version,
            grants: [],
            denies: [],
          })
        ).status,
      ).toBe(403); // …but not once it no longer holds it.
    });

    it('detects stale writes (optimistic locking)', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `viewer.lock@${DOMAIN}`, 'viewer');
      const d = await detail(adminSid, u.id);
      expect(
        (await call(app, adminSid, 'patch', `/api/admin/users/${u.id}`, { version: d.version, name: 'A' }))
          .status,
      ).toBe(200);
      const stale = await call(app, adminSid, 'patch', `/api/admin/users/${u.id}`, {
        version: d.version,
        name: 'B',
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('CONFLICT');
    });
  });

  describe('first-administrator bootstrap (B-22)', () => {
    it('works only once: later bootstrap identities are refused, also after the admin is deactivated', async () => {
      const adminSid = await adminSession();
      expect((await login(app, { email: BOOTSTRAP[1]! })).reason).toBe('not_approved');
      // Nominate a second admin, deactivate the first: bootstrap stays closed.
      const second = await userSession(adminSid, `admin.two@${DOMAIN}`, 'admin');
      const first = await db.user.findFirstOrThrow({ where: { email: ADMIN.email } });
      expect(
        (
          await call(app, second.sid, 'post', `/api/admin/users/${first.id}/deactivate`, {
            version: first.version,
          })
        ).status,
      ).toBe(200);
      expect((await login(app, { email: BOOTSTRAP[1]! })).reason).toBe('not_approved');
      expect((await login(app, ADMIN)).reason).toBe('inactive');
    });

    it('creates exactly one administrator under concurrent attempts', async () => {
      const identities = Array.from({ length: 6 }, (_, i) => ({
        sub: `concurrent-${i}`,
        email: BOOTSTRAP[i % 2]!,
        name: `Candidate ${i}`,
        hd: DOMAIN,
      }));
      const results = await Promise.allSettled(
        identities.map((id) => resolveSignIn(db, id, { bootstrapEmails: BOOTSTRAP })),
      );
      const ok = results.filter((r) => r.status === 'fulfilled' && r.value.bootstrapped);
      expect(ok).toHaveLength(1);
      expect(await db.user.count({ where: { role: 'admin' } })).toBe(1);
      expect(await db.activityLog.count({ where: { action: 'admin.bootstrap' } })).toBe(1);
    });
  });

  describe('last-administrator protection', () => {
    it('refuses to deactivate or demote the last active administrator', async () => {
      const sid = await adminSession();
      const a = await db.user.findFirstOrThrow({ where: { role: 'admin' } });
      const de = await call(app, sid, 'post', `/api/admin/users/${a.id}/deactivate`, { version: a.version });
      expect(de.status).toBe(409);
      expect(de.body.error.code).toBe('LAST_ADMIN');
      const demote = await call(app, sid, 'patch', `/api/admin/users/${a.id}`, {
        version: a.version,
        role: 'viewer',
      });
      expect(demote.body.error.code).toBe('LAST_ADMIN');
    });

    it('lets one of two administrators go, but never both at once', async () => {
      const sid1 = await adminSession();
      const two = await userSession(sid1, `admin.pair@${DOMAIN}`, 'admin');
      const a1 = await db.user.findFirstOrThrow({ where: { email: ADMIN.email } });
      const a2 = await db.user.findUniqueOrThrow({ where: { id: two.id } });
      const [r1, r2] = await Promise.all([
        call(app, sid1, 'post', `/api/admin/users/${a2.id}/deactivate`, { version: a2.version }),
        call(app, two.sid, 'post', `/api/admin/users/${a1.id}/deactivate`, { version: a1.version }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 409]);
      expect(await db.user.count({ where: { role: 'admin', status: 'active' } })).toBe(1);
    });

    it('refuses self-deactivation even when another administrator exists', async () => {
      const sid1 = await adminSession();
      await userSession(sid1, `admin.other@${DOMAIN}`, 'admin');
      const a1 = await db.user.findFirstOrThrow({ where: { email: ADMIN.email } });
      const r = await call(app, sid1, 'post', `/api/admin/users/${a1.id}/deactivate`, {
        version: a1.version,
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('SELF_DEACTIVATION');
      expect((await db.user.findUniqueOrThrow({ where: { id: a1.id } })).status).toBe('active');
    });
  });

  describe('audit log', () => {
    it('records user administration with actor, outcome and sanitised values, and never secrets', async () => {
      const adminSid = await adminSession();
      const u = await userSession(adminSid, `audit.user@${DOMAIN}`, 'viewer');
      let d = await detail(adminSid, u.id);
      await call(app, adminSid, 'patch', `/api/admin/users/${u.id}`, { version: d.version, role: 'lead' });
      d = await detail(adminSid, u.id);
      await call(app, adminSid, 'put', `/api/admin/users/${u.id}/executive-access`, {
        version: d.version,
        access: true,
      });
      d = await detail(adminSid, u.id);
      await call(app, adminSid, 'post', `/api/admin/users/${u.id}/deactivate`, { version: d.version });
      d = await detail(adminSid, u.id);
      await call(app, adminSid, 'post', `/api/admin/users/${u.id}/activate`, { version: d.version });
      const actions = await auditActions();
      expect(actions).toEqual(
        expect.arrayContaining([
          'admin.bootstrap:success',
          'auth.login:success',
          'user.created:success',
          'user.activated_on_first_sign_in:success',
          'user.role_changed:success',
          'executive_access.granted:success',
          'user.deactivated:success',
          'user.activated:success',
        ]),
      );
      const rows = await db.activityLog.findMany();
      const all = JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
      const sessions = await db.session.findMany();
      for (const s of sessions) {
        expect(all).not.toContain(s.sid);
        expect(all).not.toContain(s.csrfToken);
      }
      expect(all).not.toContain(adminSid);
      expect(all).not.toMatch(/csrf|code_verifier|id_token|access_token/i);
      const roleRow = rows.find((r) => r.action === 'user.role_changed')!;
      expect(JSON.parse(roleRow.oldValue!)).toEqual({ role: 'viewer' });
      expect(JSON.parse(roleRow.newValue!)).toEqual({ role: 'lead' });
      expect(roleRow.byName).toBe(ADMIN.name);
      // History endpoint and audit query.
      const h = await call(app, adminSid, 'get', `/api/admin/users/${u.id}/history`);
      expect(h.body.entries.length).toBeGreaterThanOrEqual(5);
      const q = await call(app, adminSid, 'get', '/api/admin/audit?action=user.&limit=2');
      expect(q.body.entries).toHaveLength(2);
      expect(q.body.nextBefore).toBeTruthy();
    });

    it('offers no API to edit or delete audit entries', async () => {
      const sid = await adminSession();
      for (const m of ['put', 'patch', 'delete'] as const) {
        expect((await call(app, sid, m, '/api/admin/audit')).status).toBe(404);
        expect((await call(app, sid, m, '/api/admin/audit/1')).status).toBe(404);
      }
    });
  });

  describe('preferences', () => {
    it('persists the theme per user across sessions', async () => {
      const sid = await adminSession();
      expect((await me(app, sid)).body.preferences.theme).toBeNull();
      expect((await call(app, sid, 'put', '/api/me/preferences', { theme: 'dark' })).status).toBe(200);
      await call(app, sid, 'post', '/api/auth/logout');
      const sid2 = (await login(app, ADMIN)).sid!;
      expect((await me(app, sid2)).body.preferences.theme).toBe('dark');
      expect((await call(app, sid2, 'put', '/api/me/preferences', { theme: 'purple' })).status).toBe(400);
    });
  });
});

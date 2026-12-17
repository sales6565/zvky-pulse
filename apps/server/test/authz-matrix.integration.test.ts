/**
 * Phase 7 authorisation matrix: every API endpoint is called as every default role (plus a signed-out caller)
 * and the result is compared with the expected access rule. "Allowed" means the request got past every
 * permission check (any status other than 401/403 — bodies are deliberately empty or name ids that do not
 * exist, so nothing is changed); "refused" means 401/403. Project/team scope, past-date policy and override
 * rules inside the services are covered by the planning, MIS and reports suites.
 *
 * Also checks that each refusal leaves exactly one `access.denied` (or service `denied`) row for the request,
 * and that repeated identical refusals are deduplicated.
 *
 * With AUTHZ_MATRIX_OUT set, writes the observed matrix as Markdown (docs/phase-7/AUTHZ_MATRIX.md).
 */
import fs from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_DEFAULTS, type Permission, type Role } from '@pulse/shared';
import type { Db } from '../src/db.js';
import { resetRefusalAudit } from '../src/services/refusal-audit.js';
import {
  BOOTSTRAP,
  call,
  createDb,
  login,
  makeApp,
  resetAuthTables,
  startIdp,
} from './support/auth-harness.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Who = Role | 'anonymous';
interface Ctx {
  perms: ReadonlySet<Permission>;
  role: Role;
  exec: boolean;
}
type Rule = (c: Ctx) => boolean;

const has =
  (...p: Permission[]): Rule =>
  (c) =>
    p.every((x) => c.perms.has(x));
const any =
  (...p: Permission[]): Rule =>
  (c) =>
    p.some((x) => c.perms.has(x));
const signedIn: Rule = () => true;
const execOnly: Rule = (c) => c.exec;

const X = 999999; // an id that never exists
const WEEK = '2027-03-08';
/** [method, path, rule, description of the rule for the report]. */
const ENDPOINTS: [Method, string, Rule, string][] = [
  ['get', '/api/me', signedIn, 'signed in'],
  ['put', '/api/me/preferences', signedIn, 'signed in'],
  ['get', '/api/admin/users', has('users.manage'), 'users.manage'],
  ['post', '/api/admin/users', has('users.manage'), 'users.manage'],
  ['get', `/api/admin/users/${X}`, has('users.manage'), 'users.manage'],
  ['patch', `/api/admin/users/${X}`, has('users.manage'), 'users.manage'],
  ['post', `/api/admin/users/${X}/deactivate`, has('users.manage'), 'users.manage'],
  ['post', `/api/admin/users/${X}/activate`, has('users.manage'), 'users.manage'],
  ['put', `/api/admin/users/${X}/permissions`, has('users.manage'), 'users.manage'],
  ['put', `/api/admin/users/${X}/project-scopes`, has('users.manage'), 'users.manage'],
  ['put', `/api/admin/users/${X}/team-scopes`, has('users.manage'), 'users.manage'],
  ['put', `/api/admin/users/${X}/executive-access`, has('users.manage'), 'users.manage (never own access)'],
  ['post', `/api/admin/users/${X}/revoke-sessions`, has('users.manage'), 'users.manage'],
  ['get', `/api/admin/users/${X}/history`, has('users.manage'), 'users.manage'],
  ['get', '/api/admin/scope-options', has('users.manage'), 'users.manage'],
  ['get', '/api/admin/permissions-catalog', has('users.manage'), 'users.manage'],
  ['get', '/api/admin/audit', has('audit.view'), 'audit.view'],
  ['get', '/api/admin/audit/actors', has('audit.view'), 'audit.view'],
  ['get', '/api/admin/settings', signedIn, 'signed in (no secrets)'],
  ['put', '/api/admin/settings/stateHistoryDays', has('settings.manage'), 'settings.manage'],
  ['get', '/api/state', has('studio.view'), 'studio.view'],
  ['post', '/api/resources', has('resources.edit'), 'resources.edit'],
  ['get', `/api/resources/${X}`, has('studio.view'), 'studio.view'],
  ['patch', `/api/resources/${X}`, has('resources.edit'), 'resources.edit'],
  ['post', `/api/resources/${X}/mark-left`, has('resources.edit'), 'resources.edit'],
  ['post', `/api/resources/${X}/reactivate`, has('resources.edit'), 'resources.edit'],
  [
    'get',
    `/api/resources/${X}/history`,
    any('resources.edit', 'bookings.edit', 'audit.view'),
    'resources.edit, bookings.edit or audit.view',
  ],
  [
    'post',
    `/api/resources/${X}/day-status`,
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit (scope in service)',
  ],
  ['put', '/api/lists/skills', has('lists.edit'), 'lists.edit'],
  ['post', '/api/clients', has('clients_projects.edit'), 'clients_projects.edit'],
  ['patch', `/api/clients/${X}`, has('clients_projects.edit'), 'clients_projects.edit'],
  ['post', `/api/clients/${X}/archive`, has('clients_projects.edit'), 'clients_projects.edit'],
  ['post', `/api/clients/${X}/unarchive`, has('clients_projects.edit'), 'clients_projects.edit'],
  [
    'get',
    `/api/clients/${X}/history`,
    any('clients_projects.edit', 'audit.view'),
    'clients_projects.edit or audit.view',
  ],
  ['post', '/api/projects', has('clients_projects.edit'), 'clients_projects.edit'],
  ['patch', `/api/projects/${X}`, has('clients_projects.edit'), 'clients_projects.edit'],
  ['post', `/api/projects/${X}/close`, has('clients_projects.edit'), 'clients_projects.edit'],
  ['post', `/api/projects/${X}/archive`, has('clients_projects.edit'), 'clients_projects.edit'],
  ['post', `/api/projects/${X}/reopen`, has('clients_projects.edit'), 'clients_projects.edit'],
  [
    'get',
    `/api/projects/${X}/history`,
    any('clients_projects.edit', 'audit.view'),
    'clients_projects.edit or audit.view',
  ],
  [
    'post',
    '/api/bookings',
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit',
  ],
  [
    'patch',
    `/api/bookings/${X}`,
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit',
  ],
  [
    'post',
    `/api/bookings/${X}/cancel`,
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit',
  ],
  [
    'post',
    `/api/bookings/${X}/reassign`,
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit',
  ],
  [
    'post',
    `/api/bookings/${X}/map`,
    any('bookings.edit', 'bookings.edit_any', 'bookings.edit_team'),
    'any booking edit (mapping needs edit_any in service, P-12)',
  ],
  ['post', '/api/leave', has('leave.edit'), 'leave.edit'],
  ['patch', `/api/leave/${X}`, has('leave.edit'), 'leave.edit'],
  ['post', `/api/leave/${X}/cancel`, has('leave.edit'), 'leave.edit'],
  ['get', '/api/holidays', has('studio.view'), 'studio.view'],
  ['post', '/api/holidays', has('holidays.edit'), 'holidays.edit'],
  ['patch', '/api/holidays/2099-01-01', has('holidays.edit'), 'holidays.edit'],
  ['post', '/api/holidays/2099-01-01/delete', has('holidays.edit'), 'holidays.edit'],
  ['post', '/api/mis/imports/preview', has('mis.import'), 'mis.import'],
  ['get', '/api/mis/imports', any('mis.import', 'mis.reconcile'), 'mis.import or mis.reconcile'],
  ['get', `/api/mis/imports/${X}`, any('mis.import', 'mis.reconcile'), 'mis.import or mis.reconcile'],
  ['post', `/api/mis/imports/${X}/preview`, has('mis.import'), 'mis.import'],
  ['post', `/api/mis/imports/${X}/apply`, has('mis.import'), 'mis.import'],
  ['post', `/api/mis/imports/${X}/discard`, has('mis.import'), 'mis.import'],
  ['post', '/api/mis/leave/preview', has('mis.import', 'leave.edit'), 'mis.import and leave.edit'],
  ['post', `/api/mis/leave/${X}/apply`, has('mis.import', 'leave.edit'), 'mis.import and leave.edit'],
  [
    'get',
    '/api/mis/snapshots',
    any('reports.view', 'mis.reconcile', 'mis.import'),
    'reports.view, mis.reconcile or mis.import',
  ],
  [
    'get',
    '/api/mis/changes',
    any('reports.view', 'mis.reconcile', 'mis.import'),
    'reports.view, mis.reconcile or mis.import',
  ],
  ['get', `/api/mis/export?which=running&start=${WEEK}&weeks=6`, has('mis.export'), 'mis.export'],
  ['get', '/api/mis/format', has('mis.export'), 'mis.export'],
  ['post', '/api/mis/format', has('mis.export'), 'mis.export'],
  ['post', '/api/mis/format/reset', has('mis.export'), 'mis.export'],
  ['get', '/api/reports/executive?weeks=6', execOnly, 'executive access list only (P-48)'],
  ['get', '/api/reports/executive/export?weeks=6', execOnly, 'executive access list only (P-48)'],
  [
    'get',
    '/api/reports/executive/access',
    (c) => c.exec || c.role === 'admin',
    'access list, or admin (to manage it)',
  ],
];
/** Routes that act only on the caller's own account and end its sessions: tested separately per role. */
const SELF_ONLY: [Method, string][] = [['post', '/api/me/sessions/revoke']];
const ROLES: Role[] = ['admin', 'manager', 'producer', 'lead', 'mis', 'viewer'];

describe.skipIf(!TEST_DB)('Phase 7: API authorisation matrix', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  const sids = new Map<Who, string>();
  const observed = new Map<string, Map<Who, number>>();

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer).app;
    await resetAuthTables(db);
    const owner = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
    for (const role of ROLES) {
      const email = `matrix.${role}@example.test`;
      const c = await call(app, owner, 'post', '/api/admin/users', { email, name: `Matrix ${role}`, role });
      expect(c.status).toBe(201);
      sids.set(role, (await login(app, { email, name: `Matrix ${role}` })).sid!);
    }
    sids.set('anonymous', '');
    resetRefusalAudit();
  }, 60_000);
  afterAll(async () => {
    await idp?.close();
    await db?.$disconnect();
  });

  async function hit(who: Who, method: Method, path: string) {
    if (who === 'anonymous') {
      return request(app)[method](path).set('Origin', 'http://pulse.test').send({});
    }
    return call(app, sids.get(who)!, method, path, method === 'get' ? undefined : {});
  }

  it.each(ROLES.map((r) => [r] as const))(
    'role %s gets exactly the access its permissions allow',
    async (role) => {
      const ctx: Ctx = { perms: new Set(ROLE_DEFAULTS[role]), role, exec: false };
      const wrong: string[] = [];
      for (const [method, path, rule] of ENDPOINTS) {
        const r = await hit(role, method, path);
        const key = `${method.toUpperCase()} ${path.split('?')[0]}`;
        if (!observed.has(key)) observed.set(key, new Map());
        observed.get(key)!.set(role, r.status);
        const refused = r.status === 401 || r.status === 403;
        if (r.status >= 500) wrong.push(`${key}: ${r.status} ${JSON.stringify(r.body)}`);
        else if (refused === rule(ctx))
          wrong.push(`${key}: expected ${rule(ctx) ? 'allowed' : 'refused'}, got ${r.status}`);
      }
      expect(wrong).toEqual([]);
    },
    120_000,
  );

  it('every API route in the source is in this matrix (a new route must be added here)', () => {
    // Health (public) and the sign-in flow (auth.ts) are tested in their own suites; "sign out everywhere"
    // (SELF_ONLY) revokes the caller's own sessions, so it has its own test below instead of a matrix row.
    const dir = new URL('../src/routes/', import.meta.url);
    const missing: string[] = [];
    for (const f of fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.ts') && !['health.ts', 'auth.ts'].includes(n))) {
      const src = fs.readFileSync(new URL(f, dir), 'utf8');
      for (const m of src.matchAll(/r\.(get|post|put|patch|delete)\(\s*['`]([^'`]+)['`]/g)) {
        const [, method, path] = m;
        const rx = new RegExp(
          '^/api' + path!.replace(/\$\{[^}]+\}|:[A-Za-z]+/g, '[^/?]+').replace(/\//g, '\\/') + '(\\?.*)?$',
        );
        if (SELF_ONLY.some(([sm, sp]) => sm === method && rx.test(sp))) continue;
        if (!ENDPOINTS.some(([em, ep]) => em === method && rx.test(ep)))
          missing.push(`${method} /api${path} (${f})`);
      }
    }
    expect(missing).toEqual([]);
  });

  it.each(ROLES.map((r) => [r] as const))(
    'role %s can sign out everywhere: only its own sessions end, and CSRF/sign-in are still required',
    async (role) => {
      const admin = sids.get('admin')!;
      const email = `selfonly.${role}@example.test`;
      expect(
        (await call(app, admin, 'post', '/api/admin/users', { email, name: `Self ${role}`, role })).status,
      ).toBe(201);
      const a = (await login(app, { email, name: `Self ${role}` })).sid!;
      const b = (await login(app, { email, name: `Self ${role}` })).sid!;
      // Without a CSRF token the request is refused and nothing ends.
      const noCsrf = await request(app)
        .post('/api/me/sessions/revoke')
        .set('Origin', 'http://pulse.test')
        .set('Cookie', `pulse_sid=${a}`);
      expect(noCsrf.status).toBe(403);
      expect((await call(app, b, 'get', '/api/me')).status).toBe(200);
      // Signed in: both of this user's sessions end; other users (the admin) are untouched.
      expect((await call(app, a, 'post', '/api/me/sessions/revoke', {})).status).toBe(204);
      expect((await call(app, a, 'get', '/api/me')).status).toBe(401);
      expect((await call(app, b, 'get', '/api/me')).status).toBe(401);
      expect((await call(app, admin, 'get', '/api/me')).status).toBe(200);
    },
    60_000,
  );

  it('a signed-out caller cannot sign anyone out everywhere', async () => {
    const r = await request(app).post('/api/me/sessions/revoke').set('Origin', 'http://pulse.test').send({});
    expect([401, 403]).toContain(r.status);
  });

  it('a signed-out caller is refused everywhere except health', async () => {
    const wrong: string[] = [];
    for (const [method, path] of ENDPOINTS) {
      const r = await hit('anonymous', method, path);
      observed.get(`${method.toUpperCase()} ${path.split('?')[0]}`)?.set('anonymous', r.status);
      if (r.status !== 401 && r.status !== 403) wrong.push(`${method} ${path}: ${r.status}`);
    }
    expect(wrong).toEqual([]);
    expect((await request(app).get('/api/health')).status).toBe(200);
  }, 60_000);

  it('records one audit row per refused request and deduplicates repeats', async () => {
    resetRefusalAudit();
    await db.activityLog.deleteMany({ where: { action: 'access.denied' } });
    const viewer = sids.get('viewer')!;
    const r1 = await call(app, viewer, 'get', '/api/admin/users');
    expect(r1.status).toBe(403);
    const rid = r1.headers['x-request-id'] as string;
    await new Promise((r) => setTimeout(r, 150));
    const rows = await db.activityLog.findMany({ where: { requestId: rid } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'access.denied',
      outcome: 'denied',
      target: 'GET /api/admin/users',
    });
    const v = JSON.parse(rows[0]!.newValue!);
    expect(v).toMatchObject({ code: 'FORBIDDEN', status: 403, permission: 'users.manage' });
    expect(rows[0]!.newValue).not.toMatch(/csrf|cookie|pulse_sid/i);

    // Same refusal again within the window: not written twice.
    for (let i = 0; i < 5; i++) expect((await call(app, viewer, 'get', '/api/admin/users')).status).toBe(403);
    await new Promise((r) => setTimeout(r, 150));
    expect(await db.activityLog.count({ where: { action: 'access.denied', userId: { not: null } } })).toBe(1);

    // A service that audits its own refusal (settings) is not recorded a second time by the route layer.
    const s = await call(app, viewer, 'put', '/api/admin/settings/stateHistoryDays', {
      version: 0,
      value: 400,
    });
    expect(s.status).toBe(403);
    await new Promise((r) => setTimeout(r, 150));
    const srows = await db.activityLog.findMany({
      where: { requestId: s.headers['x-request-id'] as string },
    });
    expect(srows.map((x) => x.action)).toEqual(['setting.update']);

    // CSRF and cross-origin refusals are recorded too, without the token.
    const bad = await request(app)
      .post('/api/me/preferences')
      .set('Cookie', `pulse_sid=${viewer}`)
      .set('X-CSRF-Token', 'not-the-token')
      .send({});
    expect(bad.status).toBe(403);
    const xo = await request(app).post('/api/clients').set('Origin', 'https://evil.example').send({});
    expect(xo.status).toBe(403);
    await new Promise((r) => setTimeout(r, 150));
    const codes = (
      await db.activityLog.findMany({
        where: { requestId: { in: [bad.headers['x-request-id'], xo.headers['x-request-id']] as string[] } },
      })
    ).map((x) => JSON.parse(x.newValue!).code);
    expect(codes.sort()).toEqual(['BAD_ORIGIN', 'CSRF_FAILED']);
    // Audit rows are never editable or deletable through the API.
    for (const m of ['put', 'patch', 'delete'] as const)
      expect([404, 405]).toContain((await call(app, sids.get('admin')!, m, '/api/admin/audit/1', {})).status);
  });

  afterAll(() => {
    const out = process.env.AUTHZ_MATRIX_OUT;
    if (!out || observed.size === 0) return;
    const who: Who[] = [...ROLES, 'anonymous'];
    const cell = (s: number | undefined) => (s === undefined ? '' : s === 401 || s === 403 ? `✗ ${s}` : `✓`);
    const lines = [
      '# API authorisation matrix (generated)',
      '',
      'Generated by `apps/server/test/authz-matrix.integration.test.ts` with `AUTHZ_MATRIX_OUT`. ✓ = the request got',
      "past every permission check for that role's **default** permissions (bodies were empty or named missing",
      'records, so the status was 400/404/409/422 or 200 for reads); ✗ = refused with the status shown. Users get',
      'more or fewer permissions individually (Admin → Users); project/team scope, past-date and override rules',
      'are enforced inside the services and tested in the planning, MIS and reports suites.',
      '',
      `| Endpoint | Rule | ${who.join(' | ')} |`,
      `|---|---|${who.map(() => ':-:').join('|')}|`,
      ...ENDPOINTS.map(([m, p, , desc]) => {
        const key = `${m.toUpperCase()} ${p.split('?')[0]}`;
        const row = observed.get(key);
        const shown = key.replace(/999999/g, ':id').replace('2099-01-01', ':date');
        return `| \`${shown}\` | ${desc} | ${who.map((w) => cell(row?.get(w))).join(' | ')} |`;
      }),
      '',
      'Not in the table: `GET /api/health`, `GET /api/health/ready` (public, no detail), `GET /api/auth/login`,',
      '`GET /api/auth/callback` (sign-in flow, rate-limited), `POST /api/auth/logout` and `POST /api/me/sessions/revoke`',
      "(own sessions only; tested per role in this suite: ends only the caller's sessions, needs CSRF and sign-in).",
      '',
    ];
    fs.writeFileSync(out, lines.join('\n'));
  });
});

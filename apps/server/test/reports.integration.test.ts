/**
 * Phase 6 executive report: access list enforcement (doc 07, acceptance test 13, B-05, X10, P-06), immediate
 * revocation, audit of refusals and exports, bounded parameters, and reconciliation with the planning screens
 * (the same @pulse/calc module on /api/state). Real MariaDB (TEST_DATABASE_URL) with the synthetic seed; read-only
 * on planning data.
 */
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildMatrix, type State } from '@pulse/core';
import {
  crewLoad,
  avgLoad,
  dayFigures,
  executiveReport,
  horizonOf,
  makeCalc,
  weeksEnd,
  type StudioState,
} from '@pulse/calc';
import type { Db } from '../src/db.js';
import {
  BOOTSTRAP,
  call,
  createDb,
  DOMAIN,
  login,
  makeApp,
  resetAuthTables,
  startIdp,
} from './support/auth-harness.js';

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('Phase 6: executive report', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let owner = '';

  async function userSession(email: string, role: string) {
    const c = await call(app, owner, 'post', '/api/admin/users', { email, name: `Synthetic ${role}`, role });
    expect(c.status).toBe(201);
    const r = await login(app, { email, name: `Synthetic ${role}` });
    return { sid: r.sid!, id: c.body.user.id as number };
  }
  const grant = async (id: number, access: boolean) => {
    const d = (await call(app, owner, 'get', `/api/admin/users/${id}`)).body.user;
    const r = await call(app, owner, 'put', `/api/admin/users/${id}/executive-access`, {
      version: d.version,
      access,
    });
    expect(r.status).toBe(200);
  };
  const xlsx = (sid: string, q = 'weeks=6') =>
    request(app)
      .get(`/api/reports/executive/export?${q}`)
      .set('Cookie', `pulse_sid=${sid}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (x: Buffer) => chunks.push(x));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer).app;
  });
  afterAll(async () => {
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    owner = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
  });

  it('opens for the owner and reconciles with the planning screens (same module, same matrix)', async () => {
    const r = await call(app, owner, 'get', '/api/reports/executive?weeks=6');
    expect(r.status).toBe(200);
    const rep = r.body.report;
    expect(rep.weeks).toBe(6);
    expect(rep.capacity).toHaveLength(6);
    expect(rep.grid.heads).toHaveLength(6);
    const s = (await call(app, owner, 'get', '/api/state')).body as StudioState;
    const c = makeCalc(s, buildMatrix(s as unknown as State, horizonOf(s, s.today)), s.today);
    const f = dayFigures(c, s.today);
    expect(rep.status).toEqual({
      total: f.total,
      booked: f.booked,
      idle: f.idle,
      training: f.training,
      leave: f.leave,
      notBooked: f.unplanned,
      pctBooked: f.pctBooked,
    });
    expect(rep.utilisation.artists).toBe(
      Math.round(avgLoad(crewLoad(c, false, s.today, weeksEnd(c, 6))) * 100),
    );
    // The whole model equals what the browser module computes from /api/state.
    expect(JSON.parse(JSON.stringify(executiveReport(c, 6)))).toEqual(rep);
    // No contact details or financial fields anywhere in the report.
    expect(JSON.stringify(rep)).not.toMatch(/@|phone|salary|rate|cost|revenue|billing/i);
  });

  it('refuses everyone not on the access list — a Super Administrator included — and audits the refusal', async () => {
    const admin2 = await userSession(`admin.two@${DOMAIN}`, 'admin');
    const producer = await userSession(`producer.one@${DOMAIN}`, 'producer');
    const manager = await userSession(`manager.one@${DOMAIN}`, 'manager');
    for (const u of [admin2, producer, manager]) {
      for (const path of [
        '/api/reports/executive',
        '/api/reports/executive?weeks=4&purpose=print',
        '/api/reports/executive/export?weeks=6',
      ]) {
        const r = await call(app, u.sid, 'get', path);
        expect(r.status, path).toBe(403);
        expect(r.body.error.code).toBe('REPORT_LOCKED');
        expect(JSON.stringify(r.body)).not.toMatch(/capacity|idleNow|grid/);
      }
    }
    // A producer cannot read the access list; an administrator can (to manage it).
    expect((await call(app, producer.sid, 'get', '/api/reports/executive/access')).status).toBe(403);
    expect((await call(app, admin2.sid, 'get', '/api/reports/executive/access')).status).toBe(200);
    const denied = await db.activityLog.count({ where: { action: 'report.executive', outcome: 'denied' } });
    expect(denied).toBeGreaterThanOrEqual(9);
    // Nobody without the list can grant themselves access (delegated user managers are refused, P-06).
    const self = await call(app, producer.sid, 'put', `/api/admin/users/${producer.id}/executive-access`, {
      version: 1,
      access: true,
    });
    expect(self.status).toBe(403);
    // A Super Administrator cannot grant themselves access either (the role alone never opens the report).
    const a2 = (await call(app, owner, 'get', `/api/admin/users/${admin2.id}`)).body.user;
    const selfAdmin = await call(app, admin2.sid, 'put', `/api/admin/users/${admin2.id}/executive-access`, {
      version: a2.version,
      access: true,
    });
    expect(selfAdmin.status).toBe(403);
    expect((await call(app, admin2.sid, 'get', '/api/reports/executive')).status).toBe(403);
  });

  it('applies grants and revocations on the very next request, and audits the change', async () => {
    const mgr = await userSession(`manager.two@${DOMAIN}`, 'manager');
    expect((await call(app, mgr.sid, 'get', '/api/reports/executive')).status).toBe(403);
    await grant(mgr.id, true);
    expect((await call(app, mgr.sid, 'get', '/api/reports/executive')).status).toBe(200);
    const list = (await call(app, owner, 'get', '/api/reports/executive/access')).body.users;
    expect(list.map((x: { id: number }) => x.id)).toContain(mgr.id);
    expect(list.find((x: { owner: boolean }) => x.owner)).toBeTruthy();
    await grant(mgr.id, false);
    expect((await call(app, mgr.sid, 'get', '/api/reports/executive')).status).toBe(403);
    const acts = (
      await db.activityLog.findMany({ where: { action: { startsWith: 'executive_access.' } } })
    ).map((a) => a.action);
    expect(acts).toEqual(['executive_access.granted', 'executive_access.revoked']);
  });

  it('exports Excel (server-side, formula-safe) and audits Excel and PDF exports', async () => {
    const r = await xlsx(owner, 'weeks=8');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
    expect(r.headers['content-disposition']).toMatch(/next-8-weeks\.xlsx/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.body as Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Snapshot',
      'Next 8 weeks',
      'Capacity by week',
      'Availability',
      'Upcoming leave',
      'Capacity changes',
      'Utilisation and workload',
    ]);
    let formulas = 0;
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => (formulas += c.formula ? 1 : 0))));
    expect(formulas).toBe(0);
    expect((await call(app, owner, 'get', '/api/reports/executive?weeks=6&purpose=print')).status).toBe(200);
    const ex = await db.activityLog.findMany({ where: { action: 'report.executive.export' } });
    expect(ex.map((a) => JSON.parse(a.newValue!).format).sort()).toEqual(['pdf', 'xlsx']);
  });

  it('rejects malicious or excessive parameters', async () => {
    for (const q of [
      'weeks=52',
      'weeks=0',
      'weeks=abc',
      'date=2027-13-45x',
      'date=1990-01-01',
      'date=2099-01-01',
      'weeks=6&extra=1',
      'date=%3Cscript%3E',
    ]) {
      const r = await call(app, owner, 'get', `/api/reports/executive?${q}`);
      expect(r.status, q).toBe(422);
    }
  });

  it('needs a signed-in user', async () => {
    const r = await request(app).get('/api/reports/executive');
    expect(r.status).toBe(401);
  });
});

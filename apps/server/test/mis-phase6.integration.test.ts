/**
 * Phase 6 MIS rules decided by the owner (DECISIONS P-44, P-45), tested on the production import path:
 *  - P-45: imported client-only bookings reuse a project only from a mapping a person confirmed, on an open project
 *    of the same client; inferred mappings are suggestions, never applied; provenance is stored and audited.
 *  - P-44: a fully unplanned weekday, or a weekday on which everyone is Idle, never silently becomes a holiday — the
 *    preview flags it and the calendar changes only on confirmation; explicit MIS holidays (red header) still count.
 * The original engine and its reference tests are unchanged; these are the production behaviours, tested separately.
 * Real MariaDB (TEST_DATABASE_URL), synthetic workbooks only; the planning tables are restored afterwards.
 */
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateSyntheticMis } from '../../../tests/support/synthetic-mis.js';
import type { Db } from '../src/db.js';
import {
  BOOTSTRAP,
  call,
  createDb,
  login,
  makeApp,
  resetAuthTables,
  startIdp,
} from './support/auth-harness.js';
import { backupPlanning, restorePlanning, wipePlanning } from './support/planning-tables.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const NOW = new Date('2027-03-01T03:00:00Z'); // 1 Mar 2027 in the studio; the synthetic planner starts that Monday
const BLANK_DAY = '2027-03-23'; // Tuesday, future: made blank for everyone
const IDLE_DAY = '2027-03-24'; // Wednesday, future: everyone explicitly Idle
const MARKED_DAY = '2027-03-18'; // Thursday the generator marks with a red header, as MIS does for holidays
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

/** Make one planner column blank for everyone and another Idle for everyone (row 3 = dates from column 6). */
async function withStudioWideDays(planner: Uint8Array, start: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(planner));
  const ws = wb.getWorksheet('Studio Planner')!;
  const col = (iso: string) => 6 + Math.round((Date.parse(iso) - Date.parse(start)) / 864e5);
  for (let r = 4; r <= ws.rowCount; r++) {
    if (!ws.getCell(r, 2).value) continue; // name column
    ws.getCell(r, col(BLANK_DAY)).value = null;
    ws.getCell(r, col(IDLE_DAY)).value = 'Idle';
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe.skipIf(!TEST_DB)('Phase 6: MIS project mapping (P-45) and holiday ambiguity (P-44)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let syn: Awaited<ReturnType<typeof generateSyntheticMis>>;
  let sid = '';
  let planner: Uint8Array;
  const files = (p = planner) => [
    { name: 'Studio Planner 03_01.xlsx', data: b64(p) },
    { name: 'Running Project List.xlsx', data: b64(syn.running) },
  ];
  const api = (method: 'get' | 'post', path: string, body?: unknown) => call(app, sid, method, path, body);
  async function importOnce(decisions: Record<string, unknown> = {}, p = planner) {
    const pv = await api('post', '/api/mis/imports/preview', { files: files(p) });
    expect(pv.status, JSON.stringify(pv.body).slice(0, 300)).toBe(200);
    const a = await api('post', `/api/mis/imports/${pv.body.id}/apply`, {
      decisions: { ...pv.body.decisions, ...decisions },
      replaceSnapshot: true,
    });
    expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
    return pv.body;
  }
  /** The MIS client booking of one person covering a day. */
  const covering = (resourceId: string, clientId: string, iso: string) =>
    db.allocation.findFirst({
      where: {
        resourceId,
        clientId,
        src: 'mis',
        t: 'client',
        s: { lte: new Date(iso) },
        e: { gte: new Date(iso) },
      },
    });

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
    syn = await generateSyntheticMis({ seed: 6262, people: 24 });
    planner = await withStudioWideDays(syn.planner, '2027-03-01');
    await backupPlanning(db);
  });
  afterAll(async () => {
    if (db) await restorePlanning(db);
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    await wipePlanning(db);
    for (const [key, value] of [
      ['bookingHistoryPolicy', { lockPast: true }],
      ['studioTimeZone', 'Asia/Kolkata'],
    ] as const)
      await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    sid = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
  });

  // ---------------------------------------------------------------- P-45
  it('never maps imported client work by inference; a single open project is only a suggestion', async () => {
    const pv = await importOnce();
    expect(await db.allocation.count({ where: { src: 'mis', t: 'client', projectId: { not: null } } })).toBe(
      0,
    );
    expect(await db.allocation.count({ where: { autoMapped: true } })).toBe(0);
    expect(pv.mapping.carried).toBe(0);
    // Every suggestion names an open project of the booking's client; none was applied.
    for (const g of pv.mapping.suggestions as { client: string; project: string }[]) {
      const p = await db.project.findUniqueOrThrow({ where: { id: g.project } });
      expect(p.clientId).toBe(g.client);
    }
    expect(pv.counts.unmapped).toBeGreaterThan(0);
  });

  it('carries a mapping a person confirmed into the next import, records provenance, and audits the mapping', async () => {
    await importOnce();
    // Pick a client booking whose client has a project, and assign it by hand (P-11: edit-any).
    const projects = await db.project.findMany({ where: { status: 'Active' } });
    const byClient = new Map(projects.map((p) => [p.clientId, p]));
    const a = (
      await db.allocation.findMany({ where: { src: 'mis', t: 'client' }, orderBy: { s: 'asc' } })
    ).find((x) => x.clientId && byClient.has(x.clientId) && x.s.toISOString().slice(0, 10) >= '2027-03-02')!;
    expect(a).toBeTruthy();
    const proj = byClient.get(a.clientId!)!;
    const res = await db.resource.findUniqueOrThrow({ where: { id: a.resourceId } });
    const day = a.s.toISOString().slice(0, 10);
    const m = await api('post', `/api/bookings/${a.id}/map`, {
      resourceId: a.resourceId,
      allocVersion: res.allocVersion,
      projectId: proj.id,
      s: day,
      e: a.e.toISOString().slice(0, 10),
      confirm: true,
    });
    expect(m.status, JSON.stringify(m.body).slice(0, 300)).toBe(200);
    const mapped = await covering(a.resourceId, a.clientId!, day);
    expect(mapped).toMatchObject({ projectId: proj.id, mappingSource: 'manual' });
    expect(await db.activityLog.count({ where: { action: 'booking.map', outcome: 'success' } })).toBe(1);

    // Re-import: the fresh MIS range over the same days carries the confirmed project forward.
    const pv = await importOnce();
    expect(pv.mapping.carried).toBeGreaterThan(0);
    expect(await covering(a.resourceId, a.clientId!, day)).toMatchObject({
      projectId: proj.id,
      mappingSource: 'carried',
    });
    // …and again: a carried mapping stays confirmed.
    await importOnce();
    expect(await covering(a.resourceId, a.clientId!, day)).toMatchObject({
      projectId: proj.id,
      mappingSource: 'carried',
    });

    // Closed project: never carried; the booking returns to client level ("Assign to project").
    await db.project.update({ where: { id: proj.id }, data: { status: 'Closed' } });
    await importOnce();
    expect((await covering(a.resourceId, a.clientId!, day))?.projectId ?? null).toBeNull();
  });

  it('does not treat an unconfirmed (review) mapping as confirmed, and lets a person confirm it', async () => {
    await importOnce();
    const projects = await db.project.findMany({ where: { status: 'Active' } });
    const byClient = new Map(projects.map((p) => [p.clientId, p]));
    const a = (
      await db.allocation.findMany({ where: { src: 'mis', t: 'client' }, orderBy: { s: 'asc' } })
    ).find((x) => x.clientId && byClient.has(x.clientId))!;
    const proj = byClient.get(a.clientId!)!;
    // A mapping whose origin cannot be established (e.g. migrated from before Phase 6) is flagged for review.
    await db.allocation.update({
      where: { id: a.id },
      data: { projectId: proj.id, mappingSource: 'review' },
    });
    const day = a.s.toISOString().slice(0, 10);
    await importOnce();
    expect((await covering(a.resourceId, a.clientId!, day))?.projectId ?? null).toBeNull();

    // A review booking can be confirmed through "Assign to project"; it then becomes manual.
    const b = (await covering(a.resourceId, a.clientId!, day))!;
    await db.allocation.update({
      where: { id: b.id },
      data: { projectId: proj.id, mappingSource: 'review' },
    });
    const res = await db.resource.findUniqueOrThrow({ where: { id: b.resourceId } });
    const m = await api('post', `/api/bookings/${b.id}/map`, {
      resourceId: b.resourceId,
      allocVersion: res.allocVersion,
      projectId: proj.id,
      s: b.s.toISOString().slice(0, 10),
      e: b.e.toISOString().slice(0, 10),
      confirm: true,
    });
    expect(m.status, JSON.stringify(m.body).slice(0, 300)).toBe(200);
    expect(await covering(b.resourceId, b.clientId!, day)).toMatchObject({
      projectId: proj.id,
      mappingSource: 'manual',
    });
    const log = await db.activityLog.findFirstOrThrow({
      where: { action: 'booking.map', outcome: 'success' },
    });
    expect(String(log.newValue)).toContain('previousProvenance');
  });

  it('a confirmed mapping is not carried to a project of another client', async () => {
    await importOnce();
    const projects = await db.project.findMany({ where: { status: 'Active' } });
    const a = (await db.allocation.findMany({ where: { src: 'mis', t: 'client' } })).find((x) =>
      projects.some((p) => p.clientId !== x.clientId),
    )!;
    const other = projects.find((p) => p.clientId !== a.clientId)!;
    // Corrupt data on purpose: a "manual" mapping to another client's project must not travel.
    await db.allocation.update({
      where: { id: a.id },
      data: { projectId: other.id, mappingSource: 'manual' },
    });
    const day = a.s.toISOString().slice(0, 10);
    await importOnce();
    expect((await covering(a.resourceId, a.clientId!, day))?.projectId ?? null).toBeNull();
  });

  // ---------------------------------------------------------------- P-44
  it('flags a fully unplanned weekday and a studio-wide Idle weekday instead of making them holidays', async () => {
    const pv = await api('post', '/api/mis/imports/preview', { files: files() });
    expect(pv.status).toBe(200);
    const amb = pv.body.ambiguousHolidays as { d: string; reason: string; confirmed: boolean }[];
    expect(amb).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ d: BLANK_DAY, reason: 'blank', confirmed: false }),
        expect.objectContaining({ d: IDLE_DAY, reason: 'allIdle', confirmed: false }),
      ]),
    );
    // The holiday MIS marked explicitly is not ambiguous.
    expect(amb.map((h) => h.d)).not.toContain(MARKED_DAY);
    expect((pv.body.holidays as { d: string }[]).map((h) => h.d)).toContain(MARKED_DAY);
    const a = await api('post', `/api/mis/imports/${pv.body.id}/apply`, { decisions: pv.body.decisions });
    expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
    const hol = (await db.holiday.findMany()).map((h) => h.d.toISOString().slice(0, 10));
    expect(hol).toContain(MARKED_DAY);
    expect(hol).not.toContain(BLANK_DAY);
    expect(hol).not.toContain(IDLE_DAY);
    // Explicit Idle is preserved as idle; the unplanned day stays unplanned (no booking at all).
    const on = (iso: string) => ({ s: { lte: new Date(iso) }, e: { gte: new Date(iso) } });
    expect(await db.allocation.count({ where: { t: 'idle', ...on(IDLE_DAY) } })).toBeGreaterThanOrEqual(5);
    expect(await db.allocation.count({ where: { t: { not: 'leave' }, ...on(BLANK_DAY) } })).toBe(0);
  });

  it('adds an ambiguous holiday only when confirmed', async () => {
    await importOnce({ confirmHolidays: [IDLE_DAY] });
    const hol = (await db.holiday.findMany()).map((h) => h.d.toISOString().slice(0, 10));
    expect(hol).toContain(IDLE_DAY);
    expect(hol).not.toContain(BLANK_DAY);
  });

  it('round trip: export and re-import create no false holidays and keep real ones', async () => {
    await importOnce();
    const ex = await request(app)
      .get('/api/mis/export?which=planner&start=2027-03-01&weeks=6')
      .set('Cookie', `pulse_sid=${sid}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(ex.status).toBe(200);
    const exported = new Uint8Array(ex.body as Buffer);
    const pv = await api('post', '/api/mis/imports/preview', { files: files(exported) });
    expect(pv.status, JSON.stringify(pv.body).slice(0, 300)).toBe(200);
    // The real holiday survives (written with the red header); the two studio-wide days are only flagged.
    const ambiguous = (pv.body.ambiguousHolidays as { d: string }[]).map((h) => h.d);
    expect(ambiguous).toEqual(expect.arrayContaining([BLANK_DAY, IDLE_DAY]));
    const a = await api('post', `/api/mis/imports/${pv.body.id}/apply`, {
      decisions: pv.body.decisions,
      replaceSnapshot: true,
    });
    expect(a.status).toBe(200);
    const hol = (await db.holiday.findMany()).map((h) => h.d.toISOString().slice(0, 10));
    expect(hol).toContain(MARKED_DAY);
    expect(hol).not.toContain(BLANK_DAY);
    expect(hol).not.toContain(IDLE_DAY);
  });
});

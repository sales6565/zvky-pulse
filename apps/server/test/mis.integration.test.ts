/**
 * Phase 5 integration tests: MIS import (preview → apply), stale previews, once-only apply, permissions, past-date
 * policy, workbook safety, MIS export, learned MIS format, snapshots / What changed and the leave-tracker import.
 * Real MariaDB test database (TEST_DATABASE_URL), mock identity provider, synthetic workbooks only.
 * The planning tables are backed up, emptied for each test (an MIS import plans against the whole studio) and
 * restored afterwards, so the seed data the browser tests use is unchanged. Clock: 2027-03-01 08:30 in the studio time zone (the synthetic planner starts that Monday).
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
const NOW = new Date('2027-03-01T03:00:00Z');
const LATER = new Date('2027-03-20T06:00:00Z');

/** Empty studio with the settings the tests rely on (the seed data is restored after the file). */
async function emptyStudio(db: Db) {
  await wipePlanning(db);
  for (const [key, value] of [
    ['bookingHistoryPolicy', { lockPast: true }],
    ['studioTimeZone', 'Asia/Kolkata'],
    ['leaveTypes', ['Planned Leave', 'Sick / Casual Leave', 'Half Day', 'Unpaid', 'Other']],
  ] as const)
    await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

async function leaveTracker(rows: [string, string, string?, string?][], holidays: string[] = []) {
  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('LEAVE');
  s.addRow(['Leave tracker (synthetic)']);
  s.addRow(['EMPLOYEE NAME', 'START DATE', 'END DATE', 'LEAVE TYPE', 'NOTES']);
  const dt = (iso?: string) => (iso ? new Date(iso + 'T00:00:00Z') : null);
  for (const [n, a, b, t] of rows) s.addRow([n, dt(a), dt(b), t ?? 'Planned Leave', '']);
  if (holidays.length) {
    const h = wb.addWorksheet('Settings');
    h.addRow(['HOLIDAY']);
    for (const d of holidays) h.addRow([dt(d)]);
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

describe.skipIf(!TEST_DB)('Phase 5: MIS import, export and reconciliation (MariaDB)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let appLater: ReturnType<typeof makeApp>['app'];
  let syn: Awaited<ReturnType<typeof generateSyntheticMis>>;
  const S: Record<string, string> = {};
  const U: Record<string, number> = {};
  const files = () => [
    { name: 'Studio Planner 03_01.xlsx', data: b64(syn.planner) },
    { name: 'Running Project List.xlsx', data: b64(syn.running) },
  ];

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
    appLater = makeApp(db, idp.issuer, {}, { now: () => LATER }).app;
    syn = await generateSyntheticMis({ seed: 4242, people: 24 });
    await backupPlanning(db);
  });
  afterAll(async () => {
    if (db) await restorePlanning(db);
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    await emptyStudio(db);
    S.admin = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
    for (const [k, role] of [
      ['mis', 'mis'],
      ['producer', 'producer'],
      ['viewer', 'viewer'],
      ['manager', 'manager'],
    ] as const) {
      const email = `${k}@example.test`;
      const c = await call(app, S.admin, 'post', '/api/admin/users', { email, name: `T5 ${k}`, role });
      expect(c.status).toBe(201);
      U[k] = c.body.user.id;
      S[k] = (await login(app, { email, name: `T5 ${k}` })).sid!;
    }
  });

  const api = (who: string, method: 'get' | 'post', path: string, body?: unknown, a = app) =>
    call(a, S[who]!, method, path, body);
  const preview = (who = 'mis', a = app) =>
    api(who, 'post', '/api/mis/imports/preview', { files: files() }, a);
  const audits = (action: string) =>
    db.activityLog
      .findMany({ where: { action }, orderBy: { id: 'asc' } })
      .then((r) => r.map((x) => x.outcome));

  it('previews without writing, then applies everything in one go and saves a snapshot', async () => {
    const p = await preview();
    expect(p.status).toBe(200);
    expect(p.body.counts.people).toBe(24);
    expect(p.body.counts.newResources).toBe(24);
    expect(p.body.counts.newProjects).toBeGreaterThan(0);
    expect(p.body.files.map((f: { kind: string }) => f.kind).sort()).toEqual(['planner', 'running']);
    // Nothing is written by a preview.
    expect(await db.resource.count()).toBe(0);
    const row = await db.import.findUniqueOrThrow({ where: { id: p.body.id } });
    expect(row.status).toBe('previewed');
    expect(row.plannerSha256).toMatch(/^[0-9a-f]{64}$/);
    // The stored model is the parsed data, never the workbook (B-09).
    expect(JSON.stringify(row.payload)).not.toContain('UEsDB'); // zip magic in base64

    const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
    });
    expect(a.status).toBe(200);
    expect(await db.resource.count()).toBe(24);
    expect(await db.allocation.count()).toBeGreaterThan(0);
    const after = await db.import.findUniqueOrThrow({ where: { id: p.body.id } });
    expect(after.status).toBe('applied');
    expect(after.payload).toBeNull();
    expect(await db.snapshot.count()).toBe(1);
    expect(await audits('mis.import.apply')).toEqual(['success']);
    // Contact details in the planner's Info sheet are never stored.
    const blob = JSON.stringify(await db.resource.findMany());
    expect(blob).not.toContain('example.invalid');
    expect(blob).not.toContain('0000 000000');

    // Once only.
    const again = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_APPLIED');

    // Re-importing the same files changes nothing (idempotent merge).
    const p2 = await preview();
    expect(p2.body.counts.newResources).toBe(0);
    expect(p2.body.counts.changedAlloc).toBe(0);
    expect(p2.body.counts.newProjects).toBe(0);
  });

  it('refuses a preview that is out of date because someone edited data after it', async () => {
    const first = await preview();
    await api('mis', 'post', `/api/mis/imports/${first.body.id}/apply`, { decisions: first.body.decisions });
    const p = await preview();
    expect(p.status).toBe(200);
    const r = await db.resource.findFirstOrThrow({ orderBy: { id: 'asc' } });
    const lv = await api('mis', 'post', '/api/leave', {
      resourceId: r.id,
      allocVersion: r.allocVersion,
      type: 'Planned Leave',
      s: '2027-03-29',
      e: '2027-03-30',
      confirm: true,
    });
    expect(lv.status, JSON.stringify(lv.body).slice(0, 400)).toBe(201);
    const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
    });
    expect(a.status).toBe(409);
    expect(a.body.error.code).toBe('PREVIEW_STALE');
    // Refreshing the preview makes it applicable again, and the manual leave survives (it sits on top).
    const rp = await api('mis', 'post', `/api/mis/imports/${p.body.id}/preview`, {
      decisions: p.body.decisions,
    });
    expect(rp.status).toBe(200);
    const a2 = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
      replaceSnapshot: true,
    });
    expect(a2.status).toBe(200);
    const leaves = await db.allocation.findMany({ where: { resourceId: r.id, t: 'leave', src: 'manual' } });
    expect(leaves.length).toBe(1);
  });

  it('applies the same preview only once when two requests race', async () => {
    const p = await preview();
    const body = { decisions: p.body.decisions };
    const [x, y] = await Promise.all([
      api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, body),
      api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, body),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    expect(await db.resource.count()).toBe(24);
    expect(await db.snapshot.count()).toBe(1);
  });

  it('rolls the whole import back when a write fails part-way', async () => {
    const p = await preview();
    // Make the last kind of write (allocations, after people / projects / clients) fail inside the transaction.
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS t5_fail_alloc');
    await db.$executeRawUnsafe(
      "CREATE TRIGGER t5_fail_alloc BEFORE INSERT ON allocations FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 't5 forced failure'",
    );
    try {
      const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
        decisions: p.body.decisions,
      });
      expect(a.status).toBe(500);
      expect(JSON.stringify(a.body)).not.toContain('t5 forced failure');
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS t5_fail_alloc');
    }
    expect(await db.resource.count()).toBe(0);
    expect(await db.project.count()).toBe(0);
    expect(await db.client.count()).toBe(0);
    expect(await db.snapshot.count()).toBe(0);
    expect((await db.import.findUniqueOrThrow({ where: { id: p.body.id } })).status).toBe('previewed');
    expect(await audits('mis.import.apply')).toEqual(['failure']);
    // The same preview can be applied once the problem is gone.
    const ok = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
    });
    expect(ok.status).toBe(200);
  });

  it('asks before replacing the snapshot of the same date', async () => {
    const p = await preview();
    await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, { decisions: p.body.decisions });
    const q = await preview();
    const a = await api('mis', 'post', `/api/mis/imports/${q.body.id}/apply`, {
      decisions: q.body.decisions,
    });
    expect(a.status).toBe(409);
    expect(a.body.error.code).toBe('SNAPSHOT_EXISTS');
  });

  it('refuses people without the MIS import permission and audits the refusal', async () => {
    for (const who of ['viewer', 'producer', 'manager']) {
      const p = await preview(who);
      expect(p.status).toBe(403);
    }
    expect(await db.import.count()).toBe(0);
    const ex = await api('viewer', 'get', '/api/mis/export?which=planner&start=2027-03-01&weeks=4');
    expect(ex.status).toBe(403);
    const rows = await db.activityLog.findMany({
      where: { outcome: 'denied', action: { startsWith: 'mis.' } },
    });
    expect(rows.length).toBeGreaterThan(0);
  });

  it('needs a reason, and past-edit permission, to change dates before today', async () => {
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    // Someone removes a past MIS booking by hand-editing; re-importing the same files on 20 March puts it back,
    // which changes a past date.
    const r = await db.resource.findFirstOrThrow({
      where: { allocations: { some: { t: 'client' } } },
      orderBy: { id: 'asc' },
    });
    const first = await db.allocation.findFirstOrThrow({
      where: { resourceId: r.id, t: 'client' },
      orderBy: { s: 'asc' },
    });
    await db.allocation.delete({ where: { id: first.id } });
    await db.resource.update({ where: { id: r.id }, data: { allocVersion: { increment: 1 } } });

    const p = await preview('mis', appLater);
    expect(p.status).toBe(200);
    expect(p.body.pastChanges.people.map((x: { id: string }) => x.id)).toContain(r.id);
    const noReason = await api(
      'mis',
      'post',
      `/api/mis/imports/${p.body.id}/apply`,
      { decisions: p.body.decisions },
      appLater,
    );
    expect(noReason.status).toBe(422);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const ok = await api(
      'mis',
      'post',
      `/api/mis/imports/${p.body.id}/apply`,
      {
        decisions: p.body.decisions,
        reason: 'Restoring the MIS record after a manual slip',
        replaceSnapshot: true,
      },
      appLater,
    );
    expect(ok.status).toBe(200);
    const apply = await db.activityLog.findFirstOrThrow({
      where: { action: 'mis.import.apply', outcome: 'success' },
      orderBy: { id: 'desc' },
    });
    expect(apply.reason).toContain('Restoring');

    // A user with MIS import but without past-edit permission is refused.
    await db.allocation.deleteMany({ where: { resourceId: r.id, t: 'client', s: first.s } });
    await db.resource.update({ where: { id: r.id }, data: { allocVersion: { increment: 1 } } });
    const c = await api('admin', 'post', '/api/admin/users', {
      email: 'imp@example.test',
      name: 'T5 imp',
      role: 'viewer',
    });
    await db.userPermission.createMany({
      data: ['mis.import', 'bookings.edit_any', 'resources.edit'].map((permission) => ({
        userId: c.body.user.id,
        permission,
        effect: 'grant' as const,
      })),
    });
    S.imp = (await login(app, { email: 'imp@example.test', name: 'T5 imp' })).sid!;
    const q = await preview('imp', appLater);
    expect(q.status).toBe(200);
    const denied = await api(
      'imp',
      'post',
      `/api/mis/imports/${q.body.id}/apply`,
      { decisions: q.body.decisions, reason: 'Trying without past permission', replaceSnapshot: true },
      appLater,
    );
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('PAST_LOCKED');
  });

  it('rejects files that are not MIS workbooks with a clear message and writes nothing', async () => {
    const notXlsx = await api('mis', 'post', '/api/mis/imports/preview', {
      files: [
        { name: 'a.xlsx', data: b64(new TextEncoder().encode('hello, this is not a workbook')) },
        { name: 'b.xlsx', data: b64(syn.running) },
      ],
    });
    expect(notXlsx.status).toBe(422);
    expect(notXlsx.body.error.code).toBe('WORKBOOK_REJECTED');
    const two = await api('mis', 'post', '/api/mis/imports/preview', {
      files: [
        { name: 'a.xlsx', data: b64(syn.running) },
        { name: 'b.xlsx', data: b64(syn.running) },
      ],
    });
    expect(two.status).toBe(422);
    const path = await api('mis', 'post', '/api/mis/imports/preview', {
      files: [
        { name: '../../etc/passwd', data: '!!not-base64!!' },
        { name: 'b.xlsx', data: b64(syn.running) },
      ],
    });
    expect(path.status).toBe(422);
    expect(JSON.stringify(path.body)).not.toContain('../');
    expect(await db.import.count()).toBe(0);
    expect(await audits('mis.import.preview')).toEqual(['failure', 'failure', 'failure']);
  });

  it('closes projects missing from the Running List only when chosen and confirmed (P-35), never deactivates people by default', async () => {
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    // An MIS project that is no longer in the running list is listed (doc 05) but stays open by default (P-35).
    const gone = await db.project.findFirstOrThrow({ orderBy: { id: 'asc' } });
    await db.project.update({ where: { id: gone.id }, data: { matchKey: 'gone|t5' } });
    const extra = await db.resource.create({
      data: {
        id: 'r-t5-extra',
        name: 'T5 Extra Person',
        dept: '2D',
        src: 'mis',
        aliases: [],
        secondary: [],
        software: [],
        proficiency: {},
        edited: {},
      },
    });
    const bookingsOnGone = await db.allocation.count({ where: { projectId: gone.id } });
    const p = await preview();
    expect(p.body.decisions.closeMissingProjects).toBe(false);
    const listed = p.body.closedProjects.find((x: { id: string }) => x.id === gone.id);
    expect(listed).toMatchObject({ kept: true, status: expect.any(String) });
    expect(listed).toHaveProperty('producer');
    expect(listed).toHaveProperty('bookings');
    expect(listed).toHaveProperty('currentOrFutureBookings');
    expect(p.body.missingResources.find((x: { id: string }) => x.id === extra.id).deactivate).toBe(false);

    // Choosing to close without the explicit confirmation is refused and saves nothing.
    const choose = { ...p.body.decisions, closeMissingProjects: true };
    const rp = await api('mis', 'post', `/api/mis/imports/${p.body.id}/preview`, { decisions: choose });
    expect(rp.body.closedProjects.find((x: { id: string }) => x.id === gone.id).kept).toBe(false);
    const refused = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: choose,
      replaceSnapshot: true,
    });
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe('CONFIRM_REQUIRED');
    expect((await db.project.findUniqueOrThrow({ where: { id: gone.id } })).status).not.toBe('Closed');

    // Confirmed: the project closes, its bookings stay, and the missing person stays active.
    const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: { ...choose, confirmCloseProjects: true },
      replaceSnapshot: true,
    });
    expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
    expect((await db.project.findUniqueOrThrow({ where: { id: gone.id } })).status).toBe('Closed');
    expect(await db.allocation.count({ where: { projectId: gone.id } })).toBe(bookingsOnGone);
    expect((await db.resource.findUniqueOrThrow({ where: { id: extra.id } })).status).not.toBe('Inactive');
  });

  it('a project left unticked stays open even when others are closed (keepOpen)', async () => {
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    const [g1, g2] = await db.project.findMany({ orderBy: { id: 'asc' }, take: 2 });
    await db.project.update({ where: { id: g1!.id }, data: { matchKey: 'gone1|t5' } });
    await db.project.update({ where: { id: g2!.id }, data: { matchKey: 'gone2|t5' } });
    const p = await preview();
    const decisions = {
      ...p.body.decisions,
      closeMissingProjects: true,
      confirmCloseProjects: true,
      keepOpen: [g1!.id],
    };
    const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions,
      replaceSnapshot: true,
    });
    expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
    expect((await db.project.findUniqueOrThrow({ where: { id: g1!.id } })).status).not.toBe('Closed');
    expect((await db.project.findUniqueOrThrow({ where: { id: g2!.id } })).status).toBe('Closed');
  });

  it('exports the MIS planner and running list as safe workbooks', async () => {
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    // A malicious-looking note must not become a formula in the export.
    await db.resource.updateMany({
      where: { id: (await db.resource.findFirstOrThrow()).id },
      data: { name: '=HYPERLINK("x")' },
    });
    const bad = await api('mis', 'get', '/api/mis/export?which=planner&start=2027-03-02&weeks=4');
    expect(bad.status).toBe(422);
    for (const which of ['planner', 'running']) {
      const r = await request(app)
        .get(`/api/mis/export?which=${which}&start=2027-03-01&weeks=4`)
        .set('Cookie', `pulse_sid=${S.mis}`)
        .buffer(true)
        .parse(binary);
      expect(r.status).toBe(200);
      expect(String(r.headers['content-type'])).toContain('spreadsheetml');
      expect(String(r.headers['content-disposition'])).toMatch(/^attachment; filename/);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body as Buffer);
      expect(wb.worksheets.length).toBeGreaterThan(0);
      wb.eachSheet((s) =>
        s.eachRow((row) =>
          row.eachCell((c) => {
            if (typeof c.value === 'object' && c.value && 'formula' in c.value)
              expect(String(c.value.formula)).not.toContain('HYPERLINK');
          }),
        ),
      );
    }
    expect(await audits('mis.export')).toEqual(['success', 'success']);
  });

  it('round-trips: import → MariaDB → MIS export → re-import gives no changes', async () => {
    const g = await api('mis', 'get', '/api/mis/format');
    await api('mis', 'post', '/api/mis/format', {
      file: { name: 'p.xlsx', data: b64(syn.planner) },
      version: g.body.version,
    });
    const p0 = await preview();
    const a0 = await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, {
      decisions: p0.body.decisions,
    });
    expect(a0.status).toBe(200);
    const before = await db.allocation.findMany({
      select: {
        resourceId: true,
        s: true,
        e: true,
        t: true,
        clientId: true,
        projectId: true,
        label: true,
        leaveType: true,
      },
      orderBy: [{ resourceId: 'asc' }, { seq: 'asc' }],
    });
    const out: Record<string, Buffer> = {};
    for (const which of ['planner', 'running']) {
      const r = await request(app)
        .get(`/api/mis/export?which=${which}&start=2027-03-01&weeks=6`)
        .set('Cookie', `pulse_sid=${S.mis}`)
        .buffer(true)
        .parse(binary);
      expect(r.status).toBe(200);
      out[which] = r.body as Buffer;
    }
    const p1 = await api('mis', 'post', '/api/mis/imports/preview', {
      files: [
        { name: 'Studio Planner 03_01 export.xlsx', data: b64(out.planner!) },
        { name: 'Running Project List export.xlsx', data: b64(out.running!) },
      ],
    });
    expect(p1.status, JSON.stringify(p1.body).slice(0, 300)).toBe(200);
    expect(p1.body.counts).toMatchObject({
      people: 24,
      newResources: 0,
      missingResources: 0,
      newClients: 0,
      newProjects: 0,
      updatedResources: 0,
      closedProjects: 0,
      ownerChanges: 0,
      conflicts: 0,
    });
    const a1 = await api('mis', 'post', `/api/mis/imports/${p1.body.id}/apply`, {
      decisions: p1.body.decisions,
      replaceSnapshot: true,
    });
    expect(a1.status).toBe(200);
    const after = await db.allocation.findMany({
      select: {
        resourceId: true,
        s: true,
        e: true,
        t: true,
        clientId: true,
        projectId: true,
        label: true,
        leaveType: true,
      },
      orderBy: [{ resourceId: 'asc' }, { seq: 'asc' }],
    });
    // Doc 06: "Idle or Not booked" is written as Idle, so unplanned working days come back as idle. That is the one
    // documented semantic difference; every other range must be identical.
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    const sig = (a: (typeof before)[number]) =>
      [a.resourceId, iso(a.s), iso(a.e), a.t, a.clientId, a.projectId, a.label, a.leaveType].join('|');
    // Compared per day: two spellings of one client on neighbouring days (synthetic variant) come back as one range.
    const days = (list: typeof before) =>
      list
        .filter((a) => a.t !== 'idle')
        .flatMap((a) => {
          const out: string[] = [];
          for (let t = a.s.getTime(); t <= a.e.getTime(); t += 86_400_000)
            out.push(sig({ ...a, s: new Date(t), e: new Date(t) }));
          return out;
        })
        .sort();
    expect(days(after)).toEqual(days(before));
    // Every day that is idle now but was not idle before had no range at all before (it was "Not booked").
    const perDay = (list: typeof before, pick: (t: string) => boolean) => {
      const m = new Set<string>();
      for (const a of list)
        if (pick(a.t))
          for (let t = a.s.getTime(); t <= a.e.getTime(); t += 86_400_000) m.add(`${a.resourceId}|${t}`);
      return m;
    };
    const idleBefore = perDay(before, (t) => t === 'idle');
    const anyBefore = perDay(before, () => true);
    const newIdle = [...perDay(after, (t) => t === 'idle')].filter((k) => !idleBefore.has(k));
    for (const k of newIdle) expect(anyBefore.has(k), k).toBe(false);
    // The preview lists those people (plus any whose ranges were only re-joined, with identical days).
    const listed = new Set(p1.body.changedAlloc.map((x: { id: string }) => x.id));
    for (const rid of new Set(newIdle.map((k) => k.split('|')[0]))) expect(listed.has(rid), rid).toBe(true);
  });

  it('learns the MIS format from a planner, and resets it', async () => {
    const g = await api('mis', 'get', '/api/mis/format');
    expect(g.status).toBe(200);
    const learned = await api('mis', 'post', '/api/mis/format', {
      file: { name: 'planner.xlsx', data: b64(syn.planner) },
      version: g.body.version,
    });
    expect(learned.status).toBe(200);
    const stale = await api('mis', 'post', '/api/mis/format', {
      file: { name: 'planner.xlsx', data: b64(syn.planner) },
      version: g.body.version,
    });
    expect(stale.status).toBe(409);
    const g2 = await api('mis', 'get', '/api/mis/format');
    const reset = await api('mis', 'post', '/api/mis/format/reset', { version: g2.body.version });
    expect(reset.status).toBe(200);
    expect(await audits('mis.format.learn')).toContain('success');
  });

  it('compares the last two snapshots (What changed)', async () => {
    const none = await api('manager', 'get', '/api/mis/changes');
    expect(none.status).toBe(404);
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    // Second import a week later from a different synthetic pair.
    const syn2 = await generateSyntheticMis({ seed: 777, people: 26, start: '2027-03-08' });
    const p1 = await api('mis', 'post', '/api/mis/imports/preview', {
      files: [
        { name: 'Studio Planner 03_08.xlsx', data: b64(syn2.planner) },
        { name: 'Running Project List.xlsx', data: b64(syn2.running) },
      ],
    });
    expect(p1.status).toBe(200);
    expect(p1.body.asOf).toBe('2027-03-08');
    const a1 = await api('mis', 'post', `/api/mis/imports/${p1.body.id}/apply`, {
      decisions: p1.body.decisions,
    });
    expect(a1.status).toBe(200);
    const ch = await api('manager', 'get', '/api/mis/changes');
    expect(ch.status).toBe(200);
    expect(JSON.stringify(ch.body)).not.toContain('example.invalid');
    const snaps = await api('viewer', 'get', '/api/mis/snapshots');
    expect(snaps.status).toBe(403);
    const hist = await api('mis', 'get', '/api/mis/imports');
    expect(hist.body.imports.filter((i: { status: string }) => i.status === 'applied').length).toBe(2);
  });

  it('imports the leave tracker on top of bookings without removing them', async () => {
    const p0 = await preview();
    await api('mis', 'post', `/api/mis/imports/${p0.body.id}/apply`, { decisions: p0.body.decisions });
    const people = await db.resource.findMany({ orderBy: { id: 'asc' }, take: 2 });
    const r = people[0]!;
    const beforeClient = await db.allocation.count({ where: { resourceId: r.id, t: 'client' } });
    const file = await leaveTracker([
      [r.name, '2027-03-24', '2027-03-25', 'Planned Leave'],
      [r.name, '2027-03-24', '2027-03-25', 'Planned Leave'], // duplicate row
      ['Nobody Of That Name', '2027-03-24'],
      [people[1]!.name, '2027-03-26', undefined, 'Mystery Type'],
    ]);
    const p = await api('mis', 'post', '/api/mis/leave/preview', {
      file: { name: 'leave.xlsx', data: b64(file) },
    });
    expect(p.status).toBe(200);
    expect(p.body.unmatched).toEqual(['Nobody Of That Name']);
    expect(p.body.unknownTypes.length).toBe(1);
    const a = await api('mis', 'post', `/api/mis/leave/${p.body.id}/apply`, {});
    expect(a.status).toBe(200);
    const leaves = await db.allocation.findMany({ where: { resourceId: r.id, t: 'leave', src: 'manual' } });
    expect(leaves.length).toBe(1);
    expect(await db.allocation.count({ where: { resourceId: r.id, t: 'client' } })).toBe(beforeClient);
    const again = await api('mis', 'post', `/api/mis/leave/${p.body.id}/apply`, {});
    expect(again.status).toBe(409);
    const v = await api('viewer', 'post', '/api/mis/leave/preview', {
      file: { name: 'leave.xlsx', data: b64(file) },
    });
    expect(v.status).toBe(403);
  });
});

function binary(
  res: NodeJS.ReadableStream & { setEncoding: (e: string) => void },
  cb: (e: Error | null, b: Buffer) => void,
) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

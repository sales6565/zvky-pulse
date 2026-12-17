/**
 * Phase 7 concurrency: simultaneous writes to the same record never both save, never leave a partial change and
 * never surface as a 500. Complements the Phase 3–5 suites (simultaneous bookings, multi-person bookings in
 * opposite orders, concurrent leave, racing import applies, stale import previews, concurrent bootstrap and
 * last-administrator protection).
 * Real MariaDB (TEST_DATABASE_URL); synthetic fixtures with ids "…-t7-…"; planning tables are backed up and
 * restored around the MIS case so the seed the browser tests use is unchanged.
 */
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
const d = (s: string) => new Date(s + 'T00:00:00Z');
const RA = 'r-t7-a';
const RB = 'r-t7-b';
const RC = 'r-t7-c';
const PJ = 'p-t7-one';
const SETTING_KEYS = ['stateHistoryDays', 'misPreviewHours', 'departments'];

describe.skipIf(!TEST_DB)('Phase 7: concurrent writes (MariaDB)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  const S: Record<string, string> = {};
  const U: Record<string, number> = {};
  let savedSettings: { key: string; value: unknown; version: number }[] = [];

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
    await backupPlanning(db);
    savedSettings = (await db.setting.findMany({ where: { key: { in: SETTING_KEYS } } })).map((s) => ({
      key: s.key,
      value: s.value,
      version: s.version,
    }));
  });
  afterAll(async () => {
    if (db) {
      await restorePlanning(db);
      await db.setting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
      for (const s of savedSettings)
        await db.setting.create({ data: { key: s.key, value: s.value as object, version: s.version } });
    }
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    await wipePlanning(db);
    await db.setting.upsert({
      where: { key: 'bookingHistoryPolicy' },
      update: { value: { lockPast: true } },
      create: { key: 'bookingHistoryPolicy', value: { lockPast: true } },
    });
    await db.client.create({ data: { id: 'c-t7', name: 'T7 Client A', color: '#3E5BD8' } });
    await db.project.create({
      data: { id: PJ, matchKey: 't7clienta|one', name: 'One', clientId: 'c-t7', edited: {} },
    });
    const base = { aliases: [], secondary: [], software: [], proficiency: {}, edited: {} };
    await db.resource.createMany({
      data: [RA, RB, RC].map((id, i) => ({
        id,
        name: `T7 Person ${i}`,
        dept: 'T7-Anim',
        joining: d('2026-01-05'),
        ...base,
      })),
    });
    S.admin = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
    S.admin2 = '';
    for (const [k, role] of [
      ['mis', 'mis'],
      ['mis2', 'mis'],
      ['admin2', 'admin'],
      ['viewer', 'viewer'],
    ] as const) {
      const email = `${k}@example.test`;
      const c = await call(app, S.admin, 'post', '/api/admin/users', { email, name: `T7 ${k}`, role });
      expect(c.status).toBe(201);
      U[k] = c.body.user.id;
      S[k] = (await login(app, { email, name: `T7 ${k}` })).sid!;
    }
  });

  const api = (who: string, m: 'get' | 'post' | 'put' | 'patch', path: string, body?: unknown) =>
    call(app, S[who]!, m, path, body);
  const av = async (id: string) => (await db.resource.findUniqueOrThrow({ where: { id } })).allocVersion;
  const statuses = (...r: { status: number }[]) => r.map((x) => x.status).sort();

  async function bookA() {
    const r = await api('mis', 'post', '/api/bookings', {
      kind: 'project',
      projectId: PJ,
      s: '2027-03-08',
      e: '2027-03-19',
      resources: [{ id: RA, allocVersion: await av(RA) }],
    });
    expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(201);
    return (await db.allocation.findFirstOrThrow({ where: { resourceId: RA, projectId: PJ } })).id;
  }

  it('two simultaneous reassignments of one booking: one moves it, the other is told to reload', async () => {
    const id = await bookA();
    const [va, vb, vc] = [await av(RA), await av(RB), await av(RC)];
    const [x, y] = await Promise.all([
      api('mis', 'post', `/api/bookings/${id}/reassign`, {
        resourceId: RA,
        allocVersion: va,
        toResourceId: RB,
        toAllocVersion: vb,
        confirm: true,
      }),
      api('mis2', 'post', `/api/bookings/${id}/reassign`, {
        resourceId: RA,
        allocVersion: va,
        toResourceId: RC,
        toAllocVersion: vc,
        confirm: true,
      }),
    ]);
    expect(statuses(x, y), JSON.stringify([x.body, y.body]).slice(0, 500)).toEqual([200, 409]);
    const loser = x.status === 409 ? x : y;
    expect(['STALE', 'CONFLICT']).toContain(loser.body.error.code);
    // Exactly one person now holds the work; nothing was duplicated or lost.
    const held = await db.allocation.findMany({ where: { projectId: PJ } });
    expect(held.map((a) => a.resourceId).filter((r) => r !== RA)).toHaveLength(1);
    expect(held.filter((a) => a.resourceId === RA)).toHaveLength(0);
  });

  it('two simultaneous replacements over the same booking: exactly one applies', async () => {
    await bookA();
    const v = await av(RA);
    const body = (label: string) => ({
      kind: 'internal',
      label,
      s: '2027-03-10',
      e: '2027-03-12',
      resources: [{ id: RA, allocVersion: v }],
      mode: 'replace',
      confirm: true,
    });
    const [x, y] = await Promise.all([
      api('mis', 'post', '/api/bookings', body('T7 internal one')),
      api('mis2', 'post', '/api/bookings', body('T7 internal two')),
    ]);
    expect(statuses(x, y)).toEqual([201, 409]);
    expect(await db.allocation.count({ where: { resourceId: RA, t: 'internal' } })).toBe(1);
  });

  it('concurrent edits to one project, one person and one holiday: one saves, the other gets 409', async () => {
    const p = await db.project.findUniqueOrThrow({ where: { id: PJ } });
    const pbody = (name: string) => ({ version: p.version, name, clientId: 'c-t7' });
    const [p1, p2] = await Promise.all([
      api('admin', 'patch', `/api/projects/${PJ}`, pbody('One renamed A')),
      api('admin2', 'patch', `/api/projects/${PJ}`, pbody('One renamed B')),
    ]);
    expect(statuses(p1, p2)).toEqual([200, 409]);

    const r = await db.resource.findUniqueOrThrow({ where: { id: RA } });
    const rbody = (name: string) => ({ version: r.version, name, dept: 'T7-Anim' });
    const [r1, r2] = await Promise.all([
      api('mis', 'patch', `/api/resources/${RA}`, rbody('T7 Person renamed A')),
      api('mis2', 'patch', `/api/resources/${RA}`, rbody('T7 Person renamed B')),
    ]);
    expect(statuses(r1, r2), JSON.stringify([r1.body, r2.body]).slice(0, 400)).toEqual([200, 409]);

    const hol = { d: '2027-05-03', label: 'T7 holiday' };
    const [h1, h2] = await Promise.all([
      api('admin', 'post', '/api/holidays', hol),
      api('admin2', 'post', '/api/holidays', hol),
    ]);
    expect(statuses(h1, h2)).toEqual([201, 409]);
    expect((await db.holiday.findMany({ where: { d: d('2027-05-03') } })).length).toBe(1);
  });

  it('first-ever change of a setting: two simultaneous saves never both succeed (no row to lock yet)', async () => {
    // Found in Phase 7: with no settings row, SELECT … FOR UPDATE locked nothing and both saves could win.
    for (let i = 0; i < 8; i++) {
      await db.setting.deleteMany({ where: { key: 'misPreviewHours' } });
      const before = await db.activityLog.count({ where: { action: 'setting.update', outcome: 'success' } });
      const [a, b] = await Promise.all([
        api('admin', 'put', '/api/admin/settings/misPreviewHours', { version: 0, value: 12 }),
        api('admin2', 'put', '/api/admin/settings/misPreviewHours', { version: 0, value: 48 }),
      ]);
      expect(statuses(a, b)).toEqual([200, 409]);
      expect((await db.setting.findUnique({ where: { key: 'misPreviewHours' } }))?.version).toBe(1);
      expect(await db.activityLog.count({ where: { action: 'setting.update', outcome: 'success' } })).toBe(
        before + 1,
      );
    }
  });

  it('first change of a master-data list keeps the engine defaults and cannot be saved twice', async () => {
    for (let i = 0; i < 5; i++) {
      await db.setting.deleteMany({ where: { key: 'departments' } });
      const [a, b] = await Promise.all([
        api('admin', 'put', '/api/lists/departments', { op: 'add', version: 0, value: 'Comp' }),
        api('admin2', 'put', '/api/lists/departments', { op: 'add', version: 0, value: 'FX' }),
      ]);
      expect(statuses(a, b)).toEqual([200, 409]);
      const row = await db.setting.findUnique({ where: { key: 'departments' } });
      expect(row?.version).toBe(1);
      const list = row?.value as string[];
      // The defaults shown while no row existed are kept (before Phase 7 the first change started from []).
      expect(list.slice(0, 2)).toEqual(['2D', '3D']);
      expect(list).toHaveLength(3);
    }
  });

  it('concurrent organisation-setting changes and executive-access changes: no last-save-wins', async () => {
    const cur = (await api('admin', 'get', '/api/admin/settings')).body.editable.find(
      (s: { key: string }) => s.key === 'stateHistoryDays',
    );
    const [s1, s2] = await Promise.all([
      api('admin', 'put', '/api/admin/settings/stateHistoryDays', { version: cur.version, value: 400 }),
      api('admin2', 'put', '/api/admin/settings/stateHistoryDays', { version: cur.version, value: 500 }),
    ]);
    expect(statuses(s1, s2)).toEqual([200, 409]);
    expect(await db.activityLog.count({ where: { action: 'setting.update', outcome: 'success' } })).toBe(1);

    const v = (await api('admin', 'get', `/api/admin/users/${U.viewer}`)).body.user.version;
    const [e1, e2] = await Promise.all([
      api('admin', 'put', `/api/admin/users/${U.viewer}/executive-access`, { version: v, access: true }),
      api('admin2', 'put', `/api/admin/users/${U.viewer}/executive-access`, { version: v, access: false }),
    ]);
    // Either the second request is refused as stale (409), or it found the state it asked for already in
    // place and changed nothing (200, no version bump). Never two changes from one version.
    expect([
      [200, 409],
      [200, 200],
    ]).toContainEqual(statuses(e1, e2));
    const after = (await api('admin', 'get', `/api/admin/users/${U.viewer}`)).body.user.version;
    expect(after).toBe(v + 1);
    expect(
      await db.activityLog.count({
        where: {
          action: { startsWith: 'executive_access.' },
          entityId: String(U.viewer),
          outcome: 'success',
        },
      }),
    ).toBe(1);
  });

  it('an MIS import never overwrites a person-record edit made after its preview', async () => {
    const syn = await generateSyntheticMis({ seed: 77, people: 12 });
    const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
    const files = [
      { name: 'Studio Planner 03_01.xlsx', data: b64(syn.planner) },
      { name: 'Running Project List.xlsx', data: b64(syn.running) },
    ];
    await wipePlanning(db);
    const first = await api('mis', 'post', '/api/mis/imports/preview', { files });
    expect(first.status).toBe(200);
    expect(
      (
        await api('mis', 'post', `/api/mis/imports/${first.body.id}/apply`, {
          decisions: first.body.decisions,
        })
      ).status,
    ).toBe(200);
    const p = await api('mis', 'post', '/api/mis/imports/preview', { files });
    const person = await db.resource.findFirstOrThrow({ orderBy: { id: 'asc' } });
    const edit = await api('mis', 'patch', `/api/resources/${person.id}`, {
      version: person.version,
      name: person.name,
      dept: person.dept,
      designation: 'T7 edited designation',
    });
    expect(edit.status, JSON.stringify(edit.body).slice(0, 300)).toBe(200);
    const a = await api('mis', 'post', `/api/mis/imports/${p.body.id}/apply`, {
      decisions: p.body.decisions,
      replaceSnapshot: true,
    });
    // Either the preview is refused as out of date, or the import keeps the edited field (edited map) —
    // in no case does the MIS value silently replace the person's edit.
    expect([200, 409]).toContain(a.status);
    if (a.status === 409) expect(a.body.error.code).toBe('PREVIEW_STALE');
    const after = await db.resource.findUniqueOrThrow({ where: { id: person.id } });
    expect(after.designation).toBe('T7 edited designation');
  }, 60_000);

  it('a refused or failed write leaves no partial change and never answers 500', async () => {
    const id = await bookA();
    const before = await db.allocation.findMany({ where: { resourceId: { in: [RA, RB] } } });
    // Reassign to someone with a stale version: refused, nothing moved.
    const r = await api('mis', 'post', `/api/bookings/${id}/reassign`, {
      resourceId: RA,
      allocVersion: await av(RA),
      toResourceId: RB,
      toAllocVersion: (await av(RB)) + 5,
      confirm: true,
    });
    expect(r.status).toBe(409);
    const after = await db.allocation.findMany({ where: { resourceId: { in: [RA, RB] } } });
    expect(after.map((a) => [a.id, a.resourceId, a.s.toISOString()])).toEqual(
      before.map((a) => [a.id, a.resourceId, a.s.toISOString()]),
    );
  });

  it('the cached studio data is never stale: any change to a table it reads gives fresh data', async () => {
    const names = async () =>
      ((await api('viewer', 'get', '/api/state')).body.resources as { id: string; name: string }[])
        .filter((r) => r.id.startsWith('r-t7-'))
        .map((r) => r.name)
        .sort();
    expect(await names()).toEqual(['T7 Person 0', 'T7 Person 1', 'T7 Person 2']);
    expect(await names()).toEqual(['T7 Person 0', 'T7 Person 1', 'T7 Person 2']); // served from cache
    // A write that does not go through a service (no data-version bump) is still picked up.
    await db.resource.update({ where: { id: RA }, data: { name: 'T7 Person renamed' } });
    expect(await names()).toEqual(['T7 Person 1', 'T7 Person 2', 'T7 Person renamed']);
    // Bookings, holidays and settings changes too.
    await bookA();
    const st = (await api('viewer', 'get', '/api/state')).body;
    expect(st.alloc[RA].some((r: { p?: string }) => r.p === PJ)).toBe(true);
    await db.holiday.create({ data: { d: d('2027-08-15'), label: 'T7 cache holiday' } });
    const hol = (await api('viewer', 'get', '/api/state')).body.settings.holidays as { d: string }[];
    expect(hol.some((h) => h.d === '2027-08-15')).toBe(true);
    await db.setting.upsert({
      where: { key: 'leaveTypes' },
      update: { value: ['T7 Leave'] },
      create: { key: 'leaveTypes', value: ['T7 Leave'] },
    });
    expect((await api('viewer', 'get', '/api/state')).body.settings.leaveTypes).toEqual(['T7 Leave']);
    // Users who may link people see the user list; others do not (two cache variants).
    expect((await api('viewer', 'get', '/api/state')).body.users).toEqual([]);
    expect(((await api('admin', 'get', '/api/state')).body.users as unknown[]).length).toBeGreaterThan(0);
  });
});

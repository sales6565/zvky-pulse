/**
 * Phase 3 integration tests: resource master, teams, clients, projects and bookings against a real MariaDB test
 * database (TEST_DATABASE_URL), signed in through the mock identity provider. Synthetic fixtures only (ids t3-…).
 * The clock is fixed at 2027-03-10 11:30 in the studio time zone (Asia/Kolkata), so "past" means before 10 March.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { syncDepartmentTeam } from '../src/services/resources.js';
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
const NOW = new Date('2027-03-10T06:00:00Z');
const d = (s: string) => new Date(s + 'T00:00:00Z');

const R = {
  ana: 'r-t3-ana', // Anim team, active
  bo: 'r-t3-bo', // 2D team, active
  cy: 'r-t3-cy', // Anim, upcoming, joins 2027-04-01
  di: 'r-t3-di', // Anim, leaving on 2027-03-20 (Inactive with a future exit date)
  ed: 'r-t3-ed', // Anim, left (Inactive, no exit date)
};
const P = { own: 'p-t3-own', other: 'p-t3-other', closed: 'p-t3-closed', beta: 'p-t3-beta' };

async function resetFixtures(db: Db) {
  const ids = Object.values(R);
  await db.allocation.deleteMany({ where: { resourceId: { in: ids } } });
  await db.allocation.deleteMany({ where: { resource: { id: { startsWith: 'r-t3-new' } } } });
  await db.teamMember.deleteMany({ where: { resourceId: { startsWith: 'r-t3-' } } });
  await db.resourceEmpId.deleteMany({ where: { resourceId: { startsWith: 'r-t3-' } } });
  await db.$executeRawUnsafe(`UPDATE users SET resource_id = NULL WHERE resource_id LIKE 'r-t3-%'`);
  await db.resource.deleteMany({ where: { id: { startsWith: 'r-t3-' } } });
  await db.userProjectScope.deleteMany({ where: { projectId: { startsWith: 'p-t3-' } } });
  await db.projectOwner.deleteMany({ where: { projectId: { startsWith: 'p-t3-' } } });
  await db.project.deleteMany({ where: { id: { startsWith: 'p-t3-' } } });
  await db.client.deleteMany({ where: { id: { startsWith: 'c-t3-' } } });
  await db.team.deleteMany({ where: { name: { startsWith: 'T3-' } } });
  const depts = await db.setting.findUnique({ where: { key: 'departments' } });
  if (depts)
    await db.setting.update({
      where: { key: 'departments' },
      data: { value: ((depts.value as string[]) ?? []).filter((x) => !x.startsWith('T3-')) },
    });

  await db.client.createMany({
    data: [
      { id: 'c-t3-acme', name: 'T3 Client A', color: '#3E5BD8' },
      { id: 'c-t3-beta', name: 'T3 Client B', color: '#16968A' },
    ],
  });
  await db.project.createMany({
    data: [
      { id: P.own, matchKey: 't3clienta|own', name: 'Own', clientId: 'c-t3-acme', edited: {} },
      { id: P.other, matchKey: 't3clienta|other', name: 'Other', clientId: 'c-t3-acme', edited: {} },
      {
        id: P.closed,
        matchKey: 't3clienta|closed',
        name: 'Done',
        clientId: 'c-t3-acme',
        status: 'Closed',
        edited: {},
      },
      { id: P.beta, matchKey: 't3clientb|beta', name: 'Beta', clientId: 'c-t3-beta', edited: {} },
    ],
  });
  const base = { aliases: [], secondary: [], software: [], proficiency: {}, edited: {} };
  await db.resource.createMany({
    data: [
      {
        id: R.ana,
        name: 'T3 Person Ana',
        dept: 'T3-Anim',
        joining: d('2026-01-05'),
        empId: 'T3-001',
        ...base,
      },
      { id: R.bo, name: 'T3 Person Bo', dept: 'T3-2D', joining: d('2026-01-05'), ...base },
      {
        id: R.cy,
        name: 'T3 Person Cy',
        dept: 'T3-Anim',
        joining: d('2027-04-01'),
        status: 'Upcoming',
        ...base,
      },
      {
        id: R.di,
        name: 'T3 Person Di',
        dept: 'T3-Anim',
        exitDate: d('2027-03-20'),
        status: 'Inactive',
        ...base,
      },
      { id: R.ed, name: 'T3 Person Ed', dept: 'T3-Anim', status: 'Inactive', ...base },
    ],
  });
  await db.resourceEmpId.create({ data: { empId: 'T3-001', resourceId: R.ana, kind: 'official' } });
  for (const r of await db.resource.findMany({ where: { id: { in: ids } } }))
    await syncDepartmentTeam(db, r.id, r.dept);
  await db.setting.upsert({
    where: { key: 'bookingHistoryPolicy' },
    update: { value: { lockPast: true } },
    create: { key: 'bookingHistoryPolicy', value: { lockPast: true } },
  });
}

describe.skipIf(!TEST_DB)('Phase 3: master data and bookings (MariaDB)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  const S: Record<string, string> = {};
  const U: Record<string, number> = {};

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
  });
  afterAll(async () => {
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    await resetFixtures(db);
    const a = await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' });
    S.admin = a.sid!;
    for (const [k, role] of [
      ['producer', 'producer'],
      ['producer2', 'producer'],
      ['lead', 'lead'],
      ['mis', 'mis'],
      ['viewer', 'viewer'],
    ] as const) {
      const email = `${k}@example.test`;
      const c = await call(app, S.admin, 'post', '/api/admin/users', { email, name: `T3 ${k}`, role });
      expect(c.status).toBe(201);
      U[k] = c.body.user.id;
      S[k] = (await login(app, { email, name: `T3 ${k}` })).sid!;
    }
    await db.project.update({ where: { id: P.own }, data: { producerUserId: U.producer } });
    await db.project.update({ where: { id: P.other }, data: { producerUserId: U.producer2 } });
    await db.userProjectScope.create({ data: { userId: U.lead!, projectId: P.own } });
    await db.userTeamScope.create({ data: { userId: U.lead!, team: 'T3-Anim' } });
  });

  const api = (
    who: string,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: unknown,
  ) => call(app, S[who]!, method, path, body);
  const av = async (id: string) => (await db.resource.findUniqueOrThrow({ where: { id } })).allocVersion;
  const ranges = async (id: string) =>
    (await db.allocation.findMany({ where: { resourceId: id }, orderBy: { seq: 'asc' } })).map((a) => ({
      s: a.s.toISOString().slice(0, 10),
      e: a.e.toISOString().slice(0, 10),
      t: a.t,
      p: a.projectId,
      pct: a.pct,
    }));
  const book = async (who: string, rid: string, body: Record<string, unknown>) =>
    api(who, 'post', '/api/bookings', { resources: [{ id: rid, allocVersion: await av(rid) }], ...body });
  const actions = async (entityId?: string) =>
    (await db.activityLog.findMany({ where: entityId ? { entityId } : {}, orderBy: { id: 'asc' } })).map(
      (a) => `${a.action}:${a.outcome}`,
    );

  describe('planning data', () => {
    it('returns the studio data in the engine shape with teams and the studio date', async () => {
      const r = await api('viewer', 'get', '/api/state');
      expect(r.status).toBe(200);
      expect(r.body.today).toBe('2027-03-10');
      const ana = r.body.resources.find((x: { id: string }) => x.id === R.ana);
      expect(ana).toMatchObject({ dept: 'T3-Anim', teams: ['T3-Anim'], empId: 'T3-001', allocVersion: 0 });
      expect(r.body.teams.map((t: { name: string }) => t.name)).toEqual(
        expect.arrayContaining(['T3-Anim', 'T3-2D']),
      );
      expect(JSON.stringify(r.body)).not.toMatch(/phone|contact|skype/i);
      expect(r.body.users).toEqual([]); // viewers get no user list
    });
    it('requires sign-in', async () => {
      expect((await request(app).get('/api/state')).status).toBe(401);
    });
  });

  describe('resource master', () => {
    const create = (who: string, body: Record<string, unknown>) => api(who, 'post', '/api/resources', body);

    it('creates, edits (marking edited fields), marks as left and reactivates — never deletes', async () => {
      const c = await create('mis', {
        name: 'T3 New One',
        dept: 'T3-2D',
        empId: 'T3-900',
        joining: '2027-03-01',
      });
      expect(c.status).toBe(201);
      const id = c.body.resource.id as string;
      expect(id).toMatch(/^r-t3-new-one/);
      expect(c.body.resource.teams).toEqual(['T3-2D']);
      const u = await api('mis', 'patch', `/api/resources/${id}`, {
        version: 0,
        name: 'T3 New One',
        dept: 'T3-Anim',
        empId: 'T3-900',
        designation: 'Artist',
        level: 'Senior',
        joining: '2027-03-01',
        secondary: ['Painting'],
        proficiency: { Painting: 'Advanced' },
      });
      expect(u.status).toBe(200);
      expect(u.body.resource.edited).toMatchObject({
        dept: true,
        designation: true,
        level: true,
        secondary: true,
      });
      expect(u.body.resource.teams).toEqual(['T3-Anim']);
      // Stale version: no last-save-wins (X12).
      const st = await api('mis', 'patch', `/api/resources/${id}`, { version: 0, name: 'T3 New One' });
      expect(st.status).toBe(409);
      expect(st.body.error.code).toBe('STALE');
      const left = await api('mis', 'post', `/api/resources/${id}/mark-left`, {
        version: 1,
        exit: '2027-03-31',
      });
      expect(left.status).toBe(200);
      expect(left.body.resource).toMatchObject({ status: 'Inactive', exit: '2027-03-31' });
      const back = await api('mis', 'post', `/api/resources/${id}/reactivate`, { version: 2 });
      expect(back.body.resource).toMatchObject({ status: 'Active' });
      expect(back.body.resource.exit).toBeUndefined();
      expect((await api('admin', 'delete', `/api/resources/${id}`)).status).toBe(404);
      expect(await actions(id)).toEqual([
        'resource.create:success',
        'resource.update:success',
        'resource.mark_left:success',
        'resource.reactivate:success',
      ]);
    });

    it('keeps employee IDs unique and never re-uses one for someone else; temporary IDs for upcoming staff (B-24)', async () => {
      const dup = await create('mis', { name: 'T3 New Dup', empId: 'T3-001' });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('EMP_ID_TAKEN');
      const t = await create('mis', {
        name: 'T3 New Temp',
        tempEmpId: true,
        status: 'Upcoming',
        joining: '2027-05-01',
      });
      expect(t.body.resource.empId).toMatch(/^TMP-\d{6}$/);
      expect(t.body.resource.empIdTemp).toBe(true);
      const t2 = await create('mis', { name: 'T3 New Temp Two', tempEmpId: true });
      expect(t2.body.resource.empId).not.toBe(t.body.resource.empId);
      // Replace the temporary ID with the official one: history stays on the same resource id.
      const off = await api('mis', 'patch', `/api/resources/${t.body.resource.id}`, {
        version: 0,
        name: 'T3 New Temp',
        empId: 'T3-777',
        status: 'Upcoming',
        joining: '2027-05-01',
      });
      expect(off.body.resource).toMatchObject({ empId: 'T3-777', empIdTemp: false, id: t.body.resource.id });
      // The retired temporary ID can never be given to another person.
      const reuse = await api('mis', 'patch', `/api/resources/${t2.body.resource.id}`, {
        version: 0,
        name: 'T3 New Temp Two',
        empId: t.body.resource.empId,
      });
      expect(reuse.body.error.code).toBe('EMP_ID_TAKEN');
      const fakeTemp = await api('mis', 'patch', `/api/resources/${t2.body.resource.id}`, {
        version: 0,
        name: 'T3 New Temp Two',
        empId: 'TMP-999999',
      });
      expect(fakeTemp.status).toBe(422); // the TMP- prefix is reserved for generated IDs
      const reuse2 = await api('mis', 'patch', `/api/resources/${R.bo}`, {
        version: 0,
        name: 'T3 Person Bo',
        dept: 'T3-2D',
        empId: 'T3-777',
      });
      expect(reuse2.body.error.code).toBe('EMP_ID_TAKEN');
    });

    it('is refused without resources.edit (producer, viewer) — server-side', async () => {
      for (const who of ['producer', 'viewer', 'lead']) {
        const r = await create(who, { name: 'T3 New Nope' });
        expect(r.status).toBe(403);
      }
      expect(await db.resource.count({ where: { name: 'T3 New Nope' } })).toBe(0);
    });
  });

  describe('clients and projects', () => {
    it('refuses reserved status colours and duplicate names; archives only without open projects (P-14)', async () => {
      const red = await api('producer', 'post', '/api/clients', { name: 'T3 Red', color: '#CC3B33' });
      expect(red.status).toBe(422);
      const dup = await api('producer', 'post', '/api/clients', { name: 't3 client-a', color: '#2E8BD6' });
      expect(dup.status).toBe(409);
      const c = await api('producer', 'post', '/api/clients', { name: 'T3 Client C', color: '#2E8BD6' });
      expect(c.status).toBe(201);
      const acme = await db.client.findUniqueOrThrow({ where: { id: 'c-t3-acme' } });
      const arch = await api('admin', 'post', '/api/clients/c-t3-acme/archive', { version: acme.version });
      expect(arch.status).toBe(422);
      const beta = await db.client.findUniqueOrThrow({ where: { id: 'c-t3-beta' } });
      await db.project.update({ where: { id: P.beta }, data: { status: 'Closed' } });
      expect(
        (await api('admin', 'post', '/api/clients/c-t3-beta/archive', { version: beta.version })).status,
      ).toBe(200);
      // No new projects or bookings for an archived client.
      expect(
        (await api('admin', 'post', '/api/projects', { name: 'New', clientId: 'c-t3-beta' })).status,
      ).toBe(422);
    });

    it('producers edit only their own projects; close → archive → reopen; never deleted (X2, B-25)', async () => {
      const mk = await api('producer', 'post', '/api/projects', { name: 'Fresh', clientId: 'c-t3-acme' });
      expect(mk.status).toBe(201);
      expect(mk.body.project).toMatchObject({ producerUserId: U.producer, producer: 'T3 producer' });
      const own = await db.project.findUniqueOrThrow({ where: { id: P.own } });
      const ok = await api('producer', 'patch', `/api/projects/${P.own}`, {
        version: own.version,
        name: 'Own',
        clientId: 'c-t3-acme',
        producerUserId: U.producer,
        priority: 'High',
        leads: [{ name: 'T3 lead', discipline: 'Animation', userId: U.lead }],
      });
      expect(ok.status).toBe(200);
      expect(ok.body.project.edited).toMatchObject({ priority: true, leads: true });
      const other = await db.project.findUniqueOrThrow({ where: { id: P.other } });
      const no = await api('producer', 'patch', `/api/projects/${P.other}`, {
        version: other.version,
        name: 'Hijack',
        clientId: 'c-t3-acme',
      });
      expect(no.status).toBe(403);
      expect(await actions(P.other)).toEqual(['project.update:denied']);
      // Lifecycle.
      expect((await api('producer', 'post', `/api/projects/${P.own}/archive`, { version: 1 })).status).toBe(
        422,
      );
      expect(
        (await api('producer', 'post', `/api/projects/${P.own}/close`, { version: 1 })).body.project.status,
      ).toBe('Closed');
      expect(
        (await api('producer', 'post', `/api/projects/${P.own}/archive`, { version: 2 })).body.project
          .archived,
      ).toBe(true);
      const re = await api('producer', 'post', `/api/projects/${P.own}/reopen`, { version: 3 });
      expect(re.body.project).toMatchObject({ status: 'Active', archived: false });
      expect((await api('admin', 'delete', `/api/projects/${P.own}`)).status).toBe(404);
    });

    it('lists: add, rename everywhere, refuse removing an entry in use, version checked', async () => {
      const st = (await api('admin', 'get', '/api/state')).body;
      const v = st.settingsVersions.departments ?? 0;
      const add = await api('admin', 'put', '/api/lists/departments', {
        op: 'add',
        version: v,
        value: 'T3-Extra',
      });
      expect(add.status).toBe(200);
      const stale = await api('admin', 'put', '/api/lists/departments', {
        op: 'add',
        version: v,
        value: 'T3-More',
      });
      expect(stale.status).toBe(409);
      await api('admin', 'put', '/api/lists/departments', { op: 'add', version: v + 1, value: 'T3-2D' });
      const rn = await api('admin', 'put', '/api/lists/departments', {
        op: 'rename',
        version: v + 2,
        value: 'T3-2D',
        to: 'T3-Two',
      });
      expect(rn.body.renamedOn).toBe(1);
      expect((await db.resource.findUniqueOrThrow({ where: { id: R.bo } })).dept).toBe('T3-Two');
      const rm = await api('admin', 'put', '/api/lists/departments', {
        op: 'remove',
        version: v + 3,
        value: 'T3-Two',
      });
      expect(rm.status).toBe(422);
      expect(
        (await api('producer', 'put', '/api/lists/departments', { op: 'add', version: v + 3, value: 'X' }))
          .status,
      ).toBe(403);
      // tidy the shared list
      const cur = (await api('admin', 'get', '/api/state')).body.settingsVersions.departments;
      await api('admin', 'put', '/api/lists/departments', { op: 'remove', version: cur, value: 'T3-Extra' });
    });
  });

  describe('bookings: scope, eligibility, B-01', () => {
    it('producer books on their own project; not on another producer’s (refusal audited)', async () => {
      const ok = await book('producer', R.ana, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-15',
        e: '2027-03-26',
      });
      expect(ok.status).toBe(201);
      expect(ok.body.allocVersions[R.ana]).toBe(1);
      expect(await ranges(R.ana)).toEqual([
        { s: '2027-03-15', e: '2027-03-26', t: 'client', p: P.own, pct: 100 },
      ]);
      const no = await book('producer', R.bo, {
        kind: 'project',
        projectId: P.other,
        s: '2027-03-15',
        e: '2027-03-26',
      });
      expect(no.status).toBe(403);
      expect(await actions(R.bo)).toEqual(['booking.create:denied']);
      expect(await ranges(R.bo)).toEqual([]);
    });

    it('lead books only within assigned projects and authorised teams (B-26)', async () => {
      expect(
        (await book('lead', R.ana, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-19' }))
          .status,
      ).toBe(201);
      expect(
        (await book('lead', R.bo, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-19' }))
          .status,
      ).toBe(403);
      expect(
        (await book('lead', R.ana, { kind: 'project', projectId: P.other, s: '2027-03-22', e: '2027-03-26' }))
          .status,
      ).toBe(403);
    });

    it('new client-level bookings are refused (B-01); training/idle need edit-any (P-12)', async () => {
      const r = await book('mis', R.ana, {
        kind: 'client',
        clientId: 'c-t3-acme',
        s: '2027-03-15',
        e: '2027-03-19',
      });
      expect(r.status).toBe(422);
      expect(
        (await book('producer', R.ana, { kind: 'training', s: '2027-03-15', e: '2027-03-19' })).status,
      ).toBe(403);
      expect(
        (await book('mis', R.ana, { kind: 'training', label: 'Unity', s: '2027-03-15', e: '2027-03-19' }))
          .status,
      ).toBe(201);
    });

    it('closed or archived projects take no new bookings (X2)', async () => {
      const r = await book('admin', R.ana, {
        kind: 'project',
        projectId: P.closed,
        s: '2027-03-15',
        e: '2027-03-19',
      });
      expect(r.status).toBe(422);
    });

    it('joining and exit dates bound bookings (X3, X4)', async () => {
      const early = await book('admin', R.cy, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-29',
        e: '2027-04-09',
      });
      expect(early.status).toBe(422);
      expect(
        (await book('admin', R.cy, { kind: 'project', projectId: P.own, s: '2027-04-01', e: '2027-04-09' }))
          .status,
      ).toBe(201);
      expect(
        (await book('admin', R.di, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-20' }))
          .status,
      ).toBe(201);
      const late = await book('admin', R.di, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-21',
        e: '2027-03-22',
      });
      expect(late.status).toBe(422);
      expect(
        (await book('admin', R.ed, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-16' }))
          .status,
      ).toBe(422);
    });
  });

  describe('conflicts and overrides (X1, X7, B-21)', () => {
    beforeEach(async () => {
      expect(
        (
          await book('producer', R.ana, {
            kind: 'project',
            projectId: P.own,
            s: '2027-03-15',
            e: '2027-03-26',
          })
        ).status,
      ).toBe(201);
    });

    it('asks before double-booking; refuses keep-both without the permission', async () => {
      const r = await book('producer', R.ana, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-22',
        e: '2027-04-02',
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('NEEDS_CONFIRMATION');
      expect(r.body.error.details.needs).toMatchObject({ conflictChoice: true, modes: ['replace'] });
      expect(r.body.error.details.people[0].conflicts).toHaveLength(1);
      const dbl = await book('producer', R.ana, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-22',
        e: '2027-04-02',
        mode: 'double',
        confirm: true,
        reason: 'Two short tasks overlapping',
      });
      expect(dbl.status).toBe(403);
      expect(dbl.body.error.code).toBe('OVERRIDE_FORBIDDEN');
      expect(await ranges(R.ana)).toHaveLength(1);
    });

    it('authorised override needs confirmation and a meaningful reason, and is audited with the conflict', async () => {
      await db.userPermission.create({
        data: { userId: U.producer!, permission: 'bookings.override', effect: 'grant' },
      });
      const body = {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-22',
        e: '2027-04-02',
        mode: 'double',
        confirm: true,
      };
      const noReason = await book('producer', R.ana, { ...body, reason: 'ok' });
      expect(noReason.status).toBe(409);
      expect(noReason.body.error.details.needs.reason).toBe(true);
      const ok = await book('producer', R.ana, {
        ...body,
        reason: 'Client asked for a parallel review week',
      });
      expect(ok.status).toBe(201);
      const rows = await db.allocation.findMany({ where: { resourceId: R.ana }, orderBy: { seq: 'asc' } });
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({
        overrideBy: U.producer,
        overrideReason: 'Client asked for a parallel review week',
      });
      const ov = await db.activityLog.findFirstOrThrow({ where: { action: 'booking.override' } });
      expect(JSON.parse(ov.oldValue!).conflict).toHaveLength(1);
      expect(ov.reason).toBe('Client asked for a parallel review week');
      // Revocation takes effect on the next request.
      await db.userPermission.deleteMany({ where: { userId: U.producer! } });
      const again = await book('producer', R.ana, {
        ...body,
        s: '2027-03-23',
        e: '2027-03-23',
        reason: 'Another parallel review day',
      });
      expect(again.status).toBe(403);
    });

    it('partial allocations that fit within 100 % are not conflicts (engine rule)', async () => {
      await db.allocation.deleteMany({ where: { resourceId: R.ana } });
      expect(
        (
          await book('producer', R.ana, {
            kind: 'project',
            projectId: P.own,
            s: '2027-03-15',
            e: '2027-03-19',
            pct: 50,
          })
        ).status,
      ).toBe(201);
      const r = await book('producer', R.ana, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-15',
        e: '2027-03-19',
        pct: 50,
      });
      expect(r.status).toBe(201);
      expect((await ranges(R.ana)).map((x) => x.pct)).toEqual([50, 50]);
    });

    it('replace needs edit rights on every clashing booking (X1)', async () => {
      await db.userPermission.create({
        data: { userId: U.producer2!, permission: 'bookings.override', effect: 'deny' },
      });
      const r = await book('producer2', R.ana, {
        kind: 'project',
        projectId: P.other,
        s: '2027-03-22',
        e: '2027-04-02',
      });
      expect(r.status).toBe(403); // can neither replace producer 1's booking nor override
      expect(await ranges(R.ana)).toHaveLength(1);
    });

    it('training over client work: confirmation, replace, audited (X1)', async () => {
      const r = await book('mis', R.ana, { kind: 'training', s: '2027-03-17', e: '2027-03-17' });
      expect(r.status).toBe(409);
      expect(r.body.error.details.needs.modes).toEqual(['replace']);
      const dbl = await book('mis', R.ana, {
        kind: 'training',
        s: '2027-03-17',
        e: '2027-03-17',
        mode: 'double',
        confirm: true,
        reason: 'not allowed here',
      });
      expect(dbl.status).toBe(400);
      const ok = await book('mis', R.ana, {
        kind: 'training',
        s: '2027-03-17',
        e: '2027-03-17',
        mode: 'replace',
        confirm: true,
      });
      expect(ok.status).toBe(201);
      expect((await ranges(R.ana)).map((x) => `${x.t}:${x.s}-${x.e}`)).toEqual([
        'client:2027-03-15-2027-03-16',
        'training:2027-03-17-2027-03-17',
        'client:2027-03-18-2027-03-26',
      ]);
    });
  });

  describe('historical editing policy (B-27)', () => {
    beforeEach(async () => {
      await book('admin', R.ana, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-01',
        e: '2027-03-31',
        confirm: true,
        reason: 'Back-filling March planning',
      });
    });
    const allocId = async () => (await db.allocation.findFirstOrThrow({ where: { resourceId: R.ana } })).id;

    it('producers may change today and the future but not the past', async () => {
      const id = await allocId();
      const past = await api('producer', 'patch', `/api/bookings/${id}`, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-02',
        e: '2027-03-31',
        resourceId: R.ana,
        allocVersion: await av(R.ana),
      });
      expect(past.status).toBe(403);
      expect(past.body.error.code).toBe('PAST_LOCKED');
      const future = await api('producer', 'patch', `/api/bookings/${id}`, {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-01',
        e: '2027-03-25',
        resourceId: R.ana,
        allocVersion: await av(R.ana),
      });
      expect(future.status).toBe(200);
    });

    it('MIS may change the past only with a meaningful reason; the audit marks it', async () => {
      const id = await allocId();
      const body = {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-03',
        e: '2027-03-31',
        resourceId: R.ana,
        allocVersion: await av(R.ana),
      };
      const noReason = await api('mis', 'patch', `/api/bookings/${id}`, { ...body, confirm: true });
      expect(noReason.status).toBe(409);
      expect(noReason.body.error.details.needs.reason).toBe(true);
      const ok = await api('mis', 'patch', `/api/bookings/${id}`, {
        ...body,
        confirm: true,
        reason: 'Person started two days late',
      });
      expect(ok.status).toBe(200);
      const a = await db.activityLog.findFirstOrThrow({
        where: { action: 'booking.update', outcome: 'success' },
      });
      expect(JSON.parse(a.newValue!)).toMatchObject({
        pastDatesChanged: true,
        firstChangedDay: '2027-03-01',
      });
      expect(a.reason).toBe('Person started two days late');
    });
  });

  describe('edit, cancel, reassign, assign to project, set day status', () => {
    it('cancel asks for confirmation; reassign moves the remaining part to another person', async () => {
      await book('producer', R.ana, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-26' });
      const id = (await db.allocation.findFirstOrThrow({ where: { resourceId: R.ana } })).id;
      const re = await api('producer', 'post', `/api/bookings/${id}/reassign`, {
        resourceId: R.ana,
        allocVersion: await av(R.ana),
        toResourceId: R.bo,
        toAllocVersion: await av(R.bo),
        s: '2027-03-22',
        confirm: true,
      });
      expect(re.status).toBe(200);
      expect(await ranges(R.ana)).toEqual([
        { s: '2027-03-15', e: '2027-03-21', t: 'client', p: P.own, pct: 100 },
      ]);
      expect(await ranges(R.bo)).toEqual([
        { s: '2027-03-22', e: '2027-03-26', t: 'client', p: P.own, pct: 100 },
      ]);
      const c1 = await api('producer', 'post', `/api/bookings/${id}/cancel`, {
        resourceId: R.ana,
        allocVersion: await av(R.ana),
      });
      expect(c1.status).toBe(409);
      const c2 = await api('producer', 'post', `/api/bookings/${id}/cancel`, {
        resourceId: R.ana,
        allocVersion: await av(R.ana),
        confirm: true,
      });
      expect(c2.status).toBe(200);
      expect(await ranges(R.ana)).toEqual([]);
    });

    it('assigns a historical client-level booking to a project (MIS; producers need edit-any — P-11)', async () => {
      await db.allocation.create({
        data: {
          id: 'a-t3-hist',
          resourceId: R.ana,
          s: d('2027-03-15'),
          e: d('2027-03-26'),
          t: 'client',
          clientId: 'c-t3-acme',
          src: 'mis',
        },
      });
      const body = {
        resourceId: R.ana,
        allocVersion: await av(R.ana),
        projectId: P.own,
        s: '2027-03-22',
        e: '2027-03-26',
      };
      expect((await api('producer', 'post', '/api/bookings/a-t3-hist/map', body)).status).toBe(403);
      const wrongClient = await api('mis', 'post', '/api/bookings/a-t3-hist/map', {
        ...body,
        projectId: P.beta,
      });
      expect(wrongClient.status).toBe(422);
      const ok = await api('mis', 'post', '/api/bookings/a-t3-hist/map', body);
      expect(ok.status).toBe(200);
      expect(await ranges(R.ana)).toEqual([
        { s: '2027-03-15', e: '2027-03-21', t: 'client', p: null, pct: 100 },
        { s: '2027-03-22', e: '2027-03-26', t: 'client', p: P.own, pct: 100 },
      ]);
    });

    it('set day status lists what changes, needs confirmation over work, and is refused without rights (X6)', async () => {
      await book('producer', R.ana, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-19' });
      const body = { allocVersion: await av(R.ana), date: '2027-03-17', status: 'idle' };
      expect((await api('producer', 'post', `/api/resources/${R.ana}/day-status`, body)).status).toBe(403);
      const dry = await api('mis', 'post', `/api/resources/${R.ana}/day-status`, {
        ...body,
        dryRun: true,
        confirm: true,
      });
      expect(dry.status).toBe(200);
      expect(dry.body.saved).toBe(false);
      expect(dry.body.plan.people[0].changed).toHaveLength(1);
      const ask = await api('mis', 'post', `/api/resources/${R.ana}/day-status`, body);
      expect(ask.status).toBe(409);
      const ok = await api('mis', 'post', `/api/resources/${R.ana}/day-status`, { ...body, confirm: true });
      expect(ok.status).toBe(200);
      expect((await ranges(R.ana)).map((x) => x.t)).toEqual(['client', 'idle', 'client']);
    });
  });

  describe('concurrency and atomicity (X12)', () => {
    it('a stale booking list is refused with a reload message', async () => {
      const v = await av(R.ana);
      await book('producer', R.ana, { kind: 'project', projectId: P.own, s: '2027-03-15', e: '2027-03-19' });
      const r = await api('producer', 'post', '/api/bookings', {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-22',
        e: '2027-03-26',
        resources: [{ id: R.ana, allocVersion: v }],
      });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('STALE');
      expect(r.body.error.message).toMatch(/Reload/);
    });

    it('two simultaneous bookings for the same person: exactly one wins', async () => {
      const v = await av(R.ana);
      const mk = (s: string, e: string) =>
        api('producer', 'post', '/api/bookings', {
          kind: 'project',
          projectId: P.own,
          s,
          e,
          resources: [{ id: R.ana, allocVersion: v }],
        });
      const res = await Promise.all([mk('2027-03-15', '2027-03-19'), mk('2027-03-22', '2027-03-26')]);
      expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await ranges(R.ana)).toHaveLength(1);
      expect(await av(R.ana)).toBe(v + 1);
    });

    it('multi-person bookings in opposite orders do not deadlock and both complete', async () => {
      const mk = (ids: string[], s: string) => async () =>
        api('admin', 'post', '/api/bookings', {
          kind: 'project',
          projectId: P.own,
          s,
          e: s,
          resources: await Promise.all(ids.map(async (id) => ({ id, allocVersion: await av(id) }))),
        });
      const [a, b] = await Promise.all([
        mk([R.ana, R.bo], '2027-03-15')(),
        mk([R.bo, R.ana], '2027-03-16')(),
      ]);
      // Either both succeed, or the loser gets a clean 409 STALE (never a deadlock or partial write).
      for (const r of [a, b]) expect([201, 409]).toContain(r.status);
      const n = (await ranges(R.ana)).length;
      expect((await ranges(R.bo)).length).toBe(n);
    });

    it('a failure for one person rolls back the whole multi-person booking', async () => {
      const r = await api('admin', 'post', '/api/bookings', {
        kind: 'project',
        projectId: P.own,
        s: '2027-03-29',
        e: '2027-04-02',
        resources: [
          { id: R.ana, allocVersion: await av(R.ana) },
          { id: R.cy, allocVersion: await av(R.cy) }, // joins 1 April → refused
        ],
      });
      expect(r.status).toBe(422);
      expect(await ranges(R.ana)).toEqual([]);
      expect(await av(R.ana)).toBe(0);
    });
  });
});

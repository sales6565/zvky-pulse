/**
 * Phase 4 integration tests: training/internal/idle within explicitly authorised teams (DECISIONS P-12), historical
 * client-only mapping (DECISIONS P-11), leave writes, national holidays, user preferences and the planning-data window.
 * Real MariaDB test database (TEST_DATABASE_URL), mock identity provider, synthetic fixtures only (ids t4-…).
 * Clock: 2027-03-10 11:30 in the studio time zone (Asia/Kolkata), so "past" means before 10 March.
 */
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

const R = { an: 'r-t4-an', bo: 'r-t4-bo' }; // an: T4-Anim team, bo: T4-2D team
const P = { own: 'p-t4-own', other: 'p-t4-other' };
const HOL = ['2027-05-03', '2027-05-04', '2027-05-05', '2027-03-01', '2027-03-02'];

async function resetFixtures(db: Db) {
  await db.allocation.deleteMany({ where: { resourceId: { startsWith: 'r-t4-' } } });
  await db.teamMember.deleteMany({ where: { resourceId: { startsWith: 'r-t4-' } } });
  await db.resource.deleteMany({ where: { id: { startsWith: 'r-t4-' } } });
  await db.userProjectScope.deleteMany({ where: { projectId: { startsWith: 'p-t4-' } } });
  await db.projectOwner.deleteMany({ where: { projectId: { startsWith: 'p-t4-' } } });
  await db.project.deleteMany({ where: { id: { startsWith: 'p-t4-' } } });
  await db.client.deleteMany({ where: { id: { startsWith: 'c-t4-' } } });
  await db.team.deleteMany({ where: { name: { startsWith: 'T4-' } } });
  await db.holiday.deleteMany({ where: { d: { in: HOL.map(d) } } });
  await db.client.create({ data: { id: 'c-t4-a', name: 'T4 Client A', color: '#3E5BD8' } });
  await db.project.createMany({
    data: [
      { id: P.own, matchKey: 't4clienta|own', name: 'Own', clientId: 'c-t4-a', edited: {} },
      { id: P.other, matchKey: 't4clienta|other', name: 'Other', clientId: 'c-t4-a', edited: {} },
    ],
  });
  const base = {
    aliases: [],
    secondary: [],
    software: [],
    proficiency: {},
    edited: {},
    joining: d('2026-01-05'),
  };
  await db.resource.createMany({
    data: [
      { id: R.an, name: 'T4 Person An', dept: 'T4-Anim', ...base },
      { id: R.bo, name: 'T4 Person Bo', dept: 'T4-2D', ...base },
    ],
  });
  for (const id of Object.values(R)) {
    const r = await db.resource.findUniqueOrThrow({ where: { id } });
    await syncDepartmentTeam(db, r.id, r.dept);
  }
  for (const [key, value] of [
    ['bookingHistoryPolicy', { lockPast: true }],
    ['studioTimeZone', 'Asia/Kolkata'],
    ['leaveTypes', ['Planned Leave', 'Sick / Casual Leave', 'Half Day', 'Unpaid', 'Other']],
  ] as const)
    await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

describe.skipIf(!TEST_DB)('Phase 4: team rules, leave, holidays, preferences (MariaDB)', () => {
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
    S.admin = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
    for (const [k, role] of [
      ['producer', 'producer'],
      ['producer2', 'producer'],
      ['lead', 'lead'],
      ['mis', 'mis'],
      ['viewer', 'viewer'],
    ] as const) {
      const email = `${k}@example.test`;
      const c = await call(app, S.admin, 'post', '/api/admin/users', { email, name: `T4 ${k}`, role });
      expect(c.status).toBe(201);
      U[k] = c.body.user.id;
      S[k] = (await login(app, { email, name: `T4 ${k}` })).sid!;
    }
    await db.project.update({ where: { id: P.own }, data: { producerUserId: U.producer } });
    await db.project.update({ where: { id: P.other }, data: { producerUserId: U.producer2 } });
    await db.userProjectScope.create({ data: { userId: U.lead!, projectId: P.own } });
    await db.userTeamScope.create({ data: { userId: U.lead!, team: 'T4-Anim' } });
  });

  const api = (
    who: string,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: unknown,
  ) => call(app, S[who]!, method, path, body);
  const av = async (id: string) => (await db.resource.findUniqueOrThrow({ where: { id } })).allocVersion;
  const kinds = async (id: string) =>
    (await db.allocation.findMany({ where: { resourceId: id }, orderBy: { seq: 'asc' } })).map((a) => a.t);
  const actions = async (entityId: string) =>
    (await db.activityLog.findMany({ where: { entityId }, orderBy: { id: 'asc' } })).map(
      (a) => `${a.action}:${a.outcome}`,
    );
  const book = async (who: string, rid: string, body: Record<string, unknown>) =>
    api(who, 'post', '/api/bookings', { resources: [{ id: rid, allocVersion: await av(rid) }], ...body });
  const leave = async (who: string, rid: string, body: Record<string, unknown>) =>
    api(who, 'post', '/api/leave', {
      resourceId: rid,
      allocVersion: await av(rid),
      type: 'Planned Leave',
      ...body,
    });

  describe('P-12: training, internal and idle within explicitly authorised teams', () => {
    it('lets a lead set training, internal work and idle for people in their team only', async () => {
      const t = await book('lead', R.an, { kind: 'training', s: '2027-03-15', e: '2027-03-16' });
      expect(t.status).toBe(201);
      const i = await book('lead', R.an, {
        kind: 'internal',
        label: 'Pitch',
        s: '2027-03-17',
        e: '2027-03-17',
      });
      expect(i.status).toBe(201);
      const day = await api('lead', 'post', `/api/resources/${R.an}/day-status`, {
        allocVersion: await av(R.an),
        date: '2027-03-18',
        status: 'idle',
      });
      expect(day.status).toBe(200);
      expect(await kinds(R.an)).toEqual(['training', 'internal', 'idle']);
      const out = await book('lead', R.bo, { kind: 'training', s: '2027-03-15', e: '2027-03-16' });
      expect(out.status).toBe(403);
      expect(out.body.error.message).toMatch(/authorised teams/);
      expect(await actions(R.bo)).toEqual(['booking.create:denied']);
    });

    it('needs an explicit team authorisation: a studio-wide producer scope is not enough', async () => {
      const no = await book('producer', R.an, { kind: 'training', s: '2027-03-15', e: '2027-03-15' });
      expect(no.status).toBe(403);
      await db.userTeamScope.create({ data: { userId: U.producer!, team: 'T4-Anim' } });
      const yes = await book('producer', R.an, { kind: 'training', s: '2027-03-15', e: '2027-03-15' });
      expect(yes.status).toBe(201);
    });

    it('never removes another producer’s client booking without permission on it', async () => {
      expect(
        (
          await book('producer2', R.an, {
            kind: 'project',
            projectId: P.other,
            s: '2027-03-15',
            e: '2027-03-19',
          })
        ).status,
      ).toBe(201);
      const t = await book('lead', R.an, {
        kind: 'training',
        s: '2027-03-16',
        e: '2027-03-16',
        mode: 'replace',
        confirm: true,
      });
      expect(t.status).toBe(403);
      const day = await api('lead', 'post', `/api/resources/${R.an}/day-status`, {
        allocVersion: await av(R.an),
        date: '2027-03-16',
        status: 'training',
        confirm: true,
      });
      expect(day.status).toBe(403);
      expect(await kinds(R.an)).toEqual(['client']);
    });

    it('can be withdrawn per user (deny) and still respects the historical policy', async () => {
      await db.userPermission.create({
        data: { userId: U.lead!, permission: 'bookings.edit_team', effect: 'deny' },
      });
      expect((await book('lead', R.an, { kind: 'training', s: '2027-03-15', e: '2027-03-15' })).status).toBe(
        403,
      );
      await db.userPermission.deleteMany({ where: { userId: U.lead! } });
      const past = await book('lead', R.an, { kind: 'training', s: '2027-03-08', e: '2027-03-08' });
      expect(past.status).toBe(403);
      expect(past.body.error.code).toBe('PAST_LOCKED');
    });

    it('P-11: only edit-any users map historical client-only bookings to a project', async () => {
      await db.allocation.create({
        data: {
          id: 'a-t4-hist',
          resourceId: R.an,
          seq: 0,
          s: d('2027-03-15'),
          e: d('2027-03-19'),
          t: 'client',
          clientId: 'c-t4-a',
          src: 'mis',
        },
      });
      const body = {
        resourceId: R.an,
        allocVersion: await av(R.an),
        projectId: P.own,
        s: '2027-03-15',
        e: '2027-03-19',
      };
      expect((await api('lead', 'post', '/api/bookings/a-t4-hist/map', body)).status).toBe(403);
      expect((await api('producer', 'post', '/api/bookings/a-t4-hist/map', body)).status).toBe(403);
      const ok = await api('mis', 'post', '/api/bookings/a-t4-hist/map', { ...body, confirm: true });
      expect(ok.status).toBe(200);
    });
  });

  describe('leave', () => {
    it('adds leave on top of a booking without removing it, after confirmation; edits and cancels it', async () => {
      expect(
        (
          await book('producer', R.an, {
            kind: 'project',
            projectId: P.own,
            s: '2027-03-15',
            e: '2027-03-26',
          })
        ).status,
      ).toBe(201);
      const ask = await leave('producer', R.an, { s: '2027-03-17', e: '2027-03-18', note: 'Family event' });
      expect(ask.status).toBe(409);
      expect(ask.body.error.code).toBe('NEEDS_CONFIRMATION');
      const plan = ask.body.error.details;
      expect(plan.people[0].kept).toHaveLength(1);
      expect(plan.people[0].changed).toEqual([]);
      const ok = await leave('producer', R.an, {
        s: '2027-03-17',
        e: '2027-03-18',
        note: 'Family event',
        confirm: true,
      });
      expect(ok.status).toBe(201);
      expect(await kinds(R.an)).toEqual(['client', 'leave']);
      const dup = await leave('producer', R.an, { s: '2027-03-17', e: '2027-03-18', confirm: true });
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('DUPLICATE');
      const id = (await db.allocation.findFirstOrThrow({ where: { resourceId: R.an, t: 'leave' } })).id;
      const up = await api('producer', 'patch', `/api/leave/${id}`, {
        resourceId: R.an,
        allocVersion: await av(R.an),
        s: '2027-03-17',
        e: '2027-03-19',
        type: 'Sick / Casual Leave',
        confirm: true,
      });
      expect(up.status).toBe(200);
      const row = await db.allocation.findUniqueOrThrow({ where: { id } });
      expect([row.e.toISOString().slice(0, 10), row.leaveType, row.note]).toEqual([
        '2027-03-19',
        'Sick / Casual Leave',
        null,
      ]);
      const c1 = await api('producer', 'post', `/api/leave/${id}/cancel`, {
        resourceId: R.an,
        allocVersion: await av(R.an),
      });
      expect(c1.status).toBe(409); // always confirmed
      const c2 = await api('producer', 'post', `/api/leave/${id}/cancel`, {
        resourceId: R.an,
        allocVersion: await av(R.an),
        confirm: true,
      });
      expect(c2.status).toBe(200);
      expect(await kinds(R.an)).toEqual(['client']);
      expect(await actions(R.an)).toEqual([
        'booking.create:success',
        'leave.create:success',
        'leave.update:success',
        'leave.cancel:success',
      ]);
    });

    it('enforces leave permission, team scope, leave types, employment dates and versions', async () => {
      expect((await leave('viewer', R.an, { s: '2027-03-15', e: '2027-03-15' })).status).toBe(403);
      const lead = await leave('lead', R.bo, { s: '2027-03-15', e: '2027-03-15' });
      expect(lead.status).toBe(403);
      expect(await actions(R.bo)).toEqual(['leave.create:denied']);
      expect((await leave('lead', R.an, { s: '2027-03-15', e: '2027-03-15' })).status).toBe(201);
      const bad = await leave('mis', R.an, { s: '2027-03-22', e: '2027-03-22', type: 'Holiday trip' });
      expect(bad.status).toBe(422);
      const early = await leave('mis', R.an, {
        s: '2025-12-01',
        e: '2025-12-02',
        reason: 'Correcting old records',
      });
      expect(early.status).toBe(422);
      expect(early.body.error.message).toMatch(/joins on/);
      const stale = await api('mis', 'post', '/api/leave', {
        resourceId: R.an,
        allocVersion: 0,
        s: '2027-03-23',
        e: '2027-03-23',
        type: 'Other',
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('STALE');
    });

    it('applies the historical policy to leave (B-27)', async () => {
      const p = await leave('producer', R.an, { s: '2027-03-08', e: '2027-03-09' });
      expect(p.status).toBe(403);
      expect(p.body.error.code).toBe('PAST_LOCKED');
      const ask = await leave('mis', R.an, { s: '2027-03-08', e: '2027-03-09' });
      expect(ask.status).toBe(409);
      expect(ask.body.error.details.needs.reason).toBe(true);
      const short = await leave('mis', R.an, {
        s: '2027-03-08',
        e: '2027-03-09',
        confirm: true,
        reason: 'late',
      });
      expect(short.status).toBe(409);
      const ok = await leave('mis', R.an, {
        s: '2027-03-08',
        e: '2027-03-09',
        confirm: true,
        reason: 'Sick leave reported late by the lead',
      });
      expect(ok.status).toBe(201);
      const log = await db.activityLog.findFirstOrThrow({
        where: { entityId: R.an, action: 'leave.create', outcome: 'success' },
      });
      expect(JSON.stringify(log.newValue)).toMatch(/pastDatesChanged/);
      expect(log.reason).toMatch(/reported late/);
    });

    it('treats today in the studio time zone as not past (date boundary)', async () => {
      const tzApp = makeApp(db, idp.issuer, {}, { now: () => new Date('2027-03-09T19:00:00Z') }).app; // 00:30 IST, 10 Mar
      const sid = (await login(tzApp, { email: 'producer@example.test', name: 'T4 producer' })).sid!;
      const body = (s: string) => ({ resourceId: R.an, type: 'Other', s, e: s });
      const today = await call(tzApp, sid, 'post', '/api/leave', {
        ...body('2027-03-10'),
        allocVersion: await av(R.an),
      });
      expect(today.status).toBe(201);
      const yday = await call(tzApp, sid, 'post', '/api/leave', {
        ...body('2027-03-09'),
        allocVersion: await av(R.an),
      });
      expect(yday.status).toBe(403);
    });

    it('serialises concurrent leave on the same person: one saves, the other is told to reload', async () => {
      const v = await av(R.an);
      const [a, b] = await Promise.all([
        api('producer', 'post', '/api/leave', {
          resourceId: R.an,
          allocVersion: v,
          type: 'Other',
          s: '2027-03-22',
          e: '2027-03-22',
        }),
        api('producer2', 'post', '/api/leave', {
          resourceId: R.an,
          allocVersion: v,
          type: 'Other',
          s: '2027-03-24',
          e: '2027-03-24',
        }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await kinds(R.an)).toEqual(['leave']);
    });
  });

  describe('national holidays', () => {
    it('creates, renames, moves and deletes with versions, duplicates refused, all audited', async () => {
      expect(
        (await api('producer', 'post', '/api/holidays', { d: '2027-05-03', label: 'Synthetic Day' })).status,
      ).toBe(403);
      expect(
        (await api('mis', 'post', '/api/holidays', { d: '2027-05-03', label: 'Synthetic Day' })).status,
      ).toBe(403);
      const c = await api('admin', 'post', '/api/holidays', { d: '2027-05-03', label: 'Synthetic Day' });
      expect(c.status).toBe(201);
      expect(c.body.holiday).toMatchObject({ d: '2027-05-03', version: 0 });
      expect(
        (await api('admin', 'post', '/api/holidays', { d: '2027-05-03', label: 'Again' })).body.error.code,
      ).toBe('DUPLICATE');
      const st = await api('admin', 'patch', '/api/holidays/2027-05-03', {
        version: 5,
        d: '2027-05-03',
        label: 'X',
      });
      expect(st.body.error.code).toBe('STALE');
      const rn = await api('admin', 'patch', '/api/holidays/2027-05-03', {
        version: 0,
        d: '2027-05-03',
        label: 'Synthetic Festival',
      });
      expect(rn.body.holiday).toMatchObject({ label: 'Synthetic Festival', version: 1 });
      const mv = await api('admin', 'patch', '/api/holidays/2027-05-03', {
        version: 1,
        d: '2027-05-04',
        label: 'Synthetic Festival',
      });
      expect(mv.body.holiday).toMatchObject({ d: '2027-05-04', version: 2 });
      const removed = await db.setting.findUniqueOrThrow({ where: { key: 'removedHolidays' } });
      expect(removed.value).toEqual(expect.arrayContaining(['2027-05-03']));
      const st2 = await api('viewer', 'get', '/api/state');
      expect(st2.body.settings.holidays).toEqual(
        expect.arrayContaining([expect.objectContaining({ d: '2027-05-04', version: 2 })]),
      );
      expect((await api('admin', 'post', '/api/holidays/2027-05-04/delete', { version: 2 })).status).toBe(
        200,
      );
      expect(await db.holiday.findUnique({ where: { d: d('2027-05-04') } })).toBeNull();
      // Refusals at the route (no holidays.edit) are rejected before the service; successes are audited.
      const log = await db.activityLog.findMany({ where: { entityType: 'holiday' }, orderBy: { id: 'asc' } });
      expect(log.map((l) => `${l.action}:${l.outcome}`)).toEqual([
        'holiday.create:success',
        'holiday.update:success',
        'holiday.update:success',
        'holiday.delete:success',
      ]);
    });

    it('protects past holidays: edit-past permission and a reason (P-22)', async () => {
      await db.userPermission.create({
        data: { userId: U.producer!, permission: 'holidays.edit', effect: 'grant' },
      });
      const p = await api('producer', 'post', '/api/holidays', { d: '2027-03-01', label: 'Synthetic Past' });
      expect(p.status).toBe(403);
      expect(p.body.error.code).toBe('PAST_LOCKED');
      expect(
        (await api('producer', 'post', '/api/holidays', { d: '2027-05-05', label: 'Synthetic Future' }))
          .status,
      ).toBe(201);
      const noReason = await api('admin', 'post', '/api/holidays', {
        d: '2027-03-02',
        label: 'Synthetic Past',
      });
      expect(noReason.status).toBe(422);
      expect(noReason.body.error.code).toBe('REASON_REQUIRED');
      const ok = await api('admin', 'post', '/api/holidays', {
        d: '2027-03-02',
        label: 'Synthetic Past',
        reason: 'Studio closed, recorded late',
      });
      expect(ok.status).toBe(201);
    });
  });

  describe('preferences and planning data', () => {
    it('persists the working date, chart style and sound per user on the server', async () => {
      const put = await api('producer', 'put', '/api/me/preferences', {
        workingDate: '2027-03-12',
        chartStyle: 'lanes',
        sound: true,
      });
      expect(put.status).toBe(200);
      const me = await api('producer', 'get', '/api/me');
      expect(me.body.preferences).toEqual({
        theme: null,
        workingDate: '2027-03-12',
        chartStyle: 'lanes',
        sound: true,
      });
      expect((await api('lead', 'get', '/api/me')).body.preferences.workingDate).toBeNull();
      expect((await api('producer', 'put', '/api/me/preferences', { chartStyle: 'pie' })).status).toBe(400);
      expect(
        (await api('producer', 'put', '/api/me/preferences', { theme: 'dark' })).body.preferences,
      ).toMatchObject({ theme: 'dark', chartStyle: 'lanes' });
    });

    it('limits the planning data to the history window and refuses users without studio access', async () => {
      await db.allocation.create({
        data: {
          id: 'a-t4-old',
          resourceId: R.an,
          seq: 0,
          s: d('2024-01-01'),
          e: d('2024-01-31'),
          t: 'client',
          clientId: 'c-t4-a',
        },
      });
      const st = await api('viewer', 'get', '/api/state');
      expect(st.body.historyFrom).toBe('2025-03-10');
      expect(st.body.alloc[R.an]).toEqual([]);
      await db.userPermission.create({
        data: { userId: U.viewer!, permission: 'studio.view', effect: 'deny' },
      });
      expect((await api('viewer', 'get', '/api/state')).status).toBe(403);
    });
  });
});

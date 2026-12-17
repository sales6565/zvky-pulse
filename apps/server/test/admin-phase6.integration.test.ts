/**
 * Phase 6 administration: organisation settings (validated, permission-checked, version-checked, audited, no
 * secrets), the activity-log viewer filters (bounded, read-only) and import-history detail access.
 * Real MariaDB (TEST_DATABASE_URL); the settings rows touched here are restored afterwards.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

const TEST_DB = process.env.TEST_DATABASE_URL;
const KEYS = ['studioTimeZone', 'bookingHistoryPolicy', 'stateHistoryDays', 'misPreviewHours'];

describe.skipIf(!TEST_DB)('Phase 6: settings, activity log, import detail', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let owner = '';
  let saved: { key: string; value: unknown; version: number; updatedBy: string | null }[] = [];

  async function userSession(email: string, role: string) {
    const c = await call(app, owner, 'post', '/api/admin/users', { email, name: `Synthetic ${role}`, role });
    expect(c.status).toBe(201);
    return (await login(app, { email, name: `Synthetic ${role}` })).sid!;
  }
  const setting = async (sid: string, key: string) =>
    (await call(app, sid, 'get', '/api/admin/settings')).body.editable.find(
      (s: { key: string }) => s.key === key,
    ) as { key: string; value: unknown; version: number };

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer).app;
    saved = (await db.setting.findMany({ where: { key: { in: KEYS } } })).map((r) => ({
      key: r.key,
      value: r.value,
      version: r.version,
      updatedBy: r.updatedBy,
    }));
  });
  afterAll(async () => {
    if (db) {
      await db.setting.deleteMany({ where: { key: { in: KEYS } } });
      for (const s of saved)
        await db.setting.create({
          data: { key: s.key, value: s.value as object, version: s.version, updatedBy: s.updatedBy },
        });
    }
    await idp?.close();
    await db?.$disconnect();
  });
  beforeEach(async () => {
    await resetAuthTables(db);
    owner = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
  });

  it('lists editable and fixed settings, with no secrets, to any signed-in user', async () => {
    const viewer = await userSession('viewer6@example.test', 'viewer');
    const r = await call(app, viewer, 'get', '/api/admin/settings');
    expect(r.status).toBe(200);
    expect(r.body.editable.map((s: { key: string }) => s.key)).toEqual(KEYS);
    expect(r.body.fixed.map((s: { key: string }) => s.key)).toEqual([
      'workDays',
      'longIdleDays',
      'endingSoonDays',
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/secret|password|DATABASE_URL|client_id/i);
    expect((await call(app, '', 'get', '/api/admin/settings')).status).toBe(401);
  });

  it('changes a setting with validation, version check and an audit row; others are refused and audited', async () => {
    const cur = await setting(owner, 'stateHistoryDays');
    const bad = await call(app, owner, 'put', '/api/admin/settings/stateHistoryDays', {
      version: cur.version,
      value: 30,
    });
    expect(bad.status).toBe(422);
    const tz = await setting(owner, 'studioTimeZone');
    expect(
      (
        await call(app, owner, 'put', '/api/admin/settings/studioTimeZone', {
          version: tz.version,
          value: 'Mars/Base',
        })
      ).status,
    ).toBe(422);
    const ok = await call(app, owner, 'put', '/api/admin/settings/stateHistoryDays', {
      version: cur.version,
      value: 400,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(cur.version + 1);
    // Same base version again: someone else changed it → 409, nothing saved.
    const st = await call(app, owner, 'put', '/api/admin/settings/stateHistoryDays', {
      version: cur.version,
      value: 500,
    });
    expect(st.status).toBe(409);
    expect(st.body.error.code).toBe('STALE');
    expect((await setting(owner, 'stateHistoryDays')).value).toBe(400);
    const log = await db.activityLog.findFirst({
      where: { action: 'setting.update', entityId: 'stateHistoryDays', outcome: 'success' },
      orderBy: { id: 'desc' },
    });
    expect(log?.newValue).toContain('400');
    // Unknown or calculation keys cannot be changed here.
    const tz2 = await setting(owner, 'studioTimeZone');
    expect(
      (await call(app, owner, 'put', '/api/admin/settings/workDays', { version: 0, value: [1, 2, 3] }))
        .status,
    ).toBe(404);
    // A producer and a manager are refused (and the refusal is audited).
    for (const [email, role] of [
      ['prod6@example.test', 'producer'],
      ['mgr6@example.test', 'manager'],
    ] as const) {
      const sid = await userSession(email, role);
      const r = await call(app, sid, 'put', '/api/admin/settings/studioTimeZone', {
        version: tz2.version,
        value: 'UTC',
      });
      expect(r.status).toBe(403);
    }
    expect(
      await db.activityLog.count({
        where: { action: 'setting.update', outcome: 'denied', entityId: 'studioTimeZone' },
      }),
    ).toBeGreaterThanOrEqual(2);
    expect((await setting(owner, 'studioTimeZone')).value).toBe(tz2.value);
    // The policy setting takes a strict object.
    const pol = await setting(owner, 'bookingHistoryPolicy');
    expect(
      (
        await call(app, owner, 'put', '/api/admin/settings/bookingHistoryPolicy', {
          version: pol.version,
          value: { lockPast: false, extra: 1 },
        })
      ).status,
    ).toBe(422);
  });

  it('filters the activity log (who, entity, date) with bounded content filters and no write routes', async () => {
    const viewer = await userSession('viewer7@example.test', 'viewer');
    expect((await call(app, viewer, 'get', '/api/admin/audit')).status).toBe(403);
    const actors = await call(app, owner, 'get', '/api/admin/audit/actors');
    expect(actors.status).toBe(200);
    const myId = (await call(app, owner, 'get', '/api/me')).body.user.id as number;
    expect(actors.body.actors.some((a: { id: number }) => a.id === myId)).toBe(true);
    const mine = await call(app, owner, 'get', `/api/admin/audit?userId=${myId}&entityType=user&limit=5`);
    expect(mine.status).toBe(200);
    expect(mine.body.entries.length).toBeGreaterThan(0);
    for (const e of mine.body.entries) {
      expect(e.userId).toBe(myId);
      expect(e.entityType).toBe('user');
    }
    // Client / project filters need a date range of at most a year.
    expect((await call(app, owner, 'get', '/api/admin/audit?client=C-1')).status).toBe(422);
    expect(
      (await call(app, owner, 'get', '/api/admin/audit?client=C-1&from=2025-01-01&to=2026-12-31')).status,
    ).toBe(422);
    expect((await call(app, owner, 'get', '/api/admin/audit?from=2026-12-10&to=2026-12-01')).status).toBe(
      422,
    );
    expect((await call(app, owner, 'get', '/api/admin/audit?entityType=%27%3B--')).status).toBe(422);
    const ok = await call(app, owner, 'get', '/api/admin/audit?project=P-x&from=2026-01-01&to=2026-12-31');
    expect(ok.status).toBe(200);
    // Paging: nextBefore walks back without repeats.
    const p1 = await call(app, owner, 'get', '/api/admin/audit?limit=2');
    if (p1.body.nextBefore) {
      const p2 = await call(app, owner, 'get', `/api/admin/audit?limit=2&before=${p1.body.nextBefore}`);
      const ids = new Set(p1.body.entries.map((e: { id: string }) => e.id));
      for (const e of p2.body.entries) expect(ids.has(e.id)).toBe(false);
    }
    // Audit records are read-only: no route changes or deletes them.
    const id = mine.body.entries[0].id;
    for (const m of ['put', 'patch', 'delete'] as const)
      expect([404, 405]).toContain((await call(app, owner, m, `/api/admin/audit/${id}`, {})).status);
  });

  it('import history detail is limited to MIS permissions and never offers the original file', async () => {
    const viewer = await userSession('viewer8@example.test', 'viewer');
    expect((await call(app, viewer, 'get', '/api/mis/imports/1')).status).toBe(403);
    // A finished import row (synthetic metadata only), removed again afterwards.
    const row = await db.import.create({
      data: {
        status: 'applied',
        plannerName: 'synthetic-planner.xlsx',
        plannerBytes: 1234,
        plannerSha256: 'a'.repeat(64),
        counts: { people: 3 },
        payload: { secretWorkbookCells: 'never returned' },
        fingerprint: 'b'.repeat(64),
        appliedAt: new Date(),
      },
    });
    try {
      const list = await call(app, owner, 'get', '/api/mis/imports');
      expect(list.status).toBe(200);
      expect(list.body.imports.some((x: { id: number }) => x.id === row.id)).toBe(true);
      const d = await call(app, owner, 'get', `/api/mis/imports/${row.id}`);
      expect(d.status).toBe(200);
      expect(d.body.fileRetained).toBe(false);
      expect(d.body.plannerSha256).toBe('a'.repeat(64));
      expect(JSON.stringify(d.body)).not.toMatch(/secretWorkbookCells|"payload"|"fingerprint"/);
      expect((await call(app, viewer, 'get', `/api/mis/imports/${row.id}`)).status).toBe(403);
    } finally {
      await db.import.delete({ where: { id: row.id } });
    }
  });
});

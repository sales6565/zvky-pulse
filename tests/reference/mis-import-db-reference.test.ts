/**
 * PRIVATE reference test (local only — skipped without the handoff package or TEST_DATABASE_URL): the complete
 * production import path reproduces the approved 8 Dec 2026 baseline.
 *
 *   real MIS pair → POST /api/mis/imports/preview → apply → MariaDB → GET /api/state → the screens' calc module
 *
 * Same reference date (Mon 14 Dec 2026), same holiday list (reference/holidays.json, entered as company holidays
 * the way an administrator would) and the same "next 4 weeks" period as the handoff's run-reference.js. Expected
 * figures come from expected-2026-12-08.json and are never edited to pass. Also: the November → December
 * sequence, the learned MIS format against the prototype's built-in one, and an export → re-import of the real
 * data. Nothing from the handoff is written outside the test database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import request from 'supertest';
import { HANDOFF_DIR, handoffAvailable, readJson, samplePair } from '../support/handoff.js';
import {
  crewLoad,
  dashboardFigures,
  horizonOf,
  makeCalc,
  ownerLoad,
  weeksEnd,
} from '../../apps/web/src/lib/calc.js';
import type { StudioState } from '../../apps/web/src/data/studio.js';
import type { Db } from '../../apps/server/src/db.js';
import {
  BOOTSTRAP,
  call,
  createDb,
  login,
  makeApp,
  resetAuthTables,
  startIdp,
} from '../../apps/server/test/support/auth-harness.js';
import {
  backupPlanning,
  restorePlanning,
  wipePlanning,
} from '../../apps/server/test/support/planning-tables.js';

const TEST_DB = process.env.TEST_DATABASE_URL;
const TODAY = '2026-12-14';
const NOW = new Date('2026-12-08T04:00:00Z'); // the import itself happens on 8 Dec (studio time 09:30)

const file = (p: string) => ({ name: path.basename(p), data: fs.readFileSync(p).toString('base64') });

describe.skipIf(!handoffAvailable() || !TEST_DB)(
  'Production MIS import path on the reference data (MariaDB)',
  () => {
    let db: Db;
    let idp: Awaited<ReturnType<typeof startIdp>>;
    let app: ReturnType<typeof makeApp>['app'];
    let sid = '';

    beforeAll(async () => {
      db = createDb(TEST_DB!);
      idp = await startIdp();
      app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
      await resetAuthTables(db);
      await backupPlanning(db);
      await wipePlanning(db);
      sid = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
    });
    afterAll(async () => {
      if (db) {
        // Real data never stays in the test database: the synthetic tables come back.
        await restorePlanning(db);
        await resetAuthTables(db);
      }
      await idp?.close();
      await db?.$disconnect();
    });

    const importPair = async (dir: '2026-11-03' | '2026-12-08', replace = false) => {
      const pair = samplePair(dir);
      const p = await call(app, sid, 'post', '/api/mis/imports/preview', {
        files: [file(pair.planner), file(pair.running)],
      });
      expect(p.status, JSON.stringify(p.body).slice(0, 300)).toBe(200);
      const a = await call(app, sid, 'post', `/api/mis/imports/${p.body.id}/apply`, {
        decisions: p.body.decisions,
        replaceSnapshot: replace,
        reason: 'Reference data import for the private baseline test',
      });
      expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
      return p.body;
    };

    const figures = async () => {
      const s = await call(app, sid, 'get', '/api/state');
      expect(s.status).toBe(200);
      const data = s.body as StudioState;
      const M = C.buildMatrix(data as unknown as C.State, horizonOf(data, TODAY));
      return { data, c: makeCalc(data, M, TODAY) };
    };

    it('reproduces expected-2026-12-08.json through upload, MariaDB and /api/state', async () => {
      const hol = readJson<C.Holiday[]>('reference/holidays.json');
      await db.holiday.createMany({
        data: hol.map((h) => ({ d: new Date(h.d + 'T00:00:00Z'), label: h.label })),
      });
      const pv = await importPair('2026-12-08');
      const expected = JSON.parse(
        fs.readFileSync(path.join(HANDOFF_DIR, 'reference/expected-2026-12-08.json'), 'utf8'),
      );
      expect(pv.counts.people).toBe(expected.counts.resources ?? 105);

      const { data, c } = await figures();
      expect(weeksEnd(c, 4)).toBe(C.addDays(TODAY, 27));
      const f = dashboardFigures(c);
      const t = expected.today;
      expect(f.total).toBe(t.total - t.notJoined);
      expect(f.booked).toBe(t.booked + t.internal);
      expect(f.idle).toBe(t.idle);
      expect(f.leave).toBe(t.leave);
      expect(f.training).toBe(t.training);
      expect(f.artistLoad).toBe(expected.load.artists.averageLoadPct);
      expect(f.animatorLoad).toBe(expected.load.animators.averageLoadPct);
      expect(f.activeProjects).toBe(expected.counts.activeProjects);
      // Clients in use (the reference counts clients referenced by a project or a booking).
      const used = new Set<string>();
      data.projects.forEach((p) => used.add(p.clientId));
      Object.values(data.alloc).forEach((rs) => rs.forEach((a) => a.c && used.add(a.c)));
      expect(used.size).toBe(expected.counts.clients);

      const four = weeksEnd(c, 4);
      for (const [anim, g] of [
        [false, expected.load.artists],
        [true, expected.load.animators],
      ] as const) {
        const rows = crewLoad(c, anim, TODAY, four).filter((x) => x.m.scheduled);
        expect(rows.length).toBe(g.people);
        expect(rows.filter((x) => x.load >= 0.99).length).toBe(g.fullyBooked);
        expect(rows.filter((x) => x.load < 0.5).length).toBe(g.under50pct);
      }
      const count = (isP: boolean) =>
        Object.fromEntries(ownerLoad(c, isP).rows.map((r) => [r.n, r.ps.length]));
      expect(count(true)).toEqual(expected.producerProjectCounts);
      expect(count(false)).toEqual(expected.leadProjectCounts);

      // Contact details from the Info sheet are never stored (B-09): no e-mail address or phone-like value.
      const blob = JSON.stringify(await db.resource.findMany());
      expect(blob).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}/i);
      expect(blob).not.toMatch(/\+?\d[\d\s-]{9,}\d/);
    });

    it('learns the MIS format from the November planner exactly as the prototype hard-coded it', async () => {
      const legacy = fs.readFileSync(path.join(HANDOFF_DIR, 'prototype/src/app.js'), 'utf8');
      const m = legacy.match(/const MIS_FMT = (\{[\s\S]*?\});\n/);
      expect(m).toBeTruthy();
      const MIS_FMT = JSON.parse(m![1]!) as {
        cf: unknown[];
        staticFill: Record<string, string>;
        clients: string[];
      };
      const g = await call(app, sid, 'get', '/api/mis/format');
      const l = await call(app, sid, 'post', '/api/mis/format', {
        file: file(samplePair('2026-11-03').planner),
        version: g.body.version,
      });
      expect(l.status).toBe(200);
      const row = await db.setting.findUniqueOrThrow({ where: { key: 'misFormat' } });
      const fmt = row.value as typeof MIS_FMT;
      expect(fmt.cf).toEqual(MIS_FMT.cf);
      expect(fmt.clients).toEqual(MIS_FMT.clients);
      expect(fmt.staticFill).toEqual(MIS_FMT.staticFill);
    });

    it('exports the real data and re-imports it with the same day statuses', async () => {
      const before = await figures();
      const out: Record<string, string> = {};
      for (const which of ['planner', 'running']) {
        const r = await request(app)
          .get(`/api/mis/export?which=${which}&start=2026-12-07&weeks=8`)
          .set('Cookie', `pulse_sid=${sid}`)
          .buffer(true)
          .parse((res, cb) => {
            const chunks: Buffer[] = [];
            res.on('data', (x: Buffer) => chunks.push(x));
            res.on('end', () => cb(null, Buffer.concat(chunks)));
          });
        expect(r.status).toBe(200);
        out[which] = (r.body as Buffer).toString('base64');
      }
      const p = await call(app, sid, 'post', '/api/mis/imports/preview', {
        files: [
          { name: 'Zvky_Studio Planner_FY2026 - 2027 - 12_08.xlsx', data: out.planner! },
          { name: 'Zvky_ Running project List_12_08.xlsx', data: out.running! },
        ],
      });
      expect(p.status, JSON.stringify(p.body).slice(0, 300)).toBe(200);
      expect(p.body.counts).toMatchObject({
        newResources: 0,
        missingResources: 0,
        newClients: 0,
        newProjects: 0,
      });
      const a = await call(app, sid, 'post', `/api/mis/imports/${p.body.id}/apply`, {
        decisions: p.body.decisions,
        replaceSnapshot: true,
        reason: 'Round trip of the reference data for the private test',
      });
      expect(a.status).toBe(200);
      const after = await figures();
      // Same status per person per day over the exported window, except Not booked → Idle (doc 06).
      // P-44 (decided 2026-12-17): a fully unplanned weekday is still exported as Idle for everyone (doc 06), but the
      // import no longer turns it into a holiday. Such days are listed as `ambiguousHolidays` and stay working days
      // unless confirmed, so there is no accepted difference any more. Holidays the export marks red stay holidays.
      const detected = new Set<string>(
        (p.body.holidays as (string | { d: string })[]).map((h) => (typeof h === 'string' ? h : h.d)),
      );
      const holidaysBefore = new Set((before.data.settings.holidays ?? []).map((h) => h.d));
      for (const d of detected) expect(holidaysBefore.has(d), `new holiday ${d}`).toBe(true);
      const ambiguous = (p.body.ambiguousHolidays as { d: string; confirmed: boolean }[]) ?? [];
      for (const h of ambiguous) expect(h.confirmed).toBe(false);
      console.info(
        `[P-44] real-data round trip: ${ambiguous.length} unplanned/idle weekdays flagged, none added`,
      );
      const norm = (s: number) => (s === C.ST.UNPLANNED ? C.ST.IDLE : s);
      let diff = 0;
      for (const r of before.data.resources)
        for (let i = 0; i < 56; i++) {
          const d = C.addDays('2026-12-07', i);
          const x = norm(C.statusAt(before.c.M, r.id, d).st),
            y = norm(C.statusAt(after.c.M, r.id, d).st);
          if (x !== y) diff++;
        }
      expect(diff).toBe(0);
      expect(dashboardFigures(after.c)).toEqual(dashboardFigures(before.c)); // on the reference date (14 Dec)
    });

    it('applies November then December exactly as the engine does, and can retire the people who left', async () => {
      // Engine-only sequence (same steps as the handoff run-reference.js, twice) as the oracle.
      const settings = { ...C.defaultSettings(), holidays: readJson<C.Holiday[]>('reference/holidays.json') };
      let st = {
        settings,
        resources: [],
        clients: [],
        projects: [],
        alloc: {},
        snapshots: [],
      } as unknown as C.State;
      for (const dir of ['2026-11-03', '2026-12-08'] as const) {
        const pair = samplePair(dir);
        const P = C.parsePlanner(XLSX, await readWorkbook(fs.readFileSync(pair.planner)));
        const R = C.parseRunning(XLSX, await readWorkbook(fs.readFileSync(pair.running)));
        P.holidays.forEach((h) => {
          if (!st.settings.holidays.some((x) => x.d === h.d)) st.settings.holidays.push(h);
        });
        const inc = C.incomingFrom(P, R, st.settings);
        inc.holidays = P.holidays;
        st = C.mergeImport(st, inc, {
          by: 't',
          at: `${dir}T09:00:00Z`,
          decisions: { closeMissingProjects: true },
        }).state;
      }
      const oracle = (() => {
        const data = {
          ...st,
          today: TODAY,
          resources: st.resources.map((r) => ({ teams: [], ...r })),
          projects: st.projects.map((p) => ({ coProducers: [], leads: [], ...p })),
        } as unknown as StudioState;
        return dashboardFigures(makeCalc(data, C.buildMatrix(st, horizonOf(data, TODAY)), TODAY));
      })();

      await wipePlanning(db);
      const hol = readJson<C.Holiday[]>('reference/holidays.json');
      await db.holiday.createMany({
        data: hol.map((h) => ({ d: new Date(h.d + 'T00:00:00Z'), label: h.label })),
      });
      await importPair('2026-11-03');
      const pair = samplePair('2026-12-08');
      const p = await call(app, sid, 'post', '/api/mis/imports/preview', {
        files: [file(pair.planner), file(pair.running)],
      });
      expect(p.status).toBe(200);
      expect(p.body.counts.missingResources).toBeGreaterThan(0);
      // The engine-only oracle takes every detected holiday; P-44 asks the user, so confirm the listed ones.
      const confirmHolidays = (p.body.ambiguousHolidays as { d: string }[]).map((h) => h.d);
      // Defaults (P-35, Phase 6): nobody is deactivated and no project is closed without an explicit choice, so the
      // figures equal the engine's sequence except that the projects missing from the December list stay open.
      expect(p.body.decisions.closeMissingProjects).toBe(false);
      const missingProjects = p.body.closedProjects.length as number;
      expect(missingProjects).toBeGreaterThan(0);
      const a = await call(app, sid, 'post', `/api/mis/imports/${p.body.id}/apply`, {
        decisions: { ...p.body.decisions, confirmHolidays },
        reason: 'Reference data import for the private baseline test',
      });
      expect(a.status, JSON.stringify(a.body).slice(0, 300)).toBe(200);
      const f = dashboardFigures((await figures()).c);
      expect(f).toEqual({ ...oracle, activeProjects: oracle.activeProjects + missingProjects });

      // With "deactivate people missing from MIS" ticked, the leavers drop out and the fresh-import baseline returns.
      await wipePlanning(db);
      await db.holiday.createMany({
        data: hol.map((h) => ({ d: new Date(h.d + 'T00:00:00Z'), label: h.label })),
      });
      await importPair('2026-11-03');
      const q = await call(app, sid, 'post', '/api/mis/imports/preview', {
        files: [file(pair.planner), file(pair.running)],
      });
      // Explicitly closing the listed projects (confirmed) and retiring the leavers reproduces the engine's choices.
      const decisions = {
        ...q.body.decisions,
        deactivateMissing: true,
        closeMissingProjects: true,
        confirmCloseProjects: true,
        confirmHolidays: (q.body.ambiguousHolidays as { d: string }[]).map((h) => h.d),
      };
      const rq = await call(app, sid, 'post', `/api/mis/imports/${q.body.id}/preview`, { decisions });
      expect(rq.body.missingResources.every((x: { deactivate: boolean }) => x.deactivate)).toBe(true);
      const b = await call(app, sid, 'post', `/api/mis/imports/${q.body.id}/apply`, {
        decisions,
        reason: 'Reference data import for the private baseline test',
      });
      expect(b.status, JSON.stringify(b.body).slice(0, 300)).toBe(200);
      const g = dashboardFigures((await figures()).c);
      expect(g.activeProjects).toBe(oracle.activeProjects);
      const expected = JSON.parse(
        fs.readFileSync(path.join(HANDOFF_DIR, 'reference/expected-2026-12-08.json'), 'utf8'),
      );
      const t = expected.today;
      expect([g.total, g.booked, g.idle, g.leave, g.training]).toEqual([
        t.total - t.notJoined,
        t.booked + t.internal,
        t.idle,
        t.leave,
        t.training,
      ]);
      const ch = await call(app, sid, 'get', '/api/mis/changes');
      expect(ch.status).toBe(200);
    });
  },
);

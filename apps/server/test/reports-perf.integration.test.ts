/**
 * Phase 6 performance measurement (not a pass/fail test). Runs only when PHASE6_PERF_OUT names a JSON result file
 * and TEST_DATABASE_URL is set. For 105, 150 and 250 synthetic people (a year of planner columns, imported through
 * the real MIS path) it times the executive report (6 and 8 weeks), the print fetch, the Excel export, repeated and
 * 10 simultaneous report requests, and activity-log queries on a table with 50,000 extra synthetic rows. Memory is
 * sampled every 5 ms in this process. Planning tables are backed up and restored; filler log rows are removed.
 */
import fs from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const OUT = process.env.PHASE6_PERF_OUT;
const NOW = new Date('2027-03-01T03:00:00Z');
const SIZES = [105, 150, 250];
const DAYS = 365;
const FILLER = 50_000; // extra activity-log rows, so the log query is measured on a busy table

const mb = (n: number) => Math.round((n / 1048576) * 10) / 10;

/** Time `fn` while sampling memory; returns ms and peak RSS / heap above the starting point (MB). */
async function measure<T>(fn: () => Promise<T>) {
  global.gc?.();
  const m0 = process.memoryUsage();
  let rss = m0.rss,
    heap = m0.heapUsed;
  const t = setInterval(() => {
    const m = process.memoryUsage();
    rss = Math.max(rss, m.rss);
    heap = Math.max(heap, m.heapUsed);
  }, 5);
  const t0 = performance.now();
  try {
    const value = await fn();
    return {
      value,
      ms: Math.round(performance.now() - t0),
      peakRssMb: mb(rss),
      rssDeltaMb: mb(rss - m0.rss),
      heapDeltaMb: mb(heap - m0.heapUsed),
    };
  } finally {
    clearInterval(t);
  }
}

describe.skipIf(!TEST_DB || !OUT)('Phase 6 performance (measurement only)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let sid = '';
  const bin = (path: string) =>
    request(app)
      .get(path)
      .set('Cookie', `pulse_sid=${sid}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
    await backupPlanning(db);
  });
  afterAll(async () => {
    if (db) {
      await db.activityLog.deleteMany({ where: { entityType: 'perf' } });
      await restorePlanning(db);
      await resetAuthTables(db);
    }
    await idp?.close();
    await db?.$disconnect();
  });

  it('measures executive report, exports and activity-log queries at 105 / 150 / 250 people', async () => {
    const results: Record<string, unknown>[] = [];
    const stats = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return { medianMs: Math.round(s[Math.floor(s.length / 2)]!), maxMs: Math.round(s[s.length - 1]!) };
    };
    const timed = async (fn: () => Promise<{ status: number }>) => {
      const t0 = performance.now();
      const r = await fn();
      expect(r.status).toBe(200);
      return performance.now() - t0;
    };
    for (const people of SIZES) {
      await resetAuthTables(db);
      await wipePlanning(db);
      for (const [key, value] of [
        ['bookingHistoryPolicy', { lockPast: true }],
        ['studioTimeZone', 'Asia/Kolkata'],
      ] as const)
        await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
      sid = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;
      // Filler audit rows (synthetic, removed afterwards).
      for (let i = 0; i < FILLER; i += 5000)
        await db.activityLog.createMany({
          data: Array.from({ length: 5000 }, (_, k) => ({
            byName: 'perf filler',
            action: 'perf.row',
            outcome: 'success' as const,
            entityType: 'perf',
            entityId: String(i + k),
            at: new Date(NOW.getTime() - (i + k) * 60_000),
          })),
        });
      const syn = await generateSyntheticMis({ seed: 6000 + people, people, days: DAYS });
      const files = [
        { name: 'Studio Planner 03_01.xlsx', data: Buffer.from(syn.planner).toString('base64') },
        { name: 'Running Project List.xlsx', data: Buffer.from(syn.running).toString('base64') },
      ];
      const pv = await call(app, sid, 'post', '/api/mis/imports/preview', { files });
      expect(pv.status).toBe(200);
      const ap = await call(app, sid, 'post', `/api/mis/imports/${pv.body.id}/apply`, {
        decisions: pv.body.decisions,
      });
      expect(ap.status).toBe(200);
      const q = 'date=2027-03-10';
      const rep6 = await measure(() => call(app, sid, 'get', `/api/reports/executive?weeks=6&${q}`));
      expect(rep6.value.status).toBe(200);
      const rep8 = await measure(() => call(app, sid, 'get', `/api/reports/executive?weeks=8&${q}`));
      const print = await measure(() =>
        call(app, sid, 'get', `/api/reports/executive?weeks=6&purpose=print&${q}`),
      );
      const xlsx = await measure(() => bin(`/api/reports/executive/export?weeks=6&${q}`));
      expect(xlsx.value.status).toBe(200);
      const repeat: number[] = [];
      for (let i = 0; i < 5; i++)
        repeat.push(await timed(() => call(app, sid, 'get', `/api/reports/executive?weeks=6&${q}`)));
      const conc = await measure(() =>
        Promise.all(
          Array.from({ length: 10 }, () =>
            timed(() => call(app, sid, 'get', `/api/reports/executive?weeks=6&${q}`)),
          ),
        ),
      );
      const auditRows = await db.activityLog.count();
      const me = (await call(app, sid, 'get', '/api/me')).body.user.id as number;
      const project = (await db.project.findFirst({ select: { id: true } }))!.id;
      const log = {
        latest50: stats(
          await Promise.all([0, 1, 2].map(() => timed(() => call(app, sid, 'get', '/api/admin/audit')))),
        ),
        byUser: stats([await timed(() => call(app, sid, 'get', `/api/admin/audit?userId=${me}`))]),
        byEntityType: stats([
          await timed(() => call(app, sid, 'get', '/api/admin/audit?entityType=resource')),
        ]),
        byProjectYear: stats([
          await timed(() =>
            call(app, sid, 'get', `/api/admin/audit?project=${project}&from=2026-03-01&to=2027-02-28`),
          ),
        ]),
        actors: stats([await timed(() => call(app, sid, 'get', '/api/admin/audit/actors'))]),
      };
      results.push({
        people,
        storedRanges: await db.allocation.count(),
        auditRows,
        executive6w: {
          ms: rep6.ms,
          kb: Math.round(JSON.stringify(rep6.value.body).length / 1024),
          peakRssMb: rep6.peakRssMb,
          heapDeltaMb: rep6.heapDeltaMb,
        },
        executive8w: { ms: rep8.ms, peakRssMb: rep8.peakRssMb },
        printFetch: { ms: print.ms },
        excel: {
          ms: xlsx.ms,
          kb: Math.round((xlsx.value.body as Buffer).length / 1024),
          peakRssMb: xlsx.peakRssMb,
          heapDeltaMb: xlsx.heapDeltaMb,
        },
        executiveRepeat: stats(repeat),
        executive10Concurrent: {
          totalMs: conc.ms,
          ...stats(conc.value),
          peakRssMb: conc.peakRssMb,
          heapDeltaMb: conc.heapDeltaMb,
        },
        activityLog: log,
      });
    }
    fs.writeFileSync(OUT!, JSON.stringify({ node: process.version, results }, null, 2));
  }, 900_000);
});

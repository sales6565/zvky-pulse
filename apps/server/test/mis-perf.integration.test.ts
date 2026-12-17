/**
 * Phase 5 performance measurement (not a pass/fail test). Runs only when PHASE5_PERF_OUT names a JSON result file
 * and TEST_DATABASE_URL is set. For 105, 150 and 250 synthetic people with a full year of planner columns it times
 * upload+parse+preview, apply (database commit), MIS export of both workbooks, and /api/state reads made while an
 * apply runs. Memory is sampled every 5 ms in this process (server and test share it, as the server would).
 * The planning tables are backed up first and restored afterwards.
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
const OUT = process.env.PHASE5_PERF_OUT;
const NOW = new Date('2027-03-01T03:00:00Z');
const SIZES = [105, 150, 250];
const DAYS = 365;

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

describe.skipIf(!TEST_DB || !OUT)('Phase 5 performance (measurement only)', () => {
  let db: Db;
  let idp: Awaited<ReturnType<typeof startIdp>>;
  let app: ReturnType<typeof makeApp>['app'];
  let sid = '';

  beforeAll(async () => {
    db = createDb(TEST_DB!);
    idp = await startIdp();
    app = makeApp(db, idp.issuer, {}, { now: () => NOW }).app;
    await backupPlanning(db);
  });
  afterAll(async () => {
    if (db) {
      await restorePlanning(db);
      await resetAuthTables(db);
    }
    await idp?.close();
    await db?.$disconnect();
  });

  it('measures import, apply, export and concurrent reads at 105 / 150 / 250 people', async () => {
    const results: Record<string, unknown>[] = [];
    for (const people of SIZES) {
      await resetAuthTables(db);
      await wipePlanning(db);
      for (const [key, value] of [
        ['bookingHistoryPolicy', { lockPast: true }],
        ['studioTimeZone', 'Asia/Kolkata'],
      ] as const)
        await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
      sid = (await login(app, { email: BOOTSTRAP[0]!, name: 'First Admin' })).sid!;

      const syn = await generateSyntheticMis({ seed: 5000 + people, people, days: DAYS });
      const files = [
        { name: 'Studio Planner 03_01.xlsx', data: Buffer.from(syn.planner).toString('base64') },
        { name: 'Running Project List.xlsx', data: Buffer.from(syn.running).toString('base64') },
      ];
      const pv = await measure(() => call(app, sid, 'post', '/api/mis/imports/preview', { files }));
      expect(pv.value.status).toBe(200);

      // Baseline read latency, then reads made while the apply runs.
      const read = async () => {
        const t0 = performance.now();
        const r = await call(app, sid, 'get', '/api/state');
        expect(r.status).toBe(200);
        return performance.now() - t0;
      };
      const apply = measure(() =>
        call(app, sid, 'post', `/api/mis/imports/${pv.value.body.id}/apply`, {
          decisions: pv.value.body.decisions,
        }),
      );
      const during = await Promise.all(Array.from({ length: 10 }, read));
      const ap = await apply;
      expect(ap.value.status).toBe(200);
      const idle: number[] = [];
      for (let i = 0; i < 10; i++) idle.push(await read());

      const exp = await measure(async () => {
        const out: number[] = [];
        for (const which of ['planner', 'running'])
          out.push(
            (
              await request(app)
                .get(`/api/mis/export?which=${which}&start=2027-03-01&weeks=8`)
                .set('Cookie', `pulse_sid=${sid}`)
                .buffer(true)
                .parse((res, cb) => {
                  const chunks: Buffer[] = [];
                  res.on('data', (c: Buffer) => chunks.push(c));
                  res.on('end', () => cb(null, Buffer.concat(chunks)));
                })
            ).body.length,
          );
        return out;
      });

      const stats = (a: number[]) => {
        const s = [...a].sort((x, y) => x - y);
        return { medianMs: Math.round(s[Math.floor(s.length / 2)]!), maxMs: Math.round(s[s.length - 1]!) };
      };
      const ranges = await db.allocation.count();
      results.push({
        people,
        plannerDays: DAYS,
        plannerKb: Math.round(syn.planner.length / 1024),
        runningKb: Math.round(syn.running.length / 1024),
        storedRanges: ranges,
        previewMs: pv.ms,
        previewMemory: { peakRssMb: pv.peakRssMb, rssDeltaMb: pv.rssDeltaMb, heapDeltaMb: pv.heapDeltaMb },
        applyMs: ap.ms,
        applyMemory: { peakRssMb: ap.peakRssMb, rssDeltaMb: ap.rssDeltaMb, heapDeltaMb: ap.heapDeltaMb },
        exportMs: exp.ms,
        exportKb: exp.value.map((b) => Math.round(b / 1024)),
        exportMemory: { peakRssMb: exp.peakRssMb, rssDeltaMb: exp.rssDeltaMb, heapDeltaMb: exp.heapDeltaMb },
        stateReadIdle: stats(idle),
        stateReadDuringApply: stats(during),
      });
    }
    fs.writeFileSync(OUT!, JSON.stringify({ node: process.version, results }, null, 2));
  }, 600_000);
});

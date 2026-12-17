/**
 * PRIVATE reference test (local only — skipped without the handoff package): the Phase 4 screen calculations
 * (packages/calc, re-exported by apps/web/src/lib/calc.ts, used by the dashboard, studio load, bookings and idle analysis) reproduce the
 * approved 8 Dec 2026 baseline on the real MIS pair, with the same reference date (Mon 14 Dec 2026) and the
 * same "next 4 weeks" period. Figures are compared with expected-2026-12-08.json, never edited to pass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import { HANDOFF_DIR, handoffAvailable, readJson, samplePair } from '../support/handoff.js';
import { crewLoad, dashboardFigures, executiveReport, makeCalc, ownerLoad, weeksEnd } from '@pulse/calc';
import type { StudioState } from '@pulse/calc';

const TODAY = '2026-12-14';

describe.skipIf(!handoffAvailable())('Phase 4 screen calculations on the reference data', () => {
  it('dashboard, load and owner counts match expected-2026-12-08.json', async () => {
    const pair = samplePair('2026-12-08');
    const plannerWb = await readWorkbook(fs.readFileSync(pair.planner));
    const runningWb = await readWorkbook(fs.readFileSync(pair.running));

    // ---- 1. engine pipeline (same steps as the handoff run-reference.js) ----
    const P = C.parsePlanner(XLSX, plannerWb),
      R = C.parseRunning(XLSX, runningWb);
    const settings = { ...C.defaultSettings(), holidays: readJson<C.Holiday[]>('reference/holidays.json') };
    P.holidays.forEach((h) => {
      if (!settings.holidays.some((x) => x.d === h.d)) settings.holidays.push(h);
    });
    const inc = C.incomingFrom(P, R, settings);
    inc.holidays = P.holidays;
    const { state } = C.mergeImport(
      { settings, resources: [], clients: [], projects: [], alloc: {}, snapshots: [] },
      inc,
      { by: 'test', at: '2026-12-08T09:00:00Z', decisions: { closeMissingProjects: true } },
    );
    const used = new Set<string>();
    state.projects.forEach((p) => used.add(p.clientId));
    Object.values(state.alloc).forEach((rs) => rs.forEach((a) => a.c && used.add(a.c)));
    state.clients = state.clients.filter((c) => used.has(c.id));
    const end = C.addDays(inc.start, inc.days - 1 + 180);
    const M = C.buildMatrix(state, { start: inc.start, end, planEnd: end });
    const expected = JSON.parse(
      fs.readFileSync(path.join(HANDOFF_DIR, 'reference/expected-2026-12-08.json'), 'utf8'),
    );
    // The API state shape the screens receive (views add arrays the engine leaves optional).
    const data = {
      ...state,
      today: TODAY,
      dataVersion: 'ref',
      settingsVersions: {},
      teams: [],
      users: [],
      resources: state.resources.map((r) => ({ teams: [], ...r })),
      projects: state.projects.map((p) => ({ coProducers: [], leads: [], ...p })),
    } as unknown as StudioState;
    const c = makeCalc(data, M, TODAY);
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
    expect(data.clients.length).toBe(expected.counts.clients);

    // Studio load: artist / animator rows (people with scheduled days) and their averages.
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

    // Producer and lead project counts (Studio Load tabs).
    const count = (isP: boolean) => Object.fromEntries(ownerLoad(c, isP).rows.map((r) => [r.n, r.ps.length]));
    expect(count(true)).toEqual(expected.producerProjectCounts);
    expect(count(false)).toEqual(expected.leadProjectCounts);

    // Phase 6: the executive report (same module, same matrix) reproduces the same baseline.
    const ex = executiveReport(c, 6);
    expect(ex.status.total).toBe(t.total - t.notJoined);
    expect(ex.status.booked).toBe(t.booked + t.internal);
    expect([ex.status.idle, ex.status.leave, ex.status.training]).toEqual([t.idle, t.leave, t.training]);
    expect(ex.projects.active).toBe(expected.counts.activeProjects);
    expect(Object.fromEntries(ex.producers.map((x) => [x.name, x.projects]))).toEqual(
      Object.fromEntries(
        Object.entries(expected.producerProjectCounts as Record<string, number>).filter(([, v]) => v > 0),
      ),
    );
    const ex4 = executiveReport(c, 4);
    // Over "next 4 weeks" from the reference Monday the averages equal the dashboard's (period starts on the date).
    expect(ex4.utilisation.artists).toBe(expected.load.artists.averageLoadPct);
    expect(ex4.utilisation.animators).toBe(expected.load.animators.averageLoadPct);
  });
});

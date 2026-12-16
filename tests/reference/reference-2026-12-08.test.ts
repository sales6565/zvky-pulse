/**
 * PRIVATE reference acceptance test (local only — skipped when the handoff package is absent).
 *
 * TypeScript re-implementation of handoff reference/run-reference.js, using the ported engine (@pulse/core) and
 * the ExcelJS-backed reader (@pulse/xlsx) instead of the prototype engine and SheetJS 0.18.5.
 * Same reference dates and assumptions: as-of Mon 14 Dec 2026, "next 4 weeks" = 14 Dec 2026 – 10 Jan 2027,
 * national holidays from reference/holidays.json, 8 Dec 2026 MIS pair.
 *
 * Passing criteria (owner-approved baseline): every figure in expected-2026-12-08.json, plus the independent
 * raw-planner count agreeing for all 105 people.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import { HANDOFF_DIR, handoffAvailable, readJson, samplePair } from '../support/handoff.js';

const TODAY = '2026-12-14';
const FROM = TODAY,
  TO = C.addDays(TODAY, 27);

describe.skipIf(!handoffAvailable())('reference acceptance (8 Dec 2026 MIS files)', () => {
  it('reproduces expected-2026-12-08.json and the independent raw-planner count', async () => {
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
    const OPEN = (p: C.Project) => !['Closed', 'Completed'].includes(p.status);
    const active = state.resources.filter((r) => r.status !== 'Inactive');
    const isAnim = (r: C.Resource) => /anim/i.test(r.primary || '');

    const today: Record<string, number> = {
      total: active.length,
      booked: 0,
      internal: 0,
      idle: 0,
      leave: 0,
      training: 0,
      notBooked: 0,
      notJoined: 0,
      holidayOrWeekend: 0,
    };
    const KEY = [
      'holidayOrWeekend',
      'booked',
      'internal',
      'idle',
      'leave',
      'training',
      'notBooked',
      'notJoined',
    ];
    active.forEach((r) => today[KEY[C.statusAt(M, r.id, TODAY).st]]++);

    const people: Record<string, Record<string, unknown>> = {};
    const groups: Record<'artists' | 'animators', { load: number; idleToday: boolean }[]> = {
      artists: [],
      animators: [],
    };
    for (const r of active) {
      const x = C.metrics(M, [r.id], FROM, TO);
      const load = x.scheduled ? (x.alloc + x.internal) / x.scheduled : 0;
      const group = isAnim(r) ? 'animators' : 'artists';
      people[r.name] = {
        primarySkill: r.primary,
        group,
        workingDays: x.workingDays,
        scheduled: x.scheduled,
        booked: x.alloc + x.internal,
        idle: x.idle,
        leave: x.leave,
        training: x.training,
        notBooked: x.unplanned,
        loadPct: Math.round(load * 100),
      };
      if (x.scheduled) groups[group].push({ load, idleToday: C.statusAt(M, r.id, TODAY).st === C.ST.IDLE });
    }
    const summary = (L: { load: number; idleToday: boolean }[]) => ({
      people: L.length,
      averageLoadPct: Math.round((L.reduce((s, x) => s + x.load, 0) / L.length) * 100),
      fullyBooked: L.filter((x) => x.load >= 0.99).length,
      under50pct: L.filter((x) => x.load < 0.5).length,
      idleToday: L.filter((x) => x.idleToday).length,
    });

    const proj = state.projects.filter(OPEN);
    const producers: Record<string, number> = {};
    (state.settings.misOrder?.producers || []).forEach((n) => (producers[n] = 0));
    proj.forEach((p) =>
      [p.producer, ...(p.coProducers || [])]
        .filter(Boolean)
        .forEach((n) => (producers[n as string] = (producers[n as string] || 0) + 1)),
    );
    const leads: Record<string, number> = {};
    (state.settings.misOrder?.leads || []).forEach((n) => (leads[n] = 0));
    proj.forEach((p) =>
      [...new Set((p.leads || []).map((l) => l.name))].forEach((n) => (leads[n] = (leads[n] || 0) + 1)),
    );

    const actual = {
      asOf: TODAY,
      period: [FROM, TO],
      counts: {
        resources: state.resources.length,
        activeProjects: proj.length,
        clients: state.clients.length,
      },
      plannerRange: [inc.start, C.addDays(inc.start, inc.days - 1)],
      holidaysDetectedInPlanner: P.holidays.map((h) => h.d),
      workingDaysInPeriod: C.metrics(M, [], FROM, TO).workingDays,
      today,
      load: { artists: summary(groups.artists), animators: summary(groups.animators) },
      producerProjectCounts: producers,
      leadProjectCounts: leads,
      projectsWithoutLead: proj
        .filter((p) => !(p.leads || []).length)
        .map((p) => p.name)
        .sort(),
      projectsWithoutProducer: proj
        .filter((p) => !p.producer)
        .map((p) => p.name)
        .sort(),
      people,
    };

    // ---- 2. independent raw count straight from the planner sheet (no engine) ----
    const ws = plannerWb.Sheets[P.sheet];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true });
    const hr = rows.findIndex((r) => r && r.some((c) => String(c).trim().toLowerCase() === 'resource'));
    const hdr = rows[hr];
    const cRes = hdr.findIndex((c) => String(c).trim().toLowerCase() === 'resource');
    const rg = XLSX.utils.decode_range(ws['!ref'] as string);
    const toIso = (v: number) => new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    const national = new Set(settings.holidays.map((h) => h.d));
    const cols: number[] = [];
    hdr.forEach((v, ci) => {
      if (typeof v !== 'number' || v < 40000) return;
      const iso = toIso(v);
      if (iso < FROM || iso > TO) return;
      const dw = new Date(iso + 'T00:00:00Z').getUTCDay();
      const cell = ws[XLSX.utils.encode_cell({ r: rg.s.r + hr, c: rg.s.c + ci })] as C.CellLike | undefined;
      const red = /^(FF)?FF0000$/i.test(String(cell?.s?.fgColor?.rgb || ''));
      if (dw === 0 || dw === 6 || red || national.has(iso)) return;
      cols.push(ci);
    });
    const raw: Record<string, Record<string, number>> = {};
    for (let r = hr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const name = String(row[cRes] || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!name) continue;
      const t = (raw[name] = { booked: 0, idle: 0, leave: 0, training: 0, blank: 0 });
      for (const ci of cols) {
        const v = String(row[ci] == null ? '' : row[ci])
          .trim()
          .toLowerCase();
        if (!v) t.blank++;
        else if (v === 'idle') t.idle++;
        else if (/\bleave\b/.test(v)) t.leave++;
        else if (/training/.test(v)) t.training++;
        else t.booked++;
      }
    }

    // ---- 3. compare ----
    const failures: string[] = [];
    for (const [n, p] of Object.entries(people)) {
      const w = raw[n];
      if (!w) {
        failures.push(`${n} is not in the raw planner`);
        continue;
      }
      for (const k of ['booked', 'idle', 'leave', 'training'])
        if (p[k] !== w[k]) failures.push(`${n} ${k}: engine ${p[k]} vs raw planner ${w[k]}`);
    }
    expect(Object.keys(people)).toHaveLength(105);
    expect(failures).toEqual([]);

    const expected = JSON.parse(
      fs.readFileSync(path.join(HANDOFF_DIR, 'reference/expected-2026-12-08.json'), 'utf8'),
    );
    expect(actual).toEqual(expected);

    // Owner-approved headline baseline (explicit, so a regression is obvious in the test output).
    expect(today).toMatchObject({ total: 105, booked: 92, idle: 8, leave: 5, training: 0 });
    expect(actual.load.artists.averageLoadPct).toBe(61);
    expect(actual.load.animators.averageLoadPct).toBe(74);
  });
});

/**
 * PRIVATE equivalence tests: original prototype engine (handoff app.js, JavaScript) vs the TypeScript port,
 * on the real 3 Nov and 8 Dec 2026 MIS pairs. Local only — skipped when the handoff package is absent.
 *
 * Both engines receive identical parsed inputs and must return identical outputs, function by function.
 * Random booking ids are stripped before comparison (both engines generate them randomly).
 */
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import { handoffAvailable, loadLegacyEngine, readJson, samplePair } from '../support/handoff.js';
import { plainMatrix, prng, stripIds } from '../support/compare.js';

const DATES = ['2026-11-03', '2026-12-08'] as const;
const AS_OF: Record<string, string> = { '2026-11-03': '2026-11-03', '2026-12-08': '2026-12-14' };

describe.skipIf(!handoffAvailable())('legacy engine ≡ TypeScript engine (real MIS data)', () => {
  let L: any;
  const wbs: Record<string, { planner: T.WorkBookLike; running: T.WorkBookLike }> = {};
  beforeAll(async () => {
    L = loadLegacyEngine();
    for (const d of DATES) {
      const p = samplePair(d);
      wbs[d] = {
        planner: await readWorkbook(fs.readFileSync(p.planner)),
        running: await readWorkbook(fs.readFileSync(p.running)),
      };
    }
  });

  const holidays = () => readJson<T.Holiday[]>('reference/holidays.json');
  const settingsFor = (eng: any, P: any) => {
    const s = { ...eng.defaultSettings(), holidays: holidays() };
    delete s.managers; // the port intentionally ships no real names; the engine never reads this key
    P.holidays.forEach((h: any) => {
      if (!s.holidays.some((x: any) => x.d === h.d)) s.holidays.push(h);
    });
    return s;
  };

  /** Full pipeline for one engine, from empty state. */
  const pipeline = (eng: any, d: string) => {
    const P = eng.parsePlanner(XLSX, wbs[d].planner),
      R = eng.parseRunning(XLSX, wbs[d].running);
    const settings = settingsFor(eng, P);
    const inc = eng.incomingFrom(P, R, settings);
    inc.holidays = P.holidays;
    const { state, preview } = eng.mergeImport(
      { settings, resources: [], clients: [], projects: [], alloc: {}, snapshots: [] },
      inc,
      { by: 'test', at: '2026-12-08T09:00:00Z', decisions: { closeMissingProjects: true } },
    );
    const end = eng.addDays(inc.start, inc.days - 1 + 180);
    const M = eng.buildMatrix(state, { start: inc.start, end, planEnd: end });
    return { P, R, settings, inc, state, preview, M };
  };

  for (const d of DATES) {
    describe(`MIS pair ${d}`, () => {
      let a: any, b: any;
      beforeAll(() => {
        a = pipeline(L, d);
        b = pipeline(T, d);
      });

      it('parsePlanner and parseRunning', () => {
        expect(b.P).toEqual(a.P);
        expect(b.R).toEqual(a.R);
      });
      it('incomingFrom', () => expect(b.inc).toEqual(a.inc));
      it('mergeImport (state and preview, from empty)', () => {
        expect(stripIds(b.state)).toEqual(stripIds(a.state));
        expect(b.preview).toEqual(a.preview);
      });
      it('buildMatrix', () => expect(plainMatrix(b.M)).toEqual(plainMatrix(a.M)));

      it('metrics, statusAt, availability, segments, weekGrid for every person', () => {
        const day0 = AS_OF[d];
        const periods: [string, string][] = [
          [day0, L.addDays(day0, 13)],
          [day0, L.addDays(day0, 27)],
          [day0, L.addDays(day0, 41)],
          [L.addDays(day0, -7), L.addDays(day0, 60)],
        ];
        const ids = a.state.resources.map((r: any) => r.id);
        for (const [f, t] of periods) expect(T.metrics(b.M, ids, f, t)).toEqual(L.metrics(a.M, ids, f, t));
        const monday = L.addDays(day0, -((L.dow(L.iso2n(day0)) + 6) % 7));
        for (const id of ids) {
          for (const [f, t] of periods)
            expect(T.metrics(b.M, [id], f, t)).toEqual(L.metrics(a.M, [id], f, t));
          for (let k = -3; k < 40; k += 3) {
            const iso = L.addDays(day0, k);
            expect(stripIds(T.statusAt(b.M, id, iso))).toEqual(stripIds(L.statusAt(a.M, id, iso)));
            expect(stripIds(T.availability(b.M, id, iso))).toEqual(stripIds(L.availability(a.M, id, iso)));
          }
          expect(stripIds(T.segments(b.M, id, day0, L.addDays(day0, 60)))).toEqual(
            stripIds(L.segments(a.M, id, day0, L.addDays(day0, 60))),
          );
          expect(stripIds(T.weekGrid(b.M, id, monday, 8))).toEqual(stripIds(L.weekGrid(a.M, id, monday, 8)));
          expect(stripIds(T.rangesOn(b.state, id, day0))).toEqual(stripIds(L.rangesOn(a.state, id, day0)));
        }
      });

      it('warnings and projectStaff', () => {
        for (const k of [0, 5, 20]) {
          const iso = L.addDays(AS_OF[d], k);
          expect(T.warnings(b.state, b.M, iso)).toEqual(L.warnings(a.state, a.M, iso));
        }
        for (const p of a.state.projects) {
          const x = L.projectStaff(a.state, a.M, p, AS_OF[d], 14),
            y = T.projectStaff(b.state, b.M, p, AS_OF[d], 14);
          expect({ d: [...y.direct], p: [...y.pool], n: [...y.directNow] }).toEqual({
            d: [...x.direct],
            p: [...x.pool],
            n: [...x.directNow],
          });
        }
      });

      it('makeSnapshot / gridFromState / decodeCell', () => {
        const meta = {
          asOf: d,
          start: a.inc.start,
          days: a.inc.days,
          at: 't',
          by: 'test',
          files: ['p', 'r'],
        };
        const sa = L.makeSnapshot(a.state, a.M, meta),
          sb = T.makeSnapshot(b.state, b.M, meta);
        expect(sb).toEqual(sa);
        const rid = a.state.resources[0].id;
        for (let i = 0; i < a.inc.days; i += 7)
          expect(T.decodeCell(sb, rid, i)).toEqual(L.decodeCell(sa, rid, i));
      });

      it('allocation: findConflicts + applyAllocation on 600 seeded random proposals', () => {
        const rnd = prng(d === '2026-11-03' ? 11 : 12);
        const types = ['client', 'internal', 'training', 'leave', 'idle'] as const;
        const modes = ['plain', 'replace', 'double'] as const;
        const clients = a.state.clients.map((c: any) => c.id);
        const ids = a.state.resources.map((r: any) => r.id);
        for (let k = 0; k < 600; k++) {
          const rid = ids[Math.floor(rnd() * ids.length)];
          const s = L.addDays(a.inc.start, Math.floor(rnd() * a.inc.days));
          const e = L.addDays(s, Math.floor(rnd() * 20));
          const t = types[Math.floor(rnd() * types.length)];
          const prop: any = { id: 'prop-' + k, s, e, t, pct: rnd() < 0.2 ? 50 : 100, src: 'manual' };
          if (t === 'client') prop.c = clients[Math.floor(rnd() * clients.length)];
          if (t === 'leave' && rnd() < 0.3) prop.lt = 'Half Day';
          if (t === 'internal' || t === 'training')
            prop.l = t === 'internal' ? 'Internal R&D' : 'Tool training';
          const mode = modes[Math.floor(rnd() * modes.length)];
          expect(stripIds(T.findConflicts(b.state, rid, prop))).toEqual(
            stripIds(L.findConflicts(a.state, rid, prop)),
          );
          const ra = L.applyAllocation(a.state.alloc[rid] || [], prop, mode),
            rb = T.applyAllocation(b.state.alloc[rid] || [], prop, mode);
          expect(stripIds(rb)).toEqual(stripIds(ra));
        }
      });
    });
  }

  it('second import (3 Nov state, then 8 Dec files) with manual edits, conflicts and diffs', () => {
    const run = (eng: any) => {
      const first = pipeline(eng, '2026-11-03');
      const st = JSON.parse(JSON.stringify(first.state));
      // deterministic manual edits made "in Pulse" between imports
      const rids = st.resources.slice(0, 12).map((r: any) => r.id);
      const cids = st.clients.map((c: any) => c.id);
      rids.forEach((rid: string, i: number) => {
        st.alloc[rid] = (st.alloc[rid] || []).concat([
          {
            id: 'manual-' + i,
            s: '2026-12-14',
            e: '2026-12-18',
            t: i % 3 === 0 ? 'internal' : 'client',
            c: i % 3 === 0 ? undefined : cids[i % cids.length],
            l: i % 3 === 0 ? 'Internal tooling' : undefined,
            pct: 100,
            src: 'manual',
          },
        ]);
      });
      st.resources[1].edited = { level: true };
      st.resources[1].level = 'Senior';
      st.projects[0].edited = { producer: true };
      st.projects[0].producer = 'Edited Producer';
      const P = eng.parsePlanner(XLSX, wbs['2026-12-08'].planner),
        R = eng.parseRunning(XLSX, wbs['2026-12-08'].running);
      P.holidays.forEach((h: any) => {
        if (!st.settings.holidays.some((x: any) => x.d === h.d)) st.settings.holidays.push(h);
      });
      const inc = eng.incomingFrom(P, R, st.settings);
      inc.holidays = P.holidays;
      const pre = eng.mergeImport(st, inc, { by: 'test', at: '2026-12-08T09:00:00Z', decisions: {} });
      const conflicts: Record<string, string> = {};
      pre.preview.conflicts.forEach((c: any, i: number) => {
        if (i % 2 === 0) conflicts[c.id] = 'mis';
      });
      const applied = eng.mergeImport(st, inc, {
        by: 'test',
        at: '2026-12-08T09:00:00Z',
        decisions: { closeMissingProjects: true, deactivateMissing: true, conflicts },
      });
      const end = eng.addDays(inc.start, inc.days - 1 + 60);
      const M1 = first.M,
        M2 = eng.buildMatrix(applied.state, { start: inc.start, end, planEnd: end });
      const s1 = eng.makeSnapshot(first.state, M1, {
        asOf: '2026-11-03',
        start: first.inc.start,
        days: first.inc.days,
      });
      const s2 = eng.makeSnapshot(applied.state, M2, {
        asOf: '2026-12-08',
        start: inc.start,
        days: inc.days,
      });
      const isWork = eng.mkIsWork(applied.state.settings);
      return {
        pre: pre.preview,
        applied: stripIds(applied.state),
        preview: applied.preview,
        diff: eng.diffGrids(s1, s2, isWork, '2026-12-08'),
        masters: eng.diffMasters(s1, s2),
        nConflicts: pre.preview.conflicts.length,
      };
    };
    const x = run(L),
      y = run(T);
    expect(x.nConflicts).toBeGreaterThan(0);
    expect(y).toEqual(x);
  });

  it('colour helpers and string helpers', () => {
    for (const h of ['#000000', '#FFFFFF', '#3E5BD8', '#CC3B33', '#E58A1F', '#7d8494']) {
      expect(T.textOn(h)).toBe(L.textOn(h));
      expect(T.shade(h)).toBe(L.shade(h));
      expect(T.shade(h, new Set([L.shade(h).toLowerCase()]))).toBe(
        L.shade(h, new Set([L.shade(h).toLowerCase()])),
      );
    }
    for (const s of [
      '9 Nova Games',
      '9Nova',
      'Orchid Harbor Creations',
      'Studio  Name - Project X - Static Art',
      ' Zvky - Internal ',
      'Unity Training',
      'Sick Leave',
      'idle',
      '  ',
    ]) {
      // (ckey and normLevel are internal to the original module; they are covered through the pipeline tests above.)
      expect(T.slug(s)).toBe(L.slug(s));
      expect(T.compact(s)).toBe(L.compact(s));
      expect(T.key(s)).toBe(L.key(s));
      expect(T.classify(s)).toEqual(L.classify(s));
      expect(T.familyOf(s)).toBe(L.familyOf(s));
    }
    expect(T.splitProject('A Games - B - C - Animation', ['A', 'B'])).toEqual(
      L.splitProject('A Games - B - C - Animation', ['A', 'B']),
    );
    expect(T.PALETTE).toEqual(L.PALETTE);
    const { managers: _m, ...ls } = L.defaultSettings();
    const { managers: _n, ...ts } = T.defaultSettings();
    expect(ts).toEqual(ls);
  });

  it('exports every function the original engine exports', () => {
    const missing = Object.keys(L).filter((k) => !(k in T));
    expect(missing).toEqual([]);
  });
});

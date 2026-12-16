/**
 * CI-safe acceptance test on SYNTHETIC MIS workbooks (no real data): the full import pipeline
 * (ExcelJS reader → parsePlanner/parseRunning → incomingFrom → mergeImport → buildMatrix → metrics) must agree with
 * the generator's independent expectation, mirroring the structure of the private real-data reference test.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import { readWorkbook, XLSX } from '@pulse/xlsx';
import {
  FAKE_CONTACT,
  generateSyntheticMis,
  SYN_CLIENT_VARIANT,
  type SyntheticExpectation,
} from '../support/synthetic-mis.js';

describe('synthetic MIS pair → engine', () => {
  let exp: SyntheticExpectation;
  let state: C.State, M: C.Matrix, P: C.PlannerParse, inc: C.Incoming;
  beforeAll(async () => {
    const g = await generateSyntheticMis();
    exp = g.expected;
    const pw = await readWorkbook(g.planner),
      rw = await readWorkbook(g.running);
    P = C.parsePlanner(XLSX, pw);
    const R = C.parseRunning(XLSX, rw);
    const settings = C.defaultSettings();
    P.holidays.forEach((h) => settings.holidays.push(h));
    inc = C.incomingFrom(P, R, settings);
    inc.holidays = P.holidays;
    ({ state } = C.mergeImport(C.emptyState(), inc, {
      by: 'test',
      at: '2027-03-01T09:00:00Z',
      decisions: { closeMissingProjects: true },
    }));
    const end = C.addDays(inc.start, inc.days - 1);
    M = C.buildMatrix(state, { start: inc.start, end, planEnd: end });
  });

  it('finds the planner window and the red-header holiday', () => {
    expect(P.sheet).toBe('Studio Planner');
    expect(P.start).toBe(exp.start);
    expect(P.days).toBe(exp.days);
    expect(P.holidays.map((h) => h.d)).toEqual(exp.holidays);
    expect(P.junk).toHaveLength(1);
    expect(P.stats.weekendIdle).toBeGreaterThan(0);
  });

  it('per-person booked / idle / leave / training / not-booked days match the independent count', () => {
    const [from, to] = exp.period;
    expect(state.resources).toHaveLength(exp.people);
    for (const r of state.resources) {
      const x = C.metrics(M, [r.id], from, to);
      const e = exp.perPerson[r.name];
      expect({
        name: r.name,
        booked: x.alloc + x.internal,
        idle: x.idle,
        leave: x.leave,
        training: x.training,
        notBooked: x.unplanned,
        workingDays: x.workingDays,
      }).toEqual({
        name: r.name,
        booked: e.booked,
        idle: e.idle,
        leave: e.leave,
        training: e.training,
        notBooked: e.notBooked,
        workingDays: e.workingDays,
      });
    }
  });

  it('today counts match (weekends never idle; new joinee not active before joining)', () => {
    const KEY = ['off', 'booked', 'booked', 'idle', 'leave', 'training', 'notBooked', 'notActive'] as const;
    const got = { booked: 0, idle: 0, leave: 0, training: 0, notBooked: 0, notActive: 0 } as Record<
      string,
      number
    >;
    for (const r of state.resources) {
      const k = KEY[C.statusAt(M, r.id, exp.asOf).st];
      if (k !== 'off') got[k]++;
    }
    expect(got).toEqual(exp.today);
    // Saturday: everyone is Off, nobody idle
    const sat = C.addDays(exp.start, 5);
    expect(state.resources.every((r) => C.statusAt(M, r.id, sat).st === C.ST.OFF)).toBe(true);
  });

  it('merges client spelling variants and counts producer / lead projects like MIS', () => {
    expect(state.clients).toHaveLength(exp.clients);
    expect(state.clients.some((c) => c.name === SYN_CLIENT_VARIANT)).toBe(false);
    const open = state.projects.filter((p) => !['Closed', 'Completed'].includes(p.status));
    const prod: Record<string, number> = {};
    (state.settings.misOrder?.producers || []).forEach((n) => (prod[n] = 0));
    open.forEach((p) =>
      [p.producer, ...(p.coProducers || [])]
        .filter(Boolean)
        .forEach((n) => (prod[n as string] = (prod[n as string] || 0) + 1)),
    );
    expect(prod).toEqual(exp.producerProjects);
    const leads: Record<string, number> = {};
    (state.settings.misOrder?.leads || []).forEach((n) => (leads[n] = 0));
    open.forEach((p) =>
      [...new Set((p.leads || []).map((l) => l.name))].forEach((n) => (leads[n] = (leads[n] || 0) + 1)),
    );
    expect(leads).toEqual(exp.leadProjects);
  });

  it('never carries Info-sheet contact details into the engine state', () => {
    const blob = JSON.stringify({ state, info: P.info });
    for (const v of Object.values(FAKE_CONTACT)) expect(blob).not.toContain(v);
    // intern marked "INT" gets no employee id and level Intern
    const intern = state.resources.find((r) => r.name === 'Synthetic Artist 06');
    expect(intern?.empId).toBe('');
    expect(intern?.level).toBe('Intern');
  });
});

/**
 * Phase 4 screen calculations (packages/calc, re-exported by apps/web/src/lib/calc.ts) on a small synthetic studio. CI-safe: no real data.
 * Checks that the dashboard figures, the booking-grid filters and the load figures are all derived from the one
 * engine matrix and agree with each other, and the date rules: weekends and holidays, joining and exit dates,
 * leave on top of bookings, explicit idle.
 */
import { describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import {
  bkRows,
  crewLoad,
  dashboardFigures,
  horizonOf,
  isWorkIso,
  leaveRange,
  makeCalc,
  ownerLoad,
  upcomingJoiners,
  leavingSoon,
  weekStart,
  workDaysBetween,
  type BkFilter,
} from '@pulse/calc';
import type { StudioState } from '../../apps/web/src/data/studio.js';

const HOL = '2027-03-03'; // Wed
const person = (id: string, primary: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Synthetic ${id}`,
  dept: id === 'a2' ? 'Animation' : '2D',
  primary,
  level: 'L2',
  secondary: [],
  software: [],
  teams: [],
  status: 'Active',
  joining: '2026-01-01',
  ...extra,
});
const R = (id: string, s: string, e: string, t: string, more: Record<string, unknown> = {}) => ({
  id: `${id}-${s}-${t}`,
  s,
  e,
  t,
  ...more,
});

function studio(): StudioState {
  const settings = { ...C.defaultSettings(), holidays: [{ d: HOL, label: 'Synthetic Holiday' }] };
  return {
    today: '2027-03-01',
    dataVersion: 'syn',
    settings: { ...settings, disciplines: ['Static Art', 'Animation'] },
    settingsVersions: {},
    teams: [],
    users: [],
    resources: [
      person('a1', 'Concept Art'),
      person('a2', 'Animation'),
      person('a3', 'Concept Art', { exit: '2027-03-04' }),
      person('a4', 'Concept Art', { status: 'Upcoming', joining: '2027-03-08' }),
      person('a5', 'Animation'),
    ],
    clients: [{ id: 'c1', name: 'Client A', color: '#2f7d5b' }],
    projects: [
      {
        id: 'p1',
        name: 'Project One',
        clientId: 'c1',
        status: 'Active',
        producer: 'Producer One',
        coProducers: [],
        leads: [{ name: 'Lead One', discipline: 'Static Art' }],
      },
    ],
    alloc: {
      a1: [R('a1', '2027-03-01', '2027-03-12', 'client', { c: 'c1', p: 'p1' })],
      a2: [
        R('a2', '2027-03-01', '2027-03-02', 'client', { c: 'c1', p: 'p1' }),
        R('a2', '2027-03-04', '2027-03-12', 'idle'),
      ],
      a3: [R('a3', '2027-03-01', '2027-03-12', 'internal', { l: 'Internal' })],
      a4: [R('a4', '2027-03-08', '2027-03-12', 'client', { c: 'c1', p: 'p1' })],
      a5: [
        R('a5', '2027-03-01', '2027-03-12', 'client', { c: 'c1', p: 'p1' }),
        R('a5', '2027-03-01', '2027-03-05', 'leave', { lt: 'Planned Leave' }),
      ],
    },
  } as unknown as StudioState;
}

function calcAt(date: string) {
  const data = studio();
  const hz = horizonOf(data, date);
  const M = C.buildMatrix(data as unknown as C.State, hz);
  return makeCalc(data, M, date);
}
const filter = (st: string[]): BkFilter => ({
  v: 'day',
  q: '',
  dept: '',
  role: '',
  client: '',
  proj: '',
  st,
});

describe('Phase 4 calculations (synthetic studio)', () => {
  it('counts people by status on a normal working day and reconciles with the booking filters', () => {
    const c = calcAt('2027-03-02');
    const f = dashboardFigures(c);
    // a4 has not joined yet: not in the total. a3 (serving notice) still counts until the exit date.
    expect(f.total).toBe(4);
    expect(f.booked).toBe(3); // a1, a2 client work + a3 internal (booked = client + internal)
    expect(f.leave).toBe(1); // a5: leave sits on top of the booking
    expect(f.idle).toBe(0);
    expect(bkRows(c, filter(['work', 'internal']), () => '').length).toBe(f.booked);
    expect(bkRows(c, filter(['leave']), () => '').length).toBe(f.leave);
    // Leave does not delete the underlying booking.
    expect(c.data.alloc.a5!.some((x) => x.t === 'client')).toBe(true);
  });

  it('a holiday is never idle and nobody is counted as working on it', () => {
    const c = calcAt(HOL);
    expect(isWorkIso(c, HOL)).toBe(false);
    const f = dashboardFigures(c);
    expect(f.booked + f.idle + f.leave + f.training).toBe(0);
  });

  it('explicit idle, the exit date and the joining date bound each person', () => {
    const thu = dashboardFigures(calcAt('2027-03-04'));
    expect(thu.idle).toBe(1); // a2
    expect(thu.booked).toBe(2); // a1 client + a3 internal on the exit date
    const fri = dashboardFigures(calcAt('2027-03-05'));
    expect(fri.total).toBe(3); // a3 left after Thursday; a4 not joined
    const nextMon = dashboardFigures(calcAt('2027-03-08'));
    expect(nextMon.total).toBe(4); // a4 joined; a3 gone
    expect(nextMon.booked).toBe(3); // a1, a4, a5 (leave ended)
  });

  it('working days skip weekends and holidays; load % = (booked + internal) ÷ scheduled days', () => {
    const c = calcAt('2027-03-01');
    expect(workDaysBetween(c, '2027-03-01', '2027-03-07')).toBe(4);
    const artists = crewLoad(c, false, '2027-03-01', '2027-03-05');
    const a1 = artists.find((x) => x.r.id === 'a1')!;
    expect(a1.m.scheduled).toBe(4);
    expect(a1.load).toBe(1);
    const a3 = artists.find((x) => x.r.id === 'a3')!;
    expect(a3.m.scheduled).toBe(3); // Mon, Tue, Thu (holiday Wed, gone Fri)
    expect(a3.load).toBe(1); // internal work counts as booked
    const anims = crewLoad(c, true, '2027-03-01', '2027-03-05');
    const a2 = anims.find((x) => x.r.id === 'a2')!;
    expect(a2.load).toBe(0.5); // 2 booked of 4 scheduled (idle Thu, Fri)
  });

  it('producer and lead project counts come from open projects', () => {
    const c = calcAt('2027-03-02');
    expect(ownerLoad(c, true).rows.map((r) => [r.n, r.ps.length])).toEqual([['Producer One', 1]]);
    expect(ownerLoad(c, false).rows.map((r) => [r.n, r.ps.length])).toEqual([['Lead One', 1]]);
  });

  it('upcoming joiners and people serving notice are listed', () => {
    const c = calcAt('2027-03-01');
    expect(upcomingJoiners(c).map((x) => x.id)).toContain('a4');
    expect(leavingSoon(c).map((x) => x.id)).toContain('a3');
  });

  it('date helpers: week start, leave range and the matrix horizon', () => {
    const c = calcAt('2027-03-04');
    expect(weekStart('2027-03-04')).toBe('2027-03-01');
    const [a, b] = leaveRange(c, { range: 'month' });
    expect(a <= '2027-03-04' && b >= '2027-03-04').toBe(true);
    const hz = horizonOf(studio(), '2030-01-01');
    expect(hz.start <= '2027-03-01').toBe(true);
    expect(hz.end >= '2030-01-01').toBe(true);
  });
});

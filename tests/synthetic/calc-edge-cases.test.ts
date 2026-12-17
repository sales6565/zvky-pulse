/**
 * Phase 7 calculation edge cases on the verbatim engine (@pulse/core) and the screen module (@pulse/calc), with
 * synthetic people only. Every expectation follows the documented rules (handoff doc 04 as recorded in CLAUDE.md
 * and DECISIONS): weekends/holidays are never idle and never count as working days; joining and exit dates bound
 * availability (X3/X4); an inactive person without an exit date is not active at all; leave sits on top of work;
 * half-day leave keeps the day's work status (B-11, v1); partial allocations within 100 % are not double
 * bookings; the studio date follows the studio time zone. Nothing here changes the engine or the baseline.
 */
import { describe, expect, it } from 'vitest';
import * as C from '@pulse/core';
import { OPEN, monthBounds, weekStart } from '@pulse/calc';
import { studioToday } from '../../apps/server/src/services/booking-plan.js';

const { ST } = C;
type R = C.Range;
const rng = (id: string, s: string, e: string, t: R['t'], more: Partial<R> = {}): R =>
  ({ id, s, e, t, ...more }) as R;
const person = (id: string, more: Record<string, unknown> = {}) =>
  ({
    id,
    name: `Synthetic ${id}`,
    status: 'Active',
    primary: 'Concept Art',
    ...more,
  }) as unknown as C.Resource;

function state(resources: C.Resource[], alloc: Record<string, R[]>, holidays: string[] = []): C.State {
  return {
    ...C.emptyState(),
    settings: { ...C.defaultSettings(), holidays: holidays.map((d) => ({ d, label: 'Synthetic holiday' })) },
    resources,
    alloc,
  };
}
const statusOn = (s: C.State, id: string, iso: string, h?: { start: string; end: string }) =>
  C.statusAt(C.buildMatrix(s, h), id, iso).st;

describe('calendar boundaries', () => {
  it('leap day is an ordinary working day; February has 29 days in 2028 and 28 in 2027', () => {
    expect(monthBounds('2028-02-10')).toEqual(['2028-02-01', '2028-02-29']);
    expect(monthBounds('2027-02-10')).toEqual(['2027-02-01', '2027-02-28']);
    const s = state([person('p')], { p: [rng('b', '2028-02-28', '2028-03-01', 'client', { c: 'c1' })] });
    const M = C.buildMatrix(s);
    expect(C.statusAt(M, 'p', '2028-02-29').st).toBe(ST.WORK); // Tuesday
    const m = C.metrics(M, ['p'], '2028-02-28', '2028-03-01');
    expect(m.calendar).toBe(3);
    expect(m.workingDays).toBe(3);
    expect(m.alloc).toBe(3);
  });

  it('a booking across the year end counts only the working days on each side', () => {
    // Thu 30 Dec 2027 … Mon 3 Jan 2028: Sat/Sun are off even though the booking covers them.
    const s = state([person('p')], { p: [rng('b', '2027-12-30', '2028-01-03', 'client', { c: 'c1' })] });
    const M = C.buildMatrix(s);
    expect(C.statusAt(M, 'p', '2028-01-01').st).toBe(ST.OFF);
    expect(C.statusAt(M, 'p', '2028-01-02').st).toBe(ST.OFF);
    expect(C.statusAt(M, 'p', '2028-01-03').st).toBe(ST.WORK);
    const m = C.metrics(M, ['p'], '2027-12-30', '2028-01-03');
    expect([m.calendar, m.workingDays, m.alloc, m.scheduled]).toEqual([5, 3, 3, 3]);
  });

  it('weeks start on Monday across month and year boundaries', () => {
    expect(weekStart('2028-01-02')).toBe('2027-12-27'); // Sunday → previous Monday
    expect(weekStart('2028-03-01')).toBe('2028-02-28');
    expect(weekStart('2027-03-01')).toBe('2027-03-01');
  });

  it('the studio date follows the studio time zone, including at the year boundary', () => {
    // 19:00 UTC on 31 Dec is 00:30 on 1 Jan in India: already the new year in the studio.
    expect(studioToday('Asia/Kolkata', new Date('2026-12-31T19:00:00Z'))).toBe('2027-01-01');
    expect(studioToday('Asia/Kolkata', new Date('2026-12-31T18:29:00Z'))).toBe('2026-12-31');
    expect(studioToday('UTC', new Date('2026-12-31T19:00:00Z'))).toBe('2026-12-31');
    // Leap-day boundary.
    expect(studioToday('Asia/Kolkata', new Date('2028-02-28T18:45:00Z'))).toBe('2028-02-29');
  });
});

describe('weekends and holidays are never idle and never working days', () => {
  const HOL = '2027-03-03'; // Wednesday
  const s = state([person('p')], { p: [rng('i', '2027-03-01', '2027-03-07', 'idle')] }, [HOL]);
  const M = C.buildMatrix(s);
  it('explicit idle over a holiday and a weekend leaves those days off', () => {
    expect(C.statusAt(M, 'p', '2027-03-02').st).toBe(ST.IDLE);
    expect(C.statusAt(M, 'p', HOL).st).toBe(ST.OFF);
    expect(C.statusAt(M, 'p', '2027-03-06').st).toBe(ST.OFF);
    expect(C.statusAt(M, 'p', '2027-03-07').st).toBe(ST.OFF);
    const m = C.metrics(M, ['p'], '2027-03-01', '2027-03-07');
    expect([m.workingDays, m.idle, m.scheduled]).toEqual([4, 4, 4]);
  });
  it('an unplanned working day is available but not idle', () => {
    const t = state([person('q')], { q: [] });
    const h = { start: '2027-03-01', end: '2027-03-05' };
    expect(statusOn(t, 'q', '2027-03-02', h)).toBe(ST.UNPLANNED);
    const m = C.metrics(C.buildMatrix(t, h), ['q'], '2027-03-01', '2027-03-05');
    expect([m.idle, m.unplanned, m.available]).toEqual([0, 5, 0]);
  });
});

describe('joining and exit dates (X3, X4) and inactive people', () => {
  const h = { start: '2027-03-01', end: '2027-03-31' };
  const work = (id: string) => [rng(`${id}-w`, '2027-03-01', '2027-03-31', 'client', { c: 'c1' })];
  const s = state(
    [
      person('upcoming', { status: 'Upcoming', joining: '2027-03-10' }),
      person('leaving', { status: 'Inactive', exit: '2027-03-19' }),
      person('left', { status: 'Inactive' }),
    ],
    { upcoming: work('upcoming'), leaving: work('leaving'), left: work('left') },
  );
  const M = C.buildMatrix(s, h);
  it('an upcoming person is not active before joining and works from the joining day', () => {
    expect(C.statusAt(M, 'upcoming', '2027-03-09').st).toBe(ST.NA);
    expect(C.statusAt(M, 'upcoming', '2027-03-10').st).toBe(ST.WORK);
  });
  it('a person serving notice works up to and including the exit date, not after', () => {
    expect(C.statusAt(M, 'leaving', '2027-03-19').st).toBe(ST.WORK);
    expect(C.statusAt(M, 'leaving', '2027-03-22').st).toBe(ST.NA);
  });
  it('an inactive person without an exit date counts nowhere, and capacity excludes not-active days', () => {
    expect(C.statusAt(M, 'left', '2027-03-02').st).toBe(ST.NA);
    const m = C.metrics(M, ['upcoming', 'leaving', 'left'], '2027-03-01', '2027-03-31');
    // upcoming: 10–31 Mar = 16 working days; leaving: 1–19 Mar = 15 working days; left: 0.
    expect(m.scheduled).toBe(31);
    expect(m.alloc).toBe(31);
  });
});

describe('priorities, leave, training and partial allocations', () => {
  const D = '2027-03-02';
  const one = (ranges: R[]) => statusOn(state([person('p')], { p: ranges }), 'p', D);
  it('leave sits on top of client work without removing it', () => {
    const ranges = [rng('w', D, D, 'client', { c: 'c1' }), rng('l', D, D, 'leave', { lt: 'Planned Leave' })];
    expect(one(ranges)).toBe(ST.LEAVE);
    expect(ranges.filter((r) => r.t === 'client')).toHaveLength(1);
  });
  it("half-day leave keeps the day's work status in v1 (B-11)", () => {
    expect(one([rng('w', D, D, 'client', { c: 'c1' }), rng('l', D, D, 'leave', { lt: 'Half Day' })])).toBe(
      ST.WORK,
    );
  });
  it('overlapping leave ranges count the day once', () => {
    const s = state([person('p')], {
      p: [rng('l1', '2027-03-01', '2027-03-03', 'leave'), rng('l2', '2027-03-02', '2027-03-05', 'leave')],
    });
    const m = C.metrics(C.buildMatrix(s), ['p'], '2027-03-01', '2027-03-05');
    expect(m.leave).toBe(5);
  });
  it('client work outranks internal, training and idle; training outranks idle', () => {
    expect(one([rng('i', D, D, 'idle'), rng('t', D, D, 'training', { l: 'Course' })])).toBe(ST.TRAINING);
    expect(one([rng('t', D, D, 'training', { l: 'Course' }), rng('w', D, D, 'client', { c: 'c1' })])).toBe(
      ST.WORK,
    );
    expect(one([rng('n', D, D, 'internal', { l: 'R&D' }), rng('i', D, D, 'idle')])).toBe(ST.INTERNAL);
  });
  it('partial allocations up to 100 % are not a double booking; above 100 % are flagged', () => {
    const mk = (a: number, b: number) =>
      C.buildMatrix(
        state([person('p')], {
          p: [rng('a', D, D, 'client', { c: 'c1', pct: a }), rng('b', D, D, 'client', { c: 'c2', pct: b })],
        }),
      ).rows.p!.multi[0];
    expect(mk(50, 50)).toBe(0);
    expect(mk(60, 60)).toBe(1);
  });
});

describe('projects and clients that take no new work', () => {
  it('closed, completed and archived projects are not open; starting-soon and on-hold are', () => {
    expect(OPEN({ status: 'Closed', archived: false })).toBe(false);
    expect(OPEN({ status: 'Completed', archived: false })).toBe(false);
    expect(OPEN({ status: 'Active', archived: true })).toBe(false);
    expect(OPEN({ status: 'Starting soon', archived: false })).toBe(true);
    expect(OPEN({ status: 'On hold', archived: false })).toBe(true);
  });
  it('historical bookings on a closed project still count on the days they cover', () => {
    const s = state([person('p')], {
      p: [rng('h', '2027-01-04', '2027-01-08', 'client', { c: 'c1', p: 'closed-project' })],
    });
    expect(C.metrics(C.buildMatrix(s), ['p'], '2027-01-04', '2027-01-08').alloc).toBe(5);
  });
});

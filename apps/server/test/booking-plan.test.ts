/** Unit tests for the pure booking planner: change detection, studio date, eligibility and assess() rules. */
import { describe, expect, it } from 'vitest';
import type { Range } from '@pulse/core';
import { isMeaningfulReason, type Subject } from '@pulse/shared';
import { AppError } from '../src/errors.js';
import {
  assess,
  employmentProblem,
  firstChangedDay,
  splitRange,
  studioToday,
  type PersonChange,
} from '../src/services/booking-plan.js';

const r = (id: string, s: string, e: string, extra: Partial<Range> = {}): Range => ({
  id,
  s,
  e,
  t: 'client',
  c: 'c-a',
  p: 'p-a',
  pct: 100,
  ...extra,
});
const person = {
  id: 'r-x',
  name: 'Person X',
  status: 'Active',
  joining: '2026-01-01',
  exit: null,
  teams: ['2D'],
};

describe('studio date (B-27)', () => {
  it('uses the studio time zone, not UTC', () => {
    // 19:00 UTC on 9 March is 00:30 on 10 March in Asia/Kolkata.
    expect(studioToday('Asia/Kolkata', new Date('2027-03-09T19:00:00Z'))).toBe('2027-03-10');
    expect(studioToday('Asia/Kolkata', new Date('2027-03-09T18:29:59Z'))).toBe('2027-03-09');
    expect(studioToday('UTC', new Date('2027-03-09T19:00:00Z'))).toBe('2027-03-09');
  });
});

describe('firstChangedDay', () => {
  it('ignores id and order changes that mean the same thing day by day', () => {
    expect(
      firstChangedDay([r('a', '2027-03-01', '2027-03-10')], [r('b', '2027-03-01', '2027-03-10')]),
    ).toBeNull();
  });
  it('finds the earliest day whose bookings differ', () => {
    expect(firstChangedDay([r('a', '2027-03-01', '2027-03-31')], [r('a', '2027-03-01', '2027-03-25')])).toBe(
      '2027-03-26',
    );
    expect(firstChangedDay([r('a', '2027-03-01', '2027-03-31')], [r('a', '2027-02-27', '2027-03-31')])).toBe(
      '2027-02-27',
    );
    expect(
      firstChangedDay(
        [r('a', '2027-03-01', '2027-03-05')],
        [r('a', '2027-03-01', '2027-03-05', { note: 'x' })],
      ),
    ).toBe('2027-03-01');
  });
});

describe('employment window (X3, X4)', () => {
  it('bounds bookings by joining and exit dates; refuses leavers without an exit date', () => {
    expect(employmentProblem({ ...person, joining: '2027-04-01' }, '2027-03-31', '2027-04-02')).toMatch(
      /joins/,
    );
    expect(employmentProblem({ ...person, joining: '2027-04-01' }, '2027-04-01', '2027-04-02')).toBeNull();
    expect(
      employmentProblem({ ...person, status: 'Inactive', exit: '2027-03-20' }, '2027-03-20', '2027-03-20'),
    ).toBeNull();
    expect(
      employmentProblem({ ...person, status: 'Inactive', exit: '2027-03-20' }, '2027-03-20', '2027-03-21'),
    ).toMatch(/leaves/);
    expect(employmentProblem({ ...person, status: 'Inactive' }, '2027-03-01', '2027-03-01')).toMatch(/left/);
  });
});

describe('splitRange', () => {
  it('keeps the first id and gives new ids to the other parts', () => {
    let n = 0;
    const parts = splitRange(r('a', '2027-03-01', '2027-03-31'), '2027-03-10', '2027-03-20', () => `n${++n}`);
    expect(parts.map((p) => `${p.id}:${p.s}-${p.e}`)).toEqual([
      'a:2027-03-01-2027-03-09',
      'n1:2027-03-10-2027-03-20',
      'n2:2027-03-21-2027-03-31',
    ]);
  });
});

describe('assess', () => {
  const producer: Subject = { role: 'producer', projectIds: ['p-a'] };
  const base = { today: '2027-03-10', lockPast: true, workProposal: true };
  const change = (before: Range[], after: Range[], extra: Partial<PersonChange> = {}): PersonChange => ({
    person,
    before,
    after,
    conflicts: [],
    ...extra,
  });
  const code = (f: () => unknown) => {
    try {
      f();
      return 'ok';
    } catch (e) {
      return (e as AppError).code;
    }
  };

  it('allows a future booking on an assigned project without confirmation', () => {
    expect(
      code(() =>
        assess({ ...base, subject: producer, changes: [change([], [r('n', '2027-03-15', '2027-03-19')])] }),
      ),
    ).toBe('ok');
  });
  it('refuses past dates for producers and needs a reason from MIS', () => {
    const c = [change([], [r('n', '2027-03-08', '2027-03-19')])];
    expect(code(() => assess({ ...base, subject: producer, changes: c }))).toBe('PAST_LOCKED');
    expect(code(() => assess({ ...base, subject: { role: 'mis' }, changes: c, confirm: true }))).toBe(
      'NEEDS_CONFIRMATION',
    );
    expect(
      code(() =>
        assess({
          ...base,
          subject: { role: 'mis' },
          changes: c,
          confirm: true,
          reason: 'Late correction of the plan',
        }),
      ),
    ).toBe('ok');
    expect(
      code(() => assess({ ...base, lockPast: false, subject: producer, changes: c, confirm: true })),
    ).toBe('ok');
  });
  it('treats cutting idle as no edit of anyone’s booking (idle always yields)', () => {
    const idle = r('i', '2027-03-15', '2027-03-19', { t: 'idle', c: undefined, p: undefined });
    expect(
      code(() =>
        assess({
          ...base,
          subject: producer,
          changes: [change([idle], [r('n', '2027-03-15', '2027-03-19')])],
        }),
      ),
    ).toBe('ok');
  });
  it('offers only the conflict choices the user may make', () => {
    const existing = r('o', '2027-03-15', '2027-03-19', { p: 'p-other' });
    const c = [change([existing], [existing, r('n', '2027-03-15', '2027-03-19')], { conflicts: [existing] })];
    expect(code(() => assess({ ...base, subject: producer, changes: c }))).toBe('FORBIDDEN');
    let plan: unknown;
    try {
      assess({ ...base, subject: { role: 'admin' }, changes: c });
    } catch (e) {
      plan = (e as AppError).details;
    }
    expect((plan as { needs: { modes: string[] } }).needs.modes).toEqual(['replace', 'double']);
  });
  it('requires a meaningful reason for overrides', () => {
    expect(isMeaningfulReason('ok')).toBe(false);
    expect(isMeaningfulReason('..........')).toBe(false);
    expect(isMeaningfulReason('Client asked for overlap')).toBe(true);
  });
});

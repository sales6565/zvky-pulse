/**
 * Unit tests pinning the documented business rules (handoff doc 04) on small synthetic cases.
 * These complement the private equivalence/reference tests and run in CI.
 */
import { describe, expect, it } from 'vitest';
import * as C from '../src/index.js';

const res = (id: string, extra: Partial<C.Resource> = {}): C.Resource => ({
  id,
  name: id,
  secondary: [],
  software: [],
  status: 'Active',
  ...extra,
});
const mk = (
  alloc: Record<string, C.Range[]>,
  resources = Object.keys(alloc).map((id) => res(id)),
  holidays: C.Holiday[] = [],
): C.State => ({ ...C.emptyState(), settings: { ...C.defaultSettings(), holidays }, resources, alloc });
// Week of Mon 2027-03-01 .. Sun 2027-03-07
const MON = '2027-03-01',
  TUE = '2027-03-02',
  WED = '2027-03-03',
  THU = '2027-03-04',
  FRI = '2027-03-05',
  SAT = '2027-03-06',
  SUN = '2027-03-07';

describe('dates and strings', () => {
  it('converts ISO dates, Excel serials and formats', () => {
    expect(C.n2iso(C.iso2n('2026-12-14'))).toBe('2026-12-14');
    expect(C.n2iso(C.serial2n(46370))).toBe('2026-12-14');
    expect(C.dow(C.iso2n(MON))).toBe(1);
    expect(C.fmt('2026-12-14', { wd: 1, y: 1 })).toBe('Mon 14 Dec 2026');
    expect(C.fmt('')).toBe('—');
  });
  it('normalises names', () => {
    expect(C.clean('  a  b  ')).toBe('a b');
    expect(C.compact('Blue Harbor - X')).toBe('blueharborx');
    // Same as the original engine: accents decompose (NFKD) and the combining marks become separators.
    expect(C.slug('Ünïcode Name!')).toBe('u-ni-code-name');
    expect(C.slug('Blue Harbor Studios')).toBe('blue-harbor-studios');
  });
  it('setIdGenerator makes ids deterministic and can be reset', () => {
    let n = 0;
    C.setIdGenerator((p) => `${p}-${++n}`);
    expect(C.uid('a')).toBe('a-1');
    C.setIdGenerator(null);
    expect(C.uid('a')).toMatch(/^a-[0-9a-z]+$/);
  });
});

describe('cell classification (doc 04 §3)', () => {
  it.each([
    [null, null],
    ['', null],
    [5, { t: 'junk', l: '5' }],
    ['Idle', { t: 'idle' }],
    ['  IDLE ', { t: 'idle' }],
    ['Sick Leave', { t: 'leave' }],
    ['Unity Training', { t: 'training', l: 'Unity Training' }],
    ['Zvky - Portfolio', { t: 'internal', l: 'Zvky - Portfolio' }],
    ['internal tools', { t: 'internal', l: 'internal tools' }],
    ['Client Portfolio Work', { t: 'internal', l: 'Client Portfolio Work' }],
    ['Blue Harbor', { t: 'client', l: 'Blue Harbor' }],
  ])('%j → %j', (input, out) => expect(C.classify(input)).toEqual(out));
});

describe('client matching (doc 04 §4)', () => {
  it('merges company spelling variants', () => {
    expect(C.ckey('9 Nova Games')).toBe(C.ckey('9Nova'));
    expect(C.ckey('Acme Creations')).toBe(C.ckey('Acme'));
  });
  it('splits Client - Project on the longest known client prefix', () => {
    expect(C.splitProject('Alpha Games - Beta - Gamma Theme', ['Alpha', 'Beta'])).toEqual({
      client: 'Alpha',
      project: 'Beta - Gamma Theme',
      known: true,
    });
    expect(C.splitProject('Unknown - Thing', ['Alpha'])).toEqual({
      client: 'Unknown',
      project: 'Thing',
      known: false,
    });
  });
  it('normalises levels (doc 05)', () => {
    expect(C.normLevel('Mid', { designation: 'Intern Artist', seniority: '' })).toBe('Intern');
    expect(C.normLevel('Mid', { designation: 'Artist', seniority: 'Supervisor' })).toBe('Lead');
    expect(C.normLevel('Mid', null)).toBe('Mid-Level');
    expect(C.normLevel('', null)).toBe('Mid-Level');
  });
});

describe('day matrix (doc 04 §1–2)', () => {
  it('weekends and holidays are Off and never idle, even if an idle range covers them', () => {
    const st = mk({ a: [{ s: MON, e: SUN, t: 'idle' }] }, undefined, [{ d: WED, label: 'Holiday' }]);
    const M = C.buildMatrix(st, { start: MON, end: SUN });
    expect([MON, TUE, WED, THU, FRI, SAT, SUN].map((d) => C.statusAt(M, 'a', d).st)).toEqual([
      3, 3, 0, 3, 3, 0, 0,
    ]);
    expect(C.metrics(M, ['a'], MON, SUN)).toMatchObject({ workingDays: 4, scheduled: 4, idle: 4 });
  });
  it('leave sits on top of a booking; half-day leave does not change the status', () => {
    const st = mk({
      a: [
        { s: MON, e: FRI, t: 'client', c: 'c1' },
        { s: TUE, e: TUE, t: 'leave' },
        { s: WED, e: WED, t: 'leave', lt: 'Half Day' },
      ],
    });
    const M = C.buildMatrix(st, { start: MON, end: FRI });
    expect([MON, TUE, WED].map((d) => C.statusAt(M, 'a', d).st)).toEqual([C.ST.WORK, C.ST.LEAVE, C.ST.WORK]);
  });
  it('priority leave > client > internal > training > idle; double booking over 100% is flagged', () => {
    const st = mk({
      a: [
        { s: MON, e: MON, t: 'training' },
        { s: MON, e: MON, t: 'internal', l: 'x' },
      ],
      b: [
        { s: MON, e: MON, t: 'client', c: 'c1' },
        { s: MON, e: MON, t: 'client', c: 'c2' },
      ],
      d: [
        { s: MON, e: MON, t: 'client', c: 'c1', pct: 50 },
        { s: MON, e: MON, t: 'client', c: 'c2', pct: 50 },
      ],
    });
    const M = C.buildMatrix(st, { start: MON, end: FRI });
    expect(C.statusAt(M, 'a', MON).st).toBe(C.ST.INTERNAL);
    expect(C.statusAt(M, 'b', MON)).toMatchObject({ st: C.ST.WORK, multi: 1 });
    expect(C.statusAt(M, 'd', MON)).toMatchObject({ multi: 0 });
  });
  it('not active before joining / after exit; unplanned days are available but not idle', () => {
    const st = mk({ a: [] }, [res('a', { joining: WED }), res('x', { exit: TUE })]);
    const M = C.buildMatrix(st, { start: MON, end: FRI });
    expect([MON, WED].map((d) => C.statusAt(M, 'a', d).st)).toEqual([C.ST.NA, C.ST.UNPLANNED]);
    expect(C.statusAt(M, 'x', WED).st).toBe(C.ST.NA);
    expect(C.metrics(M, ['a'], MON, FRI)).toMatchObject({
      scheduled: 3,
      unplanned: 3,
      idle: 0,
      available: 0,
    });
  });
  it('availability: booking end and first free day', () => {
    const st = mk({
      a: [
        { s: MON, e: WED, t: 'client', c: 'c1' },
        { s: THU, e: FRI, t: 'idle' },
      ],
    });
    const M = C.buildMatrix(st, { start: MON, end: '2027-03-12' });
    expect(C.availability(M, 'a', MON)).toMatchObject({ allocEnd: WED, freeFrom: THU, cur: C.ST.WORK });
  });
});

describe('allocation (doc 04 §7)', () => {
  const base: C.Range[] = [{ id: 'x', s: MON, e: FRI, t: 'client', c: 'c1', src: 'mis' }];
  it('detects conflicts with overlapping work unless percentages fit in 100%', () => {
    const st = mk({ a: base });
    expect(C.findConflicts(st, 'a', { s: WED, e: WED, t: 'client', c: 'c2' })).toHaveLength(1);
    expect(C.findConflicts(st, 'a', { s: WED, e: WED, t: 'leave' })).toHaveLength(0);
    const half = mk({ a: [{ ...base[0], pct: 50 }] });
    expect(C.findConflicts(half, 'a', { s: WED, e: WED, t: 'client', c: 'c2', pct: 50 })).toHaveLength(0);
  });
  it('replace cuts the overlap; double keeps both; plain only cuts idle', () => {
    const prop: C.Range = { id: 'n', s: TUE, e: WED, t: 'client', c: 'c2' };
    expect(C.applyAllocation(base, prop, 'replace').map((r) => [r.s, r.e, r.c])).toEqual([
      [MON, MON, 'c1'],
      [TUE, WED, 'c2'],
      [THU, FRI, 'c1'],
    ]);
    expect(C.applyAllocation(base, prop, 'double')).toHaveLength(2);
    const idle: C.Range[] = [{ id: 'i', s: MON, e: FRI, t: 'idle' }];
    expect(C.applyAllocation(idle, prop, 'plain').map((r) => [r.t, r.s, r.e])).toEqual([
      ['idle', MON, MON],
      ['client', TUE, WED],
      ['idle', THU, FRI],
    ]);
  });
  it('training replaces work in its dates; leave is added on top and deleting it restores the booking', () => {
    const t = C.applyAllocation(base, { id: 't', s: WED, e: WED, t: 'training', l: 'Course' }, 'plain');
    expect(t.map((r) => r.t)).toEqual(['client', 'training', 'client']);
    const withLeave = C.applyAllocation(base, { id: 'l', s: WED, e: WED, t: 'leave' }, 'plain');
    expect(withLeave).toHaveLength(2);
    expect(withLeave.filter((r) => r.id !== 'l')).toEqual(base);
  });
  it('normalizeRanges: idle yields to everything except leave', () => {
    const out = C.normalizeRanges([
      { s: MON, e: FRI, t: 'idle' },
      { s: WED, e: WED, t: 'leave' },
      { s: TUE, e: TUE, t: 'training' },
    ]);
    expect(out.map((r) => [r.t, r.s, r.e])).toEqual([
      ['idle', MON, MON],
      ['training', TUE, TUE],
      ['leave', WED, WED],
      ['idle', WED, FRI],
    ]);
  });
});

describe('colours (doc 04 §10)', () => {
  it('chooses readable text and shades', () => {
    expect(C.textOn('#FFFFFF')).toBe('#1C2230');
    expect(C.textOn('#8E1216')).toBe('#FFFFFF');
    expect(C.shade('#3E5BD8')).not.toBe('#3E5BD8');
  });
  it('assigns palette colours by usage and family shades', () => {
    const cl: C.Client[] = [
      { id: '1', name: 'Zed - One', color: '' },
      { id: '2', name: 'Zed - Two', color: '' },
      { id: '3', name: 'Other', color: '' },
    ];
    C.assignColors(cl, { 'Zed - One': 10, Other: 5 });
    expect(cl[0].color).toBe(C.PALETTE[0]);
    expect(cl[2].color).toBe(C.PALETTE[1]);
    expect(cl[1].color).toBe(
      C.shade(C.PALETTE[0], new Set([C.PALETTE[0].toLowerCase(), C.PALETTE[1].toLowerCase()])),
    );
  });
});

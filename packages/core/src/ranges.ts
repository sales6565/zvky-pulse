// Ported verbatim from prototype PulseCore (app.js): runsFromCells, mkIsWork, subtract, normalizeRanges.
import { dow, iso2n, n2iso } from './dates.js';
import { uid } from './strings.js';
import type { CellClass } from './classify.js';
import type { Range, Settings } from './types.js';

export interface Run { k: string; t: CellClass['t']; l?: string; s: number; e: number }

export function runsFromCells(cells: (CellClass | null)[], startN: number, isWork: (n: number) => boolean): Run[] {
  // isWork(n): true if working day. Non-working days with blank/idle are transparent.
  const runs: Run[] = []; let cur: Run | null = null;
  for (let i = 0; i < cells.length; i++) {
    const n = startN + i, c = cells[i], working = isWork(n);
    if (!working && (!c || c.t === 'idle')) continue;
    if (!c) { cur = null; continue; }
    const k = c.t + '|' + (c.l || '');
    if (cur && cur.k === k) cur.e = n; else { cur = { k, t: c.t, l: c.l, s: n, e: n }; runs.push(cur); }
  }
  return runs;
}

export function mkIsWork(settings: Pick<Settings, 'workDays' | 'holidays'>): (n: number) => boolean {
  const wd = new Set(settings.workDays); const hol = new Set((settings.holidays || []).map((h) => h.d));
  const cache = new Map<number, boolean>();
  return (n) => { let v = cache.get(n); if (v === undefined) { v = wd.has(dow(n)) && !hol.has(n2iso(n)); cache.set(n, v); } return v; };
}

/** A range whose s/e are day numbers instead of ISO strings (internal to interval arithmetic). */
export type NumRange = Omit<Range, 's' | 'e'> & { s: number; e: number };

// Interval subtraction on inclusive day-number ranges
export function subtract<T extends { s: number; e: number; id?: string }>(r: T, s: number, e: number): T[] {
  if (e < r.s || s > r.e) return [r];
  const out: T[] = [];
  if (r.s < s) out.push({ ...r, e: s - 1 });
  if (r.e > e) out.push({ ...r, s: e + 1 });
  return out.map((x, i) => (i === 0 ? x : { ...x, id: uid('a') }));
}
export const WORK = new Set(['client', 'internal']);

/** normalize a resource's ranges: idle ranges yield to anything else, empty ranges drop */
export function normalizeRanges(ranges: Range[]): Range[] {
  type R = Range & { _s: number; _e: number };
  const N: R[] = ranges.map((r) => ({ ...r, _s: iso2n(r.s), _e: iso2n(r.e) }));
  let idle = N.filter((r) => r.t === 'idle'); const other = N.filter((r) => r.t !== 'idle');
  for (const o of other) { if (o.t === 'leave') continue; const next: R[] = []; for (const i of idle) next.push(...subtract({ ...i, s: i._s, e: i._e } as unknown as R & { s: number; e: number }, o._s, o._e).map((x) => ({ ...x, _s: x.s as unknown as number, _e: x.e as unknown as number }))); idle = next; }
  return other.concat(idle).filter((r) => r._e >= r._s).map((r) => { const o: Partial<R> & Range = { ...r, s: n2iso(r._s), e: n2iso(r._e) }; delete o._s; delete o._e; return o as Range; }).sort((a, b) => a.s < b.s ? -1 : a.s > b.s ? 1 : 0);
}

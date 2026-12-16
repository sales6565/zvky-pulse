// Ported verbatim from prototype PulseCore (app.js): findConflicts, applyAllocation. Handoff doc 04 §7.
// NOTE (discrepancy X1): internal bookings are treated as work here (conflict dialog / double booking),
// unlike the written spec. Kept as-is pending an owner decision.
import { iso2n, n2iso } from './dates.js';
import { normalizeRanges, subtract, WORK } from './ranges.js';
import { uid } from './strings.js';
import type { Range, State } from './types.js';

export type AllocationMode = 'replace' | 'double' | 'plain';

/** Check a proposed allocation for conflicts. Returns overlapping ranges. */
export function findConflicts(state: State, rid: string, prop: Range, ignoreId?: string): Range[] {
  if (prop.t === 'leave') return [];
  const s = prop.s, e = prop.e;
  return (state.alloc[rid] || []).filter((a) => a.id !== ignoreId && a.s <= e && a.e >= s && a.t !== 'leave' && a.t !== 'idle' && (WORK.has(prop.t) ? WORK.has(a.t) : true) && !(WORK.has(prop.t) && WORK.has(a.t) && (a.pct || 100) + (prop.pct || 100) <= 100));
}
/** Apply allocation. mode: 'replace' (cut overlapping), 'double' (keep both), 'plain' */
export function applyAllocation(ranges: Range[], prop: Range, mode: AllocationMode, ignoreId?: string): Range[] {
  let list = ranges.filter((a) => a.id !== ignoreId);
  if (prop.t === 'leave') { list.push({ ...prop, id: prop.id || uid('a') }); return normalizeRanges(list); }
  const s = iso2n(prop.s), e = iso2n(prop.e);
  const replaceTypes = WORK.has(prop.t) ? (mode === 'replace' ? ['client', 'internal', 'training', 'idle'] : ['idle']) : ['client', 'internal', 'training', 'idle'];
  list = list.flatMap((a) => {
    if (!replaceTypes.includes(a.t)) return [a];
    if (mode === 'double' && WORK.has(a.t)) return [a];
    return subtract({ ...a, s: iso2n(a.s), e: iso2n(a.e) }, s, e).map((x) => ({ ...x, s: n2iso(x.s), e: n2iso(x.e) }) as Range);
  });
  list.push({ ...prop, id: prop.id || uid('a') });
  return normalizeRanges(list);
}

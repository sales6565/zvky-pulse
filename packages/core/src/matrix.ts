 
// Ported verbatim from prototype PulseCore (app.js): day matrix & analytics. Handoff doc 04 §1, §5–7.
import { iso2n, n2iso, DAY } from './dates.js';
import { mkIsWork, WORK } from './ranges.js';
import type { Range, State } from './types.js';

// codes: 0 off, 1 client work, 2 internal, 3 idle, 4 leave, 5 training, 6 unplanned, 7 not active
export const ST = { OFF: 0, WORK: 1, INTERNAL: 2, IDLE: 3, LEAVE: 4, TRAINING: 5, UNPLANNED: 6, NA: 7 } as const;
export const ST_NAME = ['Off', 'Working', 'Internal', 'Idle', 'Leave', 'Training', 'Unplanned', 'Not active'];

export interface MatrixRow { st: Uint8Array; ref: (Range | null)[]; multi: Uint8Array; extra: Record<number, Range[]> }
export interface Matrix { min: number; n: number; off: Uint8Array; rows: Record<string, MatrixRow>; planEnd: number }

export function buildMatrix(state: State, horizon?: { start: string; end: string; planEnd?: string }): Matrix {
  const isWork = mkIsWork(state.settings);
  let min = Infinity, max = -Infinity;
  for (const id in state.alloc) for (const a of state.alloc[id]) { min = Math.min(min, iso2n(a.s)); max = Math.max(max, iso2n(a.e)); }
  if (horizon) { min = Math.min(min, iso2n(horizon.start)); max = Math.max(max, iso2n(horizon.end)); }
  if (!isFinite(min)) { const t = Math.floor(Date.now() / DAY); min = t - 30; max = t + 90; }
  const n = max - min + 1;
  const off = new Uint8Array(n); for (let i = 0; i < n; i++) off[i] = isWork(min + i) ? 0 : 1;
  const rows: Record<string, MatrixRow> = {};
  const planEnd = horizon && horizon.planEnd ? iso2n(horizon.planEnd) : max;
  for (const r of state.resources) {
    const st = new Uint8Array(n); const ref: (Range | null)[] = new Array(n).fill(null); const multi = new Uint8Array(n); const extra: Record<number, Range[]> = {};
    const j0 = r.joining ? iso2n(r.joining) - min : -Infinity; const x0 = r.exit ? iso2n(r.exit) - min : Infinity;
    const inactive = r.status === 'Inactive' && !r.exit;
    for (let i = 0; i < n; i++) st[i] = off[i] ? ST.OFF : (i < j0 || i > x0 || inactive ? ST.NA : ST.UNPLANNED);
    const pri: Record<string, number> = { leave: 6, client: 5, internal: 4, training: 2, idle: 1 };
    const code: Record<string, number> = { client: ST.WORK, internal: ST.INTERNAL, leave: ST.LEAVE, training: ST.TRAINING, idle: ST.IDLE };
    for (const a of state.alloc[r.id] || []) {
      const s = Math.max(0, iso2n(a.s) - min), e = Math.min(n - 1, iso2n(a.e) - min);
      if (a.t === 'leave' && a.lt === 'Half Day') continue;
      for (let i = s; i <= e; i++) {
        if (st[i] === ST.NA) continue;
        if (off[i] && !WORK.has(a.t)) continue;
        const cur = ref[i];
        if (cur && WORK.has(cur.t) && WORK.has(a.t)) {
          const all = extra[i] || (extra[i] = [cur]); all.push(a);
          const pct = all.reduce((x, y) => x + (y.pct || 100), 0);
          multi[i] = pct > 100 ? 1 : 0;
          continue;
        }
        if (!cur || pri[a.t] > pri[cur.t]) { ref[i] = a; if (!off[i]) st[i] = code[a.t]; }
      }
    }
    rows[r.id] = { st, ref, multi, extra };
  }
  return { min, n, off, rows, planEnd };
}

// all ranges covering day n for resource
export function rangesOn(state: State, rid: string, iso: string): Range[] { return (state.alloc[rid] || []).filter((a) => a.s <= iso && a.e >= iso); }

export interface Metrics { alloc: number; internal: number; idle: number; leave: number; training: number; unplanned: number; scheduled: number; calendar: number; workingDays: number; available: number; util: number }

export function metrics(M: Matrix, ids: string[], fromIso: string, toIso: string): Metrics {
  const a = Math.max(0, iso2n(fromIso) - M.min), b = Math.min(M.n - 1, iso2n(toIso) - M.min);
  const m: any = { alloc: 0, internal: 0, idle: 0, leave: 0, training: 0, unplanned: 0, scheduled: 0, calendar: Math.max(0, iso2n(toIso) - iso2n(fromIso) + 1), workingDays: 0 };
  for (let i = a; i <= b; i++) if (!M.off[i]) m.workingDays++;
  for (const id of ids) { const row = M.rows[id]; if (!row) continue; for (let i = a; i <= b; i++) { const s = row.st[i]; if (s === 0 || s === 7) continue; m.scheduled++; if (s === 1) m.alloc++; else if (s === 2) m.internal++; else if (s === 3) m.idle++; else if (s === 4) m.leave++; else if (s === 5) m.training++; else if (s === 6) m.unplanned++; } }
  m.available = m.scheduled - m.leave - m.unplanned;
  m.util = m.available > 0 ? m.alloc / m.available : 0;
  return m;
}

export function statusAt(M: Matrix, id: string, iso: string): { st: number; ref: Range | null; multi?: number } { const row = M.rows[id]; const i = iso2n(iso) - M.min; if (!row || i < 0 || i >= M.n) return { st: ST.UNPLANNED, ref: null }; return { st: row.st[i], ref: row.ref[i], multi: row.multi[i] }; }

// next working-day index >= i where predicate holds
export function scan(M: Matrix, id: string, fromIso: string, pred: (st: number, ref: Range | null, i: number) => boolean, limit = 400): number | null {
  const row = M.rows[id]; if (!row) return null; let i = iso2n(fromIso) - M.min;
  for (let k = 0; k < limit && i < M.n; k++, i++) { if (i < 0) continue; if (M.off[i]) continue; if (pred(row.st[i], row.ref[i], i)) return i; }
  return null;
}

export interface Availability { cur: number; curRef: Range | null; allocEnd: string | null; freeFrom: string | null; freeState: number | null; beyondPlan: boolean }

// availability for one resource from date
export function availability(M: Matrix, id: string, iso: string): Availability | null {
  const row = M.rows[id]; if (!row) return null;
  const i0 = iso2n(iso) - M.min;
  // first working day on/after date
  let i = i0; while (i < M.n && M.off[i]) i++;
  const cur = i < M.n ? row.st[i] : ST.UNPLANNED; const curRef = i < M.n ? row.ref[i] : null;
  const free = scan(M, id, iso, (s) => s === ST.IDLE || s === ST.UNPLANNED);
  // end of current allocation run (same range / same client)
  let end: number | null = null;
  if (curRef && (cur === ST.WORK || cur === ST.INTERNAL || cur === ST.LEAVE || cur === ST.TRAINING)) {
    let j = i, last = i; const sameKey = (r: Range | null) => r && r.t === curRef.t && r.c === curRef.c && (r.l || '') === (curRef.l || '');
    while (j < M.n) { if (!M.off[j]) { if (sameKey(row.ref[j])) last = j; else break; } j++; }
    end = M.min + last;
  }
  const beyond = free == null || free + M.min > M.planEnd;
  return { cur, curRef, allocEnd: end != null ? n2iso(end) : null, freeFrom: free != null ? n2iso(M.min + free) : null, freeState: free != null ? row.st[free] : null, beyondPlan: beyond };
}

export interface Segment { k: string; st: number; ref: Range | null; s: string; e: string; days: number; multi: number }

// segments of a resource over a window, merged by same status+client+project
export function segments(M: Matrix, id: string, fromIso: string, toIso: string): Segment[] {
  const row = M.rows[id]; if (!row) return [];
  const a = Math.max(0, iso2n(fromIso) - M.min), b = Math.min(M.n - 1, iso2n(toIso) - M.min);
  const out: any[] = []; let cur: any = null;
  for (let i = a; i <= b; i++) {
    if (M.off[i]) continue;
    const s = row.st[i], r = row.ref[i];
    const k = s + '|' + (r ? (r.c || '') + '|' + (r.p || '') + '|' + (r.l || '') : '') + '|' + (row.multi[i] ? 'm' : '');
    if (cur && cur.k === k) { cur.e = i; cur.days++; } else { cur = { k, st: s, ref: r, s: i, e: i, days: 1, multi: row.multi[i] }; out.push(cur); }
  }
  return out.map((x) => ({ ...x, s: n2iso(M.min + x.s), e: n2iso(M.min + x.e) }));
}

// ---------- six-week booking ----------
export function weekGrid(M: Matrix, rid: string, mondayIso: string, weeks: number) {
  const out: any[] = []; const row = M.rows[rid];
  for (let w = 0; w < weeks; w++) {
    const days: any[] = []; const tally = new Map<string, any>();
    for (let d = 0; d < 5; d++) {
      const n = iso2n(mondayIso) + w * 7 + d, i = n - M.min;
      let st: number = ST.UNPLANNED, ref: Range | null = null;
      if (row && i >= 0 && i < M.n) { st = row.st[i]; ref = row.ref[i]; }
      days.push({ iso: n2iso(n), st, ref, multi: row && i >= 0 && i < M.n ? row.multi[i] : 0 });
      if (st === ST.OFF || st === ST.NA) continue;
      const k = st + '|' + (ref && (st === ST.WORK || st === ST.INTERNAL) ? (ref.c || '') + '|' + (ref.p || '') + '|' + (ref.l || '') : '');
      const v = tally.get(k) || { st, ref, n: 0 }; v.n++; tally.set(k, v);
    }
    const dom = [...tally.values()].sort((a, b) => b.n - a.n || (a.st === ST.WORK ? -1 : 1))[0] || null;
    out.push({ monday: n2iso(iso2n(mondayIso) + w * 7), days, dom, mixed: tally.size > 1 });
  }
  return out;
}

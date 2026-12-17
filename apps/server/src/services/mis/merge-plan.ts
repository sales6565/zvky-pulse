/**
 * MIS import planning (pure: no database). Wraps the validated engine pipeline — `incomingFrom` + `mergeImport`
 * (handoff doc 05) — without changing it, and adds the production rules decided for Phase 5:
 *  - P-32: MIS ranges outside the new planner window are history and are kept (the engine replaces all of them);
 *  - P-35: per-item exclusions for "close missing projects" and "mark missing people inactive";
 *  - P-36: an incoming EMP ID already registered to someone else is not assigned (warning instead);
 *  - P-33: detects every change dated before today (bookings and holidays) for the historical policy.
 *
 * The same function runs at preview and again at apply (on freshly locked data), so what is saved is exactly what
 * the merge produces on the data current at apply time.
 */
import {
  addDays,
  incomingFrom,
  iso2n,
  key,
  mergeImport,
  n2iso,
  uid,
  type Incoming,
  type MergeDecisions,
  type MergePreview,
  type PlannerParse,
  type Range,
  type RunningParse,
  type State,
} from '@pulse/core';
import { firstChangedDay } from '../booking-plan.js';

export interface ImportDecisions extends MergeDecisions {
  /** Projects listed in the preview as "not in the Running List" that must stay open (P-35). */
  keepOpen?: string[];
  /** With deactivateMissing: people who must stay active (P-35). */
  keepActive?: string[];
}

export interface ImportWarning {
  code: 'EMP_ID_TAKEN' | 'EXTERNAL_LINKS' | 'NOTE';
  message: string;
  resource?: string;
}

export interface ImportPlan {
  after: State;
  preview: MergePreview;
  inc: Incoming;
  window: { start: string; end: string };
  warnings: ImportWarning[];
  /** People whose booking list changes (any range), and the first changed day per person. */
  changedLists: { id: string; firstDay: string }[];
  /** Earliest changed date overall (bookings and new holidays), or null. */
  earliestChange: string | null;
  pastChanges: { people: string[]; holidays: string[] };
}

/** Same steps as the prototype's `importPreview` (app.js): detected holidays honour `removedHolidays`. */
export function prepareIncoming(state: State, planner: PlannerParse, running: RunningParse): Incoming {
  const s2 = JSON.parse(JSON.stringify(state.settings));
  const removed = new Set<string>(s2.removedHolidays || []);
  const det = planner.holidays.filter((h) => !removed.has(h.d));
  det.forEach((h) => {
    if (!s2.holidays.some((x: { d: string }) => x.d === h.d)) s2.holidays.push(h);
  });
  const inc = incomingFrom(planner, running, s2);
  inc.holidays = det;
  return inc;
}

const HIST = '_hist';

/** P-32: split MIS ranges at the planner window; the parts outside become (temporarily) manual so the merge keeps them. */
function protectHistory(state: State, start: string, end: string): State {
  const s0 = iso2n(start),
    e0 = iso2n(end);
  const alloc: Record<string, Range[]> = {};
  for (const [rid, list] of Object.entries(state.alloc)) {
    const out: Range[] = [];
    for (const r of list) {
      if (r.src !== 'mis') {
        out.push(r);
        continue;
      }
      const rs = iso2n(r.s),
        re = iso2n(r.e);
      if (re < s0 || rs > e0) {
        out.push({ ...r, src: 'manual', [HIST]: true });
        continue;
      }
      if (rs < s0) out.push({ ...r, e: n2iso(s0 - 1), src: 'manual', [HIST]: true });
      out.push({
        ...r,
        id: rs < s0 ? uid('a') : r.id,
        s: n2iso(Math.max(rs, s0)),
        e: n2iso(Math.min(re, e0)),
      });
      if (re > e0) out.push({ ...r, id: uid('a'), s: n2iso(e0 + 1), src: 'manual', [HIST]: true });
    }
    alloc[rid] = out;
  }
  return { ...state, alloc };
}
function restoreHistory(state: State): void {
  for (const list of Object.values(state.alloc))
    for (const r of list as (Range & { _hist?: boolean })[])
      if (r[HIST]) {
        r.src = 'mis';
        delete r[HIST];
      }
}

export function planImport(
  state: State,
  inc: Incoming,
  decisions: ImportDecisions,
  ctx: { today: string; by: string; at: string; empIdOwner: Map<string, string> },
): ImportPlan {
  const window = { start: inc.start, end: addDays(inc.start, inc.days - 1) };
  const base = protectHistory(state, window.start, window.end);
  const { state: after, preview } = mergeImport(base, inc, { by: ctx.by, at: ctx.at, decisions });
  restoreHistory(after);
  const warnings: ImportWarning[] = [];
  // P-35 per-item exclusions: put the excluded records back exactly as they were.
  const keepOpen = new Set(decisions.keepOpen ?? []);
  const beforeP = new Map(state.projects.map((p) => [p.id, p]));
  for (const p of after.projects)
    if (keepOpen.has(p.id) && p.closedBy === 'import' && beforeP.get(p.id)?.closedBy !== 'import') {
      const b = beforeP.get(p.id)!;
      p.status = b.status;
      delete p.closedBy;
      delete (p as { closedAt?: string }).closedAt;
    }
  const keepActive = new Set(decisions.keepActive ?? []);
  const beforeR = new Map(state.resources.map((r) => [r.id, r]));
  for (const r of after.resources)
    if (keepActive.has(r.id) && r.inactiveBy === 'import' && beforeR.get(r.id)?.status !== 'Inactive') {
      r.status = beforeR.get(r.id)!.status;
      delete r.inactiveBy;
    }
  // P-36: EMP IDs never merge two people.
  const taken = new Map(ctx.empIdOwner);
  for (const r of state.resources) if (r.empId) taken.set(r.empId, taken.get(r.empId) ?? r.id);
  for (const r of after.resources) {
    const was = beforeR.get(r.id)?.empId || '';
    if (!r.empId || r.empId === was) continue;
    const owner = taken.get(r.empId);
    if (owner && owner !== r.id) {
      warnings.push({
        code: 'EMP_ID_TAKEN',
        resource: r.id,
        message: `${r.name}: EMP ID ${r.empId} is already registered to someone else, so it was not assigned.`,
      });
      r.empId = was;
    } else taken.set(r.empId, r.id);
  }
  // Changes and the historical policy (P-33).
  const changedLists: { id: string; firstDay: string }[] = [];
  for (const r of after.resources) {
    const first = firstChangedDay(state.alloc[r.id] ?? [], after.alloc[r.id] ?? []);
    if (first) changedLists.push({ id: r.id, firstDay: first });
  }
  const beforeH = new Set(state.settings.holidays.map((h) => h.d));
  const newHolidays = after.settings.holidays.filter((h) => !beforeH.has(h.d)).map((h) => h.d);
  const firsts = [...changedLists.map((c) => c.firstDay), ...newHolidays].sort();
  return {
    after,
    preview,
    inc,
    window,
    warnings,
    changedLists,
    earliestChange: firsts[0] ?? null,
    pastChanges: {
      people: changedLists.filter((c) => c.firstDay < ctx.today).map((c) => c.id),
      holidays: newHolidays.filter((d) => d < ctx.today),
    },
  };
}

/** Name lookup used by the leave import and the preview (name or alias, case/space-insensitive). */
export function resourceByName(state: State): Map<string, State['resources'][number]> {
  const m = new Map<string, State['resources'][number]>();
  for (const r of state.resources) {
    m.set(key(r.name), r);
    (r.aliases || []).forEach((a) => m.set(key(a), r));
  }
  return m;
}

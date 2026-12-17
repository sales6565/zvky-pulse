/**
 * MIS import planning (pure: no database). Wraps the validated engine pipeline — `incomingFrom` + `mergeImport`
 * (handoff doc 05) — without changing it, and adds the production rules decided for Phase 5:
 *  - P-32: MIS ranges outside the new planner window are history and are kept (the engine replaces all of them);
 *  - P-35: per-item exclusions for "close missing projects" and "mark missing people inactive";
 *  - P-36: an incoming EMP ID already registered to someone else is not assigned (warning instead);
 *  - P-33: detects every change dated before today (bookings and holidays) for the historical policy;
 *  - P-35 (Phase 6): closing projects missing from the Running List is opt-in (off unless explicitly chosen);
 *  - P-45 (Phase 6): an imported client-only range reuses a project only from an overlapping earlier range whose
 *    mapping a person confirmed (provenance manual/carried), when that project is still open and belongs to the
 *    client. The engine's inferred mappings (single open project, or inherited inferences) are removed and offered
 *    as suggestions instead. The engine itself is unchanged.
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
  /** P-44: ambiguous planner holidays (blank or all-Idle weekdays) the user confirmed as holidays. */
  confirmHolidays?: string[];
  /** P-35: explicit confirmation when closing projects missing from the Running List. */
  confirmCloseProjects?: boolean;
  /** With deactivateMissing: people who must stay active (P-35). */
  keepActive?: string[];
}

export interface ImportWarning {
  code: 'EMP_ID_TAKEN' | 'EXTERNAL_LINKS' | 'NOTE';
  message: string;
  resource?: string;
}

export interface MappingSuggestion {
  resource: string;
  client: string;
  project: string;
  s: string;
  e: string;
}
export interface MappingSummary {
  /** Ranges that carried a confirmed project forward. */
  carried: number;
  /** New MIS client ranges left client-level ("Assign to project"). */
  unmapped: number;
  /** Inferred mappings the engine made that were not applied (P-45). */
  inferredRemoved: number;
  /** One suggestion per client-level range whose client has exactly one open project (never applied). */
  suggestions: MappingSuggestion[];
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
  mapping: MappingSummary;
}

/** A weekday the planner suggests is a holiday, but the workbook cannot prove it (P-44). */
export interface AmbiguousHoliday {
  d: string;
  /** `blank`: no entries for anyone; `allIdle`: everyone marked Idle. */
  reason: 'blank' | 'allIdle';
  label: string;
  confirmed: boolean;
}

const MARKED = /marked in MIS planner/i;

/**
 * Same steps as the prototype's `importPreview` (app.js) — detected holidays honour `removedHolidays` — plus P-44:
 * the engine's detection is unchanged, but only holidays MIS marked explicitly (red date header) or dates already in
 * the Pulse calendar are taken as holidays. A weekday that is blank for everyone, or on which everyone is Idle, is
 * ambiguous (an unplanned or studio-wide idle day looks the same): it is listed and becomes a holiday only when
 * confirmed. Unconfirmed, the day keeps its cells (Idle stays Idle, blank stays Not booked).
 */
export function prepareIncoming(
  state: State,
  planner: PlannerParse,
  running: RunningParse,
  confirmHolidays: readonly string[] = [],
): { inc: Incoming; ambiguousHolidays: AmbiguousHoliday[] } {
  const s2 = JSON.parse(JSON.stringify(state.settings));
  const removed = new Set<string>(s2.removedHolidays || []);
  const known = new Set<string>((s2.holidays || []).map((h: { d: string }) => h.d));
  const confirm = new Set(confirmHolidays);
  const det = planner.holidays.filter((h) => !removed.has(h.d));
  const ambiguousHolidays: AmbiguousHoliday[] = [];
  const accepted = det.filter((h) => {
    if (MARKED.test(h.label || '') || known.has(h.d)) return true;
    const ok = confirm.has(h.d);
    ambiguousHolidays.push({
      d: h.d,
      reason: /idle/i.test(h.label || '') ? 'allIdle' : 'blank',
      label: h.label || 'Holiday',
      confirmed: ok,
    });
    return ok;
  });
  accepted.forEach((h) => {
    if (!s2.holidays.some((x: { d: string }) => x.d === h.d)) s2.holidays.push(h);
  });
  const inc = incomingFrom(planner, running, s2);
  inc.holidays = accepted;
  return { inc, ambiguousHolidays };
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
  // P-35: closing missing projects only when explicitly chosen (the engine's default is on).
  const engineDecisions = { ...decisions, closeMissingProjects: decisions.closeMissingProjects === true };
  const { state: after, preview } = mergeImport(base, inc, {
    by: ctx.by,
    at: ctx.at,
    decisions: engineDecisions,
  });
  restoreHistory(after);
  const mapping = applyMappingPolicy(state, after);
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
    mapping,
  };
}

const OPEN = new Set(['Active', 'Starting soon', 'On hold']);
const CONFIRMED = new Set(['manual', 'carried']);

/**
 * P-45: recompute the project of every MIS client range the merge produced. Only a mapping a person confirmed
 * (`mp` manual or carried) on an overlapping earlier range of the same person and client is carried forward, and
 * only to a project that is still open, not archived and belongs to that client. Everything else stays client-level;
 * a client with exactly one open project becomes a suggestion. Ranges that existed before are left as they were.
 */
export function applyMappingPolicy(before: State, after: State): MappingSummary {
  const out: MappingSummary = { carried: 0, unmapped: 0, inferredRemoved: 0, suggestions: [] };
  const projects = new Map(after.projects.map((p) => [p.id, p]));
  const archivedClients = new Set(after.clients.filter((c) => c.archived || c.archivedAt).map((c) => c.id));
  const takesWork = (p: State['projects'][number]) =>
    OPEN.has(p.status) && !p.archivedAt && !archivedClients.has(p.clientId);
  const open = (pid: string, clientId: string) => {
    const p = projects.get(pid);
    return !!p && p.clientId === clientId && takesWork(p);
  };
  const openByClient = new Map<string, string[]>();
  for (const p of after.projects)
    if (takesWork(p)) openByClient.set(p.clientId, [...(openByClient.get(p.clientId) ?? []), p.id]);
  for (const [rid, list] of Object.entries(after.alloc)) {
    const prev = before.alloc[rid] ?? [];
    const prevIds = new Set(prev.map((r) => String(r.id)));
    for (const r of list) {
      if (r.src !== 'mis' || r.t !== 'client' || !r.c || prevIds.has(String(r.id))) continue;
      const engineP = r.p ? String(r.p) : null;
      delete r.p;
      delete r.mp;
      r.auto = false;
      const s0 = iso2n(r.s),
        e0 = iso2n(r.e);
      const src = prev.find(
        (a) =>
          a.t === 'client' &&
          a.c === r.c &&
          a.p &&
          CONFIRMED.has(String(a.mp)) &&
          iso2n(a.s) <= e0 &&
          iso2n(a.e) >= s0 &&
          open(String(a.p), String(r.c)),
      );
      if (src) {
        r.p = src.p;
        r.mp = 'carried';
        out.carried++;
        if (engineP && engineP !== String(src.p)) out.inferredRemoved++;
        continue;
      }
      if (engineP) out.inferredRemoved++;
      out.unmapped++;
      const only = openByClient.get(String(r.c)) ?? [];
      if (only.length === 1 && out.suggestions.length < 2000)
        out.suggestions.push({ resource: rid, client: String(r.c), project: only[0]!, s: r.s, e: r.e });
    }
  }
  return out;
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

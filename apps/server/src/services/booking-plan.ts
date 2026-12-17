/**
 * Pure booking planner (no database). Wraps the validated PulseCore engine (findConflicts / applyAllocation /
 * normalizeRanges — unchanged, rule 5) with the production safeguards: who may change what (every affected
 * booking is permission-checked), conflict confirmation and authorised override (X1, X7), the historical-editing
 * policy (B-27) and employment / project eligibility (X2–X4, B-01).
 *
 * The service layer (bookings.ts) locks the people involved, builds each person's "after" list with the engine,
 * calls `assess` and only then writes.
 */
import { addDays, iso2n, n2iso, type Range } from '@pulse/core';
import {
  canEditBooking,
  canEditPast,
  canOverrideConflict,
  isMeaningfulReason,
  MIN_REASON_LENGTH,
  type BookingPlan,
  type BookingPlanPerson,
  type BookingRange,
  type ConflictMode,
  type Subject,
} from '@pulse/shared';
import { AppError } from '../errors.js';

/** P-45: whether a project mapping is confirmed by a person (manual or carried forward) or awaits review. */
const confirmedMark = (r: Range) =>
  r.p ? (r.mp === 'manual' || r.mp === 'carried' ? 'confirmed' : 'review') : '';
/** What a range means for a day (ids, order and audit fields excluded). */
const meaning = (r: Range) =>
  [r.t, r.c ?? '', r.p ?? '', confirmedMark(r), r.l ?? '', r.lt ?? '', r.pct ?? 100, r.note ?? ''].join('|');
const full = (r: Range) => `${r.id}#${r.s}#${r.e}#${meaning(r)}`;

/**
 * Earliest calendar day whose bookings differ between two versions of a person's list, or null when the lists
 * mean the same thing day by day. Used for the historical-editing policy: only real day changes count.
 */
export function firstChangedDay(before: Range[], after: Range[]): string | null {
  const bs = new Set(before.map(full)),
    as = new Set(after.map(full));
  const diff = [...before.filter((r) => !as.has(full(r))), ...after.filter((r) => !bs.has(full(r)))];
  if (!diff.length) return null;
  let lo = Infinity,
    hi = -Infinity;
  for (const r of diff) {
    lo = Math.min(lo, iso2n(r.s));
    hi = Math.max(hi, iso2n(r.e));
  }
  const on = (list: Range[], n: number) =>
    list
      .filter((r) => iso2n(r.s) <= n && iso2n(r.e) >= n)
      .map(meaning)
      .sort()
      .join('¦');
  for (let n = lo; n <= hi; n++) if (on(before, n) !== on(after, n)) return n2iso(n);
  return null;
}

/** Ranges of `before` removed or altered in `after` (by id), and ranges of `after` that are new or altered. */
export function changedRanges(before: Range[], after: Range[]) {
  const byIdAfter = new Map(after.map((r) => [r.id, r]));
  const byIdBefore = new Map(before.map((r) => [r.id, r]));
  const removed = before.filter((r) => {
    const a = byIdAfter.get(r.id);
    return !a || full(a) !== full(r);
  });
  const added = after.filter((r) => {
    const b = byIdBefore.get(r.id);
    return !b || full(b) !== full(r);
  });
  return { removed, added };
}

export const toApiRange = (r: Range): BookingRange => {
  const o: BookingRange = { id: String(r.id), s: r.s, e: r.e, t: r.t };
  if (r.c) o.c = r.c;
  if (r.p) o.p = r.p;
  if (r.auto) o.auto = true;
  if (r.p && r.mp) o.mp = r.mp as BookingRange['mp'];
  if (r.l) o.l = r.l;
  if (r.lt) o.lt = r.lt;
  if (r.note) o.note = r.note;
  if (r.pct != null && r.pct !== 100) o.pct = r.pct;
  if (r.src) o.src = r.src;
  if (r.ovBy) o.ovBy = String(r.ovBy);
  if (r.ovAt) o.ovAt = String(r.ovAt);
  if (r.ovReason) o.ovReason = String(r.ovReason);
  return o;
};

/** Today's date in the studio time zone (B-27), as YYYY-MM-DD. */
export function studioToday(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export interface PersonInfo {
  id: string;
  name: string;
  status: string;
  joining: string | null;
  exit: string | null;
  teams: string[];
}

/** Can this person be booked on every day of [s, e]? (X3: not after the exit date; X4: not before joining.) */
export function employmentProblem(p: PersonInfo, s: string, e: string): string | null {
  if (p.status === 'Inactive' && !p.exit)
    return `${p.name} has left the studio and can’t be booked. Reactivate them first.`;
  if (p.joining && s < p.joining)
    return `${p.name} joins on ${p.joining}; bookings can’t start before that date.`;
  if (p.exit && e > p.exit) return `${p.name} leaves on ${p.exit}; bookings can’t continue after that date.`;
  return null;
}

/** One person's proposed change, built by the service with the engine. */
export interface PersonChange {
  person: PersonInfo;
  before: Range[];
  after: Range[];
  /** Engine conflicts for the proposal (empty when none). */
  conflicts: Range[];
  /** The new or edited range itself (for override checks), if any. */
  proposal?: Range;
  /** The booking the user is explicitly editing (changing it is not a side effect needing confirmation). */
  editedId?: string;
  skipped?: boolean;
}

export interface AssessInput {
  subject: Subject;
  today: string;
  lockPast: boolean;
  changes: PersonChange[];
  mode?: ConflictMode;
  confirm?: boolean;
  reason?: string;
  /** The proposal is work (client/internal): "keep both" is possible. */
  workProposal: boolean;
  /** Changes that always need confirmation even without conflicts (cancel, set day status over work). */
  alwaysConfirm?: boolean;
}

const isWork = (r: Range) => r.t === 'client' || r.t === 'internal';

/**
 * Checks permissions, conflicts, confirmation and the historical policy. Throws 403 when the user may not make
 * the change at all, 409 NEEDS_CONFIRMATION (with the plan) when something must be confirmed or a reason is
 * missing, 400 for an impossible choice. Returns the plan when the write may go ahead.
 */
export function assess(i: AssessInput): BookingPlan {
  if (i.mode === 'double' && !i.workProposal)
    throw new AppError(400, 'BAD_MODE', 'Only work bookings can be kept alongside another booking.');
  const people: BookingPlanPerson[] = [];
  const messages: string[] = [];
  let anyConflict = false,
    anyPast = false,
    affectsWork = false,
    anyChange = false;

  for (const c of i.changes) {
    const { removed, added } = changedRanges(c.before, c.after);
    // Idle always yields (product rule): cutting idle is not an edit of someone's booking. Leave is never touched.
    const changed = removed.filter((r) => r.t !== 'idle' && r.t !== 'leave');
    const first = c.skipped ? null : firstChangedDay(c.before, c.after);
    const past = !!first && first < i.today;
    people.push({
      resourceId: c.person.id,
      name: c.person.name,
      conflicts: c.conflicts.map(toApiRange),
      changed: changed.map(toApiRange),
      result: added.map(toApiRange),
      firstChangedDay: first,
      past,
      ...(c.skipped ? { skipped: true } : {}),
    });
    if (c.skipped) continue;
    if (first) anyChange = true;
    if (past) anyPast = true;
    if (c.conflicts.length) anyConflict = true;
    if (changed.some((r) => isWork(r) && r.id !== c.editedId)) affectsWork = true;

    // Permission on every booking that is removed or changed, and on every new or changed booking.
    for (const r of [...changed, ...added.filter((x) => x.t !== 'leave')]) {
      const d = canEditBooking(i.subject, {
        projectId: r.p ?? null,
        kind: r.t,
        resourceTeams: c.person.teams,
      });
      if (!d.allowed) throw new AppError(403, 'FORBIDDEN', `${c.person.name}: ${d.reason}`);
    }
    // Keeping a clashing booking is an override (X7 / B-21).
    if (c.conflicts.length && i.mode === 'double') {
      const d = canOverrideConflict(i.subject, {
        projectId: c.proposal?.p ?? null,
        kind: c.proposal?.t,
        resourceTeams: c.person.teams,
      });
      if (!d.allowed) throw new AppError(403, 'OVERRIDE_FORBIDDEN', d.reason);
    }
  }

  if (anyPast && i.lockPast) {
    const d = canEditPast(i.subject);
    if (!d.allowed) throw new AppError(403, 'PAST_LOCKED', d.reason);
  }

  // Offer only the choices the user may actually make: "keep both" needs the override permission for everyone.
  const mayOverride = i.changes
    .filter((c) => c.conflicts.length && !c.skipped)
    .every(
      (c) =>
        canOverrideConflict(i.subject, {
          projectId: c.proposal?.p ?? null,
          kind: c.proposal?.t,
          resourceTeams: c.person.teams,
        }).allowed,
    );
  // "Replace" needs edit rights on every clashing booking (X1).
  const mayReplace = i.changes.every(
    (c) =>
      !!c.skipped ||
      c.conflicts.every(
        (r) =>
          canEditBooking(i.subject, { projectId: r.p ?? null, kind: r.t, resourceTeams: c.person.teams })
            .allowed,
      ),
  );
  const modes: ConflictMode[] = [];
  if (anyConflict && mayReplace) modes.push('replace');
  if (anyConflict && i.workProposal && mayOverride) modes.push('double');
  if (anyConflict && !i.mode && !modes.length)
    throw new AppError(
      403,
      'FORBIDDEN',
      'These dates clash with bookings you are not allowed to change, and you can’t override conflicts.',
    );
  const needsChoice = anyConflict && !i.mode;
  const needsConfirm =
    anyChange && !i.confirm && (anyConflict || affectsWork || anyPast || !!i.alwaysConfirm);
  const overriding = anyConflict && i.mode === 'double';
  const needsReason = (overriding || (anyPast && i.lockPast)) && !isMeaningfulReason(i.reason);

  if (needsChoice)
    messages.push('Some of these people are already booked on these dates. Choose what to do.');
  if (affectsWork) messages.push('Existing work bookings will be removed or shortened.');
  if (anyPast) messages.push('This changes dates before today. A reason is required.');
  if (overriding) messages.push('Keeping both bookings is a conflict override. A reason is required.');
  if (needsReason)
    messages.push(`Give a reason of at least ${MIN_REASON_LENGTH} characters that explains the change.`);

  const plan: BookingPlan = {
    today: i.today,
    people,
    needs: { conflictChoice: needsChoice, confirm: needsConfirm, reason: needsReason, modes },
    messages,
  };
  if (needsChoice || needsConfirm || needsReason)
    throw new AppError(409, 'NEEDS_CONFIRMATION', 'Please review and confirm this change.', plan);
  return plan;
}

/** Split a range around [s, e] (prototype mapRange): returns [before?, middle, after?] keeping the first id. */
export function splitRange(a: Range, s: string, e: string, newId: () => string): Range[] {
  const parts: Range[] = [];
  if (a.s < s) parts.push({ ...a, e: addDays(s, -1) });
  parts.push({ ...a, id: parts.length ? newId() : a.id, s, e });
  if (a.e > e) parts.push({ ...a, id: newId(), s: addDays(e, 1) });
  return parts;
}

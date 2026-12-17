/**
 * Booking writes (Phase 3): create, edit, cancel, reassign, "Assign to project" and "Set day status";
 * leave writes (Phase 4).
 *
 * Every write:
 *  1. locks the booking lists of everyone involved — the resource rows, always in id order (SELECT … FOR UPDATE),
 *     so concurrent multi-person operations queue instead of deadlocking;
 *  2. checks each person's `allocVersion` (optimistic locking, X12) — no last-save-wins;
 *  3. builds the new list with the unchanged engine (applyAllocation / findConflicts);
 *  4. runs `assess`: permissions on every affected booking, conflict choice, override permission + reason (X7),
 *     the historical-editing policy (B-27), confirmation (X1, X6);
 *  5. writes only the rows that changed, bumps `alloc_version`, and writes the audit rows — all in one transaction.
 * Anything that fails rolls back the whole operation: no partially saved bookings.
 */
import { applyAllocation, findConflicts, normalizeRanges, type Range, type State } from '@pulse/core';
import {
  OPEN_PROJECT_STATUSES,
  type BookingCancel,
  type BookingCreate,
  type BookingMap,
  type BookingPlan,
  type BookingRange,
  type BookingReassign,
  type BookingUpdate,
  type DayStatus,
  type LeaveCancel,
  type LeaveCreate,
  type LeaveUpdate,
  MIN_REASON_LENGTH,
  canEditLeave,
  canEditPast,
  isMeaningfulReason,
} from '@pulse/shared';
import type { Db } from '../db.js';
import { AppError, notFound } from '../errors.js';
import { Prisma } from '../generated/prisma/client.js';
import { writeAudit, type Tx } from './audit.js';
import {
  assess,
  changedRanges,
  employmentProblem,
  firstChangedDay,
  splitRange,
  studioToday,
  toApiRange,
  type PersonChange,
  type PersonInfo,
} from './booking-plan.js';
import {
  auditActor,
  auditRefusal,
  bumpDataVersion,
  getSetting,
  inTx,
  invalid,
  newId,
  rangeToData,
  rowToRange,
  stale,
  toIso,
  type Actor,
} from './common.js';

export interface BookingDeps {
  db: Db;
  /** Clock (injectable for tests of the historical policy). */
  now?: () => Date;
}

export interface BookingResult {
  saved: boolean;
  plan: BookingPlan;
  /** New booking lists and versions of everyone whose list changed. */
  alloc: Record<string, BookingRange[]>;
  allocVersions: Record<string, number>;
}

interface Locked extends PersonInfo {
  allocVersion: number;
  list: Range[];
  seq: Map<string, number>;
}

const isoOf = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? toIso(v) : String(v).slice(0, 10);

/** Lock the people (resource rows) in id order and load their booking lists. */
async function lockPeople(tx: Tx, ids: string[]): Promise<Map<string, Locked>> {
  const sorted = [...new Set(ids)].sort();
  const rows = await tx.$queryRaw<
    {
      id: string;
      name: string;
      status: string;
      joining: unknown;
      exit_date: unknown;
      alloc_version: number;
    }[]
  >`SELECT id, name, status, joining, exit_date, alloc_version FROM resources
    WHERE id IN (${Prisma.join(sorted)}) ORDER BY id FOR UPDATE`;
  const out = new Map<string, Locked>();
  for (const r of rows)
    out.set(r.id, {
      id: r.id,
      name: r.name,
      status: r.status,
      joining: isoOf(r.joining),
      exit: isoOf(r.exit_date),
      teams: [],
      allocVersion: Number(r.alloc_version),
      list: [],
      seq: new Map(),
    });
  for (const id of sorted) if (!out.has(id)) throw notFound('Resource not found.');
  const members = await tx.teamMember.findMany({
    where: { resourceId: { in: sorted }, team: { archivedAt: null } },
    include: { team: true },
  });
  for (const m of members) out.get(m.resourceId)!.teams.push(m.team.name);
  const allocs = await tx.allocation.findMany({
    where: { resourceId: { in: sorted } },
    orderBy: [{ resourceId: 'asc' }, { seq: 'asc' }],
  });
  for (const a of allocs) {
    const p = out.get(a.resourceId)!;
    p.seq.set(a.id, a.seq);
    p.list.push(rowToRange(a));
  }
  return out;
}

function checkVersion(p: Locked, expected: number) {
  if (p.allocVersion !== expected) throw stale(`${p.name}’s bookings`, p.allocVersion);
}

/** Write only what changed; keep the list order (the engine is order-sensitive) in `seq`. */
async function saveList(tx: Tx, p: Locked, after: Range[], by: string): Promise<number> {
  const before = new Map(p.list.map((r) => [String(r.id), r]));
  const keep = new Set(after.map((r) => String(r.id)));
  const removed = p.list.map((r) => String(r.id)).filter((id) => !keep.has(id));
  if (removed.length) await tx.allocation.deleteMany({ where: { resourceId: p.id, id: { in: removed } } });
  for (let i = 0; i < after.length; i++) {
    const r = after[i];
    const id = String(r.id);
    const data = rangeToData(r);
    const old = before.get(id);
    if (!old) {
      await tx.allocation.create({
        data: { id, resourceId: p.id, seq: i, ...data, createdBy: by, updatedBy: by },
      });
    } else if (JSON.stringify(rangeToData(old)) !== JSON.stringify(data) || p.seq.get(id) !== i) {
      await tx.allocation.update({ where: { id }, data: { ...data, seq: i, updatedBy: by } });
    }
  }
  const upd = await tx.resource.updateMany({
    where: { id: p.id, allocVersion: p.allocVersion },
    data: { allocVersion: { increment: 1 } },
  });
  if (upd.count !== 1) throw stale(`${p.name}’s bookings`);
  return p.allocVersion + 1;
}

interface Policy {
  today: string;
  lockPast: boolean;
}
async function policy(tx: Tx, now: Date): Promise<Policy> {
  const tz = await getSetting<string>(tx, 'studioTimeZone', 'Asia/Kolkata');
  const pol = await getSetting<{ lockPast?: boolean }>(tx, 'bookingHistoryPolicy', { lockPast: true });
  return { today: studioToday(tz, now), lockPast: pol.lockPast !== false };
}

/** A project that may receive bookings (X2, P-14, P-15): open status, not archived, client not archived. */
async function openProject(tx: Tx, projectId: string) {
  const p = await tx.project.findUnique({ where: { id: projectId }, include: { client: true } });
  if (!p) throw invalid('That project does not exist.');
  const status = { Active: 'Active', StartingSoon: 'Starting soon', OnHold: 'On hold' }[
    p.status as 'Active' | 'StartingSoon' | 'OnHold'
  ];
  if (!status || !(OPEN_PROJECT_STATUSES as readonly string[]).includes(status) || p.archivedAt)
    throw invalid(`${p.name} is closed or archived and can’t take new bookings.`);
  if (p.client.archivedAt) throw invalid(`${p.client.name} is archived and can’t take new bookings.`);
  return p;
}

type What = Pick<BookingCreate, 'kind' | 'projectId' | 'clientId' | 'label' | 's' | 'e' | 'pct' | 'note'>;

/** Build the engine range for a booking request. `original` is the booking being edited, if any. */
async function proposal(tx: Tx, w: What, original: Range | null, by: string): Promise<Range> {
  const r: Range = { s: w.s, e: w.e, t: 'client', pct: 100, src: 'manual', by };
  if (w.kind === 'project') {
    if (!w.projectId) throw invalid('Choose a project.');
    if (!original || original.p !== w.projectId) {
      const p = await openProject(tx, w.projectId);
      r.c = p.clientId;
      r.mp = 'manual'; // P-45: a person chose this project
    } else {
      r.c = original.c;
      r.mp = original.mp ?? 'review'; // unchanged project keeps its provenance; confirming is explicit
    }
    r.p = w.projectId;
  } else if (w.kind === 'client') {
    // B-01: client-level bookings are historical only — kept when editing one, never created.
    if (!original || original.t !== 'client' || original.p || !w.clientId || w.clientId !== original.c)
      throw invalid('New client work must be booked on a project (B-01). Choose a project.');
    r.c = w.clientId;
  } else {
    r.t = w.kind;
    if (w.label) r.l = w.label;
  }
  if (r.t === 'client' || r.t === 'internal') r.pct = w.pct ?? 100;
  if (w.note) r.note = w.note;
  if (original?.src === 'mis' && original.s === r.s && original.e === r.e) r.src = 'mis';
  return r;
}

function stateOf(people: Map<string, Locked>): State {
  const alloc: Record<string, Range[]> = {};
  for (const [id, p] of people) alloc[id] = p.list;
  return { alloc } as unknown as State;
}

interface WriteSpec {
  action: string;
  people: Map<string, Locked>;
  changes: PersonChange[];
  workProposal: boolean;
  mode?: 'replace' | 'double';
  confirm?: boolean;
  reason?: string;
  dryRun?: boolean;
  alwaysConfirm?: boolean;
  detail?: Record<string, unknown>;
}

async function finish(tx: Tx, actor: Actor, pol: Policy, w: WriteSpec): Promise<BookingResult> {
  const plan = assess({
    subject: actor.access.subject,
    today: pol.today,
    lockPast: pol.lockPast,
    changes: w.changes,
    mode: w.mode,
    confirm: w.confirm,
    reason: w.reason,
    workProposal: w.workProposal,
    alwaysConfirm: w.alwaysConfirm,
  });
  const result: BookingResult = { saved: false, plan, alloc: {}, allocVersions: {} };
  if (w.dryRun) return result;
  const by = actor.user.name;
  for (const c of w.changes) {
    const person = plan.people.find((x) => x.resourceId === c.person.id)!;
    if (c.skipped || !person.firstChangedDay) continue;
    const p = w.people.get(c.person.id)!;
    result.allocVersions[p.id] = await saveList(tx, p, c.after, by);
    result.alloc[p.id] = c.after.map(toApiRange);
    const overriding = w.mode === 'double' && c.conflicts.length > 0;
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: w.action,
      entityType: 'resource',
      entityId: p.id,
      target: p.name,
      oldValue: { changed: person.changed },
      newValue: {
        result: person.result,
        ...(w.detail ?? {}),
        ...(person.past ? { pastDatesChanged: true, firstChangedDay: person.firstChangedDay } : {}),
        ...(w.mode ? { conflictChoice: w.mode } : {}),
      },
      reason: w.reason ?? null,
      requestId: actor.requestId,
    });
    if (overriding)
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'booking.override',
        entityType: 'resource',
        entityId: p.id,
        target: p.name,
        oldValue: { conflict: person.conflicts },
        newValue: { result: person.result },
        reason: w.reason ?? null,
        requestId: actor.requestId,
      });
  }
  if (Object.keys(result.alloc).length) await bumpDataVersion(tx);
  result.saved = true;
  return result;
}

function clearOverride(r: Range) {
  delete r.ovBy;
  delete r.ovAt;
  delete r.ovReason;
}

function overrideMarks(actor: Actor, reason: string | undefined) {
  return { ovBy: String(actor.user.id), ovAt: new Date().toISOString(), ovReason: reason?.trim() };
}

// ----------------------------------------------------------------------------------------------- operations

export async function createBooking(
  deps: BookingDeps,
  actor: Actor,
  b: BookingCreate,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(
        tx,
        b.resources.map((r) => r.id),
      );
      for (const r of b.resources) checkVersion(people.get(r.id)!, r.allocVersion);
      const base = await proposal(tx, b, null, actor.user.name);
      const state = stateOf(people);
      const changes: PersonChange[] = [];
      for (const ref of b.resources) {
        const p = people.get(ref.id)!;
        const problem = employmentProblem(p, base.s, base.e);
        if (problem) throw invalid(problem);
        const conflicts = findConflicts(state, p.id, base);
        const skipped = !!b.skipConflicted && conflicts.length > 0;
        const prop: Range = { ...base, id: newId('a') };
        if (b.mode === 'double' && conflicts.length) Object.assign(prop, overrideMarks(actor, b.reason));
        const after = skipped ? p.list : applyAllocation(p.list, prop, b.mode ?? 'plain');
        changes.push({ person: p, before: p.list, after, conflicts, proposal: prop, skipped });
      }
      if (changes.every((c) => c.skipped))
        throw invalid('Everyone selected has a conflict — nothing was saved.');
      return finish(tx, actor, pol, {
        action: 'booking.create',
        people,
        changes,
        workProposal: base.t === 'client' || base.t === 'internal',
        mode: b.mode,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: { skipped: changes.filter((c) => c.skipped).map((c) => c.person.id) },
      });
    });
  return guarded(deps.db, actor, 'booking.create', run, {
    id: b.resources.length === 1 ? b.resources[0]!.id : null,
    attempted: { ...b, resources: b.resources.map((r) => r.id) },
  });
}

export async function updateBooking(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: BookingUpdate,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      const orig = p.list.find((r) => r.id === id);
      if (!orig) throw notFound('Booking not found.');
      if (orig.t === 'leave') throw invalid('Leave is edited in the leave form.');
      const prop = { ...(await proposal(tx, b, orig, actor.user.name)), id };
      const datesMoved = orig.s !== prop.s || orig.e !== prop.e;
      if (datesMoved) {
        const problem = employmentProblem(p, prop.s, prop.e);
        if (problem) throw invalid(problem);
      }
      let after: Range[];
      let conflicts: Range[] = [];
      const sameShape =
        orig.s === prop.s &&
        orig.e === prop.e &&
        orig.t === prop.t &&
        orig.c === prop.c &&
        (orig.pct ?? 100) === prop.pct;
      if (sameShape) {
        // Only the project, label or note changed (prototype): edit in place, keep the MIS origin.
        after = p.list.map((r) =>
          r.id === id ? { ...r, p: prop.p ?? undefined, l: prop.l ?? r.l, note: prop.note, auto: false } : r,
        );
        for (const r of after) if (r.p === undefined) delete r.p;
      } else {
        conflicts = findConflicts(stateOf(people), p.id, prop, id);
        if (b.mode === 'double' && conflicts.length) Object.assign(prop, overrideMarks(actor, b.reason));
        else clearOverride(prop);
        after = applyAllocation(p.list, prop, b.mode ?? 'plain', id);
      }
      return finish(tx, actor, pol, {
        action: 'booking.update',
        people,
        changes: [{ person: p, before: p.list, after, conflicts, proposal: prop, editedId: id }],
        workProposal: prop.t === 'client' || prop.t === 'internal',
        mode: b.mode,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: { bookingId: id },
      });
    });
  return guarded(deps.db, actor, 'booking.update', run, {
    id: b.resourceId,
    attempted: { bookingId: id, ...b },
  });
}

export async function cancelBooking(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: BookingCancel,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      const orig = p.list.find((r) => r.id === id);
      if (!orig) throw notFound('Booking not found.');
      if (orig.t === 'leave') throw invalid('Leave is cancelled in the leave form.');
      const after = normalizeRanges(p.list.filter((r) => r.id !== id));
      return finish(tx, actor, pol, {
        action: 'booking.cancel',
        people,
        changes: [{ person: p, before: p.list, after, conflicts: [] }],
        workProposal: false,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        alwaysConfirm: true,
        detail: { bookingId: id },
      });
    });
  return guarded(deps.db, actor, 'booking.cancel', run, { id: b.resourceId, attempted: { bookingId: id } });
}

export async function reassignBooking(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: BookingReassign,
): Promise<BookingResult> {
  if (b.toResourceId === b.resourceId) throw invalid('Choose a different person.');
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId, b.toResourceId]);
      const from = people.get(b.resourceId)!,
        to = people.get(b.toResourceId)!;
      checkVersion(from, b.allocVersion);
      checkVersion(to, b.toAllocVersion);
      const orig = from.list.find((r) => r.id === id);
      if (!orig) throw notFound('Booking not found.');
      if (orig.t === 'leave' || orig.t === 'idle')
        throw invalid('Only work and training bookings can be reassigned.');
      const s = b.s && b.s > orig.s ? b.s : orig.s;
      const e = b.e && b.e < orig.e ? b.e : orig.e;
      if (e < s) throw invalid('Pick dates inside the booking.');
      // Moving work onto someone else is a new booking for them: the project must still be open (P-15).
      if (orig.p) await openProject(tx, orig.p);
      else if (orig.t === 'client')
        throw invalid('Assign this client-level booking to a project before reassigning it (B-01).');
      const problem = employmentProblem(to, s, e);
      if (problem) throw invalid(problem);
      const parts = splitRange(orig, s, e, () => newId('a'));
      const fromAfter = normalizeRanges(
        p_without(from.list, id).concat(parts.filter((x) => !(x.s === s && x.e === e))),
      );
      const prop: Range = { ...orig, id: newId('a'), s, e, src: 'manual' };
      clearOverride(prop);
      const conflicts = findConflicts(stateOf(people), to.id, prop);
      if (b.mode === 'double' && conflicts.length) Object.assign(prop, overrideMarks(actor, b.reason));
      const toAfter = applyAllocation(to.list, prop, b.mode ?? 'plain');
      return finish(tx, actor, pol, {
        action: 'booking.reassign',
        people,
        changes: [
          { person: from, before: from.list, after: fromAfter, conflicts: [] },
          { person: to, before: to.list, after: toAfter, conflicts, proposal: prop },
        ],
        workProposal: prop.t === 'client' || prop.t === 'internal',
        mode: b.mode,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        alwaysConfirm: true,
        detail: { bookingId: id, from: from.id, to: to.id, s, e },
      });
    });
  return guarded(deps.db, actor, 'booking.reassign', run, {
    id: b.resourceId,
    attempted: { bookingId: id, ...b },
  });
}
const p_without = (list: Range[], id: string) => list.filter((r) => r.id !== id);

/** "Assign to project" (prototype mapRange) for a historical client-level booking (B-01, P-11). */
export async function mapBooking(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: BookingMap,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      const a = p.list.find((r) => r.id === id);
      if (!a) throw notFound('Booking not found.');
      // P-45: client-level bookings, and bookings whose project is flagged for review, can be assigned/confirmed.
      if (a.t !== 'client' || (a.p && a.mp !== 'review'))
        throw invalid(
          'Only client-level bookings, or bookings whose project needs review, can be assigned to a project.',
        );
      const proj = await openProject(tx, b.projectId);
      if (proj.clientId !== a.c) throw invalid('The project belongs to a different client.');
      const s = b.s < a.s ? a.s : b.s;
      const e = b.e > a.e ? a.e : b.e;
      if (e < s) throw invalid('Pick dates inside the booking.');
      const parts = splitRange(a, s, e, () => newId('a')).map((x) =>
        x.s === s && x.e === e ? { ...x, p: b.projectId, auto: false, mp: 'manual' } : x,
      );
      const after = normalizeRanges(p_without(p.list, id).concat(parts));
      return finish(tx, actor, pol, {
        action: 'booking.map',
        people,
        changes: [{ person: p, before: p.list, after, conflicts: [], editedId: id }],
        workProposal: false,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: {
          bookingId: id,
          projectId: b.projectId,
          s,
          e,
          ...(a.p ? { previousProjectId: a.p, previousProvenance: 'review' } : {}),
        },
      });
    });
  return guarded(deps.db, actor, 'booking.map', run, {
    id: b.resourceId,
    attempted: { bookingId: id, ...b },
  });
}

/** "Set this day to" Training or Idle (X6): a one-day replace, with every affected booking checked and listed. */
export async function setDayStatus(
  deps: BookingDeps,
  actor: Actor,
  resourceId: string,
  b: DayStatus,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [resourceId]);
      const p = people.get(resourceId)!;
      checkVersion(p, b.allocVersion);
      const problem = employmentProblem(p, b.date, b.date);
      if (problem) throw invalid(problem);
      const prop: Range = { id: newId('a'), s: b.date, e: b.date, t: b.status, pct: 100, src: 'manual' };
      const after = applyAllocation(p.list, prop, 'replace');
      return finish(tx, actor, pol, {
        action: 'booking.day_status',
        people,
        changes: [{ person: p, before: p.list, after, conflicts: [], proposal: prop }],
        workProposal: false,
        mode: undefined,
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: { date: b.date, status: b.status },
      });
    });
  return guarded(deps.db, actor, 'booking.day_status', run, { id: resourceId, attempted: b });
}

/** Run a booking write; record refused attempts (403) in the audit log. */
async function guarded<T>(
  db: Db,
  actor: Actor,
  action: string,
  run: () => Promise<T>,
  info: { id?: string | null; attempted?: unknown },
): Promise<T> {
  try {
    return await run();
  } catch (err) {
    await auditRefusal(db, actor, action, err, {
      type: 'resource',
      id: info.id ?? null,
      attempted: info.attempted,
    });
    throw err;
  }
}

// ----------------------------------------------------------------------------------------------- leave (Phase 4)

/** Work, internal and training bookings that new leave covers (they stay; leave sits on top — doc 04 §7). */
function coveredBookings(list: Range[], s: string, e: string, ignoreId?: string): Range[] {
  return list.filter((r) => r.id !== ignoreId && r.t !== 'leave' && r.t !== 'idle' && r.s <= e && r.e >= s);
}

async function leaveTypeOk(tx: Tx, type: string) {
  const types = await getSetting<string[]>(tx, 'leaveTypes', []);
  if (!types.includes(type))
    throw invalid(`“${type}” is not one of the leave types. Choose one from the list.`);
}

interface LeaveSpec {
  action: 'leave.create' | 'leave.update' | 'leave.cancel';
  person: Locked;
  people: Map<string, Locked>;
  after: Range[];
  kept: Range[];
  confirm?: boolean;
  reason?: string;
  dryRun?: boolean;
  alwaysConfirm?: boolean;
  detail?: Record<string, unknown>;
}

/**
 * Judge and save a leave change: leave permission within the resource scope (canEditLeave), the historical
 * policy (B-27: past dates need bookings.edit_past and a reason), confirmation when the leave covers bookings
 * (they are kept — the plan lists them so the capacity impact is visible), audit in the same transaction.
 */
async function finishLeave(tx: Tx, actor: Actor, pol: Policy, w: LeaveSpec): Promise<BookingResult> {
  const p = w.person;
  const d = canEditLeave(actor.access.subject, p.teams);
  if (!d.allowed) throw new AppError(403, 'FORBIDDEN', `${p.name}: ${d.reason}`);
  const first = firstChangedDay(p.list, w.after);
  const past = !!first && first < pol.today;
  if (past && pol.lockPast) {
    const dp = canEditPast(actor.access.subject);
    if (!dp.allowed) throw new AppError(403, 'PAST_LOCKED', dp.reason);
  }
  const { removed, added } = changedRanges(p.list, w.after);
  const needsReason = past && pol.lockPast && !isMeaningfulReason(w.reason);
  const needsConfirm = !!first && !w.confirm && (w.kept.length > 0 || past || !!w.alwaysConfirm);
  const messages: string[] = [];
  if (w.kept.length)
    messages.push(
      'This leave covers existing bookings. They are kept, but the person counts as on leave for those days.',
    );
  if (past) messages.push('This changes dates before today. A reason is required.');
  if (needsReason)
    messages.push(`Give a reason of at least ${MIN_REASON_LENGTH} characters that explains the change.`);
  const plan: BookingPlan = {
    today: pol.today,
    people: [
      {
        resourceId: p.id,
        name: p.name,
        conflicts: [],
        changed: removed.map(toApiRange),
        result: added.map(toApiRange),
        kept: w.kept.map(toApiRange),
        firstChangedDay: first,
        past,
      },
    ],
    needs: { conflictChoice: false, confirm: needsConfirm, reason: needsReason, modes: [] },
    messages,
  };
  if (needsConfirm || needsReason)
    throw new AppError(409, 'NEEDS_CONFIRMATION', 'Please review and confirm this change.', plan);
  const result: BookingResult = { saved: false, plan, alloc: {}, allocVersions: {} };
  if (w.dryRun || !first) return { ...result, saved: !first && !w.dryRun };
  result.allocVersions[p.id] = await saveList(tx, p, w.after, actor.user.name);
  result.alloc[p.id] = w.after.map(toApiRange);
  await writeAudit(tx, {
    actor: auditActor(actor),
    action: w.action,
    entityType: 'resource',
    entityId: p.id,
    target: p.name,
    oldValue: { changed: plan.people[0]!.changed },
    newValue: {
      result: plan.people[0]!.result,
      ...(w.kept.length ? { bookingsKept: plan.people[0]!.kept } : {}),
      ...(w.detail ?? {}),
      ...(past ? { pastDatesChanged: true, firstChangedDay: first } : {}),
    },
    reason: w.reason ?? null,
    requestId: actor.requestId,
  });
  await bumpDataVersion(tx);
  result.saved = true;
  return result;
}

export async function createLeave(deps: BookingDeps, actor: Actor, b: LeaveCreate): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      await leaveTypeOk(tx, b.type);
      const problem = employmentProblem(p, b.s, b.e);
      if (problem) throw invalid(problem.replace('bookings', 'leave'));
      if (p.list.some((x) => x.t === 'leave' && x.src !== 'mis' && x.s === b.s && x.e === b.e))
        throw new AppError(409, 'DUPLICATE', 'That leave is already recorded.');
      const prop: Range = {
        id: newId('a'),
        s: b.s,
        e: b.e,
        t: 'leave',
        lt: b.type,
        src: 'manual',
        by: actor.user.name,
      };
      if (b.note) prop.note = b.note;
      const after = applyAllocation(p.list, prop, 'plain');
      return finishLeave(tx, actor, pol, {
        action: 'leave.create',
        person: p,
        people,
        after,
        kept: coveredBookings(p.list, b.s, b.e),
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: { type: b.type },
      });
    });
  return guarded(deps.db, actor, 'leave.create', run, { id: b.resourceId, attempted: b });
}

export async function updateLeave(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: LeaveUpdate,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      const orig = p.list.find((r) => r.id === id);
      if (!orig || orig.t !== 'leave') throw notFound('Leave not found.');
      await leaveTypeOk(tx, b.type);
      const problem = employmentProblem(p, b.s, b.e);
      if (problem) throw invalid(problem.replace('bookings', 'leave'));
      const rest = p.list.filter((r) => r.id !== id);
      const prop: Range = { ...orig, s: b.s, e: b.e, lt: b.type, src: 'manual' };
      if (b.note) prop.note = b.note;
      else delete prop.note;
      const after = applyAllocation(rest, prop, 'plain');
      return finishLeave(tx, actor, pol, {
        action: 'leave.update',
        person: p,
        people,
        after,
        kept: coveredBookings(p.list, b.s, b.e, id),
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        detail: { leaveId: id, type: b.type },
      });
    });
  return guarded(deps.db, actor, 'leave.update', run, { id: b.resourceId, attempted: { leaveId: id, ...b } });
}

/** Cancel leave: the days return to whatever is booked underneath (prototype lfDel). Always confirmed. */
export async function cancelLeave(
  deps: BookingDeps,
  actor: Actor,
  id: string,
  b: LeaveCancel,
): Promise<BookingResult> {
  const run = () =>
    inTx(deps.db, async (tx) => {
      const pol = await policy(tx, deps.now?.() ?? new Date());
      const people = await lockPeople(tx, [b.resourceId]);
      const p = people.get(b.resourceId)!;
      checkVersion(p, b.allocVersion);
      const orig = p.list.find((r) => r.id === id);
      if (!orig || orig.t !== 'leave') throw notFound('Leave not found.');
      return finishLeave(tx, actor, pol, {
        action: 'leave.cancel',
        person: p,
        people,
        after: p.list.filter((r) => r.id !== id),
        kept: [],
        confirm: b.confirm,
        reason: b.reason,
        dryRun: b.dryRun,
        alwaysConfirm: true,
        detail: { leaveId: id },
      });
    });
  return guarded(deps.db, actor, 'leave.cancel', run, { id: b.resourceId, attempted: { leaveId: id } });
}

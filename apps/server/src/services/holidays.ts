/**
 * National holiday calendar (Phase 4). Holidays make a day non-working for everyone: nobody is idle on a holiday
 * (doc 04), so every change moves studio figures. Rules:
 *  - `holidays.edit` (checked by the route and again here);
 *  - one holiday per date (409 DUPLICATE); row `version` checked on edit and delete (X12);
 *  - historical preservation (P-22): adding, moving, renaming or deleting a holiday dated before today (studio
 *    time zone) changes past figures, so it needs `bookings.edit_past` and a reason (B-27);
 *  - a deleted date is remembered in `removedHolidays`, so a later MIS import does not silently re-add it;
 *  - every change is audited with old and new values, in the same transaction.
 * The official ZVKY calendar is not invented: development uses synthetic holidays only.
 */
import { MIN_REASON_LENGTH, can, canEditPast, isMeaningfulReason } from '@pulse/shared';
import type { HolidayCreate, HolidayDelete, HolidayUpdate } from '@pulse/shared';
import { AppError, notFound } from '../errors.js';
import type { Db } from '../db.js';
import { writeAudit, type Tx } from './audit.js';
import { studioToday } from './booking-plan.js';
import {
  auditActor,
  auditRefusal,
  bumpDataVersion,
  getSetting,
  inTx,
  stale,
  toDate,
  toIso,
  type Actor,
} from './common.js';

export interface HolidayDeps {
  db: Db;
  now?: () => Date;
}

export interface HolidayView {
  d: string;
  label: string;
  detected: boolean;
  version: number;
}

type Row = { d: Date; label: string; detected: boolean; version: number };
const view = (h: Row): HolidayView => ({
  d: toIso(h.d)!,
  label: h.label,
  detected: h.detected,
  version: h.version,
});

async function guard(tx: Tx, actor: Actor, now: Date, dates: string[], reason?: string) {
  if (!can(actor.access.subject, 'holidays.edit'))
    throw new AppError(403, 'FORBIDDEN', 'You don’t have permission to edit holidays.');
  const tz = await getSetting<string>(tx, 'studioTimeZone', 'Asia/Kolkata');
  const pol = await getSetting<{ lockPast?: boolean }>(tx, 'bookingHistoryPolicy', { lockPast: true });
  const today = studioToday(tz, now);
  const past = dates.some((d) => d < today);
  if (past && pol.lockPast !== false) {
    const d = canEditPast(actor.access.subject);
    if (!d.allowed)
      throw new AppError(
        403,
        'PAST_LOCKED',
        'Holidays before today change past figures. Only MIS, a Super Administrator or someone allowed to edit past bookings can change them.',
      );
    if (!isMeaningfulReason(reason))
      throw new AppError(
        422,
        'REASON_REQUIRED',
        `Give a reason of at least ${MIN_REASON_LENGTH} characters.`,
      );
  }
  return { past };
}

async function setRemoved(tx: Tx, actor: Actor, add: string[], drop: string[]) {
  const row = await tx.setting.findUnique({ where: { key: 'removedHolidays' } });
  const cur = new Set((row?.value as string[] | undefined) ?? []);
  add.forEach((d) => cur.add(d));
  drop.forEach((d) => cur.delete(d));
  const value = [...cur].sort();
  if (row)
    await tx.setting.update({
      where: { key: 'removedHolidays' },
      data: { value, version: { increment: 1 }, updatedBy: actor.user.name },
    });
  else
    await tx.setting.create({
      data: { key: 'removedHolidays', value, version: 1, updatedBy: actor.user.name },
    });
}

async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  d: string,
  oldValue: unknown,
  newValue: unknown,
  reason?: string,
) {
  await writeAudit(tx, {
    actor: auditActor(actor),
    action,
    entityType: 'holiday',
    entityId: d,
    target: d,
    oldValue: oldValue ?? null,
    newValue: newValue ?? null,
    reason: reason ?? null,
    requestId: actor.requestId,
  });
}

async function guarded<T>(
  db: Db,
  actor: Actor,
  action: string,
  id: string,
  attempted: unknown,
  run: () => Promise<T>,
) {
  try {
    return await run();
  } catch (err) {
    await auditRefusal(db, actor, action, err, { type: 'holiday', id, attempted });
    throw err;
  }
}

export async function listHolidays(db: Db): Promise<HolidayView[]> {
  return (await db.holiday.findMany({ orderBy: { d: 'asc' } })).map(view);
}

export function createHoliday(deps: HolidayDeps, actor: Actor, b: HolidayCreate): Promise<HolidayView> {
  return guarded(deps.db, actor, 'holiday.create', b.d, b, () =>
    inTx(deps.db, async (tx) => {
      const { past } = await guard(tx, actor, deps.now?.() ?? new Date(), [b.d], b.reason);
      if (await tx.holiday.findUnique({ where: { d: toDate(b.d)! } }))
        throw new AppError(409, 'DUPLICATE', 'There is already a holiday on that date.');
      const h = await tx.holiday.create({
        data: { d: toDate(b.d)!, label: b.label, createdBy: actor.user.name, updatedBy: actor.user.name },
      });
      await setRemoved(tx, actor, [], [b.d]);
      await audit(
        tx,
        actor,
        'holiday.create',
        b.d,
        null,
        { label: b.label, ...(past ? { pastDate: true } : {}) },
        b.reason,
      );
      await bumpDataVersion(tx);
      return view(h);
    }),
  );
}

export function updateHoliday(
  deps: HolidayDeps,
  actor: Actor,
  d: string,
  b: HolidayUpdate,
): Promise<HolidayView> {
  return guarded(deps.db, actor, 'holiday.update', d, b, () =>
    inTx(deps.db, async (tx) => {
      const rows = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM holidays WHERE d = ${d} FOR UPDATE`;
      const old = await tx.holiday.findUnique({ where: { d: toDate(d)! } });
      if (!old || !rows.length) throw notFound('Holiday not found.');
      if (old.version !== b.version) throw stale('This holiday', old.version);
      const { past } = await guard(tx, actor, deps.now?.() ?? new Date(), [d, b.d], b.reason);
      let h: Row;
      if (b.d !== d) {
        if (await tx.holiday.findUnique({ where: { d: toDate(b.d)! } }))
          throw new AppError(409, 'DUPLICATE', 'There is already a holiday on that date.');
        // The date is the key: move = delete + create, keeping the version history in the audit log.
        await tx.holiday.delete({ where: { d: toDate(d)! } });
        h = await tx.holiday.create({
          data: {
            d: toDate(b.d)!,
            label: b.label,
            version: old.version + 1,
            createdBy: old.createdBy,
            updatedBy: actor.user.name,
          },
        });
        await setRemoved(tx, actor, [d], [b.d]);
      } else {
        h = await tx.holiday.update({
          where: { d: toDate(d)! },
          data: { label: b.label, version: { increment: 1 }, updatedBy: actor.user.name },
        });
      }
      await audit(
        tx,
        actor,
        'holiday.update',
        b.d,
        { d, label: old.label },
        { d: b.d, label: b.label, ...(past ? { pastDate: true } : {}) },
        b.reason,
      );
      await bumpDataVersion(tx);
      return view(h);
    }),
  );
}

export function deleteHoliday(
  deps: HolidayDeps,
  actor: Actor,
  d: string,
  b: HolidayDelete,
): Promise<{ d: string }> {
  return guarded(deps.db, actor, 'holiday.delete', d, b, () =>
    inTx(deps.db, async (tx) => {
      const rows = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM holidays WHERE d = ${d} FOR UPDATE`;
      const old = await tx.holiday.findUnique({ where: { d: toDate(d)! } });
      if (!old || !rows.length) throw notFound('Holiday not found.');
      if (old.version !== b.version) throw stale('This holiday', old.version);
      const { past } = await guard(tx, actor, deps.now?.() ?? new Date(), [d], b.reason);
      await tx.holiday.delete({ where: { d: toDate(d)! } });
      await setRemoved(tx, actor, [d], []);
      await audit(
        tx,
        actor,
        'holiday.delete',
        d,
        { label: old.label, ...(past ? { pastDate: true } : {}) },
        null,
        b.reason,
      );
      await bumpDataVersion(tx);
      return { d };
    }),
  );
}

/**
 * Leave-tracker import (handoff doc 02/08 #10, engine `parseLeaveTracker`; DECISIONS P-38, B-11).
 *
 * Preview, then apply. Each leave is added with the engine's leave rule (`applyAllocation(…, 'plain')`): leave sits
 * on top of bookings and never removes them. Names are matched by name or alias; unmatched names, duplicates,
 * people outside the user's scope and dates outside employment are listed and skipped. Half-day types are kept in
 * the leave type and do not change capacity (B-11). Past dates need `bookings.edit_past` and a reason.
 * The workbook is read in memory and discarded (B-09). The file name and checksum are stored in `planner_*`.
 */
import { createHash } from 'node:crypto';
import { applyAllocation, parseLeaveTracker, type Range } from '@pulse/core';
import { canEditLeave, canEditPast } from '@pulse/shared';
import { readWorkbookFull, WorkbookRejected, XLSX } from '@pulse/xlsx';
import { AppError, notFound } from '../../errors.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../audit.js';
import { studioToday } from '../booking-plan.js';
import { auditActor, bumpDataVersion, getSetting, inTx, rangeToData, toDate, type Actor } from '../common.js';
import { loadEngineState } from './engine-state.js';
import {
  decodeUpload,
  expireOld,
  limitsOf,
  safeName,
  sha256,
  type MisDeps,
  type UploadFile,
} from './import-service.js';
import { resourceByName } from './merge-plan.js';

const forbidden = (msg: string) => new AppError(403, 'FORBIDDEN', msg);

interface LeaveRow {
  rid: string;
  name: string;
  s: string;
  e: string;
  type: string;
  note: string;
}
interface LeavePayload {
  leaves: LeaveRow[];
  holidays: string[];
  unmatched: string[];
  skippedRows: string[];
  file: { name: string; bytes: number; sha256: string };
}

interface Judged {
  add: LeaveRow[];
  duplicates: LeaveRow[];
  outOfScope: LeaveRow[];
  outsideEmployment: LeaveRow[];
  holidaysAdd: string[];
  holidaysSkipped: { d: string; why: string }[];
  past: { leaves: number; holidays: number };
  unknownTypes: string[];
  people: string[];
}

function judge(
  st: Awaited<ReturnType<typeof loadEngineState>>,
  p: LeavePayload,
  actor: Actor,
  today: string,
  leaveTypes: string[],
): { j: Judged; lists: Map<string, Range[]> } {
  const j: Judged = {
    add: [],
    duplicates: [],
    outOfScope: [],
    outsideEmployment: [],
    holidaysAdd: [],
    holidaysSkipped: [],
    past: { leaves: 0, holidays: 0 },
    unknownTypes: [],
    people: [],
  };
  const lists = new Map<string, Range[]>();
  const byId = new Map(st.resources.map((r) => [r.id, r]));
  for (const l of p.leaves) {
    const r = byId.get(l.rid);
    if (!r) continue;
    const list = lists.get(r.id) ?? st.alloc[r.id] ?? [];
    if (list.some((x) => x.t === 'leave' && x.s === l.s && x.e === l.e && x.src !== 'mis')) {
      j.duplicates.push(l);
      continue;
    }
    if (!canEditLeave(actor.access.subject, (r as unknown as { teams?: string[] }).teams ?? []).allowed) {
      j.outOfScope.push(l);
      continue;
    }
    if ((r.joining && l.e < r.joining) || (r.exit && l.s > r.exit)) {
      j.outsideEmployment.push(l);
      continue;
    }
    lists.set(
      r.id,
      applyAllocation(
        list,
        { s: l.s, e: l.e, t: 'leave', lt: l.type, note: l.note || undefined, src: 'manual' },
        'plain',
      ),
    );
    j.add.push(l);
    if (l.s < today) j.past.leaves++;
    if (!leaveTypes.includes(l.type) && !j.unknownTypes.includes(l.type)) j.unknownTypes.push(l.type);
  }
  const have = new Set(st.settings.holidays.map((h) => h.d));
  const removed = new Set<string>(
    ((st.settings as unknown as { removedHolidays?: string[] }).removedHolidays ?? []) as string[],
  );
  for (const d of p.holidays) {
    if (have.has(d)) continue;
    if (removed.has(d)) {
      j.holidaysSkipped.push({ d, why: 'deleted in Pulse before' });
      continue;
    }
    if (!actor.access.permissions.has('holidays.edit')) {
      j.holidaysSkipped.push({ d, why: 'needs permission to edit holidays' });
      continue;
    }
    j.holidaysAdd.push(d);
    have.add(d);
    if (d < today) j.past.holidays++;
  }
  j.people = [...lists.keys()].sort();
  return { j, lists };
}

function fp(st: Awaited<ReturnType<typeof loadEngineState>>, people: string[]) {
  const h = createHash('sha256');
  for (const id of [...people].sort()) h.update(`${id}|${st.v.resources.get(id)?.allocVersion ?? -1}\n`);
  h.update(st.holidayVersions);
  return h.digest('hex');
}

function view(p: LeavePayload, j: Judged) {
  return {
    file: p.file,
    counts: {
      rows: p.leaves.length + p.unmatched.length + p.skippedRows.length,
      add: j.add.length,
      duplicates: j.duplicates.length,
      unmatched: p.unmatched.length,
      outOfScope: j.outOfScope.length,
      outsideEmployment: j.outsideEmployment.length,
      invalidRows: p.skippedRows.length,
      holidays: j.holidaysAdd.length,
      people: j.people.length,
    },
    add: j.add,
    duplicates: j.duplicates,
    unmatched: p.unmatched,
    outOfScope: j.outOfScope,
    outsideEmployment: j.outsideEmployment,
    invalidRows: p.skippedRows,
    holidays: j.holidaysAdd,
    holidaysSkipped: j.holidaysSkipped,
    unknownTypes: j.unknownTypes,
    past: j.past,
  };
}

function needLeave(actor: Actor) {
  if (!actor.access.permissions.has('leave.edit') || !actor.access.permissions.has('mis.import'))
    throw forbidden('Importing the leave tracker needs MIS import and leave permissions.');
}

export async function previewLeaveImport(deps: MisDeps, actor: Actor, body: { file: UploadFile }) {
  const now = deps.now?.() ?? new Date();
  try {
    needLeave(actor);
    await expireOld(deps.db, now);
    const lim = limitsOf(deps);
    const bytes = decodeUpload(body.file, lim.maxBytes);
    let parsed: ReturnType<typeof parseLeaveTracker>;
    try {
      const r = await readWorkbookFull(bytes, { zip: lim, maxCells: lim.maxCells });
      parsed = parseLeaveTracker(XLSX, r.wb);
    } catch (e) {
      // Workbook safety refusals and the parser's own messages ("No LEAVE sheet found …") are user-facing text.
      const msg =
        e instanceof WorkbookRejected || e instanceof Error ? e.message : 'The workbook could not be read.';
      throw new AppError(422, 'WORKBOOK_REJECTED', `${safeName(body.file.name)}: ${msg}`);
    }
    const st = await loadEngineState(deps.db);
    const byName = resourceByName(st);
    const unmatched = new Set<string>();
    const leaves: LeaveRow[] = [];
    for (const l of parsed.leaves) {
      const r = byName.get(l.name.toLowerCase().replace(/\s+/g, ' ').trim());
      if (!r) {
        unmatched.add(l.name);
        continue;
      }
      leaves.push({
        rid: r.id,
        name: r.name,
        s: l.s,
        e: l.e,
        type: l.type.slice(0, 64),
        note: (l.note || '').slice(0, 500),
      });
    }
    const payload: LeavePayload = {
      leaves,
      holidays: parsed.holidays,
      unmatched: [...unmatched].sort(),
      skippedRows: parsed.skipped,
      file: { name: safeName(body.file.name), bytes: bytes.byteLength, sha256: sha256(bytes) },
    };
    const tz = await getSetting<string>(deps.db, 'studioTimeZone', 'Asia/Kolkata');
    const today = studioToday(tz, now);
    const types = await getSetting<string[]>(deps.db, 'leaveTypes', []);
    const { j } = judge(st, payload, actor, today, types);
    const v = view(payload, j);
    const hours = Number(await getSetting(deps.db, 'misPreviewHours', 24)) || 24;
    const row = await deps.db.import.create({
      data: {
        kind: 'leave',
        plannerName: payload.file.name,
        plannerBytes: payload.file.bytes,
        plannerSha256: payload.file.sha256,
        status: 'previewed',
        counts: v.counts,
        preview: { counts: v.counts } as Prisma.InputJsonValue,
        validationErrors: { unmatched: payload.unmatched.length, invalidRows: payload.skippedRows.length },
        payload: payload as unknown as Prisma.InputJsonValue,
        fingerprint: fp(st, j.people),
        expiresAt: new Date(now.getTime() + Math.min(Math.max(hours, 1), 168) * 3600_000),
        createdBy: actor.user.id,
      },
    });
    await writeAudit(deps.db, {
      actor: auditActor(actor),
      action: 'leave.import.preview',
      entityType: 'import',
      entityId: row.id,
      target: payload.file.name,
      newValue: { file: payload.file, counts: v.counts },
      requestId: actor.requestId,
    });
    return { id: row.id, ...v };
  } catch (e) {
    await writeAudit(deps.db, {
      actor: auditActor(actor),
      action: 'leave.import.preview',
      outcome: e instanceof AppError && e.status === 403 ? 'denied' : 'failure',
      entityType: 'import',
      newValue: { code: e instanceof AppError ? e.code : 'ERROR', file: safeName(body.file?.name ?? '') },
      requestId: actor.requestId,
    }).catch(() => undefined);
    throw e;
  }
}

export async function applyLeaveImport(deps: MisDeps, actor: Actor, id: number, body: { reason?: string }) {
  const now = deps.now?.() ?? new Date();
  try {
    needLeave(actor);
    await expireOld(deps.db, now);
    return await inTx(deps.db, async (tx) => {
      const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM imports WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) throw notFound('Import not found.');
      const row = await tx.import.findUniqueOrThrow({ where: { id } });
      if (row.kind !== 'leave') throw notFound('Import not found.');
      if (row.status === 'applied')
        throw new AppError(409, 'ALREADY_APPLIED', 'This import has already been applied.');
      if (row.status !== 'previewed' || !row.payload)
        throw new AppError(
          410,
          'PREVIEW_EXPIRED',
          'This preview has expired or was discarded. Upload the file again.',
        );
      const payload = row.payload as unknown as LeavePayload;
      const people = [...new Set(payload.leaves.map((l) => l.rid))].sort();
      if (people.length)
        await tx.$queryRaw`SELECT id FROM resources WHERE id IN (${Prisma.join(people)}) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT d FROM holidays ORDER BY d FOR UPDATE`;
      const st = await loadEngineState(tx);
      const tz = await getSetting<string>(tx, 'studioTimeZone', 'Asia/Kolkata');
      const today = studioToday(tz, now);
      const types = await getSetting<string[]>(tx, 'leaveTypes', []);
      const { j, lists } = judge(st, payload, actor, today, types);
      if (fp(st, j.people) !== row.fingerprint)
        throw new AppError(
          409,
          'PREVIEW_STALE',
          'Bookings or holidays changed after this preview. Refresh the preview and check it again.',
        );
      if (j.past.leaves || j.past.holidays) {
        if (!canEditPast(actor.access.subject).allowed)
          throw new AppError(
            403,
            'PAST_LOCKED',
            'This file has leave or holidays before today, which needs permission to edit past bookings.',
          );
        if (!body.reason || body.reason.trim().length < 10)
          throw new AppError(
            422,
            'REASON_REQUIRED',
            'This file changes past dates. Give a reason of at least 10 characters.',
          );
      }
      const by = actor.user.name;
      for (const rid of j.people) {
        const before = st.alloc[rid] ?? [];
        const after = lists.get(rid)!;
        const keep = new Set(after.map((r) => String(r.id)));
        const removed = before.filter((r) => !keep.has(String(r.id))).map((r) => String(r.id));
        if (removed.length)
          await tx.allocation.deleteMany({ where: { resourceId: rid, id: { in: removed } } });
        const old = new Map(before.map((r, i) => [String(r.id), { r, i }]));
        for (let i = 0; i < after.length; i++) {
          const r = after[i]!;
          const data = rangeToData(r);
          const o = old.get(String(r.id));
          if (!o)
            await tx.allocation.create({
              data: { id: String(r.id), resourceId: rid, seq: i, ...data, createdBy: by, updatedBy: by },
            });
          else if (JSON.stringify(rangeToData(o.r)) !== JSON.stringify(data) || o.i !== i)
            await tx.allocation.update({
              where: { id: String(r.id) },
              data: { ...data, seq: i, updatedBy: by },
            });
        }
        await tx.resource.update({ where: { id: rid }, data: { allocVersion: { increment: 1 } } });
        const mine = j.add.filter((l) => l.rid === rid);
        await writeAudit(tx, {
          actor: auditActor(actor),
          action: 'leave.import',
          entityType: 'resource',
          entityId: rid,
          target: mine[0]?.name ?? rid,
          newValue: { importId: id, leave: mine.map((l) => ({ s: l.s, e: l.e, type: l.type })) },
          reason: body.reason ?? null,
          requestId: actor.requestId,
        });
      }
      for (const d of j.holidaysAdd) {
        await tx.holiday.create({
          data: { d: toDate(d)!, label: 'Holiday', detected: false, createdBy: by, updatedBy: by },
        });
        await writeAudit(tx, {
          actor: auditActor(actor),
          action: 'holiday.create',
          entityType: 'holiday',
          entityId: d,
          target: 'Holiday',
          newValue: { d, label: 'Holiday', importId: id },
          reason: body.reason ?? null,
          requestId: actor.requestId,
        });
      }
      const v = view(payload, j);
      const upd = await tx.import.updateMany({
        where: { id, status: 'previewed' },
        data: {
          status: 'applied',
          appliedAt: now,
          appliedBy: actor.user.id,
          payload: Prisma.DbNull,
          counts: v.counts,
          reason: body.reason?.trim().slice(0, 500) || null,
        },
      });
      if (upd.count !== 1)
        throw new AppError(409, 'ALREADY_APPLIED', 'This import has already been applied.');
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'leave.import.apply',
        entityType: 'import',
        entityId: id,
        target: payload.file.name,
        newValue: { counts: v.counts },
        reason: body.reason ?? null,
        requestId: actor.requestId,
      });
      await bumpDataVersion(tx);
      return { id, counts: v.counts };
    });
  } catch (e) {
    await writeAudit(deps.db, {
      actor: auditActor(actor),
      action: 'leave.import.apply',
      outcome: e instanceof AppError && e.status === 403 ? 'denied' : 'failure',
      entityType: 'import',
      entityId: id,
      newValue: { code: e instanceof AppError ? e.code : 'ERROR' },
      requestId: actor.requestId,
    }).catch(() => undefined);
    throw e;
  }
}

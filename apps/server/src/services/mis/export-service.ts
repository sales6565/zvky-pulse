/**
 * Export for MIS (handoff doc 06) and the MIS format setting (DECISIONS P-31).
 *
 * The day labels come from the engine matrix exactly as the prototype's `misLabel`: weekends/holidays → Idle,
 * booked → client name (or the project's client), leave → Leave, training/internal → their label, idle and
 * not booked → Idle. People: everyone not Inactive who has joined by the end of the window. Projects: open ones.
 * Generated on the server; nothing personal beyond names and the MIS master fields is written (no contact data).
 */
import { addDays, buildMatrix, iso2n, mkIsWork, ST, statusAt } from '@pulse/core';
import {
  buildMisPlanner,
  buildMisRunning,
  EMPTY_MIS_FORMAT,
  learnMisFormat,
  misPlannerFileName,
  misRunningFileName,
  readWorkbookFull,
  WorkbookRejected,
  workbookBytes,
  type MisFormat,
} from '@pulse/xlsx';
import { z } from 'zod';
import type { Db } from '../../db.js';
import { AppError } from '../../errors.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../audit.js';
import { studioToday } from '../booking-plan.js';
import { auditActor, inTx, stale, type Actor } from '../common.js';
import { loadEngineState, type EngineState } from './engine-state.js';
import { decodeUpload, limitsOf, safeName, sha256, type MisDeps, type UploadFile } from './import-service.js';

const forbidden = (msg: string) => new AppError(403, 'FORBIDDEN', msg);

const ARGB = z.string().regex(/^[0-9A-Fa-f]{8}$/);
export const MisFormatSchema = z.object({
  cf: z
    .array(
      z.object({
        k: z.enum(['eq', 'has']),
        t: z.string().max(255),
        bg: ARGB.nullable(),
        fc: ARGB.nullable(),
        b: z.boolean(),
      }),
    )
    .max(1000),
  staticFill: z.record(z.string().max(255), ARGB),
  clients: z.array(z.string().max(255)).max(5000),
});

export async function misFormatOf(db: Db | Prisma.TransactionClient): Promise<MisFormat> {
  const row = await db.setting.findUnique({ where: { key: 'misFormat' } });
  const ok = row ? MisFormatSchema.safeParse(row.value) : null;
  return ok?.success ? (ok.data as MisFormat) : EMPTY_MIS_FORMAT;
}

export function misLevel(r: { sourceLevel?: string; level?: string }): string {
  return r.sourceLevel || ({ 'Mid-Level': 'Mid' } as Record<string, string>)[r.level ?? ''] || r.level || '';
}

/** Prototype `misModel` + `misLabel`, on the engine matrix. */
export function misModel(st: EngineState, start: string, weeks: number) {
  const n = weeks * 7,
    end = addDays(start, n - 1);
  const days: string[] = [];
  for (let i = 0; i < n; i++) days.push(addDays(start, i));
  const M = buildMatrix(st, { start, end, planEnd: end });
  const isWork = mkIsWork(st.settings);
  const CL = new Map(st.clients.map((c) => [c.id, c]));
  const PR = new Map(st.projects.map((p) => [p.id, p]));
  const label = (rid: string, iso: string): string => {
    if (!isWork(iso2n(iso))) return 'Idle';
    const s = statusAt(M, rid, iso);
    const ref = s.ref || ({} as Record<string, string>);
    if (s.st === ST.WORK) {
      const c =
        (ref.c && CL.get(ref.c)) ||
        (ref.p && PR.get(ref.p as string) && CL.get(PR.get(ref.p as string)!.clientId));
      return c ? c.name : (ref.l as string) || 'Idle';
    }
    if (s.st === ST.LEAVE) return 'Leave';
    if (s.st === ST.TRAINING) return (ref.l as string) || 'Training';
    if (s.st === ST.INTERNAL) return (ref.l as string) || 'Internal';
    return 'Idle';
  };
  const people = st.resources
    .filter((r) => r.status !== 'Inactive' && (!r.joining || r.joining <= end))
    .map((r) => ({ r, labels: days.map((d) => label(r.id, d)) }));
  const holidayName = new Map(st.settings.holidays.map((h) => [h.d, h.label]));
  return {
    start,
    end,
    days,
    off: days.map((d) => !isWork(iso2n(d))),
    holidayNames: days.map((d) => holidayName.get(d) ?? ''),
    people,
  };
}

export const ExportBody = z.object({
  which: z.enum(['planner', 'running']),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weeks: z.union([z.literal(4), z.literal(6), z.literal(8)]).default(6),
});

export async function exportMis(deps: MisDeps, actor: Actor, body: z.infer<typeof ExportBody>) {
  const now = deps.now?.() ?? new Date();
  if (!actor.access.permissions.has('mis.export')) {
    await writeAudit(deps.db, {
      actor: auditActor(actor),
      action: 'mis.export',
      outcome: 'denied',
      entityType: 'export',
      newValue: body,
      requestId: actor.requestId,
    }).catch(() => undefined);
    throw forbidden('You don’t have permission to export MIS files.');
  }
  if (new Date(body.start + 'T00:00:00Z').getUTCDay() !== 1)
    throw new AppError(422, 'INVALID', 'The start week must be a Monday.');
  const st = await loadEngineState(deps.db);
  const tz =
    typeof st.settings.studioTimeZone === 'string' ? (st.settings.studioTimeZone as string) : 'Asia/Kolkata';
  const today = studioToday(tz, now);
  const format = await misFormatOf(deps.db);
  let bytes: Uint8Array, name: string, people: number;
  if (body.which === 'planner') {
    const d = misModel(st, body.start, body.weeks);
    people = d.people.length;
    const wb = buildMisPlanner({
      days: d.days,
      off: d.off,
      holidayNames: d.holidayNames,
      people: d.people.map(({ r, labels }) => ({
        name: r.name,
        dept: r.dept || '',
        primary: r.primary || '',
        level: misLevel(r),
        empId: r.empId || '',
        designation: r.designation || '',
        seniority: r.level === 'Lead' ? 'Lead' : '',
        secondary: (r.secondary || [])[0] || '',
        labels,
      })),
      clients: st.clients.map((c) => ({ name: c.name, color: c.color || '#3D85C6' })),
      format,
      now,
    });
    bytes = await workbookBytes(wb);
    name = misPlannerFileName(body.start, today);
  } else {
    const CL = new Map(st.clients.map((c) => [c.id, c.name]));
    const open = st.projects.filter((p) => !['Closed', 'Completed'].includes(String(p.status)));
    const wb = buildMisRunning({
      projects: open.map((p) => ({
        client: CL.get(p.clientId) ?? '',
        name: p.name,
        producer: p.producer || '',
        coProducers: p.coProducers || [],
        leads: (p.leads || []).map((l) => ({ name: l.name, discipline: l.discipline || '' })),
      })),
      misOrder: (st.settings.misOrder as { producers?: string[]; leads?: string[] }) || {},
      now,
    });
    bytes = await workbookBytes(wb);
    name = misRunningFileName(today);
    people = open.length;
  }
  await writeAudit(deps.db, {
    actor: auditActor(actor),
    action: 'mis.export',
    entityType: 'export',
    target: name,
    newValue: {
      which: body.which,
      start: body.start,
      weeks: body.weeks,
      rows: people,
      bytes: bytes.byteLength,
      sha256: sha256(bytes),
      learnedFormat: format.cf.length > 0 || format.clients.length > 0,
    },
    requestId: actor.requestId,
  });
  return { bytes, name };
}

// ----------------------------------------------------------------------------------------- MIS format (P-31)

export async function getMisFormat(db: Db) {
  const row = await db.setting.findUnique({ where: { key: 'misFormat' } });
  const f = await misFormatOf(db);
  return {
    learned: f.cf.length > 0 || f.clients.length > 0 || Object.keys(f.staticFill).length > 0,
    rules: f.cf.length,
    fills: Object.keys(f.staticFill).length,
    clients: f.clients.length,
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
    format: f,
  };
}

export async function learnFormat(deps: MisDeps, actor: Actor, body: { file: UploadFile; version: number }) {
  if (!actor.access.permissions.has('mis.export'))
    throw forbidden('You don’t have permission to change the MIS export format.');
  const lim = limitsOf(deps);
  const bytes = decodeUpload(body.file, lim.maxBytes);
  let learned: ReturnType<typeof learnMisFormat>;
  try {
    const r = await readWorkbookFull(bytes, { zip: lim, maxCells: lim.maxCells });
    learned = learnMisFormat(r.raw);
  } catch (e) {
    if (e instanceof WorkbookRejected)
      throw new AppError(422, 'WORKBOOK_REJECTED', `${safeName(body.file.name)}: ${e.message}`);
    throw e;
  }
  const { stats, ...format } = learned;
  const valid = MisFormatSchema.parse(format);
  return inTx(deps.db, async (tx) => {
    const row = await tx.setting.findUnique({ where: { key: 'misFormat' } });
    if ((row?.version ?? 0) !== body.version) throw stale('The MIS export format', row?.version ?? 0);
    await tx.setting.upsert({
      where: { key: 'misFormat' },
      update: {
        value: valid as unknown as Prisma.InputJsonValue,
        version: { increment: 1 },
        updatedBy: actor.user.name,
      },
      create: {
        key: 'misFormat',
        value: valid as unknown as Prisma.InputJsonValue,
        version: 1,
        updatedBy: actor.user.name,
      },
    });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'mis.format.learn',
      entityType: 'setting',
      entityId: 'misFormat',
      target: safeName(body.file.name),
      oldValue: row ? { version: row.version } : null,
      newValue: {
        ...stats,
        file: { name: safeName(body.file.name), bytes: bytes.byteLength, sha256: sha256(bytes) },
      },
      requestId: actor.requestId,
    });
    return { ...stats, version: (row?.version ?? 0) + 1 };
  });
}

export async function resetFormat(deps: MisDeps, actor: Actor, version: number) {
  if (!actor.access.permissions.has('mis.export'))
    throw forbidden('You don’t have permission to change the MIS export format.');
  return inTx(deps.db, async (tx) => {
    const row = await tx.setting.findUnique({ where: { key: 'misFormat' } });
    if ((row?.version ?? 0) !== version) throw stale('The MIS export format', row?.version ?? 0);
    if (row)
      await tx.setting.update({
        where: { key: 'misFormat' },
        data: {
          value: EMPTY_MIS_FORMAT as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
          updatedBy: actor.user.name,
        },
      });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'mis.format.reset',
      entityType: 'setting',
      entityId: 'misFormat',
      requestId: actor.requestId,
    });
    return { version: (row?.version ?? 0) + (row ? 1 : 0) };
  });
}

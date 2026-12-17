/**
 * MIS import (handoff doc 05; owner Phase 5 §4–§10; DECISIONS P-31–P-42).
 *
 *   preview  → read both workbooks in memory (zip guard, cell limits), parse with the engine, plan the merge on the
 *              current data, store the sanitised parsed model + fingerprint in `imports` (status previewed).
 *   repreview→ recompute with the user's decisions (conflict choices, exclusions) and refresh the fingerprint.
 *   apply    → lock people / projects / clients / settings / holidays, re-plan on the locked data, refuse if the
 *              fingerprint changed (PREVIEW_STALE), check permissions and the historical policy, write everything
 *              in one transaction, save the snapshot, audit, mark applied (once only).
 *   discard  → status discarded, parsed model deleted.
 * Original workbooks are never stored or written to disk (B-09).
 */
import { createHash } from 'node:crypto';
import {
  buildMatrix,
  makeSnapshot,
  parsePlanner,
  parseRunning,
  type PlannerParse,
  type RunningParse,
} from '@pulse/core';
import { readWorkbookFull, WorkbookRejected, XLSX, type ZipLimits } from '@pulse/xlsx';
import type { Db } from '../../db.js';
import { AppError, notFound } from '../../errors.js';
import { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../audit.js';
import { studioToday } from '../booking-plan.js';
import { auditActor, bumpDataVersion, getSetting, inTx, toDate, toIso, type Actor } from '../common.js';
import { ensureListRows } from '../master.js';
import { fingerprint, loadEngineState, MERGE_SETTINGS, type EngineState } from './engine-state.js';
import { persistImport } from './persist.js';
import {
  planImport,
  prepareIncoming,
  type AmbiguousHoliday,
  type ImportDecisions,
  type ImportPlan,
  type ImportWarning,
} from './merge-plan.js';

export interface MisDeps {
  db: Db;
  now?: () => Date;
  limits?: Partial<ZipLimits> & { maxCells?: number };
}
export interface UploadFile {
  name: string;
  /** base64 of the .xlsx bytes */
  data: string;
}

const forbidden = (msg: string) => new AppError(403, 'FORBIDDEN', msg);
const rejected = (msg: string, details?: unknown) => new AppError(422, 'WORKBOOK_REJECTED', msg, details);

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export function decodeUpload(f: UploadFile, maxBytes: number): Uint8Array {
  // base64 is ~4/3 of the bytes; refuse early without decoding a huge string.
  if (f.data.length > Math.ceil((maxBytes * 4) / 3) + 8)
    throw rejected(`${safeName(f.name)} is larger than the ${Math.round(maxBytes / 1048576)} MB limit.`);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(f.data))
    throw rejected(`${safeName(f.name)} was not received correctly.`);
  return new Uint8Array(Buffer.from(f.data, 'base64'));
}
/** File names are metadata only; never used as a path (no path traversal possible). */
export const safeName = (n: string) =>
  String(n)
    .replace(/[\\/]+/g, '_')
    // eslint-disable-next-line no-control-regex -- strip control characters from a display-only name
    .replace(/[\u0000-\u001f]/g, '')
    .slice(0, 255) || 'workbook.xlsx';

export function limitsOf(deps: MisDeps) {
  return { ...deps.limits, maxBytes: deps.limits?.maxBytes ?? 15 * 1048576 };
}

interface Parsed {
  planner: PlannerParse;
  running: RunningParse;
  meta: {
    kind: 'planner' | 'running';
    name: string;
    bytes: number;
    sha256: string;
    externalLinks: boolean;
  }[];
}

/** Read and identify the two workbooks (either order, as the prototype allowed). */
export async function parseMisPair(files: UploadFile[], deps: MisDeps): Promise<Parsed> {
  if (files.length !== 2)
    throw rejected('Choose both files: the Studio Planner and the Running Project List.');
  const lim = limitsOf(deps);
  const read = await Promise.all(
    files.map(async (f) => {
      const bytes = decodeUpload(f, lim.maxBytes);
      try {
        const r = await readWorkbookFull(bytes, { zip: lim, maxCells: lim.maxCells });
        return { f, bytes, r };
      } catch (e) {
        if (e instanceof WorkbookRejected) throw rejected(`${safeName(f.name)}: ${e.message}`);
        throw e;
      }
    }),
  );
  let planner: PlannerParse | null = null,
    running: RunningParse | null = null;
  const meta: Parsed['meta'] = [];
  const problems: string[] = [];
  for (const { f, bytes, r } of read) {
    let kind: 'planner' | 'running' | null = null;
    try {
      const p = parsePlanner(XLSX, r.wb);
      if (!planner) {
        planner = p;
        kind = 'planner';
      }
    } catch {
      try {
        const q = parseRunning(XLSX, r.wb);
        if ((q.producers.length || q.leads.length) && !running) {
          running = q;
          kind = 'running';
        }
      } catch {
        /* not a running list either */
      }
    }
    if (!kind)
      problems.push(
        `${safeName(f.name)} doesn’t look like the Studio Planner (resource rows × date columns) or the Running Project List (Producers / Lead sheets with “Sl No”).`,
      );
    else
      meta.push({
        kind,
        name: safeName(f.name),
        bytes: bytes.byteLength,
        sha256: sha256(bytes),
        externalLinks: r.report.hasExternalLinks,
      });
  }
  if (!planner && !problems.length) problems.push('Neither file is a Studio Planner.');
  if (!running && !problems.length) problems.push('Neither file is a Running Project List.');
  if (problems.length) throw rejected(problems.join(' '), { problems });
  return { planner: planner!, running: running!, meta };
}

function expiryHours(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 168 ? n : 24;
}

/** Lazy clean-up (no background job): expired previews lose their parsed model. */
export async function expireOld(db: Db, now: Date) {
  await db.import.updateMany({
    where: { status: { in: ['uploaded', 'previewed'] }, expiresAt: { lt: now } },
    data: { status: 'discarded', payload: Prisma.DbNull, error: 'Preview expired' },
  });
}

/** Kept between preview and apply (sanitised engine parse; no contact columns are ever read). */
interface Payload {
  planner: PlannerParse;
  running: RunningParse;
  asOf: string;
  files: Parsed['meta'];
}

function summarise(plan: ImportPlan & { ambiguousHolidays: AmbiguousHoliday[] }, st: EngineState) {
  const pv = plan.preview;
  const name = (id: string) =>
    plan.after.resources.find((r) => r.id === id)?.name ?? st.resources.find((r) => r.id === id)?.name ?? id;
  const proj = (id: string) => {
    const p = plan.after.projects.find((x) => x.id === id);
    const c = p && plan.after.clients.find((x) => x.id === p.clientId);
    return p ? `${c ? c.name + ' · ' : ''}${p.name}` : id;
  };
  const cname = (id?: string) => (id ? (plan.after.clients.find((c) => c.id === id)?.name ?? '') : '');
  const pname = (id?: string | null) =>
    id ? (plan.after.projects.find((p) => p.id === id)?.name ?? '') : '';
  const updated = pv.updatedResources.map((u) => {
    const b = st.resources.find((r) => r.id === u.id) as unknown as Record<string, unknown> | undefined;
    const a = plan.after.resources.find((r) => r.id === u.id) as unknown as
      Record<string, unknown> | undefined;
    return {
      id: u.id,
      name: name(u.id),
      fields: u.fields.map((f) => ({ field: f, from: b?.[f] ?? '', to: a?.[f] ?? '' })),
    };
  });
  // Fields protected by manual edits that MIS would have changed (doc 05: edited fields are never overwritten).
  const protectedFields: { id: string; name: string; field: string; pulse: unknown; mis: unknown }[] = [];
  const incBy = new Map(plan.inc.resources.map((r) => [r.key, r]));
  for (const r of st.resources) {
    const ed = (r.edited ?? {}) as Record<string, boolean>;
    const ir = incBy.get(r.name.toLowerCase().replace(/\s+/g, ' ').trim());
    if (!ir) continue;
    for (const f of ['dept', 'primary', 'level'] as const)
      if (ed[f] && ir[f] && (r as unknown as Record<string, unknown>)[f] !== ir[f])
        protectedFields.push({
          id: r.id,
          name: r.name,
          field: f,
          pulse: (r as unknown as Record<string, unknown>)[f],
          mis: ir[f],
        });
  }
  return {
    window: plan.window,
    counts: {
      people: plan.inc.resources.length,
      projects: plan.inc.projects.length,
      newResources: pv.newResources.length,
      missingResources: pv.missingResources.length,
      updatedResources: pv.updatedResources.length,
      newClients: pv.newClients.length,
      newProjects: pv.newProjects.length,
      closedProjects: pv.closedProjects.length,
      reopenedProjects: pv.reopenedProjects.length,
      ownerChanges: pv.ownerChanges.length,
      changedAlloc: pv.changedAlloc.length,
      conflicts: pv.conflicts.length,
      holidays: pv.holidays.length,
      ambiguousHolidays: plan.ambiguousHolidays.length,
      notes: pv.notes.length,
      warnings: plan.warnings.length,
      unmapped: Object.values(plan.after.alloc)
        .flat()
        .filter((a) => a.src === 'mis' && a.t === 'client' && !a.p && a.e >= plan.window.start).length,
    },
    newResources: pv.newResources.map((id) => ({ id, name: name(id) })),
    // Candidates stay listed so the importer can tick / untick them; `kept` / `deactivate` say what applying does.
    missingResources: pv.missingResources.map((id) => ({
      id,
      name: name(id),
      deactivate: plan.after.resources.find((r) => r.id === id)?.status === 'Inactive',
    })),
    updatedResources: updated,
    protectedFields,
    newClients: pv.newClients,
    newProjects: pv.newProjects.map((id) => ({ id, name: proj(id) })),
    // P-35: listed with what closing would affect; closing happens only when explicitly chosen.
    closedProjects: pv.closedProjects.map((id) => {
      const before = st.projects.find((p) => p.id === id);
      let bookings = 0,
        people = 0,
        future = 0;
      for (const list of Object.values(plan.after.alloc)) {
        const mine = list.filter((a) => a.p === id);
        if (mine.length) people++;
        bookings += mine.length;
        future += mine.filter((a) => a.e >= plan.window.start).length;
      }
      return {
        id,
        name: proj(id),
        status: before?.status ?? '',
        producer: before?.producer ?? '',
        coProducers: before?.coProducers ?? [],
        bookings,
        people,
        currentOrFutureBookings: future,
        kept: plan.after.projects.find((p) => p.id === id)?.status !== 'Closed',
      };
    }),
    // P-44: weekdays the planner suggests as holidays but cannot prove; a holiday only when confirmed.
    ambiguousHolidays: plan.ambiguousHolidays,
    mapping: {
      carried: plan.mapping.carried,
      unmapped: plan.mapping.unmapped,
      inferredRemoved: plan.mapping.inferredRemoved,
      suggestions: plan.mapping.suggestions.slice(0, 500).map((g) => ({
        ...g,
        name: name(g.resource),
        clientName: cname(g.client),
        projectName: pname(g.project),
      })),
    },
    reopenedProjects: pv.reopenedProjects.map((id) => ({ id, name: proj(id) })),
    ownerChanges: pv.ownerChanges.map((c: { id: string; field: string; from: string; to: string }) => ({
      ...c,
      name: proj(c.id),
    })),
    changedAlloc: pv.changedAlloc.map((id) => ({ id, name: name(id) })),
    conflicts: pv.conflicts.map(
      (c: {
        id: string;
        resource: string;
        manual: { s: string; e: string; c?: string; p?: string; t: string; l?: string };
        mis: { s: string; e: string; c?: string; t: string; l?: string };
      }) => ({
        id: c.id,
        resource: c.resource,
        name: name(c.resource),
        pulse: {
          s: c.manual.s,
          e: c.manual.e,
          label: cname(c.manual.c) || c.manual.l || c.manual.t,
          project: pname(c.manual.p),
        },
        mis: { s: c.mis.s, e: c.mis.e, label: cname(c.mis.c) || c.mis.l || c.mis.t },
      }),
    ),
    holidays: pv.holidays,
    notes: pv.notes,
    warnings: plan.warnings,
    pastChanges: {
      people: plan.pastChanges.people.map((id) => ({ id, name: name(id) })),
      holidays: plan.pastChanges.holidays,
    },
    earliestChange: plan.earliestChange,
  };
}
export type ImportSummary = ReturnType<typeof summarise>;

async function planFor(
  db: Db | Prisma.TransactionClient,
  payload: Payload,
  decisions: ImportDecisions,
  actor: Actor,
  now: Date,
) {
  const st = await loadEngineState(db);
  const tz =
    typeof st.settings.studioTimeZone === 'string' ? (st.settings.studioTimeZone as string) : 'Asia/Kolkata';
  const today = studioToday(tz, now);
  const regs = await db.resourceEmpId.findMany({ select: { empId: true, resourceId: true } });
  // P-44: the incoming data depends on which ambiguous holidays are confirmed, so it is rebuilt each time.
  const { inc, ambiguousHolidays } = prepareIncoming(
    st,
    payload.planner,
    payload.running,
    decisions.confirmHolidays,
  );
  const plan = planImport(st, inc, decisions, {
    today,
    by: actor.user.name,
    at: now.toISOString(),
    empIdOwner: new Map(regs.map((r) => [r.empId, r.resourceId])),
  });
  for (const f of payload.files)
    if (f.externalLinks)
      plan.warnings.push({
        code: 'EXTERNAL_LINKS',
        message: `${f.name} contains links to other workbooks. They were not followed; only the values saved in the file were read.`,
      } satisfies ImportWarning);
  return { st, plan: Object.assign(plan, { ambiguousHolidays }), today };
}

function guessAsOf(files: Parsed['meta'], planner: PlannerParse, today: string): string {
  // Same rule as the prototype: "09_15" in the planner's file name → 15 Sep (year from the planner window).
  const f = files.find((x) => x.kind === 'planner');
  const m = f?.name.match(/(\d{1,2})[_\-.](\d{1,2})(?!.*\d{1,2}[_\-.]\d{1,2})/);
  if (m) {
    const y0 = +(planner.start || today).slice(0, 4);
    const mm = +m[1]!,
      dd = +m[2]!;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      let yr = y0;
      if (mm < 4 && +planner.start.slice(5, 7) >= 4) yr++;
      return `${yr}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }
  return today;
}

function needImport(actor: Actor) {
  if (!actor.access.permissions.has('mis.import'))
    throw forbidden('You don’t have permission to import MIS files.');
}

async function auditFailure(
  db: Db,
  actor: Actor,
  action: string,
  err: unknown,
  info: Record<string, unknown>,
) {
  const denied = err instanceof AppError && err.status === 403;
  const code = err instanceof AppError ? err.code : 'ERROR';
  try {
    await writeAudit(db, {
      actor: auditActor(actor),
      action,
      outcome: denied ? 'denied' : 'failure',
      entityType: 'import',
      entityId: (info.importId as number | undefined) ?? null,
      newValue: { code, message: err instanceof Error ? err.message.slice(0, 300) : 'error', ...info },
      requestId: actor.requestId,
    });
  } catch {
    /* never mask the original error */
  }
}

export async function previewMisImport(
  deps: MisDeps,
  actor: Actor,
  body: { files: UploadFile[]; asOf?: string },
) {
  const now = deps.now?.() ?? new Date();
  try {
    needImport(actor);
    await expireOld(deps.db, now);
    const parsed = await parseMisPair(body.files, deps);
    const tz = await getSetting<string>(deps.db, 'studioTimeZone', 'Asia/Kolkata');
    const asOf = body.asOf || guessAsOf(parsed.meta, parsed.planner, studioToday(tz, now));
    const payload: Payload = { planner: parsed.planner, running: parsed.running, asOf, files: parsed.meta };
    const decisions: ImportDecisions = {
      closeMissingProjects: false, // P-35: opt-in
      deactivateMissing: false,
      conflicts: {},
    };
    const { st, plan } = await planFor(deps.db, payload, decisions, actor, now);
    const summary = summarise(plan, st);
    const pl = parsed.meta.find((m) => m.kind === 'planner')!,
      rn = parsed.meta.find((m) => m.kind === 'running')!;
    const hours = expiryHours(await getSetting(deps.db, 'misPreviewHours', 24));
    const row = await deps.db.import.create({
      data: {
        kind: 'mis',
        asOf: toDate(asOf),
        plannerName: pl.name,
        plannerBytes: pl.bytes,
        plannerSha256: pl.sha256,
        runningName: rn.name,
        runningBytes: rn.bytes,
        runningSha256: rn.sha256,
        status: 'previewed',
        counts: summary.counts,
        validationErrors: summary.warnings as unknown as Prisma.InputJsonValue,
        preview: { counts: summary.counts, window: summary.window } as Prisma.InputJsonValue,
        payload: payload as unknown as Prisma.InputJsonValue,
        decisions: decisions as Prisma.InputJsonValue,
        fingerprint: fingerprint(st),
        expiresAt: new Date(now.getTime() + hours * 3600_000),
        createdBy: actor.user.id,
      },
    });
    await writeAudit(deps.db, {
      actor: auditActor(actor),
      action: 'mis.import.preview',
      entityType: 'import',
      entityId: row.id,
      target: `${pl.name} + ${rn.name}`,
      newValue: {
        files: parsed.meta.map(({ name, bytes, sha256: h }) => ({ name, bytes, sha256: h })),
        asOf,
        counts: summary.counts,
      },
      requestId: actor.requestId,
    });
    return { id: row.id, asOf, files: parsed.meta, decisions, expiresAt: row.expiresAt, ...summary };
  } catch (e) {
    await auditFailure(deps.db, actor, 'mis.import.preview', e, {
      files: (body.files ?? []).map((f) => safeName(f.name)),
    });
    throw e;
  }
}

async function openImport(db: Db, id: number) {
  const row = await db.import.findUnique({ where: { id } });
  if (!row || row.kind !== 'mis') throw notFound('Import not found.');
  return row;
}
function payloadOf(row: { status: string; payload: unknown }) {
  if (row.status === 'applied')
    throw new AppError(409, 'ALREADY_APPLIED', 'This import has already been applied.');
  if (row.status !== 'previewed' || !row.payload || !(row.payload as { planner?: unknown }).planner)
    throw new AppError(
      410,
      'PREVIEW_EXPIRED',
      'This preview has expired or was discarded. Upload the files again.',
    );
  return row.payload as unknown as Payload;
}

export async function repreviewMisImport(
  deps: MisDeps,
  actor: Actor,
  id: number,
  decisions: ImportDecisions,
) {
  const now = deps.now?.() ?? new Date();
  needImport(actor);
  await expireOld(deps.db, now);
  const row = await openImport(deps.db, id);
  const payload = payloadOf(row);
  const { st, plan } = await planFor(deps.db, payload, decisions, actor, now);
  const summary = summarise(plan, st);
  await deps.db.import.update({
    where: { id },
    data: {
      decisions: decisions as Prisma.InputJsonValue,
      fingerprint: fingerprint(st),
      counts: summary.counts,
      validationErrors: summary.warnings as unknown as Prisma.InputJsonValue,
    },
  });
  return { id, asOf: payload.asOf, files: payload.files, decisions, expiresAt: row.expiresAt, ...summary };
}

export interface ApplyBody {
  decisions: ImportDecisions;
  reason?: string;
  replaceSnapshot?: boolean;
}

export async function applyMisImport(deps: MisDeps, actor: Actor, id: number, body: ApplyBody) {
  const now = deps.now?.() ?? new Date();
  try {
    needImport(actor);
    await expireOld(deps.db, now);
    await ensureListRows(deps.db, MERGE_SETTINGS);
    const result = await inTx(deps.db, async (tx) => {
      // Lock order: people, projects, clients, settings, holidays — then the import row.
      await tx.$queryRaw`SELECT id FROM resources ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM projects ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM clients ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT \`key\` FROM settings WHERE \`key\` IN (${Prisma.join(MERGE_SETTINGS)}) ORDER BY \`key\` FOR UPDATE`;
      await tx.$queryRaw`SELECT d FROM holidays ORDER BY d FOR UPDATE`;
      const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM imports WHERE id = ${id} FOR UPDATE`;
      if (!rows.length) throw notFound('Import not found.');
      const row = await tx.import.findUniqueOrThrow({ where: { id } });
      if (row.kind !== 'mis') throw notFound('Import not found.');
      const payload = payloadOf(row);
      // Decisions must be the ones the preview was refreshed with (the fingerprint covers the data, not choices).
      const { st, plan, today } = await planFor(tx, payload, body.decisions, actor, now);
      if (fingerprint(st) !== row.fingerprint)
        throw new AppError(
          409,
          'PREVIEW_STALE',
          'Pulse data changed after this preview (someone edited bookings, people, projects or lists). Refresh the preview and check it again before applying.',
        );
      // Permissions for what this import actually changes (P-42).
      const perms = actor.access.permissions;
      if (plan.changedLists.length && !perms.has('bookings.edit_any'))
        throw forbidden(
          'Applying this import changes bookings of other people, which needs “Edit any booking”.',
        );
      if (
        (plan.preview.newResources.length || plan.preview.updatedResources.length) &&
        !perms.has('resources.edit')
      )
        throw forbidden(
          'Applying this import adds or updates people, which needs “Edit the resource master”.',
        );
      if (plan.pastChanges.people.length || plan.pastChanges.holidays.length) {
        if (!perms.has('bookings.edit_past'))
          throw new AppError(
            403,
            'PAST_LOCKED',
            `This import changes dates before today (${toIsoLabel(plan.earliestChange)}). That needs permission to edit past bookings.`,
          );
        if (!body.reason || body.reason.trim().length < 10)
          throw new AppError(
            422,
            'REASON_REQUIRED',
            'This import changes past dates. Give a reason of at least 10 characters.',
            {
              past: plan.pastChanges,
            },
          );
      }
      // P-35: closing projects is opt-in and needs an explicit confirmation.
      const beforeStatus = new Map(st.projects.map((p) => [p.id, p.status]));
      const closing = plan.after.projects.filter(
        (p) => p.status === 'Closed' && beforeStatus.get(p.id) !== 'Closed',
      );
      if (closing.length && body.decisions.confirmCloseProjects !== true)
        throw new AppError(
          422,
          'CONFIRM_REQUIRED',
          `This import would close ${closing.length} project(s) missing from the Running Project List. Confirm closing them, or untick them.`,
          { projects: closing.map((p) => p.id) },
        );
      // Snapshot for the as-of date (one per date).
      const snapId = toDate(payload.asOf)!;
      const existing = await tx.snapshot.findUnique({ where: { id: snapId }, select: { id: true } });
      if (existing && !body.replaceSnapshot)
        throw new AppError(
          409,
          'SNAPSHOT_EXISTS',
          `A snapshot for ${payload.asOf} already exists. Confirm to replace it with this import.`,
        );
      const counts = await persistImport(tx, st, plan.after, auditActor(actor), {
        importId: id,
        requestId: actor.requestId,
      });
      const M2 = buildMatrix(plan.after, {
        start: plan.window.start,
        end: plan.window.end,
        planEnd: plan.window.end,
      });
      const snap = makeSnapshot(plan.after, M2, {
        asOf: payload.asOf,
        start: plan.window.start,
        days: plan.inc.days,
        at: now.toISOString(),
        by: actor.user.name,
        files: payload.files.map((f) => f.name),
      });
      // Server addition: joining/exit per person, for "who is leaving" in What changed (P-39).
      const extra = new Map(
        plan.after.resources.map((r) => [r.id, { joining: r.joining || '', exit: r.exit || '' }]),
      );
      const data = {
        ...snap,
        resources: snap.resources.map((r: { id: string }) => ({ ...r, ...extra.get(r.id) })),
        counts: {
          resources: plan.after.resources.filter((r) => r.status !== 'Inactive').length,
          projects: plan.after.projects.filter((p) => !['Closed', 'Completed'].includes(String(p.status)))
            .length,
          clients: plan.after.clients.length,
        },
      };
      await tx.snapshot.upsert({
        where: { id: snapId },
        update: { data: data as unknown as Prisma.InputJsonValue, importId: id, createdAt: now },
        create: { id: snapId, data: data as unknown as Prisma.InputJsonValue, importId: id },
      });
      const upd = await tx.import.updateMany({
        where: { id, status: 'previewed' },
        data: {
          status: 'applied',
          appliedAt: now,
          appliedBy: actor.user.id,
          decisions: body.decisions as Prisma.InputJsonValue,
          reason: body.reason?.trim().slice(0, 500) || null,
          payload: Prisma.DbNull,
          counts: { ...summarise(plan, st).counts, written: counts } as unknown as Prisma.InputJsonValue,
        },
      });
      if (upd.count !== 1)
        throw new AppError(409, 'ALREADY_APPLIED', 'This import has already been applied.');
      const pv = plan.preview;
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'mis.import.apply',
        entityType: 'import',
        entityId: id,
        target: `Snapshot ${payload.asOf}`,
        newValue: {
          summary: `${pv.newResources.length} new people, ${pv.newProjects.length} new projects, ${pv.changedAlloc.length} changed allocations, ${pv.closedProjects.length} closed, ${pv.conflicts.length} conflicts`,
          decisions: {
            closeMissingProjects: body.decisions.closeMissingProjects === true,
            deactivateMissing: !!body.decisions.deactivateMissing,
            conflicts: body.decisions.conflicts ?? {},
            keepOpen: body.decisions.keepOpen ?? [],
            keepActive: body.decisions.keepActive ?? [],
          },
          written: counts,
          past: plan.pastChanges.people.length + plan.pastChanges.holidays.length,
          today,
        },
        reason: body.reason ?? null,
        requestId: actor.requestId,
      });
      await bumpDataVersion(tx);
      return { id, asOf: payload.asOf, written: counts, snapshot: payload.asOf };
    });
    return result;
  } catch (e) {
    await auditFailure(deps.db, actor, 'mis.import.apply', e, { importId: id });
    throw e;
  }
}
const toIsoLabel = (d: string | null) => d ?? '';

export async function discardImport(deps: MisDeps, actor: Actor, id: number) {
  needImport(actor);
  const row = await deps.db.import.findUnique({ where: { id } });
  if (!row) throw notFound('Import not found.');
  if (row.status === 'applied')
    throw new AppError(409, 'ALREADY_APPLIED', 'An applied import cannot be discarded.');
  await deps.db.import.update({ where: { id }, data: { status: 'discarded', payload: Prisma.DbNull } });
  await writeAudit(deps.db, {
    actor: auditActor(actor),
    action: 'mis.import.discard',
    entityType: 'import',
    entityId: id,
    requestId: actor.requestId,
  });
  return { id, status: 'discarded' };
}

export async function listImports(deps: MisDeps, limit = 50) {
  await expireOld(deps.db, deps.now?.() ?? new Date());
  const rows = await deps.db.import.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 200),
    select: {
      id: true,
      kind: true,
      asOf: true,
      plannerName: true,
      plannerBytes: true,
      plannerSha256: true,
      runningName: true,
      runningBytes: true,
      runningSha256: true,
      status: true,
      counts: true,
      validationErrors: true,
      decisions: true,
      error: true,
      reason: true,
      createdAt: true,
      createdBy: true,
      appliedAt: true,
      appliedBy: true,
      expiresAt: true,
    },
  });
  const ids = [...new Set(rows.flatMap((r) => [r.createdBy, r.appliedBy]).filter((x): x is number => !!x))];
  const users = ids.length
    ? await deps.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const nm = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    ...r,
    asOf: toIso(r.asOf),
    createdByName: r.createdBy ? (nm.get(r.createdBy) ?? '') : '',
    appliedByName: r.appliedBy ? (nm.get(r.appliedBy) ?? '') : '',
  }));
}

export async function getImport(deps: MisDeps, actor: Actor, id: number) {
  const row = await deps.db.import.findUnique({ where: { id } });
  if (!row) throw notFound('Import not found.');
  if (
    row.kind === 'mis' &&
    row.status === 'previewed' &&
    row.payload &&
    actor.access.permissions.has('mis.import')
  )
    return {
      status: row.status,
      kind: row.kind,
      ...(await repreviewMisImport(deps, actor, id, (row.decisions ?? {}) as ImportDecisions)),
    };
  const { payload: _p, fingerprint: _f, ...meta } = row;
  void _p;
  void _f;
  // Detail panel (Phase 6): who, the snapshot it made, and its audit trail. Never the workbook (B-09: not kept).
  const ids = [row.createdBy, row.appliedBy].filter((x): x is number => !!x);
  const [users, snaps, events] = await Promise.all([
    ids.length
      ? deps.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    deps.db.snapshot.findMany({ where: { importId: id }, select: { id: true, createdAt: true } }),
    deps.db.activityLog.findMany({
      where: { entityType: 'import', entityId: String(id) },
      orderBy: { id: 'asc' },
      take: 50,
      select: { id: true, at: true, byName: true, action: true, outcome: true, reason: true },
    }),
  ]);
  const nm = new Map(users.map((u) => [u.id, u.name]));
  return {
    ...meta,
    asOf: toIso(row.asOf),
    createdByName: row.createdBy ? (nm.get(row.createdBy) ?? '') : '',
    appliedByName: row.appliedBy ? (nm.get(row.appliedBy) ?? '') : '',
    snapshots: snaps.map((x) => ({ id: toIso(x.id), createdAt: x.createdAt.toISOString() })),
    events: events.map((e) => ({ ...e, id: e.id.toString(), at: e.at.toISOString() })),
    fileRetained: false,
  };
}

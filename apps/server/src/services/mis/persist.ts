/**
 * Write the result of an MIS import merge to the database: only what changed, inside the caller's transaction,
 * with an audit row per changed record (rule 7). Never hard-deletes people, projects or clients.
 */
import type { Range, State } from '@pulse/core';
import type { Prisma } from '../../generated/prisma/client.js';
import { writeAudit, type AuditActor, type Tx } from '../audit.js';
import { rangeToData, toDate } from '../common.js';
import { syncDepartmentTeam } from '../resources.js';
import { MERGE_SETTINGS, type EngineState } from './engine-state.js';

const STATUS_TO_DB: Record<string, Prisma.ProjectCreateInput['status']> = {
  Active: 'Active',
  'Starting soon': 'StartingSoon',
  'On hold': 'OnHold',
  Completed: 'Completed',
  Closed: 'Closed',
};
const DISC_TO_DB: Record<string, 'none' | 'StaticArt' | 'Animation'> = {
  '': 'none',
  'Static Art': 'StaticArt',
  Animation: 'Animation',
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

type AnyObj = Record<string, unknown>;

export interface PersistCounts {
  settings: number;
  holidays: number;
  clients: number;
  projectsCreated: number;
  projectsUpdated: number;
  resourcesCreated: number;
  resourcesUpdated: number;
  bookingLists: number;
  rangesWritten: number;
}

function ownersOf(p: AnyObj) {
  const rows: {
    role: 'co_producer' | 'lead';
    name: string;
    discipline: 'none' | 'StaticArt' | 'Animation';
    position: number;
  }[] = [];
  const seen = new Set<string>();
  let i = 0;
  for (const n of (p.coProducers as string[]) ?? []) {
    const k = `co|${n}|none`;
    if (n && !seen.has(k)) {
      seen.add(k);
      rows.push({ role: 'co_producer', name: n.slice(0, 191), discipline: 'none', position: i++ });
    }
  }
  for (const l of (p.leads as { name: string; discipline: string }[]) ?? []) {
    const d = DISC_TO_DB[l.discipline] ?? 'none';
    const k = `lead|${l.name}|${d}`;
    if (l.name && !seen.has(k)) {
      seen.add(k);
      rows.push({ role: 'lead', name: l.name.slice(0, 191), discipline: d, position: i++ });
    }
  }
  return rows;
}

/** Replace a person's booking list with `after` (keeping ids and order), bump alloc_version. */
async function writeList(
  tx: Tx,
  rid: string,
  before: Range[],
  after: Range[],
  by: string,
  expectAllocVersion: number,
) {
  const keep = new Set(after.map((r) => String(r.id)));
  const removed = before.map((r) => String(r.id)).filter((id) => !keep.has(id));
  if (removed.length) await tx.allocation.deleteMany({ where: { resourceId: rid, id: { in: removed } } });
  const old = new Map(before.map((r, i) => [String(r.id), { r, i }]));
  let n = 0;
  const created: Prisma.AllocationCreateManyInput[] = [];
  for (let i = 0; i < after.length; i++) {
    const r = after[i]!;
    const id = String(r.id);
    const data = rangeToData(r);
    const o = old.get(id);
    if (!o) {
      created.push({ id, resourceId: rid, seq: i, ...data, createdBy: by, updatedBy: by });
      n++;
    } else if (!same(rangeToData(o.r), data) || o.i !== i) {
      await tx.allocation.update({ where: { id }, data: { ...data, seq: i, updatedBy: by } });
      n++;
    }
  }
  if (created.length) await tx.allocation.createMany({ data: created }); // one statement per person
  const upd = await tx.resource.updateMany({
    where: { id: rid, allocVersion: expectAllocVersion },
    data: { allocVersion: { increment: 1 } },
  });
  if (upd.count !== 1) throw new Error('alloc_version moved during import'); // locked: cannot happen
  return n;
}

export async function persistImport(
  tx: Tx,
  before: EngineState,
  after: State,
  actor: AuditActor,
  ctx: { importId: number; requestId?: string | null },
): Promise<PersistCounts> {
  const by = actor.name;
  const audit = (
    action: string,
    entityType: string,
    entityId: string,
    target: string,
    oldValue: unknown,
    newValue: unknown,
  ) =>
    writeAudit(tx, {
      actor,
      action,
      entityType,
      entityId,
      target,
      oldValue,
      newValue: { ...(newValue as AnyObj), importId: ctx.importId },
      requestId: ctx.requestId ?? null,
    });
  const counts: PersistCounts = {
    settings: 0,
    holidays: 0,
    clients: 0,
    projectsCreated: 0,
    projectsUpdated: 0,
    resourcesCreated: 0,
    resourcesUpdated: 0,
    bookingLists: 0,
    rangesWritten: 0,
  };
  const bs = before.settings as unknown as AnyObj,
    as = after.settings as unknown as AnyObj;
  // Settings (master lists, MIS column order).
  for (const k of MERGE_SETTINGS) {
    if (k === 'removedHolidays' || k === 'workDays' || same(bs[k], as[k])) continue;
    await tx.setting.upsert({
      where: { key: k },
      update: { value: as[k] as Prisma.InputJsonValue, version: { increment: 1 }, updatedBy: by },
      create: { key: k, value: as[k] as Prisma.InputJsonValue, updatedBy: by },
    });
    await audit('setting.update', 'setting', k, k, bs[k], { value: as[k] });
    counts.settings++;
  }
  // Holidays detected in the planner.
  const hb = new Set(before.settings.holidays.map((h) => h.d));
  for (const h of after.settings.holidays)
    if (!hb.has(h.d)) {
      await tx.holiday.create({
        data: { d: toDate(h.d)!, label: h.label || 'Holiday', detected: true, createdBy: by, updatedBy: by },
      });
      await audit('holiday.create', 'holiday', h.d, h.label || 'Holiday', null, {
        d: h.d,
        label: h.label,
        detected: true,
      });
      counts.holidays++;
    }
  // Clients (new only; existing clients are never recoloured).
  const cb = new Set(before.clients.map((c) => c.id));
  for (const c of after.clients as unknown as AnyObj[])
    if (!cb.has(String(c.id))) {
      await tx.client.create({
        data: {
          id: String(c.id),
          name: String(c.name).slice(0, 191),
          code: null,
          color: String(c.color || '#3E5BD8').slice(0, 7),
          notes: null,
          src: 'mis',
          createdBy: by,
          updatedBy: by,
        },
      });
      await audit('client.create', 'client', String(c.id), String(c.name), null, {
        name: c.name,
        color: c.color,
        src: 'mis',
      });
      counts.clients++;
    }
  // Projects.
  const pb = new Map((before.projects as unknown as AnyObj[]).map((p) => [String(p.id), p]));
  for (const p of after.projects as unknown as AnyObj[]) {
    const id = String(p.id);
    const old = pb.get(id);
    const fields = {
      producer: (p.producer as string) || null,
      status: STATUS_TO_DB[String(p.status)] ?? 'Active',
      inProducerList: (p.inProducerList as boolean | undefined) ?? null,
      inLeadList: (p.inLeadList as boolean | undefined) ?? null,
      closedBy: (p.closedBy as string | undefined) ?? null,
      closedAt: p.closedAt ? new Date(String(p.closedAt)) : null,
    };
    if (!old) {
      await tx.project.create({
        data: {
          id,
          matchKey: (p.key as string) || null,
          name: String(p.name).slice(0, 191),
          clientId: String(p.clientId),
          ...fields,
          priority: 'Normal',
          notes: (p.notes as string) || null,
          src: 'mis',
          edited: {},
          createdBy: by,
          updatedBy: by,
          owners: { create: ownersOf(p) },
        },
      });
      await audit('project.create', 'project', id, String(p.name), null, {
        name: p.name,
        clientId: p.clientId,
        producer: p.producer,
        coProducers: p.coProducers,
        leads: p.leads,
        src: 'mis',
      });
      counts.projectsCreated++;
      continue;
    }
    const pick = (x: AnyObj) => ({
      producer: x.producer || '',
      coProducers: x.coProducers ?? [],
      leads: x.leads ?? [],
      status: x.status,
      inProducerList: x.inProducerList ?? null,
      inLeadList: x.inLeadList ?? null,
      closedBy: x.closedBy ?? null,
    });
    const a = pick(old),
      b = pick(p);
    if (same(a, b)) continue;
    await tx.project.update({ where: { id }, data: { ...fields, version: { increment: 1 }, updatedBy: by } });
    if (!same(a.coProducers, b.coProducers) || !same(a.leads, b.leads)) {
      await tx.projectOwner.deleteMany({ where: { projectId: id } });
      await tx.projectOwner.createMany({ data: ownersOf(p).map((o) => ({ ...o, projectId: id })) });
    }
    await audit(
      b.status === 'Closed' && a.status !== 'Closed' ? 'project.close' : 'project.update',
      'project',
      id,
      String(p.name),
      a,
      b,
    );
    counts.projectsUpdated++;
  }
  // Resources.
  const rb = new Map((before.resources as unknown as AnyObj[]).map((r) => [String(r.id), r]));
  for (const r of after.resources as unknown as AnyObj[]) {
    const id = String(r.id);
    const old = rb.get(id);
    const data = {
      name: String(r.name).slice(0, 191),
      dept: (r.dept as string) || null,
      primarySkill: (r.primary as string) || null,
      secondary: (r.secondary as string[]) ?? [],
      software: (r.software as string[]) ?? [],
      level: (r.level as string) || null,
      sourceLevel: (r.sourceLevel as string) || null,
      designation: (r.designation as string) || null,
      empId: (r.empId as string) || null,
      joining: toDate(r.joining as string),
      status: r.status as 'Active' | 'Upcoming' | 'Inactive',
      inactiveBy: (r.inactiveBy as string | undefined) ?? null,
    };
    const register = async () => {
      if (!data.empId) return;
      const reg = await tx.resourceEmpId.findUnique({ where: { empId: data.empId } });
      if (!reg)
        await tx.resourceEmpId.create({
          data: { empId: data.empId, resourceId: id, kind: 'official', assignedBy: by },
        });
    };
    if (!old) {
      await tx.resource.create({
        data: {
          id,
          ...data,
          aliases: [],
          proficiency: {},
          edited: {},
          src: 'mis',
          createdBy: by,
          updatedBy: by,
        },
      });
      await register();
      await syncDepartmentTeam(tx, id, data.dept);
      await audit('resource.create', 'resource', id, data.name, null, { ...data, src: 'mis' });
      counts.resourcesCreated++;
    } else {
      const pick = (x: AnyObj) => ({
        dept: x.dept || '',
        primary: x.primary || '',
        secondary: x.secondary ?? [],
        software: x.software ?? [],
        level: x.level || '',
        sourceLevel: x.sourceLevel || '',
        designation: x.designation || '',
        empId: x.empId || '',
        joining: x.joining || '',
        status: x.status,
        inactiveBy: x.inactiveBy ?? null,
      });
      const a = pick(old),
        b = pick(r);
      if (!same(a, b)) {
        const { name: _n, ...upd } = data;
        void _n;
        await tx.resource.update({
          where: { id },
          data: { ...upd, version: { increment: 1 }, updatedBy: by },
        });
        if (a.empId !== b.empId) await register();
        if (a.dept !== b.dept) await syncDepartmentTeam(tx, id, data.dept);
        await audit('resource.update', 'resource', id, data.name, a, b);
        counts.resourcesUpdated++;
      }
    }
    // Booking list.
    const lb = before.alloc[id] ?? [];
    const la = after.alloc[id] ?? [];
    if (
      !same(
        lb.map((x) => rangeToData(x)),
        la.map((x) => rangeToData(x)),
      ) ||
      !same(
        lb.map((x) => x.id),
        la.map((x) => x.id),
      )
    ) {
      const v = before.v.resources.get(id)?.allocVersion ?? 0;
      counts.rangesWritten += await writeList(tx, id, lb, la, by, v);
      await audit(
        'booking.import',
        'resource',
        id,
        data.name,
        { ranges: lb.length, mis: lb.filter((x) => x.src === 'mis').length },
        {
          ranges: la.length,
          mis: la.filter((x) => x.src === 'mis').length,
        },
      );
      counts.bookingLists++;
    }
  }
  return counts;
}

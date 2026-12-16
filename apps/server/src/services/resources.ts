/**
 * Resource master (Phase 3). Resources are studio people; they never log in and no contact details are stored.
 * No hard deletes: "Mark as left" sets an exit date and the Inactive status (X3, P-18).
 * Manual edits are recorded in `edited` so that MIS imports never overwrite them (handoff doc 05).
 * Employee IDs are unique when assigned and never re-used for anyone else (B-24, `resource_emp_ids`).
 * Every department is a team; membership follows the department (P-17).
 */
import { clean, key, slug } from '@pulse/core';
import type { ResourceCreate, ResourceUpdate } from '@pulse/shared';
import type { Db } from '../db.js';
import { AppError, notFound } from '../errors.js';
import { writeAudit, type Tx } from './audit.js';
import { auditActor, bumpDataVersion, inTx, invalid, stale, toDate, toIso, type Actor } from './common.js';

const TEMP_PREFIX = 'TMP-';
const conflict = (code: string, msg: string) => new AppError(409, code, msg);

type ResourceRow = NonNullable<Awaited<ReturnType<Db['resource']['findUnique']>>>;

/** API / audit view of a resource (engine field names). */
export function resourceView(r: ResourceRow, teams: string[] = []) {
  return {
    id: r.id,
    name: r.name,
    aliases: (r.aliases as string[]) ?? [],
    empId: r.empId ?? '',
    empIdTemp: r.empIdTemp,
    dept: r.dept ?? '',
    primary: r.primarySkill ?? '',
    secondary: (r.secondary as string[]) ?? [],
    software: (r.software as string[]) ?? [],
    proficiency: (r.proficiency as Record<string, string>) ?? {},
    level: r.level ?? '',
    sourceLevel: r.sourceLevel ?? '',
    designation: r.designation ?? '',
    joining: toIso(r.joining) ?? '',
    exit: toIso(r.exitDate) ?? undefined,
    status: r.status,
    inactiveBy: r.inactiveBy ?? undefined,
    src: r.src,
    edited: (r.edited as Record<string, boolean>) ?? {},
    version: r.version,
    allocVersion: r.allocVersion,
    teams,
    created: r.createdAt.toISOString(),
    createdBy: r.createdBy ?? undefined,
  };
}
export type ResourceView = ReturnType<typeof resourceView>;

/** Keep the department team and membership in step with the resource's department. */
export async function syncDepartmentTeam(tx: Tx, resourceId: string, dept: string | null): Promise<void> {
  const deptTeams = await tx.teamMember.findMany({
    where: { resourceId, team: { kind: 'department' } },
    include: { team: true },
  });
  for (const m of deptTeams)
    if (m.team.name !== dept)
      await tx.teamMember.delete({ where: { teamId_resourceId: { teamId: m.teamId, resourceId } } });
  if (!dept) return;
  const team = await tx.team.upsert({
    where: { name: dept },
    update: {},
    create: { name: dept, kind: 'department' },
  });
  await tx.teamMember.upsert({
    where: { teamId_resourceId: { teamId: team.id, resourceId } },
    update: {},
    create: { teamId: team.id, resourceId },
  });
}

/** Allocate the next temporary employee ID. The counter row is locked, so two requests never get the same one. */
async function nextTempId(tx: Tx): Promise<string> {
  const rows = await tx.$queryRaw<
    { value: string }[]
  >`SELECT value FROM meta WHERE \`key\` = 'temp_emp_seq' FOR UPDATE`;
  let n = Number(rows[0]?.value ?? 0);
  for (;;) {
    n += 1;
    const id = TEMP_PREFIX + String(n).padStart(6, '0');
    if (!(await tx.resourceEmpId.findUnique({ where: { empId: id } }))) {
      await tx.meta.upsert({
        where: { key: 'temp_emp_seq' },
        update: { value: String(n) },
        create: { key: 'temp_emp_seq', value: String(n) },
      });
      return id;
    }
  }
}

/**
 * Assign `empId` to `resourceId` (B-24). Refuses an ID that belongs, or ever belonged, to someone else.
 * The previous ID of this person is retired (kept in the register, never reusable by others).
 */
async function assignEmpId(tx: Tx, resourceId: string, empId: string | null, temp: boolean, by: string) {
  const current = await tx.resourceEmpId.findMany({ where: { resourceId, retiredAt: null } });
  for (const c of current)
    if (c.empId !== empId)
      await tx.resourceEmpId.update({ where: { empId: c.empId }, data: { retiredAt: new Date() } });
  if (!empId) return;
  const reg = await tx.resourceEmpId.findUnique({ where: { empId } });
  if (reg && reg.resourceId !== resourceId)
    throw conflict(
      'EMP_ID_TAKEN',
      `Employee ID ${empId} belongs (or belonged) to another person and can’t be reused.`,
    );
  if (!temp && empId.toUpperCase().startsWith(TEMP_PREFIX))
    throw invalid(`IDs starting with ${TEMP_PREFIX} are reserved for temporary IDs.`);
  if (reg) await tx.resourceEmpId.update({ where: { empId }, data: { retiredAt: null } });
  else
    await tx.resourceEmpId.create({
      data: { empId, resourceId, kind: temp ? 'temporary' : 'official', assignedBy: by },
    });
}

/** Add new skills to the skills list (prototype behaviour: the form's suggestions grow with use). */
async function learnSkills(tx: Tx, skills: string[], by: string) {
  const want = skills.map(clean).filter(Boolean);
  if (!want.length) return;
  const row = await tx.setting.findUnique({ where: { key: 'disciplines' } });
  const list = ((row?.value as string[]) ?? []).slice();
  let changed = false;
  for (const s of want)
    if (!list.some((x) => key(x) === key(s))) {
      list.push(s);
      changed = true;
    }
  if (!changed) return;
  if (row)
    await tx.setting.update({
      where: { key: 'disciplines' },
      data: { value: list, version: { increment: 1 }, updatedBy: by },
    });
  else await tx.setting.create({ data: { key: 'disciplines', value: list, updatedBy: by } });
}

const EDIT_FIELDS = [
  'name',
  'dept',
  'primary',
  'level',
  'joining',
  'exit',
  'empId',
  'designation',
  'status',
] as const;
const LIST_FIELDS = ['software', 'secondary', 'proficiency'] as const;

function columns(i: Omit<ResourceCreate, 'tempEmpId'> & { empId?: string }) {
  return {
    name: clean(i.name),
    dept: i.dept ? clean(i.dept) : null,
    primarySkill: i.primary ? clean(i.primary) : null,
    secondary: [...new Set(i.secondary.map(clean).filter(Boolean))],
    software: [...new Set(i.software.map(clean).filter(Boolean))],
    proficiency: i.proficiency,
    level: i.level ? clean(i.level) : null,
    designation: i.designation ? clean(i.designation) : null,
    joining: toDate(i.joining || null),
    exitDate: toDate(i.exit || null),
    status: i.status,
  };
}

async function assertUniqueName(tx: Tx, name: string, exceptId?: string) {
  const all = await tx.resource.findMany({ select: { id: true, name: true } });
  if (all.some((r) => r.id !== exceptId && key(r.name) === key(name)))
    throw conflict('DUPLICATE', `${name} already exists.`);
}

async function teamsOf(tx: Tx, id: string) {
  const m = await tx.teamMember.findMany({
    where: { resourceId: id, team: { archivedAt: null } },
    include: { team: true },
  });
  return m.map((x) => x.team.name).sort();
}

export async function createResource(db: Db, actor: Actor, input: ResourceCreate): Promise<ResourceView> {
  return inTx(db, async (tx) => {
    const by = actor.user.name;
    const data = columns(input);
    if (!data.name) throw invalid('Enter a name.');
    await assertUniqueName(tx, data.name);
    let id = 'r-' + slug(data.name);
    while (await tx.resource.findUnique({ where: { id } })) id += '-2';
    let empId = input.empId ? clean(input.empId) : null;
    let temp = false;
    if (!empId && input.tempEmpId) {
      empId = await nextTempId(tx);
      temp = true;
    }
    if (empId && (await tx.resourceEmpId.findUnique({ where: { empId } })))
      throw conflict(
        'EMP_ID_TAKEN',
        `Employee ID ${empId} belongs (or belonged) to another person and can’t be reused.`,
      );
    const r = await tx.resource.create({
      data: {
        id,
        ...data,
        empId,
        empIdTemp: temp,
        aliases: [],
        edited: {},
        src: 'manual',
        createdBy: by,
        updatedBy: by,
      },
    });
    await assignEmpId(tx, id, empId, temp, by);
    await syncDepartmentTeam(tx, id, data.dept);
    await learnSkills(tx, [data.primarySkill ?? '', ...data.secondary], by);
    const view = resourceView(r, await teamsOf(tx, id));
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'resource.create',
      entityType: 'resource',
      entityId: id,
      target: r.name,
      newValue: view,
      requestId: actor.requestId,
    });
    await bumpDataVersion(tx);
    return view;
  });
}

export async function updateResource(
  db: Db,
  actor: Actor,
  id: string,
  input: ResourceUpdate,
): Promise<ResourceView> {
  return inTx(db, async (tx) => {
    const by = actor.user.name;
    const old = await lock(tx, id);
    if (old.version !== input.version) throw stale(old.name, old.version);
    const data = columns(input);
    if (data.name !== old.name) await assertUniqueName(tx, data.name, id);
    const before = resourceView(old, await teamsOf(tx, id));

    // Employee ID (B-24): keep, replace (temporary → official), or ask for a temporary one.
    let empId = input.empId ? clean(input.empId) : null;
    let temp = old.empIdTemp && empId === old.empId;
    if (!empId && input.tempEmpId) {
      empId = old.empIdTemp && old.empId ? old.empId : await nextTempId(tx);
      temp = true;
    }
    if (empId !== old.empId || temp !== old.empIdTemp) await assignEmpId(tx, id, empId, temp, by);

    const edited = { ...((old.edited as Record<string, boolean>) ?? {}) };
    const next = {
      ...before,
      ...{
        name: data.name,
        dept: data.dept ?? '',
        primary: data.primarySkill ?? '',
        level: data.level ?? '',
        joining: input.joining || '',
        exit: input.exit || undefined,
        empId: empId ?? '',
        designation: data.designation ?? '',
        status: data.status,
      },
    };
    for (const f of EDIT_FIELDS) if ((before[f] ?? '') !== (next[f] ?? '')) edited[f] = true;
    const lists = { software: data.software, secondary: data.secondary, proficiency: data.proficiency };
    for (const f of LIST_FIELDS) if (JSON.stringify(before[f]) !== JSON.stringify(lists[f])) edited[f] = true;
    const aliases = (old.aliases as string[]) ?? [];
    const upd = await tx.resource.updateMany({
      where: { id, version: input.version },
      data: {
        ...data,
        empId,
        empIdTemp: temp,
        aliases: data.name !== old.name ? [...new Set([...aliases, old.name])] : aliases,
        edited,
        inactiveBy: data.status === 'Inactive' ? (old.inactiveBy ?? 'user') : null,
        version: { increment: 1 },
        updatedBy: by,
      },
    });
    if (upd.count !== 1) throw stale(old.name);
    if (data.dept !== old.dept) await syncDepartmentTeam(tx, id, data.dept);
    await learnSkills(tx, [data.primarySkill ?? '', ...data.secondary], by);
    const r = await tx.resource.findUniqueOrThrow({ where: { id } });
    const view = resourceView(r, await teamsOf(tx, id));
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'resource.update',
      entityType: 'resource',
      entityId: id,
      target: r.name,
      ...diff(before, view),
      requestId: actor.requestId,
    });
    await bumpDataVersion(tx);
    return view;
  });
}

/** "Mark as left" (X3, P-18): Inactive with an exit date; bookable up to and including the exit date. */
export async function markLeft(db: Db, actor: Actor, id: string, v: { version: number; exit: string }) {
  return setStatus(db, actor, id, v.version, 'resource.mark_left', (old) => {
    if (old.joining && v.exit < toIso(old.joining)!)
      throw invalid('The exit date is before the joining date.');
    const edited = { ...((old.edited as Record<string, boolean>) ?? {}), status: true, exit: true };
    return { status: 'Inactive' as const, exitDate: toDate(v.exit), inactiveBy: 'user', edited };
  });
}

/** Reactivate someone who left: Active again, exit date cleared (P-18). */
export async function reactivate(db: Db, actor: Actor, id: string, v: { version: number }) {
  return setStatus(db, actor, id, v.version, 'resource.reactivate', (old) => {
    const edited = { ...((old.edited as Record<string, boolean>) ?? {}), status: true, exit: true };
    return { status: 'Active' as const, exitDate: null, inactiveBy: null, edited };
  });
}

async function setStatus(
  db: Db,
  actor: Actor,
  id: string,
  version: number,
  action: string,
  change: (old: ResourceRow) => Record<string, unknown>,
) {
  return inTx(db, async (tx) => {
    const old = await lock(tx, id);
    if (old.version !== version) throw stale(old.name, old.version);
    const before = resourceView(old);
    const upd = await tx.resource.updateMany({
      where: { id, version },
      data: { ...change(old), version: { increment: 1 }, updatedBy: actor.user.name },
    });
    if (upd.count !== 1) throw stale(old.name);
    const r = await tx.resource.findUniqueOrThrow({ where: { id } });
    const view = resourceView(r, await teamsOf(tx, id));
    // Bookings after the exit date are kept (history) but no longer count: the engine marks those days Not active.
    const later = view.exit
      ? await tx.allocation.count({ where: { resourceId: id, e: { gt: r.exitDate! }, t: { not: 'leave' } } })
      : 0;
    await writeAudit(tx, {
      actor: auditActor(actor),
      action,
      entityType: 'resource',
      entityId: id,
      target: r.name,
      oldValue: { status: before.status, exit: before.exit ?? null },
      newValue: { status: view.status, exit: view.exit ?? null, bookingsAfterExit: later },
      requestId: actor.requestId,
    });
    await bumpDataVersion(tx);
    return { resource: view, bookingsAfterExit: later };
  });
}

async function lock(tx: Tx, id: string): Promise<ResourceRow> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM resources WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound('Resource not found.');
  return tx.resource.findUniqueOrThrow({ where: { id } });
}

/** Only the fields that changed, before and after (audit). */
export function diff(a: Record<string, unknown>, b: Record<string, unknown>) {
  const oldValue: Record<string, unknown> = {},
    newValue: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'version' || k === 'allocVersion' || k === 'updated' || k === 'edited') continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
      oldValue[k] = a[k];
      newValue[k] = b[k];
    }
  }
  return { oldValue, newValue };
}

export async function getResource(db: Db, id: string) {
  const r = await db.resource.findUnique({ where: { id } });
  if (!r) throw notFound('Resource not found.');
  return resourceView(r, await teamsOf(db, id));
}

/** Change history of a resource: master-data changes and booking changes (audit log; read-only). */
export async function resourceHistory(db: Db, id: string, limit = 200) {
  const rows = await db.activityLog.findMany({
    where: { entityType: 'resource', entityId: id },
    orderBy: { id: 'desc' },
    take: limit,
  });
  return rows.map((r) => ({
    id: String(r.id),
    at: r.at.toISOString(),
    byName: r.byName,
    userId: r.userId,
    entityType: r.entityType,
    entityId: r.entityId,
    action: r.action,
    outcome: r.outcome,
    target: r.target,
    oldValue: parseAudit(r.oldValue),
    newValue: parseAudit(r.newValue),
    reason: r.reason,
  }));
}

/** Audit values are sanitised JSON, possibly truncated; show the raw text when it no longer parses. */
export function parseAudit(v: string | null): unknown {
  if (!v) return null;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return v;
  }
}

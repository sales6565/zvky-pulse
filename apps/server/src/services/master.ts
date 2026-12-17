/**
 * Client master, project master and the Skills & levels lists (Phase 3).
 * Clients and projects are never hard-deleted (X2): projects are closed, archived and reopened; clients archived.
 * Clients are never merged automatically (B-28). Reserved status colours are refused (prototype rule).
 */
import { clean, compact, defaultSettings, key, slug } from '@pulse/core';
import {
  canEditProject,
  LIST_KEYS,
  reservedClash,
  type ClientCreate,
  type ClientUpdate,
  type ListChange,
  type ListKey,
  type ProjectCreate,
  type ProjectUpdate,
} from '@pulse/shared';
import type { Db } from '../db.js';
import { AppError, notFound } from '../errors.js';
import { writeAudit, type Tx } from './audit.js';
import {
  auditActor,
  auditRefusal,
  bumpDataVersion,
  forbidden,
  inTx,
  invalid,
  stale,
  toDate,
  toIso,
  type Actor,
} from './common.js';
import { diff, parseAudit } from './resources.js';

const duplicate = (msg: string) => new AppError(409, 'DUPLICATE', msg);

// ------------------------------------------------------------------------------------------------ clients

type ClientRow = NonNullable<Awaited<ReturnType<Db['client']['findUnique']>>>;
export const clientView = (c: ClientRow) => ({
  id: c.id,
  name: c.name,
  code: c.code ?? '',
  color: c.color,
  notes: c.notes ?? '',
  src: c.src,
  archived: !!c.archivedAt,
  archivedAt: c.archivedAt?.toISOString() ?? null,
  version: c.version,
  created: c.createdAt.toISOString(),
  createdBy: c.createdBy ?? undefined,
});

function checkColor(color: string) {
  const clash = reservedClash(color);
  if (clash.length)
    throw invalid(
      `This colour is too close to ${clash.join(' / ')}. Red always means Idle and orange always means Training — pick another colour.`,
    );
}
async function assertClientName(tx: Tx, name: string, exceptId?: string) {
  const all = await tx.client.findMany({ select: { id: true, name: true } });
  if (all.some((c) => c.id !== exceptId && compact(c.name) === compact(name)))
    throw duplicate(`${name} already exists.`);
}

export async function createClient(db: Db, actor: Actor, i: ClientCreate) {
  return inTx(db, async (tx) => {
    const name = clean(i.name);
    checkColor(i.color);
    await assertClientName(tx, name);
    let id = 'c-' + slug(name);
    while (await tx.client.findUnique({ where: { id } })) id += '-2';
    const c = await tx.client.create({
      data: {
        id,
        name,
        code: i.code || null,
        color: i.color,
        notes: i.notes || null,
        src: 'manual',
        createdBy: actor.user.name,
        updatedBy: actor.user.name,
      },
    });
    await audit(tx, actor, 'client.create', 'client', id, name, undefined, clientView(c));
    return clientView(c);
  });
}

async function lockClient(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM clients WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound('Client not found.');
  return tx.client.findUniqueOrThrow({ where: { id } });
}

export async function updateClient(db: Db, actor: Actor, id: string, i: ClientUpdate) {
  return inTx(db, async (tx) => {
    const old = await lockClient(tx, id);
    if (old.version !== i.version) throw stale(old.name, old.version);
    const name = clean(i.name);
    if (i.color.toLowerCase() !== old.color.toLowerCase()) checkColor(i.color);
    if (name !== old.name) await assertClientName(tx, name, id);
    const c = await tx.client.update({
      where: { id },
      data: {
        name,
        code: i.code || null,
        color: i.color,
        notes: i.notes || null,
        version: { increment: 1 },
        updatedBy: actor.user.name,
      },
    });
    const d = diff(clientView(old), clientView(c));
    await audit(tx, actor, 'client.update', 'client', id, name, d.oldValue, d.newValue);
    return clientView(c);
  });
}

/** Archive (P-14): only without open projects. Archived clients take no new projects or bookings. */
export async function archiveClient(db: Db, actor: Actor, id: string, version: number, archive: boolean) {
  return inTx(db, async (tx) => {
    const old = await lockClient(tx, id);
    if (old.version !== version) throw stale(old.name, old.version);
    if (archive) {
      const open = await tx.project.count({
        where: { clientId: id, archivedAt: null, status: { in: ['Active', 'StartingSoon', 'OnHold'] } },
      });
      if (open)
        throw invalid(
          `${old.name} still has ${open} open project${open === 1 ? '' : 's'}. Close them first.`,
        );
    }
    const c = await tx.client.update({
      where: { id },
      data: {
        archivedAt: archive ? new Date() : null,
        archivedBy: archive ? actor.user.name : null,
        version: { increment: 1 },
        updatedBy: actor.user.name,
      },
    });
    await audit(
      tx,
      actor,
      archive ? 'client.archive' : 'client.unarchive',
      'client',
      id,
      old.name,
      { archived: !!old.archivedAt },
      { archived: archive },
    );
    return clientView(c);
  });
}

// ------------------------------------------------------------------------------------------------ projects

const STATUS_TO_DB = {
  Active: 'Active',
  'Starting soon': 'StartingSoon',
  'On hold': 'OnHold',
  Completed: 'Completed',
  Closed: 'Closed',
} as const;
const STATUS_FROM_DB: Record<string, string> = {
  Active: 'Active',
  StartingSoon: 'Starting soon',
  OnHold: 'On hold',
  Completed: 'Completed',
  Closed: 'Closed',
};
const DISC_TO_DB = { '': 'none', 'Static Art': 'StaticArt', Animation: 'Animation' } as const;
const DISC_FROM_DB: Record<string, string> = { none: '', StaticArt: 'Static Art', Animation: 'Animation' };

type ProjectRow = NonNullable<Awaited<ReturnType<typeof loadProject>>>;
function loadProject(tx: Tx, id: string) {
  return tx.project.findUnique({
    where: { id },
    include: { owners: { orderBy: { position: 'asc' } }, client: true },
  });
}
export function projectView(p: ProjectRow) {
  const co = p.owners.filter((o) => o.role === 'co_producer');
  const leads = p.owners.filter((o) => o.role === 'lead');
  return {
    id: p.id,
    key: p.matchKey ?? undefined,
    name: p.name,
    clientId: p.clientId,
    clientName: p.client.name,
    producer: p.producer ?? '',
    producerUserId: p.producerUserId,
    coProducers: co.map((o) => o.name),
    leads: leads.map((o) => ({ name: o.name, discipline: DISC_FROM_DB[o.discipline] ?? '' })),
    owners: p.owners.map((o) => ({
      role: o.role,
      name: o.name,
      discipline: DISC_FROM_DB[o.discipline] ?? '',
      userId: o.userId,
    })),
    start: toIso(p.startDate) ?? undefined,
    end: toIso(p.endDate) ?? undefined,
    status: STATUS_FROM_DB[p.status],
    priority: p.priority,
    headcount: p.headcount,
    color: p.color ?? undefined,
    notes: p.notes ?? '',
    src: p.src,
    closedBy: p.closedBy ?? undefined,
    closedAt: p.closedAt?.toISOString(),
    archived: !!p.archivedAt,
    archivedAt: p.archivedAt?.toISOString() ?? null,
    edited: (p.edited as Record<string, boolean>) ?? {},
    version: p.version,
    created: p.createdAt.toISOString(),
    createdBy: p.createdBy ?? undefined,
  };
}
export type ProjectView = ReturnType<typeof projectView>;

async function validUserIds(tx: Tx, ids: (number | null | undefined)[]) {
  const want = [...new Set(ids.filter((x): x is number => !!x))];
  if (!want.length) return;
  const n = await tx.user.count({ where: { id: { in: want }, status: { not: 'disabled' } } });
  if (n !== want.length) throw invalid('A linked login does not exist or is deactivated.');
}

function ownerRows(i: ProjectCreate) {
  const seen = new Set<string>();
  const rows: {
    role: 'co_producer' | 'lead';
    name: string;
    discipline: 'none' | 'StaticArt' | 'Animation';
    userId: number | null;
    position: number;
  }[] = [];
  i.coProducers.forEach((o, position) => {
    const k = 'c|' + key(o.name);
    if (seen.has(k)) return;
    seen.add(k);
    rows.push({
      role: 'co_producer',
      name: clean(o.name),
      discipline: 'none',
      userId: o.userId ?? null,
      position,
    });
  });
  i.leads.forEach((o, position) => {
    const k = 'l|' + key(o.name) + '|' + o.discipline;
    if (seen.has(k)) return;
    seen.add(k);
    rows.push({
      role: 'lead',
      name: clean(o.name),
      discipline: DISC_TO_DB[o.discipline],
      userId: o.userId ?? null,
      position,
    });
  });
  return rows;
}

async function assertProjectKey(tx: Tx, clientName: string, name: string, exceptId?: string) {
  const matchKey = compact(clientName) + '|' + compact(name);
  const other = await tx.project.findUnique({ where: { matchKey } });
  if (other && other.id !== exceptId) throw duplicate('That project already exists for this client.');
  return matchKey;
}

export async function createProject(db: Db, actor: Actor, i: ProjectCreate) {
  return inTx(db, async (tx) => {
    const client = await tx.client.findUnique({ where: { id: i.clientId } });
    if (!client) throw invalid('Choose a client.');
    if (client.archivedAt) throw invalid(`${client.name} is archived. Unarchive it before adding projects.`);
    const name = clean(i.name);
    const matchKey = await assertProjectKey(tx, client.name, name);
    // A producer creating a project becomes its producer unless they name someone else (P-13).
    let producerUserId = i.producerUserId ?? null;
    let producer = i.producer ? clean(i.producer) : '';
    if (!producerUserId && !producer && actor.user.role === 'producer') {
      producerUserId = actor.user.id;
      producer = actor.user.name;
    }
    await validUserIds(tx, [
      producerUserId,
      ...i.coProducers.map((o) => o.userId),
      ...i.leads.map((o) => o.userId),
    ]);
    let id = 'p-' + slug(client.name) + '-' + slug(name);
    while (await tx.project.findUnique({ where: { id } })) id += '-2';
    await tx.project.create({
      data: {
        id,
        matchKey,
        name,
        clientId: client.id,
        producer: producer || null,
        producerUserId,
        startDate: toDate(i.start || null),
        endDate: toDate(i.end || null),
        status: STATUS_TO_DB[i.status],
        priority: i.priority,
        headcount: i.headcount ?? null,
        notes: i.notes || null,
        src: 'manual',
        edited: {},
        createdBy: actor.user.name,
        updatedBy: actor.user.name,
        owners: { create: ownerRows(i) },
      },
    });
    const view = projectView((await loadProject(tx, id))!);
    await audit(tx, actor, 'project.create', 'project', id, `${client.name} · ${name}`, undefined, view);
    return view;
  });
}

async function lockProject(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw notFound('Project not found.');
  return (await loadProject(tx, id))!;
}

function mayEdit(actor: Actor, id: string) {
  const d = canEditProject(actor.access.subject, id);
  if (!d.allowed) throw forbidden(d.reason);
}

export async function updateProject(db: Db, actor: Actor, id: string, i: ProjectUpdate) {
  return guardedProject(db, actor, 'project.update', id, () =>
    inTx(db, async (tx) => {
      mayEdit(actor, id);
      const old = await lockProject(tx, id);
      if (old.version !== i.version) throw stale(old.name, old.version);
      const client = await tx.client.findUnique({ where: { id: i.clientId } });
      if (!client) throw invalid('Choose a client.');
      if (client.id !== old.clientId) {
        if (client.archivedAt) throw invalid(`${client.name} is archived.`);
        // Bookings carry the client; moving a project with bookings to another client would rewrite history.
        const n = await tx.allocation.count({ where: { projectId: id } });
        if (n) throw invalid('This project already has bookings, so its client can’t be changed.');
      }
      const name = clean(i.name);
      const matchKey = await assertProjectKey(tx, client.name, name, id);
      await validUserIds(tx, [
        i.producerUserId,
        ...i.coProducers.map((o) => o.userId),
        ...i.leads.map((o) => o.userId),
      ]);
      const before = projectView(old);
      const edited = { ...before.edited };
      const status = STATUS_TO_DB[i.status];
      const closing = (status === 'Closed' || status === 'Completed') && old.status !== status;
      await tx.project.update({
        where: { id },
        data: {
          name,
          matchKey,
          clientId: client.id,
          producer: i.producer ? clean(i.producer) : null,
          producerUserId: i.producerUserId ?? null,
          startDate: toDate(i.start || null),
          endDate: toDate(i.end || null),
          status,
          priority: i.priority,
          headcount: i.headcount ?? null,
          notes: i.notes || null,
          ...(closing ? { closedBy: 'user', closedAt: new Date() } : {}),
          ...(status !== 'Closed' && status !== 'Completed' ? { closedBy: null, closedAt: null } : {}),
          version: { increment: 1 },
          updatedBy: actor.user.name,
          owners: { deleteMany: {}, create: ownerRows(i) },
        },
      });
      const view = projectView((await loadProject(tx, id))!);
      for (const f of [
        'name',
        'producer',
        'coProducers',
        'leads',
        'status',
        'start',
        'end',
        'priority',
        'headcount',
        'notes',
      ] as const)
        if (JSON.stringify(before[f]) !== JSON.stringify(view[f])) edited[f] = true;
      await tx.project.update({ where: { id }, data: { edited } });
      const d = diff(before, view);
      await audit(
        tx,
        actor,
        'project.update',
        'project',
        id,
        `${client.name} · ${name}`,
        d.oldValue,
        d.newValue,
      );
      return { ...view, edited };
    }),
  );
}

/** Close, archive or reopen (X2, P-14). Never deletes; bookings and history stay. */
export async function projectLifecycle(
  db: Db,
  actor: Actor,
  id: string,
  version: number,
  op: 'close' | 'archive' | 'reopen',
) {
  return guardedProject(db, actor, 'project.' + op, id, () =>
    inTx(db, async (tx) => {
      mayEdit(actor, id);
      const old = await lockProject(tx, id);
      if (old.version !== version) throw stale(old.name, old.version);
      let data: Record<string, unknown>;
      if (op === 'close') {
        if (old.status === 'Closed') throw invalid('This project is already closed.');
        data = { status: 'Closed', closedBy: 'user', closedAt: new Date() };
      } else if (op === 'archive') {
        if (old.archivedAt) throw invalid('This project is already archived.');
        if (old.status !== 'Closed' && old.status !== 'Completed')
          throw invalid('Close the project before archiving it.');
        data = { archivedAt: new Date(), archivedBy: actor.user.name };
      } else {
        if (old.client.archivedAt)
          throw invalid(`${old.client.name} is archived. Unarchive the client first.`);
        if (!old.archivedAt && old.status !== 'Closed' && old.status !== 'Completed')
          throw invalid('This project is already open.');
        data = { status: 'Active', closedBy: null, closedAt: null, archivedAt: null, archivedBy: null };
      }
      const edited = { ...((old.edited as Record<string, boolean>) ?? {}), status: true };
      await tx.project.update({
        where: { id },
        data: { ...data, edited, version: { increment: 1 }, updatedBy: actor.user.name },
      });
      const view = projectView((await loadProject(tx, id))!);
      await audit(
        tx,
        actor,
        'project.' + op,
        'project',
        id,
        `${old.client.name} · ${old.name}`,
        { status: STATUS_FROM_DB[old.status], archived: !!old.archivedAt },
        { status: view.status, archived: view.archived },
      );
      return view;
    }),
  );
}

async function guardedProject<T>(
  db: Db,
  actor: Actor,
  action: string,
  id: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (err) {
    await auditRefusal(db, actor, action, err, { type: 'project', id });
    throw err;
  }
}

export async function entityHistory(db: Db, entityType: 'client' | 'project', id: string, limit = 200) {
  const rows = await db.activityLog.findMany({
    where: { entityType, entityId: id },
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

// ------------------------------------------------------------------------------------------------ lists

// The value a list has while no settings row exists — the engine defaults, exactly what every screen shows then
// (services/state.ts). Phase 7 fix: this used to be [] for the engine lists, so the first change on a fresh
// database dropped the default entries (e.g. the two default departments).
const ENGINE_DEFAULT = defaultSettings();
const LIST_DEFAULT: Record<ListKey, string[]> = {
  software: ENGINE_DEFAULT.software,
  levels: ENGINE_DEFAULT.levels,
  departments: ENGINE_DEFAULT.departments,
  disciplines: ENGINE_DEFAULT.disciplines,
  proficiencyLevels: ['Beginner', 'Intermediate', 'Advanced', 'Expert'],
};

/**
 * Make sure the settings rows of these lists exist (default value, version 0 — the same as "no row"), so that
 * `SELECT … FOR UPDATE` always has a row to lock. Without it two first-time changes could both pass the version
 * check (Phase 7 finding). Runs outside the caller's transaction; duplicates are ignored.
 */
export async function ensureListRows(db: Db, keys: readonly string[]) {
  const data = keys
    .filter((k): k is ListKey => k in LIST_DEFAULT)
    .map((k) => ({ key: k, value: LIST_DEFAULT[k].slice(), version: 0 }));
  if (data.length) await db.setting.createMany({ data, skipDuplicates: true });
}

/** How many resources use a list entry (removal is refused while it is in use — prototype rule). */
async function usage(tx: Tx, k: ListKey, v: string): Promise<string[]> {
  const all = await tx.resource.findMany({
    select: {
      id: true,
      dept: true,
      level: true,
      software: true,
      primarySkill: true,
      secondary: true,
      proficiency: true,
    },
  });
  return all
    .filter((r) =>
      k === 'software'
        ? ((r.software as string[]) ?? []).includes(v)
        : k === 'levels'
          ? r.level === v
          : k === 'departments'
            ? r.dept === v
            : k === 'disciplines'
              ? r.primarySkill === v || ((r.secondary as string[]) ?? []).includes(v)
              : Object.values((r.proficiency as Record<string, string>) ?? {}).includes(v),
    )
    .map((r) => r.id);
}

export async function changeList(db: Db, actor: Actor, k: string, c: ListChange) {
  if (!(LIST_KEYS as readonly string[]).includes(k)) throw notFound('Unknown list.');
  const listKey = k as ListKey;
  await ensureListRows(db, [listKey]);
  return inTx(db, async (tx) => {
    await tx.$queryRaw`SELECT \`key\` FROM settings WHERE \`key\` = ${listKey} FOR UPDATE`;
    const row = await tx.setting.findUnique({ where: { key: listKey } });
    const version = row?.version ?? 0;
    if (version !== c.version) throw stale('This list', version);
    const list = ((row?.value as string[]) ?? LIST_DEFAULT[listKey]).slice();
    const v = clean(c.value);
    const at = list.indexOf(v);
    let touched: string[] = [];
    if (c.op === 'add') {
      if (list.some((x) => key(x) === key(v))) throw duplicate(`${v} already exists.`);
      list.push(v);
    } else {
      if (at < 0) throw notFound(`${v} is not in the list.`);
      if (c.op === 'remove') {
        const used = await usage(tx, listKey, v);
        if (used.length)
          throw invalid(
            `${v} is used by ${used.length} ${used.length === 1 ? 'person' : 'people'}; rename it instead.`,
          );
        list.splice(at, 1);
      } else if (c.op === 'move') {
        const to = c.dir === 'up' ? at - 1 : at + 1;
        if (to < 0 || to >= list.length) throw invalid('Already at the end of the list.');
        [list[at], list[to]] = [list[to], list[at]];
      } else {
        const nv = clean(c.to);
        if (nv === v) throw invalid('The new name is the same.');
        if (list.some((x) => x !== v && key(x) === key(nv))) throw duplicate(`${nv} already exists.`);
        list[at] = nv;
        touched = await renameEverywhere(tx, listKey, v, nv, actor.user.name);
      }
    }
    if (row)
      await tx.setting.update({
        where: { key: listKey },
        data: { value: list, version: { increment: 1 }, updatedBy: actor.user.name },
      });
    else
      await tx.setting.create({
        data: { key: listKey, value: list, version: 1, updatedBy: actor.user.name },
      });
    await audit(
      tx,
      actor,
      'list.' + c.op,
      'setting',
      listKey,
      listKey,
      c.op === 'add' ? undefined : { value: v },
      c.op === 'rename'
        ? { value: c.to, resources: touched.length }
        : c.op === 'add'
          ? { value: v }
          : c.op === 'move'
            ? { order: list }
            : undefined,
    );
    return { key: listKey, values: list, version: version + 1, renamedOn: touched.length };
  });
}

/** Rename a list entry on every resource that uses it (prototype m-rename); departments also rename the team. */
async function renameEverywhere(tx: Tx, k: ListKey, from: string, to: string, by: string): Promise<string[]> {
  const ids = await usage(tx, k, from);
  for (const id of ids) {
    const r = await tx.resource.findUniqueOrThrow({ where: { id } });
    const data: Record<string, unknown> = {};
    if (k === 'levels') data.level = to;
    if (k === 'departments') data.dept = to;
    if (k === 'software') {
      data.software = ((r.software as string[]) ?? []).map((x) => (x === from ? to : x));
      const prof = { ...((r.proficiency as Record<string, string>) ?? {}) };
      if (from in prof) {
        prof[to] = prof[from];
        delete prof[from];
      }
      data.proficiency = prof;
    }
    if (k === 'disciplines') {
      if (r.primarySkill === from) data.primarySkill = to;
      data.secondary = ((r.secondary as string[]) ?? []).map((x) => (x === from ? to : x));
      const prof = { ...((r.proficiency as Record<string, string>) ?? {}) };
      if (from in prof) {
        prof[to] = prof[from];
        delete prof[from];
      }
      data.proficiency = prof;
    }
    if (k === 'proficiencyLevels')
      data.proficiency = Object.fromEntries(
        Object.entries((r.proficiency as Record<string, string>) ?? {}).map(([a, b]) => [
          a,
          b === from ? to : b,
        ]),
      );
    await tx.resource.update({ where: { id }, data: { ...data, version: { increment: 1 }, updatedBy: by } });
  }
  if (k === 'departments') {
    const team = await tx.team.findUnique({ where: { name: from } });
    if (team && !(await tx.team.findUnique({ where: { name: to } }))) {
      await tx.team.update({ where: { id: team.id }, data: { name: to, version: { increment: 1 } } });
      await tx.userTeamScope.updateMany({ where: { team: from }, data: { team: to } });
    }
  }
  return ids;
}

async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  target: string,
  oldValue: unknown,
  newValue: unknown,
) {
  await writeAudit(tx, {
    actor: auditActor(actor),
    action,
    entityType,
    entityId,
    target,
    oldValue,
    newValue,
    requestId: actor.requestId,
  });
  await bumpDataVersion(tx);
}

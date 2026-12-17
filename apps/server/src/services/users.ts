/**
 * User administration. Every operation: validated input (zod, in the route) → permission guard
 * (canManageUser) → one transaction → optimistic version check → change → audit row.
 * Application users are separate from studio resources; a user may optionally be linked to one resource.
 * No hard deletes: users are deactivated. The last active Super Administrator can't be demoted or deactivated.
 */
import {
  canManageUser,
  PERMISSIONS,
  type AdminUserDetail,
  type AdminUserSummary,
  type AuditEntry,
  type Permission,
  type ResourceScope,
  type Role,
} from '@pulse/shared';
import type { Db } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../errors.js';
import { loadAccess, type Access, type AuthUser } from '../auth/subject.js';
import { writeAudit, type AuditActor, type Tx } from './audit.js';

export interface Actor {
  user: AuthUser;
  access: Access;
  requestId?: string;
}
const auditActor = (a: Actor): AuditActor => ({ id: a.user.id, name: a.user.name });

const forbidden = (msg: string) => new AppError(403, 'FORBIDDEN', msg);
const conflict = (current: number) =>
  new AppError(409, 'CONFLICT', 'This user was changed by someone else. Reload and try again.', {
    currentVersion: current,
  });

function guard(
  actor: Actor,
  target: { id: number; role: Role },
  change: Parameters<typeof canManageUser>[1],
) {
  const d = canManageUser(actor.access.subject, change);
  if (!d.allowed) throw forbidden(d.reason);
  void target;
}

/**
 * Lock the target user together with every active administrator, always in id order. A single, consistent lock
 * order means concurrent administrative changes (e.g. two admins deactivating each other) serialise instead of
 * deadlocking, and the last-administrator check below sees a stable set.
 */
async function lockUser(tx: Tx, id: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`
    SELECT id FROM users WHERE id = ${id} OR (role = 'admin' AND status = 'active') ORDER BY id FOR UPDATE`;
  if (!rows.some((r) => Number(r.id) === id)) throw new AppError(404, 'NOT_FOUND', 'User not found.');
  return tx.user.findUniqueOrThrow({ where: { id } });
}

/** Bump the version only if it still matches (optimistic locking). */
async function bump(tx: Tx, id: number, version: number, data: Record<string, unknown> = {}, by?: number) {
  const r = await tx.user.updateMany({
    where: { id, version },
    data: { ...data, version: { increment: 1 }, updatedBy: by ?? null },
  });
  if (r.count === 0) {
    const cur = await tx.user.findUnique({ where: { id }, select: { version: true } });
    throw conflict(cur?.version ?? -1);
  }
}

/** Last-administrator protection: lock all active admins, refuse if `targetId` is the only one. */
async function assertNotLastAdmin(tx: Tx, targetId: number) {
  // Rows are already locked by lockUser(); this read sees the committed, locked set.
  const admins = await tx.$queryRaw<{ id: number }[]>`
    SELECT id FROM users WHERE role = 'admin' AND status = 'active' FOR UPDATE`;
  const others = admins.filter((a) => Number(a.id) !== targetId);
  if (admins.some((a) => Number(a.id) === targetId) && others.length === 0) {
    throw new AppError(
      409,
      'LAST_ADMIN',
      'This is the last active Super Administrator. Nominate another administrator first.',
    );
  }
}

const summary = (u: {
  id: number;
  email: string;
  name: string;
  role: Role;
  status: 'invited' | 'active' | 'disabled';
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
  reportAccess?: unknown;
}): AdminUserSummary => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  status: u.status,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
  createdAt: u.createdAt.toISOString(),
  updatedAt: u.updatedAt.toISOString(),
  executiveAccess: !!u.reportAccess,
  version: u.version,
});

export async function listUsers(db: Db): Promise<AdminUserSummary[]> {
  const users = await db.user.findMany({ include: { reportAccess: true }, orderBy: [{ name: 'asc' }] });
  return users.map(summary);
}

export async function getUserDetail(db: Tx, id: number): Promise<AdminUserDetail> {
  const u = await db.user.findUnique({ where: { id }, include: { reportAccess: true, resource: true } });
  if (!u) throw new AppError(404, 'NOT_FOUND', 'User not found.');
  const access = await loadAccess(db, u);
  const sessions = await db.session.count({ where: { userId: id, expiresAt: { gt: new Date() } } });
  return {
    ...summary(u),
    resourceId: u.resourceId,
    resourceName: u.resource?.name ?? null,
    resourceScope: (u.resourceScope as ResourceScope | null) ?? null,
    grants: (access.subject.grants ?? []) as Permission[],
    denies: (access.subject.denies ?? []) as Permission[],
    projectIds: access.explicitProjectIds,
    linkedProjectIds: access.linkedProjectIds,
    teams: access.teams,
    activeSessions: sessions,
    effectivePermissions: PERMISSIONS.filter((p) => access.permissions.has(p)),
  };
}

export async function createUser(
  db: Db,
  actor: Actor,
  input: { email: string; name: string; role: Role; resourceId?: string | null },
): Promise<AdminUserDetail> {
  const d = canManageUser(actor.access.subject, {
    targetRole: input.role,
    targetIsSelf: false,
    newRole: input.role,
  });
  if (!d.allowed) throw forbidden(d.reason);
  return db.$transaction(async (tx) => {
    const exists = await tx.user.findUnique({ where: { email: input.email } });
    if (exists) throw new AppError(409, 'EMAIL_EXISTS', 'A user with this e-mail already exists.');
    if (input.resourceId) await assertResource(tx, input.resourceId);
    const now = new Date();
    const u = await tx.user.create({
      data: {
        email: input.email,
        name: input.name,
        role: input.role,
        status: 'invited',
        resourceId: input.resourceId ?? null,
        createdAt: now,
        createdBy: actor.user.id,
        updatedBy: actor.user.id,
      },
    });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'user.created',
      entityType: 'user',
      entityId: u.id,
      target: u.email,
      newValue: { email: u.email, name: u.name, role: u.role, status: u.status, resourceId: u.resourceId },
      requestId: actor.requestId,
    });
    if (input.role === 'admin') {
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'admin.nominated',
        entityType: 'user',
        entityId: u.id,
        target: u.email,
        newValue: { role: 'admin' },
        requestId: actor.requestId,
      });
    }
    return getUserDetail(tx, u.id);
  });
}

async function assertResource(tx: Tx, id: string) {
  const r = await tx.resource.findUnique({ where: { id }, select: { id: true } });
  if (!r) throw new AppError(400, 'VALIDATION_FAILED', 'Unknown resource.');
}

export async function updateUser(
  db: Db,
  actor: Actor,
  id: number,
  input: {
    version: number;
    name?: string;
    role?: Role;
    resourceId?: string | null;
    resourceScope?: ResourceScope | null;
  },
): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    guard(actor, u, { targetRole: u.role, targetIsSelf: u.id === actor.user.id, newRole: input.role });
    if (u.version !== input.version) throw conflict(u.version);
    const roleChange = input.role !== undefined && input.role !== u.role;
    if (roleChange && u.role === 'admin') await assertNotLastAdmin(tx, u.id);
    if (input.resourceId) await assertResource(tx, input.resourceId);
    const data: Record<string, unknown> = {};
    const oldV: Record<string, unknown> = {};
    const newV: Record<string, unknown> = {};
    const set = (k: 'name' | 'role' | 'resourceId' | 'resourceScope', v: unknown) => {
      if (v === undefined || v === (u as Record<string, unknown>)[k]) return;
      data[k] = v;
      oldV[k] = (u as Record<string, unknown>)[k];
      newV[k] = v;
    };
    set('name', input.name);
    set('role', input.role);
    set('resourceId', input.resourceId);
    set('resourceScope', input.resourceScope);
    if (!Object.keys(data).length) return getUserDetail(tx, id);
    await bump(tx, id, input.version, data, actor.user.id);
    if (roleChange) {
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'user.role_changed',
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: { role: u.role },
        newValue: { role: input.role },
        requestId: actor.requestId,
      });
      if (input.role === 'admin')
        await writeAudit(tx, {
          actor: auditActor(actor),
          action: 'admin.nominated',
          entityType: 'user',
          entityId: id,
          target: u.email,
          newValue: { role: 'admin' },
          requestId: actor.requestId,
        });
      delete oldV.role;
      delete newV.role;
    }
    if ('resourceScope' in newV) {
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'user.resource_scope_changed',
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: { resourceScope: oldV.resourceScope },
        newValue: { resourceScope: newV.resourceScope },
        requestId: actor.requestId,
      });
      delete oldV.resourceScope;
      delete newV.resourceScope;
    }
    if (Object.keys(newV).length) {
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'user.updated',
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: oldV,
        newValue: newV,
        requestId: actor.requestId,
      });
    }
    return getUserDetail(tx, id);
  });
}

export async function setUserStatus(
  db: Db,
  actor: Actor,
  id: number,
  active: boolean,
  version: number,
): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    guard(actor, u, { targetRole: u.role, targetIsSelf: u.id === actor.user.id });
    if (u.version !== version) throw conflict(u.version);
    const now = new Date();
    if (!active) {
      if (u.status === 'disabled') return getUserDetail(tx, id);
      if (u.role === 'admin') await assertNotLastAdmin(tx, u.id);
      // Self-deactivation is refused (another administrator must do it), so nobody locks themselves out by mistake.
      if (u.id === actor.user.id)
        throw new AppError(409, 'SELF_DEACTIVATION', 'You can’t deactivate your own account.');
      await bump(
        tx,
        id,
        version,
        { status: 'disabled', deactivatedAt: now, deactivatedBy: actor.user.id },
        actor.user.id,
      );
      const killed = await tx.session.deleteMany({ where: { userId: id } });
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'user.deactivated',
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: { status: u.status },
        newValue: { status: 'disabled', sessionsRevoked: killed.count },
        requestId: actor.requestId,
      });
    } else {
      if (u.status !== 'disabled') return getUserDetail(tx, id);
      // Reactivated users sign in again; they are "approved" until their next sign-in if they never signed in.
      const status = u.googleSub ? 'active' : 'invited';
      await bump(tx, id, version, { status, deactivatedAt: null, deactivatedBy: null }, actor.user.id);
      await writeAudit(tx, {
        actor: auditActor(actor),
        action: 'user.activated',
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: { status: 'disabled' },
        newValue: { status },
        requestId: actor.requestId,
      });
    }
    return getUserDetail(tx, id);
  });
}

export async function setPermissions(
  db: Db,
  actor: Actor,
  id: number,
  input: { version: number; grants: Permission[]; denies: Permission[] },
): Promise<AdminUserDetail> {
  const grants = [...new Set(input.grants)];
  const denies = [...new Set(input.denies)].filter((p) => !grants.includes(p));
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    const current = await tx.userPermission.findMany({ where: { userId: id } });
    const curGrants = current.filter((p) => p.effect === 'grant').map((p) => p.permission);
    const curDenies = current.filter((p) => p.effect === 'deny').map((p) => p.permission);
    const added = grants.filter((g) => !curGrants.includes(g));
    const removedDenies = curDenies.filter((d) => !denies.includes(d as Permission));
    // Removing a deny can widen access just like a grant, so both pass the delegation guard.
    guard(actor, u, {
      targetRole: u.role,
      targetIsSelf: u.id === actor.user.id,
      grants: [...added, ...removedDenies],
    });
    if (u.version !== input.version) throw conflict(u.version);
    await bump(tx, id, input.version, {}, actor.user.id);
    await tx.userPermission.deleteMany({ where: { userId: id } });
    const now = new Date();
    if (grants.length || denies.length) {
      await tx.userPermission.createMany({
        data: [
          ...grants.map((permission) => ({
            userId: id,
            permission,
            effect: 'grant' as const,
            grantedBy: actor.user.id,
            grantedAt: now,
          })),
          ...denies.map((permission) => ({
            userId: id,
            permission,
            effect: 'deny' as const,
            grantedBy: actor.user.id,
            grantedAt: now,
          })),
        ],
      });
    }
    const revokedGrants = curGrants.filter((g) => !grants.includes(g as Permission));
    const newDenies = denies.filter((d) => !curDenies.includes(d));
    const events: [string, string[]][] = [
      ['permission.granted', added],
      ['permission.revoked', revokedGrants],
      ['permission.denied', newDenies],
      ['permission.deny_removed', removedDenies],
    ];
    for (const [action, list] of events) {
      if (!list.length) continue;
      await writeAudit(tx, {
        actor: auditActor(actor),
        action,
        entityType: 'user',
        entityId: id,
        target: u.email,
        oldValue: { grants: curGrants, denies: curDenies },
        newValue: { changed: list, grants, denies },
        requestId: actor.requestId,
      });
    }
    return getUserDetail(tx, id);
  });
}

export async function setProjectScopes(
  db: Db,
  actor: Actor,
  id: number,
  input: { version: number; projectIds: string[] },
): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    guard(actor, u, { targetRole: u.role, targetIsSelf: u.id === actor.user.id });
    if (u.version !== input.version) throw conflict(u.version);
    if (input.projectIds.length) {
      const found = await tx.project.count({ where: { id: { in: input.projectIds } } });
      if (found !== input.projectIds.length) throw new AppError(400, 'VALIDATION_FAILED', 'Unknown project.');
    }
    const before = (await tx.userProjectScope.findMany({ where: { userId: id } }))
      .map((p) => p.projectId)
      .sort();
    await bump(tx, id, input.version, {}, actor.user.id);
    await tx.userProjectScope.deleteMany({ where: { userId: id } });
    const now = new Date();
    if (input.projectIds.length)
      await tx.userProjectScope.createMany({
        data: input.projectIds.map((projectId) => ({
          userId: id,
          projectId,
          grantedBy: actor.user.id,
          grantedAt: now,
        })),
      });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'user.project_scope_changed',
      entityType: 'user',
      entityId: id,
      target: u.email,
      oldValue: { projectIds: before },
      newValue: { projectIds: [...input.projectIds].sort() },
      requestId: actor.requestId,
    });
    return getUserDetail(tx, id);
  });
}

export async function setTeamScopes(
  db: Db,
  actor: Actor,
  id: number,
  input: { version: number; teams: string[] },
): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    guard(actor, u, { targetRole: u.role, targetIsSelf: u.id === actor.user.id });
    if (u.version !== input.version) throw conflict(u.version);
    const before = (await tx.userTeamScope.findMany({ where: { userId: id } })).map((t) => t.team).sort();
    await bump(tx, id, input.version, {}, actor.user.id);
    await tx.userTeamScope.deleteMany({ where: { userId: id } });
    const now = new Date();
    if (input.teams.length)
      await tx.userTeamScope.createMany({
        data: input.teams.map((team) => ({ userId: id, team, grantedBy: actor.user.id, grantedAt: now })),
      });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'user.team_scope_changed',
      entityType: 'user',
      entityId: id,
      target: u.email,
      oldValue: { teams: before },
      newValue: { teams: [...input.teams].sort() },
      requestId: actor.requestId,
    });
    return getUserDetail(tx, id);
  });
}

export async function setExecutiveAccess(
  db: Db,
  actor: Actor,
  id: number,
  input: { version: number; access: boolean },
): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    guard(actor, u, {
      targetRole: u.role,
      targetIsSelf: u.id === actor.user.id,
      executiveAccess: input.access,
    });
    if (u.version !== input.version) throw conflict(u.version);
    const current = await tx.reportAccess.findUnique({ where: { userId: id } });
    if (!!current === input.access) return getUserDetail(tx, id);
    if (!input.access && current?.isOwner)
      throw new AppError(409, 'REPORT_OWNER', 'The executive report owner keeps access.');
    await bump(tx, id, input.version, {}, actor.user.id);
    if (input.access)
      await tx.reportAccess.create({ data: { userId: id, grantedBy: actor.user.id, grantedAt: new Date() } });
    else await tx.reportAccess.delete({ where: { userId: id } });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: input.access ? 'executive_access.granted' : 'executive_access.revoked',
      entityType: 'user',
      entityId: id,
      target: u.email,
      oldValue: { executiveAccess: !!current },
      newValue: { executiveAccess: input.access },
      requestId: actor.requestId,
    });
    return getUserDetail(tx, id);
  });
}

export async function revokeSessions(db: Db, actor: Actor, id: number): Promise<AdminUserDetail> {
  return db.$transaction(async (tx) => {
    const u = await lockUser(tx, id);
    // Revoking your own sessions is allowed (sign out everywhere); others need the user-management guard.
    if (u.id !== actor.user.id) guard(actor, u, { targetRole: u.role, targetIsSelf: false });
    const r = await tx.session.deleteMany({ where: { userId: id } });
    await writeAudit(tx, {
      actor: auditActor(actor),
      action: 'session.revoked',
      entityType: 'user',
      entityId: id,
      target: u.email,
      newValue: { sessionsRevoked: r.count },
      requestId: actor.requestId,
    });
    return getUserDetail(tx, id);
  });
}

function toEntry(a: {
  id: bigint;
  at: Date;
  byName: string;
  userId: number | null;
  action: string;
  outcome: 'success' | 'failure' | 'denied';
  target: string | null;
  entityType: string | null;
  entityId: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
}): AuditEntry {
  const parse = (s: string | null) => {
    if (s === null) return null;
    try {
      return JSON.parse(s) as unknown;
    } catch {
      return s;
    }
  };
  return {
    id: a.id.toString(),
    at: a.at.toISOString(),
    byName: a.byName,
    userId: a.userId,
    action: a.action,
    outcome: a.outcome,
    target: a.target,
    entityType: a.entityType,
    entityId: a.entityId,
    oldValue: parse(a.oldValue),
    newValue: parse(a.newValue),
    reason: a.reason,
  };
}

export async function userHistory(db: Db, id: number): Promise<AuditEntry[]> {
  const rows = await db.activityLog.findMany({
    where: { entityType: 'user', entityId: String(id) },
    orderBy: { id: 'desc' },
    take: 200,
  });
  return rows.map(toEntry);
}

export interface AuditQuery {
  action?: string;
  outcome?: 'success' | 'failure' | 'denied';
  before?: string;
  limit: number;
  /** Studio dates (inclusive), compared with the UTC timestamp's date. */
  from?: string;
  to?: string;
  userId?: number;
  entityType?: string;
  /** Entries about a resource (its record and its bookings). */
  resource?: string;
  /** Entries about a client or project, or bookings naming it. */
  client?: string;
  project?: string;
}

/** Widest window for the text filters on booking contents (bounded scans, Phase 6). */
export const AUDIT_CONTENT_WINDOW_DAYS = 366;

/**
 * Read-only audit log query (audit.view). Keyset pagination on id; every filter is optional; the client/project
 * filters also match bookings whose stored values name the client or project, so they need a date window of at
 * most a year. Values are sanitised when written; nothing here returns tokens or workbook contents.
 */
export async function queryAudit(
  db: Db,
  q: AuditQuery,
): Promise<{ entries: AuditEntry[]; nextBefore: string | null }> {
  const at: { gte?: Date; lt?: Date } = {};
  if (q.from) at.gte = new Date(q.from + 'T00:00:00Z');
  if (q.to) at.lt = new Date(new Date(q.to + 'T00:00:00Z').getTime() + 864e5);
  if ((q.client || q.project) && (!q.from || !q.to))
    throw new AppError(
      422,
      'INVALID',
      'Choose a date range (at most a year) to filter by client or project.',
    );
  if (
    q.from &&
    q.to &&
    at.lt!.getTime() - at.gte!.getTime() > (AUDIT_CONTENT_WINDOW_DAYS + 1) * 864e5 &&
    (q.client || q.project)
  )
    throw new AppError(422, 'INVALID', 'The date range for a client or project filter is at most a year.');
  if (q.from && q.to && q.from > q.to)
    throw new AppError(422, 'INVALID', 'The start date is after the end date.');
  const named = (key: 'c' | 'p', id: string) => [
    { newValue: { contains: `"${key}":${JSON.stringify(id)}` } },
    { oldValue: { contains: `"${key}":${JSON.stringify(id)}` } },
  ];
  const and: Prisma.ActivityLogWhereInput[] = [];
  if (q.resource) and.push({ entityType: 'resource', entityId: q.resource });
  if (q.client)
    and.push({
      OR: [
        { entityType: 'client', entityId: q.client },
        { entityType: 'resource', OR: named('c', q.client) },
      ],
    });
  if (q.project)
    and.push({
      OR: [
        { entityType: 'project', entityId: q.project },
        { entityType: 'resource', OR: named('p', q.project) },
      ],
    });
  const rows = await db.activityLog.findMany({
    where: {
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.outcome ? { outcome: q.outcome } : {}),
      ...(q.before ? { id: { lt: BigInt(q.before) } } : {}),
      ...(at.gte || at.lt ? { at } : {}),
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(and.length ? { AND: and } : {}),
    },
    orderBy: { id: 'desc' },
    take: q.limit + 1,
  });
  const more = rows.length > q.limit;
  const page = rows.slice(0, q.limit).map(toEntry);
  return { entries: page, nextBefore: more ? page[page.length - 1]!.id : null };
}

/** People who appear in the audit log (for the "who" filter): id and recorded name only. */
export async function auditActors(db: Db) {
  const rows = await db.activityLog.groupBy({
    by: ['userId', 'byName'],
    where: { userId: { not: null } },
    orderBy: { byName: 'asc' },
    take: 500,
  });
  return rows.map((r) => ({ id: r.userId!, name: r.byName }));
}

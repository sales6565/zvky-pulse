/**
 * Loads a user's effective access (role, individual grants/denies, project and team scopes, executive access)
 * fresh from the database. Called on every authenticated request, so role, permission, scope and status changes
 * take effect immediately — nothing is cached in the session.
 */
import {
  effectivePermissions,
  effectiveResourceScope,
  type Permission,
  type ResourceScope,
  type Role,
  type Subject,
} from '@pulse/shared';
import type { Tx } from '../services/audit.js';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  status: 'invited' | 'active' | 'disabled';
  resourceId: string | null;
  version: number;
}

export interface Access {
  subject: Subject;
  permissions: Set<Permission>;
  resourceScope: ResourceScope;
  projectIds: string[];
  explicitProjectIds: string[];
  linkedProjectIds: string[];
  teams: string[];
  executiveAccess: boolean;
}

export async function loadAccess(tx: Tx, user: Pick<AuthUser, 'id' | 'role'>): Promise<Access> {
  const [u, perms, projects, teams, report, produced, owned] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { resourceScope: true, role: true } }),
    tx.userPermission.findMany({ where: { userId: user.id } }),
    tx.userProjectScope.findMany({ where: { userId: user.id }, select: { projectId: true } }),
    tx.userTeamScope.findMany({ where: { userId: user.id }, select: { team: true } }),
    tx.reportAccess.findUnique({ where: { userId: user.id } }),
    tx.project.findMany({ where: { producerUserId: user.id }, select: { id: true } }),
    tx.projectOwner.findMany({ where: { userId: user.id }, select: { projectId: true } }),
  ]);
  const explicitProjectIds = projects.map((p) => p.projectId).sort();
  const linkedProjectIds = [
    ...new Set([...produced.map((p) => p.id), ...owned.map((o) => o.projectId)]),
  ].sort();
  const subject: Subject = {
    role: u.role as Role,
    grants: perms.filter((p) => p.effect === 'grant').map((p) => p.permission),
    denies: perms.filter((p) => p.effect === 'deny').map((p) => p.permission),
    resourceScope: (u.resourceScope as ResourceScope | null) ?? null,
    projectIds: [...new Set([...explicitProjectIds, ...linkedProjectIds])].sort(),
    teams: teams.map((t) => t.team).sort(),
  };
  return {
    subject,
    permissions: effectivePermissions(subject),
    resourceScope: effectiveResourceScope(subject),
    projectIds: subject.projectIds as string[],
    explicitProjectIds,
    linkedProjectIds,
    teams: subject.teams as string[],
    executiveAccess: !!report,
  };
}

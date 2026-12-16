/**
 * Permission model (Phase 2). Pure functions shared by the server (the authority) and the web app (UX only).
 *
 * Effective permissions = role defaults + individual grants − individual denies.
 * Super Administrators always hold every permission (denies do not apply), so an administrator can never be
 * locked out of user management by a mis-click; the last-administrator rule protects the role itself.
 *
 * Scope: booking edits are limited to the user's assigned projects (explicit project grants ∪ projects
 * where the user is linked as producer / co-producer / lead) and, when the user's resource scope is
 * "teams", to resources in their authorised teams. `bookings.edit_any` lifts both limits.
 *
 * Role defaults reconcile handoff doc 07 with the owner's Phase 2 instruction (DECISIONS P-01…P-06).
 */
import type { Role } from './roles.js';

export const PERMISSIONS = [
  'studio.view',
  'idle.view',
  'reports.view',
  'bookings.edit',
  'bookings.edit_any',
  'bookings.override',
  'leave.edit',
  'clients_projects.edit',
  'resources.edit',
  'holidays.edit',
  'lists.edit',
  'mis.import',
  'mis.export',
  'mis.reconcile',
  'audit.view',
  'users.manage',
  'settings.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_INFO: Record<Permission, { label: string; group: string; description: string }> = {
  'studio.view': {
    label: 'View studio data',
    group: 'Viewing',
    description: 'Dashboard, bookings, resources, load, projects and leave (read-only).',
  },
  'idle.view': { label: 'Idle analysis', group: 'Viewing', description: 'See the idle analysis.' },
  'reports.view': {
    label: 'Management reports',
    group: 'Viewing',
    description: 'Reports page. Does not include the executive report, which has its own access list.',
  },
  'bookings.edit': {
    label: 'Edit bookings (assigned projects)',
    group: 'Planning',
    description: 'Create and modify allocations on assigned projects, within the resource scope.',
  },
  'bookings.edit_any': {
    label: 'Edit any booking',
    group: 'Planning',
    description: 'Edit bookings on any project and for any resource, including other producers’ bookings.',
  },
  'bookings.override': {
    label: 'Override booking conflicts',
    group: 'Planning',
    description: 'Keep a double booking after explicit confirmation and a mandatory reason (B-21).',
  },
  'leave.edit': {
    label: 'Edit leave',
    group: 'Planning',
    description: 'Add and edit leave for resources within the resource scope.',
  },
  'clients_projects.edit': {
    label: 'Edit clients and projects',
    group: 'Master data',
    description: 'Create and edit clients and projects; close projects (never delete).',
  },
  'resources.edit': {
    label: 'Edit resource master',
    group: 'Master data',
    description: 'Add, edit and deactivate resources (never delete).',
  },
  'holidays.edit': { label: 'Edit holidays', group: 'Master data', description: 'National holiday list.' },
  'lists.edit': {
    label: 'Edit skills and level lists',
    group: 'Master data',
    description: 'Skills, levels, software and department lists.',
  },
  'mis.import': { label: 'MIS import', group: 'MIS', description: 'Upload and apply MIS workbooks.' },
  'mis.export': { label: 'MIS export', group: 'MIS', description: 'Export the MIS-format files.' },
  'mis.reconcile': {
    label: 'Reconciliation and validation',
    group: 'MIS',
    description: 'Data validation and reconciliation views.',
  },
  'audit.view': { label: 'Audit log', group: 'Administration', description: 'Read the audit log.' },
  'users.manage': {
    label: 'Manage users',
    group: 'Administration',
    description:
      'Approve users and set roles, permissions and scopes. Without the Super Administrator role this is limited: no administrators, no permissions the user does not hold, no executive access.',
  },
  'settings.manage': {
    label: 'Application settings',
    group: 'Administration',
    description: 'Application configuration. Super Administrators only.',
  },
};

/** Permissions that can never be granted individually: they come only with the Super Administrator role. */
export const ADMIN_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set(['settings.manage']);

export const ROLE_DEFAULTS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  // Owner: studio-wide dashboards and reports; no editing by default (grant individually if needed).
  manager: ['studio.view', 'idle.view', 'reports.view'],
  // B-04 / doc 07: studio-wide view; book on assigned projects; edit clients/projects and leave.
  producer: ['studio.view', 'reports.view', 'bookings.edit', 'leave.edit', 'clients_projects.edit'],
  // B-03 / doc 07: book on assigned projects within authorised teams; edit leave within teams.
  lead: ['studio.view', 'reports.view', 'bookings.edit', 'leave.edit'],
  // Doc 07 + owner: import, export, reconciliation; edit bookings for anyone; resource master.
  mis: [
    'studio.view',
    'reports.view',
    'bookings.edit',
    'bookings.edit_any',
    'leave.edit',
    'resources.edit',
    'mis.import',
    'mis.export',
    'mis.reconcile',
  ],
  // Owner: read-only, explicitly permitted screens only.
  viewer: ['studio.view'],
};

export type ResourceScope = 'all' | 'teams';
/** Leads are limited to their authorised teams by default (B-03); everyone else sees all resources. */
export const ROLE_DEFAULT_RESOURCE_SCOPE: Record<Role, ResourceScope> = {
  admin: 'all',
  manager: 'all',
  producer: 'all',
  lead: 'teams',
  mis: 'all',
  viewer: 'all',
};

export const isPermission = (s: string): s is Permission => (PERMISSIONS as readonly string[]).includes(s);

export interface Subject {
  role: Role;
  grants?: readonly string[];
  denies?: readonly string[];
  /** Explicit per-user resource scope; null/undefined = role default. */
  resourceScope?: ResourceScope | null;
  /** Assigned project ids (explicit grants ∪ linked as producer/co-producer/lead). */
  projectIds?: readonly string[];
  /** Authorised resource teams (resource department values). */
  teams?: readonly string[];
}

export function effectivePermissions(s: Pick<Subject, 'role' | 'grants' | 'denies'>): Set<Permission> {
  if (s.role === 'admin') return new Set(PERMISSIONS);
  const out = new Set<Permission>(ROLE_DEFAULTS[s.role] ?? []);
  for (const g of s.grants ?? []) if (isPermission(g) && !ADMIN_ONLY_PERMISSIONS.has(g)) out.add(g);
  for (const d of s.denies ?? []) if (isPermission(d)) out.delete(d);
  return out;
}

export const can = (s: Subject, p: Permission): boolean => effectivePermissions(s).has(p);

export const effectiveResourceScope = (s: Subject): ResourceScope =>
  s.role === 'admin' ? 'all' : (s.resourceScope ?? ROLE_DEFAULT_RESOURCE_SCOPE[s.role]);

const norm = (t: string | null | undefined) => (t ?? '').trim().toLowerCase();

/** Is the resource (by team / department) inside the subject's resource scope? */
export function inResourceScope(s: Subject, resourceTeam: string | null | undefined): boolean {
  if (effectiveResourceScope(s) === 'all') return true;
  const t = norm(resourceTeam);
  return t !== '' && (s.teams ?? []).some((x) => norm(x) === t);
}

export interface BookingTarget {
  /** Project of the booking; null for client-level, internal, training and idle ranges. */
  projectId: string | null;
  /** Team (department) of the booked resource. */
  resourceTeam: string | null;
}

export type Decision = { allowed: true } | { allowed: false; reason: string };
const deny = (reason: string): Decision => ({ allowed: false, reason });
const allow: Decision = { allowed: true };

/**
 * May the subject create or modify this booking?
 * Bookings without a project need `bookings.edit_any` until the owner decides otherwise (DECISIONS P-05, B-01).
 */
export function canEditBooking(s: Subject, t: BookingTarget): Decision {
  const perms = effectivePermissions(s);
  if (perms.has('bookings.edit_any')) return allow;
  if (!perms.has('bookings.edit')) return deny('You don’t have permission to edit bookings.');
  if (!t.projectId) return deny('Bookings without a project need the “Edit any booking” permission.');
  if (!(s.projectIds ?? []).includes(t.projectId)) return deny('This project is not assigned to you.');
  if (!inResourceScope(s, t.resourceTeam)) return deny('This resource is outside your authorised teams.');
  return allow;
}

/** Override a booking conflict (B-21): the permission is explicit and never part of producer/lead defaults. */
export function canOverrideConflict(s: Subject, t: BookingTarget): Decision {
  const base = canEditBooking(s, t);
  if (!base.allowed) return base;
  return can(s, 'bookings.override')
    ? allow
    : deny('You don’t have permission to override booking conflicts.');
}

export function canEditLeave(s: Subject, resourceTeam: string | null): Decision {
  if (!can(s, 'leave.edit')) return deny('You don’t have permission to edit leave.');
  if (can(s, 'bookings.edit_any')) return allow;
  return inResourceScope(s, resourceTeam) ? allow : deny('This resource is outside your authorised teams.');
}

/**
 * Guard for user administration. Super Administrators may do anything (subject to the last-administrator rule,
 * enforced in the service). A delegated user manager (users.manage without the admin role) may not touch
 * administrators, create administrators, change their own access, grant anything they do not hold themselves,
 * delegate user management, or change executive-report access.
 */
export interface UserChange {
  targetRole: Role;
  targetIsSelf: boolean;
  newRole?: Role;
  grants?: readonly string[];
  executiveAccess?: boolean;
}
export function canManageUser(actor: Subject, change: UserChange): Decision {
  if (actor.role === 'admin') return allow;
  const perms = effectivePermissions(actor);
  if (!perms.has('users.manage')) return deny('You don’t have permission to manage users.');
  if (change.targetIsSelf) return deny('You can’t change your own access.');
  if (change.targetRole === 'admin') return deny('Only a Super Administrator can change an administrator.');
  if (change.newRole === 'admin') return deny('Only a Super Administrator can nominate administrators.');
  if (change.executiveAccess !== undefined)
    return deny('Only a Super Administrator can change executive report access.');
  const want = new Set<string>([
    ...(change.newRole ? ROLE_DEFAULTS[change.newRole] : []),
    ...(change.grants ?? []),
  ]);
  for (const p of want) {
    if (p === 'users.manage') return deny('Only a Super Administrator can delegate user management.');
    if (isPermission(p) && !perms.has(p)) return deny(`You can’t grant “${PERMISSION_INFO[p].label}”.`);
  }
  return allow;
}

/** Navigation entries and the permission each needs (the nav stays at 8 items). */
export const NAV_PERMISSION: Record<string, Permission | null> = {
  dashboard: 'studio.view',
  bookings: 'studio.view',
  resources: 'studio.view',
  load: 'studio.view',
  projects: 'studio.view',
  leave: 'studio.view',
  reports: 'reports.view',
  tutorials: null,
};

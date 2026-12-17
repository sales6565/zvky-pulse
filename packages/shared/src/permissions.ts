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
  'bookings.edit_team',
  'bookings.override',
  'bookings.edit_past',
  'leave.edit',
  'clients_projects.edit',
  'projects.edit_any',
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
  'idle.view': {
    label: 'Idle analysis',
    group: 'Viewing',
    description: 'See the idle analysis (read-only). Every role has it by default (X5).',
  },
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
  'bookings.edit_team': {
    label: 'Training, internal and idle for my teams',
    group: 'Planning',
    description:
      'Set training, internal work and idle for people in the teams explicitly authorised for you (P-12). Never removes other people’s client bookings without their own permission.',
  },
  'bookings.override': {
    label: 'Override booking conflicts',
    group: 'Planning',
    description: 'Keep a double booking after explicit confirmation and a mandatory reason (B-21).',
  },
  'bookings.edit_past': {
    label: 'Edit past bookings',
    group: 'Planning',
    description:
      'Change bookings on dates before today (studio time zone). Always needs a reason; every change is audited (B-27).',
  },
  'leave.edit': {
    label: 'Edit leave',
    group: 'Planning',
    description: 'Add and edit leave for resources within the resource scope.',
  },
  'clients_projects.edit': {
    label: 'Edit clients and projects',
    group: 'Master data',
    description:
      'Create and edit clients; create projects and edit, close or archive the projects assigned to you (never delete).',
  },
  'projects.edit_any': {
    label: 'Edit any project',
    group: 'Master data',
    description: 'Edit, close, archive and reopen projects that are not assigned to you (P-13).',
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
  // B-04 / B-25 / doc 07: studio-wide view; book on assigned projects; edit clients/projects and leave.
  producer: [
    'studio.view',
    'idle.view',
    'reports.view',
    'bookings.edit',
    'bookings.edit_team',
    'leave.edit',
    'clients_projects.edit',
  ],
  // B-03 / B-26 / doc 07: book on assigned projects within authorised teams; edit leave within teams.
  lead: ['studio.view', 'idle.view', 'reports.view', 'bookings.edit', 'bookings.edit_team', 'leave.edit'],
  // Doc 07 + owner: import, export, reconciliation; edit bookings for anyone, incl. past dates (B-27);
  // resource master. No conflict override by default (X7).
  mis: [
    'studio.view',
    'idle.view',
    'reports.view',
    'bookings.edit',
    'bookings.edit_any',
    'bookings.edit_past',
    'leave.edit',
    'resources.edit',
    'mis.import',
    'mis.export',
    'mis.reconcile',
  ],
  // Owner: read-only, explicitly permitted screens only. Idle analysis is open to every signed-in user (X5).
  viewer: ['studio.view', 'idle.view'],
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
  /** Authorised resource teams (team names; every department is a team — P-04/P-17). */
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

export type Teams = string | readonly string[] | null | undefined;
const teamList = (t: Teams): string[] =>
  (Array.isArray(t) ? (t as readonly string[]) : t == null ? [] : [t as string]).map(norm).filter(Boolean);

/** Is the resource (by its teams; every department is a team) inside the subject's resource scope? */
export function inResourceScope(s: Subject, resourceTeams: Teams): boolean {
  if (effectiveResourceScope(s) === 'all') return true;
  const mine = new Set((s.teams ?? []).map(norm));
  return teamList(resourceTeams).some((t) => mine.has(t));
}

/** Range kinds that are not client work: managed within explicitly authorised teams (P-12). */
export const TEAM_KINDS: ReadonlySet<string> = new Set(['internal', 'training', 'idle']);

export interface BookingTarget {
  /** Project of the booking; null for client-level, internal, training and idle ranges. */
  projectId: string | null;
  /** Range kind (client, internal, training, idle, leave). Needed for the P-12 team rule; omitted = client. */
  kind?: string;
  /** Teams of the booked resource (its department team, plus any cross-department teams). */
  resourceTeams: Teams;
}

export type Decision = { allowed: true } | { allowed: false; reason: string };
const deny = (reason: string): Decision => ({ allowed: false, reason });
const allow: Decision = { allowed: true };

/**
 * Is the resource in one of the teams explicitly authorised for the subject? Unlike inResourceScope this ignores
 * a studio-wide ("all") resource scope: P-12 requires an explicit team authorisation.
 */
export function inExplicitTeams(s: Subject, resourceTeams: Teams): boolean {
  const mine = new Set((s.teams ?? []).map(norm));
  return teamList(resourceTeams).some((t) => mine.has(t));
}

/**
 * May the subject create or modify this booking?
 * - `bookings.edit_any`: any booking.
 * - Training, internal work and idle (P-12): `bookings.edit_team` for people in explicitly authorised teams.
 * - Client work: `bookings.edit` on an assigned project within the resource scope. Historical client-level
 *   bookings (no project) need `bookings.edit_any` (P-05, P-11, B-01).
 */
export function canEditBooking(s: Subject, t: BookingTarget): Decision {
  const perms = effectivePermissions(s);
  if (perms.has('bookings.edit_any')) return allow;
  if (t.kind && TEAM_KINDS.has(t.kind)) {
    if (!perms.has('bookings.edit_team'))
      return deny(
        'Training, internal work and idle need the “Training, internal and idle for my teams” permission.',
      );
    return inExplicitTeams(s, t.resourceTeams)
      ? allow
      : deny('Training, internal work and idle can only be set for people in your authorised teams.');
  }
  if (!perms.has('bookings.edit')) return deny('You don’t have permission to edit bookings.');
  if (!t.projectId)
    return deny(
      'Client bookings without a project can only be changed with the “Edit any booking” permission.',
    );
  if (!(s.projectIds ?? []).includes(t.projectId)) return deny('This project is not assigned to you.');
  if (!inResourceScope(s, t.resourceTeams)) return deny('This resource is outside your authorised teams.');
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

export function canEditLeave(s: Subject, resourceTeams: Teams): Decision {
  if (!can(s, 'leave.edit')) return deny('You don’t have permission to edit leave.');
  if (can(s, 'bookings.edit_any')) return allow;
  return inResourceScope(s, resourceTeams) ? allow : deny('This resource is outside your authorised teams.');
}

/**
 * Historical booking protection (B-27): changing any date before "today" in the studio time zone needs
 * `bookings.edit_past` (MIS and Super Administrators by default) in addition to the normal edit rights.
 * The reason requirement is checked by the service.
 */
export function canEditPast(s: Subject): Decision {
  return can(s, 'bookings.edit_past')
    ? allow
    : deny(
        'Past bookings can only be changed by MIS, a Super Administrator or someone allowed to edit past bookings.',
      );
}

/**
 * Project master edits (B-25 / P-13): `clients_projects.edit` plus either the project being assigned to the
 * subject (producer / co-producer / lead link or explicit grant) or `projects.edit_any`.
 */
export function canEditProject(s: Subject, projectId: string): Decision {
  if (!can(s, 'clients_projects.edit')) return deny('You don’t have permission to edit projects.');
  if (can(s, 'projects.edit_any')) return allow;
  return (s.projectIds ?? []).includes(projectId)
    ? allow
    : deny('This project is assigned to another producer.');
}

/** Minimum length of a reason for overrides and past-date changes (X7, B-27). */
export const MIN_REASON_LENGTH = 10;

/**
 * Guard for user administration. Super Administrators may do anything (subject to the last-administrator rule,
 * enforced in the service). A delegated user manager (users.manage without the admin role) may not touch
 * administrators, create administrators, change their own access, grant anything they do not hold themselves,
 * delegate user management, or change executive-report access. Nobody changes their own executive-report access.
 */
export interface UserChange {
  targetRole: Role;
  targetIsSelf: boolean;
  newRole?: Role;
  grants?: readonly string[];
  executiveAccess?: boolean;
}
export function canManageUser(actor: Subject, change: UserChange): Decision {
  // The executive report access list is separate from the admin role: nobody grants or removes their own access,
  // so the role alone never opens the report (owner, Phase 6).
  if (change.executiveAccess !== undefined && change.targetIsSelf)
    return deny('You can’t change your own executive report access. Ask another Super Administrator.');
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
  // Reports opens for everyone with idle analysis (X5, P-25); management and executive reports check their own access.
  reports: 'idle.view',
  tutorials: null,
};

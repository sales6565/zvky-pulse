/** Authentication and user-administration API contracts (Phase 2). */
import { z } from 'zod';
import { PERMISSIONS, type Permission, type ResourceScope } from './permissions.js';
import { ROLES, type Role, type UserStatus } from './roles.js';

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface MeResponse {
  user: { id: number; name: string; email: string; role: Role; resourceId: string | null };
  permissions: Permission[];
  resourceScope: ResourceScope;
  projectIds: string[];
  teams: string[];
  executiveAccess: boolean;
  csrfToken: string;
  preferences: Preferences;
  session: { idleTimeoutMinutes: number; expiresAt: string };
}

/** Reasons shown on the access-denied screen (never reveal more than needed). */
export const LOGIN_FAILURES = [
  'not_approved',
  'inactive',
  'domain',
  'unverified',
  'invalid_response',
  'flow_expired',
  'identity_mismatch',
  'rate_limited',
  'provider_error',
] as const;
export type LoginFailure = (typeof LOGIN_FAILURES)[number];

const email = z.string().trim().toLowerCase().email().max(254);
const displayName = z.string().trim().min(1).max(191);
const resourceId = z
  .string()
  .regex(/^r-[a-z0-9-]{1,93}$/)
  .nullable();
const version = z.number().int().min(0);
const permission = z.enum(PERMISSIONS);

/** Dashboard chart styles (prototype GSTYLES); the choice is remembered per user. */
export const CHART_STYLES = ['weekly', 'bars', 'area', 'diverge', 'lanes', 'cal'] as const;
export type ChartStyle = (typeof CHART_STYLES)[number];

/** Per-user preferences stored on the server (never in browser storage). */
export interface Preferences {
  theme: Theme | null;
  /** The selected working date persists per user (doc 02, global). */
  workingDate: string | null;
  chartStyle: ChartStyle | null;
  /** Soft sounds, off by default. */
  sound: boolean;
}

export const PreferencesInput = z.strictObject({
  theme: z.enum(THEMES).nullable().optional(),
  workingDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  chartStyle: z.enum(CHART_STYLES).nullable().optional(),
  sound: z.boolean().optional(),
});
export type PreferencesInput = z.infer<typeof PreferencesInput>;

export const CreateUserInput = z.strictObject({
  email,
  name: displayName,
  role: z.enum(ROLES),
  resourceId: resourceId.optional(),
});
export const UpdateUserInput = z.strictObject({
  version,
  name: displayName.optional(),
  role: z.enum(ROLES).optional(),
  resourceId: resourceId.optional(),
  resourceScope: z.enum(['all', 'teams']).nullable().optional(),
});
export const VersionInput = z.strictObject({ version });
export const PermissionsInput = z.strictObject({
  version,
  grants: z.array(permission).max(PERMISSIONS.length),
  denies: z.array(permission).max(PERMISSIONS.length),
});
export const ProjectScopesInput = z.strictObject({
  version,
  projectIds: z
    .array(z.string().regex(/^p-[a-z0-9-]{1,93}$/))
    .max(500)
    .transform((a) => [...new Set(a)]),
});
export const TeamScopesInput = z.strictObject({
  version,
  teams: z
    .array(z.string().trim().min(1).max(64))
    .max(50)
    .transform((a) => [...new Set(a)]),
});
export const ExecutiveAccessInput = z.strictObject({ version, access: z.boolean() });

export interface AdminUserSummary {
  id: number;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  executiveAccess: boolean;
  version: number;
}
export interface AdminUserDetail extends AdminUserSummary {
  resourceId: string | null;
  resourceName: string | null;
  resourceScope: ResourceScope | null;
  grants: Permission[];
  denies: Permission[];
  projectIds: string[];
  teams: string[];
  activeSessions: number;
  effectivePermissions: Permission[];
  linkedProjectIds: string[];
}
export interface AuditEntry {
  id: string;
  at: string;
  byName: string;
  userId: number | null;
  action: string;
  outcome: 'success' | 'failure' | 'denied';
  target: string | null;
  entityType: string | null;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  reason: string | null;
}
export interface ScopeOptions {
  projects: { id: string; name: string; client: string; status: string }[];
  teams: string[];
  resources: { id: string; name: string; dept: string | null }[];
}

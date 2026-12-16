/**
 * Roles (handoff doc 07 reconciled with the owner's Phase 2 instruction, DECISIONS P-01).
 * Stored values stay as in the Phase 1 schema; labels follow the owner's naming:
 *   admin → Super Administrator, manager → Management.
 * Multiple administrators are supported; no names or e-mail addresses are hard-coded anywhere.
 */
export const ROLES = ['admin', 'manager', 'producer', 'lead', 'mis', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Super Administrator',
  manager: 'Management',
  producer: 'Producer',
  lead: 'Lead',
  mis: 'MIS',
  viewer: 'Viewer',
};

export const USER_STATUSES = ['invited', 'active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
export const USER_STATUS_LABEL: Record<UserStatus, string> = {
  invited: 'Approved — not signed in yet',
  active: 'Active',
  disabled: 'Deactivated',
};

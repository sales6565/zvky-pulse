/**
 * Roles (handoff doc 07, owner decisions B-03…B-06). The capability map that enforces them is built in Phase 2;
 * only the role names are fixed here. Multiple administrators are supported; no names or e-mails are hard-coded.
 */
export const ROLES = ['admin', 'manager', 'producer', 'lead', 'mis', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  producer: 'Producer',
  lead: 'Lead',
  mis: 'MIS',
  viewer: 'Viewer',
};

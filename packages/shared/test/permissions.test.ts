import { describe, expect, it } from 'vitest';
import {
  can,
  canEditBooking,
  canEditLeave,
  canEditPast,
  canEditProject,
  canManageUser,
  canOverrideConflict,
  effectivePermissions,
  effectiveResourceScope,
  NAV_PERMISSION,
  PERMISSIONS,
  ROLE_DEFAULTS,
  type Subject,
} from '../src/index.js';

const producer: Subject = { role: 'producer', projectIds: ['p-own'] };
const lead: Subject = { role: 'lead', projectIds: ['p-own'], teams: ['Animation'] };

describe('role defaults', () => {
  it('Super Administrator holds every permission, and denies do not apply', () => {
    expect([...effectivePermissions({ role: 'admin', denies: ['users.manage'] })].sort()).toEqual(
      [...PERMISSIONS].sort(),
    );
  });
  it('producers and leads cannot override conflicts or edit any booking by default (B-03, B-04, B-21)', () => {
    for (const s of [producer, lead]) {
      expect(can(s, 'bookings.override')).toBe(false);
      expect(can(s, 'bookings.edit_any')).toBe(false);
      expect(can(s, 'bookings.edit')).toBe(true);
    }
  });
  it('management has dashboards and reports but no editing by default', () => {
    expect(ROLE_DEFAULTS.manager).toEqual(['studio.view', 'idle.view', 'reports.view']);
  });
  it('MIS can import, export and reconcile but cannot manage users', () => {
    const m: Subject = { role: 'mis' };
    expect(can(m, 'mis.import') && can(m, 'mis.export') && can(m, 'mis.reconcile')).toBe(true);
    expect(can(m, 'users.manage')).toBe(false);
  });
  it('viewers are read-only (studio view and idle analysis — X5)', () => {
    expect([...effectivePermissions({ role: 'viewer' })]).toEqual(['studio.view', 'idle.view']);
  });
  it('every role can see the idle analysis by default (X5)', () => {
    for (const role of ['admin', 'manager', 'producer', 'lead', 'mis', 'viewer'] as const)
      expect(can({ role }, 'idle.view')).toBe(true);
  });
  it('MIS cannot override conflicts by default (X7) but may edit past bookings (B-27)', () => {
    expect(can({ role: 'mis' }, 'bookings.override')).toBe(false);
    expect(canEditPast({ role: 'mis' }).allowed).toBe(true);
    expect(canEditPast({ role: 'admin' }).allowed).toBe(true);
    expect(canEditPast(producer).allowed).toBe(false);
    expect(canEditPast(lead).allowed).toBe(false);
    expect(canEditPast({ ...producer, grants: ['bookings.edit_past'] }).allowed).toBe(true);
    expect(canEditPast({ role: 'mis', denies: ['bookings.edit_past'] }).allowed).toBe(false);
  });
  it('grants and denies adjust the defaults; admin-only permissions cannot be granted', () => {
    const s: Subject = { role: 'viewer', grants: ['audit.view', 'settings.manage'], denies: ['studio.view'] };
    expect([...effectivePermissions(s)]).toEqual(['idle.view', 'audit.view']);
  });
  it('leads default to team scope, others to all resources; an explicit scope wins', () => {
    expect(effectiveResourceScope(lead)).toBe('teams');
    expect(effectiveResourceScope(producer)).toBe('all');
    expect(effectiveResourceScope({ ...lead, resourceScope: 'all' })).toBe('all');
  });
  it('the navigation keeps 8 items and Reports needs reports.view', () => {
    expect(Object.keys(NAV_PERMISSION)).toHaveLength(8);
    expect(NAV_PERMISSION.reports).toBe('idle.view'); // X5, P-25
  });
});

describe('cross-project and cross-team restrictions', () => {
  it('a producer may book any resource on an assigned project, but not on another producer’s project', () => {
    expect(canEditBooking(producer, { projectId: 'p-own', resourceTeams: 'Static Art' }).allowed).toBe(true);
    const other = canEditBooking(producer, { projectId: 'p-other', resourceTeams: 'Static Art' });
    expect(other).toEqual({ allowed: false, reason: 'This project is not assigned to you.' });
  });
  it('a lead needs both an assigned project and a resource in an authorised team', () => {
    expect(canEditBooking(lead, { projectId: 'p-own', resourceTeams: 'animation' }).allowed).toBe(true);
    expect(canEditBooking(lead, { projectId: 'p-own', resourceTeams: 'Static Art' }).allowed).toBe(false);
    expect(canEditBooking(lead, { projectId: 'p-other', resourceTeams: 'Animation' }).allowed).toBe(false);
    expect(
      canEditBooking({ ...lead, teams: [] }, { projectId: 'p-own', resourceTeams: 'Animation' }).allowed,
    ).toBe(false);
    expect(canEditBooking(lead, { projectId: 'p-own', resourceTeams: null }).allowed).toBe(false);
  });
  it('bookings without a project need “edit any booking”', () => {
    expect(canEditBooking(producer, { projectId: null, resourceTeams: 'Animation' }).allowed).toBe(false);
    expect(canEditBooking({ role: 'mis' }, { projectId: null, resourceTeams: null }).allowed).toBe(true);
  });
  it('“edit any booking” lifts both scopes; viewers and management cannot edit at all', () => {
    const p2: Subject = { ...producer, grants: ['bookings.edit_any'] };
    expect(canEditBooking(p2, { projectId: 'p-other', resourceTeams: 'X' }).allowed).toBe(true);
    expect(
      canEditBooking({ role: 'viewer', projectIds: ['p-own'] }, { projectId: 'p-own', resourceTeams: null })
        .allowed,
    ).toBe(false);
    expect(
      canEditBooking({ role: 'manager', projectIds: ['p-own'] }, { projectId: 'p-own', resourceTeams: null })
        .allowed,
    ).toBe(false);
  });
  it('conflict override needs the explicit permission on top of edit rights', () => {
    const t = { projectId: 'p-own', resourceTeams: 'Animation' };
    expect(canOverrideConflict(producer, t).allowed).toBe(false);
    expect(canOverrideConflict({ ...producer, grants: ['bookings.override'] }, t).allowed).toBe(true);
    // The grant does not widen project scope.
    expect(
      canOverrideConflict({ ...producer, grants: ['bookings.override'] }, { ...t, projectId: 'p-x' }).allowed,
    ).toBe(false);
    expect(canOverrideConflict({ role: 'admin' }, { projectId: null, resourceTeams: null }).allowed).toBe(
      true,
    );
  });
  it('leave edits follow the resource scope', () => {
    expect(canEditLeave(lead, 'Animation').allowed).toBe(true);
    expect(canEditLeave(lead, 'Static Art').allowed).toBe(false);
    expect(canEditLeave(producer, 'Static Art').allowed).toBe(true);
    expect(canEditLeave({ role: 'viewer' }, 'Animation').allowed).toBe(false);
  });
});

describe('user-management guard', () => {
  const delegate: Subject = { role: 'mis', grants: ['users.manage'] };
  it('administrators may change anyone', () => {
    expect(
      canManageUser({ role: 'admin' }, { targetRole: 'admin', targetIsSelf: true, newRole: 'viewer' })
        .allowed,
    ).toBe(true);
  });
  it('nobody, an administrator included, changes their own executive report access', () => {
    for (const executiveAccess of [true, false])
      expect(
        canManageUser({ role: 'admin' }, { targetRole: 'admin', targetIsSelf: true, executiveAccess })
          .allowed,
      ).toBe(false);
    expect(
      canManageUser({ role: 'admin' }, { targetRole: 'admin', targetIsSelf: false, executiveAccess: true })
        .allowed,
    ).toBe(true);
  });
  it('users without users.manage are refused', () => {
    expect(canManageUser({ role: 'producer' }, { targetRole: 'viewer', targetIsSelf: false }).allowed).toBe(
      false,
    );
  });
  it('delegates cannot touch themselves, administrators, executive access or user management', () => {
    expect(canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: true }).allowed).toBe(false);
    expect(canManageUser(delegate, { targetRole: 'admin', targetIsSelf: false }).allowed).toBe(false);
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, newRole: 'admin' }).allowed,
    ).toBe(false);
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, executiveAccess: true }).allowed,
    ).toBe(false);
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, grants: ['users.manage'] })
        .allowed,
    ).toBe(false);
  });
  it('delegates can only hand out what they hold', () => {
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, grants: ['mis.export'] }).allowed,
    ).toBe(true);
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, grants: ['bookings.override'] })
        .allowed,
    ).toBe(false);
    // Producer defaults include clients_projects.edit, which MIS does not hold.
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, newRole: 'producer' }).allowed,
    ).toBe(false);
    expect(
      canManageUser(delegate, { targetRole: 'viewer', targetIsSelf: false, newRole: 'viewer' }).allowed,
    ).toBe(true);
  });
});

describe('project master edits (B-25, P-13)', () => {
  it('producers edit only projects assigned to them', () => {
    expect(canEditProject(producer, 'p-own').allowed).toBe(true);
    expect(canEditProject(producer, 'p-other').allowed).toBe(false);
  });
  it('projects.edit_any lifts the assignment limit; leads and viewers cannot edit projects', () => {
    expect(canEditProject({ ...producer, grants: ['projects.edit_any'] }, 'p-other').allowed).toBe(true);
    expect(canEditProject({ role: 'admin' }, 'p-other').allowed).toBe(true);
    expect(canEditProject(lead, 'p-own').allowed).toBe(false);
    expect(canEditProject({ role: 'viewer', projectIds: ['p-own'] }, 'p-own').allowed).toBe(false);
  });
});

describe('teams (P-17)', () => {
  it('a resource in several teams is in scope when any of them is authorised', () => {
    expect(
      canEditBooking(lead, { projectId: 'p-own', resourceTeams: ['Static Art', 'animation'] }).allowed,
    ).toBe(true);
    expect(canEditBooking(lead, { projectId: 'p-own', resourceTeams: [] }).allowed).toBe(false);
  });
});

describe('training, internal and idle within explicit teams (P-12)', () => {
  it('leads set training, internal and idle for their own teams only', () => {
    for (const kind of ['training', 'internal', 'idle'])
      expect(canEditBooking(lead, { projectId: null, kind, resourceTeams: 'Animation' }).allowed).toBe(true);
    expect(
      canEditBooking(lead, { projectId: null, kind: 'training', resourceTeams: 'Static Art' }).allowed,
    ).toBe(false);
  });
  it('a studio-wide resource scope is not an explicit team authorisation', () => {
    expect(
      canEditBooking(producer, { projectId: null, kind: 'training', resourceTeams: 'Animation' }).allowed,
    ).toBe(false);
    expect(
      canEditBooking(
        { ...producer, teams: ['Animation'] },
        { projectId: null, kind: 'training', resourceTeams: 'Animation' },
      ).allowed,
    ).toBe(true);
  });
  it('historical client-only bookings still need edit-any (P-11); a denied team permission is withdrawn', () => {
    expect(
      canEditBooking(lead, { projectId: null, kind: 'client', resourceTeams: 'Animation' }).allowed,
    ).toBe(false);
    expect(canEditBooking(lead, { projectId: null, resourceTeams: 'Animation' }).allowed).toBe(false);
    expect(
      canEditBooking(
        { ...lead, denies: ['bookings.edit_team'] },
        { projectId: null, kind: 'idle', resourceTeams: 'Animation' },
      ).allowed,
    ).toBe(false);
  });
  it('producer and lead roles hold the team permission by default; management, MIS-free roles and viewers do not', () => {
    expect(can(producer, 'bookings.edit_team') && can(lead, 'bookings.edit_team')).toBe(true);
    expect(
      can({ role: 'manager' }, 'bookings.edit_team') || can({ role: 'viewer' }, 'bookings.edit_team'),
    ).toBe(false);
  });
  it('keeping internal work alongside a clash still needs the override permission', () => {
    const t = { projectId: null, kind: 'internal', resourceTeams: 'Animation' };
    expect(canOverrideConflict(lead, t).allowed).toBe(false);
    expect(canOverrideConflict({ ...lead, grants: ['bookings.override'] }, t).allowed).toBe(true);
  });
});

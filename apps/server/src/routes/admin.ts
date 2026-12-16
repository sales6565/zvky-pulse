/**
 * Administration API (server-enforced permissions; see API.md).
 *  users.manage: /api/admin/users…, /api/admin/scope-options, /api/admin/permissions-catalog
 *  audit.view:   /api/admin/audit
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  CreateUserInput,
  ExecutiveAccessInput,
  PERMISSION_INFO,
  PERMISSIONS,
  ADMIN_ONLY_PERMISSIONS,
  PermissionsInput,
  ProjectScopesInput,
  ROLE_DEFAULT_RESOURCE_SCOPE,
  ROLE_DEFAULTS,
  ROLE_LABEL,
  ROLES,
  TeamScopesInput,
  UpdateUserInput,
  VersionInput,
  type ScopeOptions,
} from '@pulse/shared';
import type { Db } from '../db.js';
import { ah, requirePermission } from '../auth/middleware.js';
import * as users from '../services/users.js';

const idParam = z.coerce.number().int().positive();
const actor = (req: Request): users.Actor => ({
  user: req.auth!.user,
  access: req.auth!.access,
  requestId: String(req.id ?? ''),
});

export function adminRouter(deps: { db: Db }): Router {
  const { db } = deps;
  const r = Router();
  const manage = requirePermission('users.manage');

  r.get(
    '/admin/users',
    manage,
    ah(async (_req, res) => res.json({ users: await users.listUsers(db) })),
  );
  r.post(
    '/admin/users',
    manage,
    ah(async (req, res) =>
      res.status(201).json({ user: await users.createUser(db, actor(req), CreateUserInput.parse(req.body)) }),
    ),
  );
  r.get(
    '/admin/users/:id',
    manage,
    ah(async (req, res) => res.json({ user: await users.getUserDetail(db, idParam.parse(req.params.id)) })),
  );
  r.patch(
    '/admin/users/:id',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.updateUser(
          db,
          actor(req),
          idParam.parse(req.params.id),
          UpdateUserInput.parse(req.body),
        ),
      }),
    ),
  );
  r.post(
    '/admin/users/:id/deactivate',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setUserStatus(
          db,
          actor(req),
          idParam.parse(req.params.id),
          false,
          VersionInput.parse(req.body).version,
        ),
      }),
    ),
  );
  r.post(
    '/admin/users/:id/activate',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setUserStatus(
          db,
          actor(req),
          idParam.parse(req.params.id),
          true,
          VersionInput.parse(req.body).version,
        ),
      }),
    ),
  );
  r.put(
    '/admin/users/:id/permissions',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setPermissions(
          db,
          actor(req),
          idParam.parse(req.params.id),
          PermissionsInput.parse(req.body),
        ),
      }),
    ),
  );
  r.put(
    '/admin/users/:id/project-scopes',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setProjectScopes(
          db,
          actor(req),
          idParam.parse(req.params.id),
          ProjectScopesInput.parse(req.body),
        ),
      }),
    ),
  );
  r.put(
    '/admin/users/:id/team-scopes',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setTeamScopes(
          db,
          actor(req),
          idParam.parse(req.params.id),
          TeamScopesInput.parse(req.body),
        ),
      }),
    ),
  );
  r.put(
    '/admin/users/:id/executive-access',
    manage,
    ah(async (req, res) =>
      res.json({
        user: await users.setExecutiveAccess(
          db,
          actor(req),
          idParam.parse(req.params.id),
          ExecutiveAccessInput.parse(req.body),
        ),
      }),
    ),
  );
  r.post(
    '/admin/users/:id/revoke-sessions',
    manage,
    ah(async (req, res) =>
      res.json({ user: await users.revokeSessions(db, actor(req), idParam.parse(req.params.id)) }),
    ),
  );
  r.get(
    '/admin/users/:id/history',
    manage,
    ah(async (req, res) => res.json({ entries: await users.userHistory(db, idParam.parse(req.params.id)) })),
  );

  r.get(
    '/admin/scope-options',
    manage,
    ah(async (_req, res) => {
      const [projects, resources, setting] = await Promise.all([
        db.project.findMany({
          select: { id: true, name: true, status: true, client: { select: { name: true } } },
          orderBy: [{ name: 'asc' }],
        }),
        db.resource.findMany({ select: { id: true, name: true, dept: true }, orderBy: { name: 'asc' } }),
        db.setting.findUnique({ where: { key: 'departments' } }),
      ]);
      const listed = Array.isArray(setting?.value)
        ? (setting!.value as unknown[]).filter((x): x is string => typeof x === 'string')
        : [];
      const teams = [
        ...new Set([...listed, ...resources.map((r) => r.dept).filter((d): d is string => !!d)]),
      ].sort();
      const body: ScopeOptions = {
        projects: projects.map((p) => ({ id: p.id, name: p.name, client: p.client.name, status: p.status })),
        teams,
        resources,
      };
      res.json(body);
    }),
  );

  r.get('/admin/permissions-catalog', manage, (_req, res) => {
    res.json({
      roles: ROLES.map((role) => ({
        role,
        label: ROLE_LABEL[role],
        defaults: ROLE_DEFAULTS[role],
        defaultResourceScope: ROLE_DEFAULT_RESOURCE_SCOPE[role],
      })),
      permissions: PERMISSIONS.map((p) => ({
        id: p,
        ...PERMISSION_INFO[p],
        adminOnly: ADMIN_ONLY_PERMISSIONS.has(p),
      })),
    });
  });

  const auditQuery = z.strictObject({
    action: z
      .string()
      .regex(/^[a-z_.]{1,64}$/)
      .optional(),
    outcome: z.enum(['success', 'failure', 'denied']).optional(),
    before: z
      .string()
      .regex(/^\d{1,19}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });
  r.get(
    '/admin/audit',
    requirePermission('audit.view'),
    ah(async (req, res) => res.json(await users.queryAudit(db, auditQuery.parse(req.query)))),
  );

  return r;
}

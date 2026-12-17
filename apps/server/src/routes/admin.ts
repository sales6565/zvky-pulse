/**
 * Administration API (server-enforced permissions; see API.md).
 *  users.manage: /api/admin/users…, /api/admin/scope-options, /api/admin/permissions-catalog
 *  audit.view:   /api/admin/audit
 *  any user:     GET /api/admin/settings (read-only view); settings.manage: PUT /api/admin/settings/:key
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
import { AppError } from '../errors.js';
import { ah, requireAuth, requirePermission } from '../auth/middleware.js';
import * as users from '../services/users.js';
import * as orgSettings from '../services/settings.js';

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

  const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const entityKey = z.string().regex(/^[A-Za-z0-9_-]{1,96}$/);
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
    from: isoDay.optional(),
    to: isoDay.optional(),
    userId: z.coerce.number().int().positive().optional(),
    entityType: z
      .string()
      .regex(/^[a-z_]{1,32}$/)
      .optional(),
    resource: entityKey.optional(),
    client: entityKey.optional(),
    project: entityKey.optional(),
  });
  r.get(
    '/admin/audit',
    requirePermission('audit.view'),
    ah(async (req, res) => {
      const q = auditQuery.safeParse(req.query);
      if (!q.success)
        throw new AppError(422, 'INVALID', 'The filter is not valid.', q.error.issues.slice(0, 5));
      res.json(await users.queryAudit(db, q.data));
    }),
  );
  r.get(
    '/admin/audit/actors',
    requirePermission('audit.view'),
    ah(async (_req, res) => res.json({ actors: await users.auditActors(db) })),
  );

  // Organisation settings (Phase 6). Reading is open to signed-in users (no secrets live in settings); changing
  // needs settings.manage, checked and audited in the service.
  const settingBody = z.strictObject({ version: z.number().int().min(0), value: z.unknown() });
  r.get(
    '/admin/settings',
    requireAuth,
    ah(async (_req, res) => res.json(await orgSettings.getOrgSettings(db))),
  );
  r.put(
    '/admin/settings/:key',
    requireAuth,
    ah(async (req, res) => {
      // Permission first, so a refused caller learns nothing about which keys or values are valid.
      await orgSettings.assertCanManageSettings(db, actor(req), String(req.params.key));
      const key = z
        .string()
        .regex(/^[A-Za-z]{1,64}$/)
        .safeParse(req.params.key);
      const body = settingBody.safeParse(req.body);
      if (!key.success || !body.success) throw new AppError(422, 'INVALID', 'The setting is not valid.');
      res.json(await orgSettings.updateOrgSetting(db, actor(req), key.data, body.data));
    }),
  );

  return r;
}

/**
 * Phase 3 API: planning data, resource master, Skills & levels lists, clients, projects and bookings.
 * The middleware checks the coarse permission; the services re-check scope (projects, teams), the historical
 * policy, conflicts and overrides on every call (rule 6). See API.md.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  BookingCancel,
  BookingCreate,
  BookingMap,
  BookingReassign,
  BookingUpdate,
  ClientCreate,
  ClientUpdate,
  DayStatus,
  ListChange,
  ProjectCreate,
  ProjectUpdate,
  ResourceCreate,
  ResourceLeave,
  ResourceReactivate,
  ResourceUpdate,
  VersionOnly,
} from '@pulse/shared';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { ah, requireAuth, requirePermission } from '../auth/middleware.js';
import * as bookings from '../services/bookings.js';
import * as master from '../services/master.js';
import * as resources from '../services/resources.js';
import { getState } from '../services/state.js';
import type { Actor } from '../services/common.js';

const entityId = z.string().regex(/^[a-z]-[a-z0-9-]{1,93}$/);
const actor = (req: Request): Actor => ({
  user: req.auth!.user,
  access: req.auth!.access,
  requestId: String(req.id ?? ''),
});

/** Either permission is enough (used for read-only history views). */
const anyOf =
  (...perms: Parameters<typeof requirePermission>) =>
  (req: Request, _res: Response, next: (e?: unknown) => void) => {
    if (!req.auth) return requireAuth(req, _res, next);
    if (perms.some((p) => req.auth!.access.permissions.has(p))) return next();
    next(new AppError(403, 'FORBIDDEN', 'You don’t have permission to see this history.'));
  };

export function planningRouter(deps: { db: Db; now?: () => Date }): Router {
  const { db } = deps;
  const r = Router();
  const view = requirePermission('studio.view');
  const editResources = requirePermission('resources.edit');
  const editMaster = requirePermission('clients_projects.edit');
  const editBookings = requirePermission('bookings.edit');
  const bdeps = { db, now: deps.now };
  const sendBooking = (res: Response, out: bookings.BookingResult, created = false) =>
    res.status(out.saved && created ? 201 : 200).json(out);

  r.get(
    '/state',
    view,
    ah(async (req, res) => res.json(await getState(db, req.auth!.access, deps.now?.()))),
  );

  // ---- resources
  r.post(
    '/resources',
    editResources,
    ah(async (req, res) =>
      res
        .status(201)
        .json({ resource: await resources.createResource(db, actor(req), ResourceCreate.parse(req.body)) }),
    ),
  );
  r.get(
    '/resources/:id',
    view,
    ah(async (req, res) =>
      res.json({ resource: await resources.getResource(db, entityId.parse(req.params.id)) }),
    ),
  );
  r.patch(
    '/resources/:id',
    editResources,
    ah(async (req, res) =>
      res.json({
        resource: await resources.updateResource(
          db,
          actor(req),
          entityId.parse(req.params.id),
          ResourceUpdate.parse(req.body),
        ),
      }),
    ),
  );
  r.post(
    '/resources/:id/mark-left',
    editResources,
    ah(async (req, res) =>
      res.json(
        await resources.markLeft(
          db,
          actor(req),
          entityId.parse(req.params.id),
          ResourceLeave.parse(req.body),
        ),
      ),
    ),
  );
  r.post(
    '/resources/:id/reactivate',
    editResources,
    ah(async (req, res) =>
      res.json(
        await resources.reactivate(
          db,
          actor(req),
          entityId.parse(req.params.id),
          ResourceReactivate.parse(req.body),
        ),
      ),
    ),
  );
  r.get(
    '/resources/:id/history',
    anyOf('resources.edit', 'bookings.edit', 'audit.view'),
    ah(async (req, res) =>
      res.json({ entries: await resources.resourceHistory(db, entityId.parse(req.params.id)) }),
    ),
  );
  r.post(
    '/resources/:id/day-status',
    editBookings,
    ah(async (req, res) =>
      sendBooking(
        res,
        await bookings.setDayStatus(
          bdeps,
          actor(req),
          entityId.parse(req.params.id),
          DayStatus.parse(req.body),
        ),
      ),
    ),
  );

  // ---- Skills & levels
  r.put(
    '/lists/:key',
    requirePermission('lists.edit'),
    ah(async (req, res) =>
      res.json(await master.changeList(db, actor(req), String(req.params.key), ListChange.parse(req.body))),
    ),
  );

  // ---- clients
  r.post(
    '/clients',
    editMaster,
    ah(async (req, res) =>
      res
        .status(201)
        .json({ client: await master.createClient(db, actor(req), ClientCreate.parse(req.body)) }),
    ),
  );
  r.patch(
    '/clients/:id',
    editMaster,
    ah(async (req, res) =>
      res.json({
        client: await master.updateClient(
          db,
          actor(req),
          entityId.parse(req.params.id),
          ClientUpdate.parse(req.body),
        ),
      }),
    ),
  );
  r.post(
    '/clients/:id/archive',
    editMaster,
    ah(async (req, res) =>
      res.json({
        client: await master.archiveClient(
          db,
          actor(req),
          entityId.parse(req.params.id),
          VersionOnly.parse(req.body).version,
          true,
        ),
      }),
    ),
  );
  r.post(
    '/clients/:id/unarchive',
    editMaster,
    ah(async (req, res) =>
      res.json({
        client: await master.archiveClient(
          db,
          actor(req),
          entityId.parse(req.params.id),
          VersionOnly.parse(req.body).version,
          false,
        ),
      }),
    ),
  );
  r.get(
    '/clients/:id/history',
    anyOf('clients_projects.edit', 'audit.view'),
    ah(async (req, res) =>
      res.json({ entries: await master.entityHistory(db, 'client', entityId.parse(req.params.id)) }),
    ),
  );

  // ---- projects
  r.post(
    '/projects',
    editMaster,
    ah(async (req, res) =>
      res
        .status(201)
        .json({ project: await master.createProject(db, actor(req), ProjectCreate.parse(req.body)) }),
    ),
  );
  r.patch(
    '/projects/:id',
    editMaster,
    ah(async (req, res) =>
      res.json({
        project: await master.updateProject(
          db,
          actor(req),
          entityId.parse(req.params.id),
          ProjectUpdate.parse(req.body),
        ),
      }),
    ),
  );
  for (const op of ['close', 'archive', 'reopen'] as const)
    r.post(
      `/projects/:id/${op}`,
      editMaster,
      ah(async (req, res) =>
        res.json({
          project: await master.projectLifecycle(
            db,
            actor(req),
            entityId.parse(req.params.id),
            VersionOnly.parse(req.body).version,
            op,
          ),
        }),
      ),
    );
  r.get(
    '/projects/:id/history',
    anyOf('clients_projects.edit', 'audit.view'),
    ah(async (req, res) =>
      res.json({ entries: await master.entityHistory(db, 'project', entityId.parse(req.params.id)) }),
    ),
  );

  // ---- bookings
  r.post(
    '/bookings',
    editBookings,
    ah(async (req, res) =>
      sendBooking(res, await bookings.createBooking(bdeps, actor(req), BookingCreate.parse(req.body)), true),
    ),
  );
  r.patch(
    '/bookings/:id',
    editBookings,
    ah(async (req, res) =>
      sendBooking(
        res,
        await bookings.updateBooking(
          bdeps,
          actor(req),
          entityId.parse(req.params.id),
          BookingUpdate.parse(req.body),
        ),
      ),
    ),
  );
  r.post(
    '/bookings/:id/cancel',
    editBookings,
    ah(async (req, res) =>
      sendBooking(
        res,
        await bookings.cancelBooking(
          bdeps,
          actor(req),
          entityId.parse(req.params.id),
          BookingCancel.parse(req.body),
        ),
      ),
    ),
  );
  r.post(
    '/bookings/:id/reassign',
    editBookings,
    ah(async (req, res) =>
      sendBooking(
        res,
        await bookings.reassignBooking(
          bdeps,
          actor(req),
          entityId.parse(req.params.id),
          BookingReassign.parse(req.body),
        ),
      ),
    ),
  );
  r.post(
    '/bookings/:id/map',
    editBookings,
    ah(async (req, res) =>
      sendBooking(
        res,
        await bookings.mapBooking(
          bdeps,
          actor(req),
          entityId.parse(req.params.id),
          BookingMap.parse(req.body),
        ),
      ),
    ),
  );

  return r;
}

/**
 * Phase 5 API: MIS import (preview → apply), leave-tracker import, import history, snapshots and "What changed",
 * Export for MIS, and the learned MIS export format. See API.md.
 *
 * Upload routes take base64 workbooks in JSON (P-41). Their bodies are parsed only AFTER sign-in, CSRF and the
 * permission check (the global 1 MB parser skips them, see app.ts), so anonymous callers cannot make the server
 * read large bodies. Workbooks are processed in memory and never stored (B-09).
 */
import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { ah, requireAuth, requirePermission } from '../auth/middleware.js';
import type { Actor } from '../services/common.js';
import { compareSnapshots, listSnapshots } from '../services/mis/changes.js';
import {
  ExportBody,
  exportMis,
  getMisFormat,
  learnFormat,
  resetFormat,
} from '../services/mis/export-service.js';
import {
  applyMisImport,
  discardImport,
  getImport,
  listImports,
  previewMisImport,
  repreviewMisImport,
  type MisDeps,
} from '../services/mis/import-service.js';
import { applyLeaveImport, previewLeaveImport } from '../services/mis/leave-import.js';
import type { Permission } from '@pulse/shared';

/** Paths whose JSON bodies are parsed by this router (after auth) instead of the global 1 MB parser. */
export const UPLOAD_PATHS = new Set([
  '/api/mis/imports/preview',
  '/api/mis/leave/preview',
  '/api/mis/format',
]);

const actor = (req: Request): Actor => ({
  user: req.auth!.user,
  access: req.auth!.access,
  requestId: String(req.id ?? ''),
});
const anyOf =
  (msg: string, ...perms: Permission[]) =>
  (req: Request, res: Response, next: (e?: unknown) => void) => {
    if (!req.auth) return requireAuth(req, res, next);
    if (perms.some((p) => req.auth!.access.permissions.has(p))) return next();
    next(new AppError(403, 'FORBIDDEN', msg));
  };
const parse = <T extends z.ZodType>(schema: T, v: unknown): z.infer<T> => {
  const r = schema.safeParse(v);
  if (!r.success) throw new AppError(422, 'INVALID', 'The request is not valid.', r.error.issues.slice(0, 5));
  return r.data;
};
const id = (req: Request) => parse(z.coerce.number().int().positive(), req.params.id);

const File = z.object({ name: z.string().min(1).max(255), data: z.string().min(4) });
const Decisions = z
  .object({
    closeMissingProjects: z.boolean().optional(),
    /** P-35: closing projects missing from the Running List needs this explicit confirmation. */
    confirmCloseProjects: z.boolean().optional(),
    /** P-44: ambiguous holidays confirmed by the user (ISO dates). */
    confirmHolidays: z
      .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
      .max(400)
      .optional(),
    deactivateMissing: z.boolean().optional(),
    conflicts: z.record(z.string().max(300), z.enum(['keep', 'mis'])).optional(),
    keepOpen: z.array(z.string().max(96)).max(5000).optional(),
    keepActive: z.array(z.string().max(96)).max(5000).optional(),
  })
  .strict();
const Iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export function misRouter(deps: MisDeps & { maxUploadMb: number }): Router {
  const r = Router();
  const d: MisDeps = { db: deps.db, now: deps.now, limits: deps.limits };
  // Two workbooks as base64 (+ JSON overhead).
  const bigJson = express.json({ limit: `${Math.ceil(deps.maxUploadMb * 2 * 1.4) + 1}mb`, strict: true });
  const IMPORT_DENIED = 'You don’t have permission to import MIS files.';

  r.post(
    '/mis/imports/preview',
    requireAuth,
    requirePermission('mis.import'),
    bigJson,
    ah(async (req, res) => {
      const b = parse(z.object({ files: z.array(File).length(2), asOf: Iso.optional() }).strict(), req.body);
      res.json(await previewMisImport(d, actor(req), b));
    }),
  );
  r.get(
    '/mis/imports',
    anyOf('You don’t have permission to see the import history.', 'mis.import', 'mis.reconcile'),
    ah(async (_req, res) => res.json({ imports: await listImports(d) })),
  );
  r.get(
    '/mis/imports/:id',
    anyOf('You don’t have permission to see the import history.', 'mis.import', 'mis.reconcile'),
    ah(async (req, res) => res.json(await getImport(d, actor(req), id(req)))),
  );
  r.post(
    '/mis/imports/:id/preview',
    anyOf(IMPORT_DENIED, 'mis.import'),
    ah(async (req, res) => {
      const b = parse(z.object({ decisions: Decisions }).strict(), req.body);
      res.json(await repreviewMisImport(d, actor(req), id(req), b.decisions));
    }),
  );
  r.post(
    '/mis/imports/:id/apply',
    anyOf(IMPORT_DENIED, 'mis.import'),
    ah(async (req, res) => {
      const b = parse(
        z
          .object({
            decisions: Decisions,
            reason: z.string().max(500).optional(),
            replaceSnapshot: z.boolean().optional(),
          })
          .strict(),
        req.body,
      );
      res.json(await applyMisImport(d, actor(req), id(req), b));
    }),
  );
  r.post(
    '/mis/imports/:id/discard',
    anyOf(IMPORT_DENIED, 'mis.import'),
    ah(async (req, res) => res.json(await discardImport(d, actor(req), id(req)))),
  );

  // Leave tracker
  r.post(
    '/mis/leave/preview',
    requireAuth,
    requirePermission('mis.import', 'leave.edit'),
    bigJson,
    ah(async (req, res) => {
      const b = parse(z.object({ file: File }).strict(), req.body);
      res.json(await previewLeaveImport(d, actor(req), b));
    }),
  );
  r.post(
    '/mis/leave/:id/apply',
    anyOf(IMPORT_DENIED, 'mis.import'),
    ah(async (req, res) => {
      const b = parse(z.object({ reason: z.string().max(500).optional() }).strict(), req.body ?? {});
      res.json(await applyLeaveImport(d, actor(req), id(req), b));
    }),
  );

  // Snapshots and what changed
  const CHANGES_DENIED = 'You don’t have permission to see import comparisons.';
  r.get(
    '/mis/snapshots',
    anyOf(CHANGES_DENIED, 'reports.view', 'mis.reconcile', 'mis.import'),
    ah(async (_req, res) => res.json({ snapshots: await listSnapshots(deps.db) })),
  );
  r.get(
    '/mis/changes',
    anyOf(CHANGES_DENIED, 'reports.view', 'mis.reconcile', 'mis.import'),
    ah(async (req, res) => {
      const q = parse(
        z.object({ base: Iso.optional(), target: Iso.optional(), from: Iso.optional() }),
        req.query,
      );
      res.json(await compareSnapshots(deps.db, q));
    }),
  );

  // Export for MIS (a download; writes only an audit row)
  r.get(
    '/mis/export',
    requireAuth,
    ah(async (req, res) => {
      const q = parse(ExportBody, {
        ...req.query,
        weeks: req.query.weeks ? Number(req.query.weeks) : undefined,
      });
      const { bytes, name } = await exportMis(d, actor(req), q);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(bytes));
    }),
  );

  // Learned MIS export format (P-31)
  r.get(
    '/mis/format',
    anyOf('You don’t have permission to see the MIS export format.', 'mis.export'),
    ah(async (_req, res) => res.json(await getMisFormat(deps.db))),
  );
  r.post(
    '/mis/format',
    requireAuth,
    requirePermission('mis.export'),
    bigJson,
    ah(async (req, res) => {
      const b = parse(z.object({ file: File, version: z.number().int().min(0) }).strict(), req.body);
      res.json(await learnFormat(d, actor(req), b));
    }),
  );
  r.post(
    '/mis/format/reset',
    anyOf('You don’t have permission to change the MIS export format.', 'mis.export'),
    ah(async (req, res) => {
      const b = parse(z.object({ version: z.number().int().min(0) }).strict(), req.body);
      res.json(await resetFormat(d, actor(req), b.version));
    }),
  );
  return r;
}

export type { Db };

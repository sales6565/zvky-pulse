/**
 * Phase 6 reports API: the executive report (data, Excel, print/PDF audit) and its access list. See API.md.
 * Every route needs a signed-in user; the report itself needs a place on the access list (services/reports.ts).
 */
import { Router, type Request } from 'express';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { ah, requireAuth } from '../auth/middleware.js';
import type { Actor } from '../services/common.js';
import {
  auditExecutiveExport,
  buildExecutive,
  ExecQuery,
  executiveAccessList,
  executiveWorkbook,
} from '../services/reports.js';

const actor = (req: Request): Actor => ({
  user: req.auth!.user,
  access: req.auth!.access,
  requestId: String(req.id ?? ''),
});
const query = (req: Request) => {
  const r = ExecQuery.safeParse(req.query);
  if (!r.success) throw new AppError(422, 'INVALID', 'The request is not valid.', r.error.issues.slice(0, 5));
  return r.data;
};

export function reportsRouter(deps: { db: Db; now?: () => Date }): Router {
  const r = Router();
  r.get(
    '/reports/executive',
    requireAuth,
    ah(async (req, res) => {
      const q = query(req);
      const out = await buildExecutive(deps, actor(req), q);
      if (q.purpose === 'print') await auditExecutiveExport(deps.db, actor(req), 'pdf', q);
      res.setHeader('Cache-Control', 'no-store');
      res.json(out);
    }),
  );
  r.get(
    '/reports/executive/export',
    requireAuth,
    ah(async (req, res) => {
      const q = query(req);
      const { report, generatedAt } = await buildExecutive(deps, actor(req), q);
      const { bytes, name } = await executiveWorkbook(report, generatedAt);
      await auditExecutiveExport(deps.db, actor(req), 'xlsx', q);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(bytes));
    }),
  );
  r.get(
    '/reports/executive/access',
    requireAuth,
    ah(async (req, res) => res.json({ users: await executiveAccessList(deps.db, actor(req)) })),
  );
  return r;
}

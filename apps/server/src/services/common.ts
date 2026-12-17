/**
 * Shared helpers for the Phase 3 services: transactions, row ↔ engine mapping, settings, data version,
 * optimistic-lock errors and denied-attempt auditing.
 */
import { randomBytes } from 'node:crypto';
import type { Range } from '@pulse/core';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { writeAudit, type AuditActor, type Tx } from './audit.js';
import type { Actor } from './users.js';

export type { Actor };
export const auditActor = (a: Actor): AuditActor => ({ id: a.user.id, name: a.user.name });

/**
 * Run a write in one transaction. READ COMMITTED so that, once a row lock is taken (SELECT … FOR UPDATE), later
 * reads in the same transaction see the latest committed data. Deadlocks and lock timeouts roll everything back
 * and reach the client as 409 CONFLICT (error handler).
 */
export function inTx<T>(db: Db, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(fn, { isolationLevel: 'ReadCommitted', timeout: 20_000, maxWait: 10_000 });
}

export const stale = (what: string, current?: number) =>
  new AppError(
    409,
    'STALE',
    `${what} was changed by someone else while you were editing. Reload to see the latest version, then try again.`,
    current === undefined ? undefined : { currentVersion: current },
  );
export const forbidden = (msg: string) => new AppError(403, 'FORBIDDEN', msg);
export const invalid = (msg: string, details?: unknown) => new AppError(422, 'INVALID', msg, details);

/** Bump `meta.data_version` (drives refresh of other open tabs). */
export async function bumpDataVersion(tx: Tx): Promise<void> {
  const v = String(Date.now());
  await tx.meta.upsert({
    where: { key: 'data_version' },
    update: { value: v },
    create: { key: 'data_version', value: v },
  });
}

export async function getSetting<T>(tx: Tx, key: string, fallback: T): Promise<T> {
  const row = await tx.setting.findUnique({ where: { key } });
  return row ? (row.value as T) : fallback;
}

export const toIso = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string | null | undefined): Date | null => (s ? new Date(s + 'T00:00:00Z') : null);

export const newId = (prefix: string): string => `${prefix}-${randomBytes(6).toString('hex')}`;

type AllocationRow = {
  id: string;
  s: Date;
  e: Date;
  t: Range['t'];
  clientId: string | null;
  projectId: string | null;
  autoMapped: boolean;
  mappingSource?: 'manual' | 'carried' | 'review' | null;
  label: string | null;
  leaveType: string | null;
  note: string | null;
  pct: number;
  src: 'mis' | 'manual';
  overrideBy: number | null;
  overrideAt: Date | null;
  overrideReason: string | null;
  createdBy?: string | null;
};

/** The allocation columns rowToRange reads (plus resourceId for grouping) — use as a Prisma `select`. */
export const RANGE_COLUMNS = {
  id: true,
  resourceId: true,
  s: true,
  e: true,
  t: true,
  clientId: true,
  projectId: true,
  autoMapped: true,
  mappingSource: true,
  label: true,
  leaveType: true,
  note: true,
  pct: true,
  src: true,
  overrideBy: true,
  overrideAt: true,
  overrideReason: true,
} as const;

/** Database row → engine range (prototype field names). */
export function rowToRange(a: AllocationRow): Range {
  const r: Range = { id: a.id, s: toIso(a.s)!, e: toIso(a.e)!, t: a.t };
  if (a.clientId) r.c = a.clientId;
  if (a.projectId) r.p = a.projectId;
  if (a.autoMapped) r.auto = true;
  if (a.projectId && a.mappingSource) r.mp = a.mappingSource;
  if (a.label) r.l = a.label;
  if (a.leaveType) r.lt = a.leaveType;
  if (a.note) r.note = a.note;
  r.pct = a.pct;
  r.src = a.src;
  if (a.overrideBy) r.ovBy = String(a.overrideBy);
  if (a.overrideAt) r.ovAt = a.overrideAt.toISOString();
  if (a.overrideReason) r.ovReason = a.overrideReason;
  return r;
}

/** Engine range → column values. */
export function rangeToData(r: Range) {
  return {
    s: toDate(r.s)!,
    e: toDate(r.e)!,
    t: r.t,
    clientId: r.c || null,
    projectId: r.p || null,
    autoMapped: !!r.auto,
    // P-45: provenance only exists with a project; anything unrecognised is flagged for review, never confirmed.
    mappingSource: r.p
      ? r.mp === 'manual' || r.mp === 'carried'
        ? (r.mp as 'manual' | 'carried')
        : ('review' as const)
      : null,
    label: r.l || null,
    leaveType: r.lt || null,
    note: r.note || null,
    pct: r.pct ?? 100,
    src: (r.src === 'mis' ? 'mis' : 'manual') as 'mis' | 'manual',
    overrideBy: r.ovBy ? Number(r.ovBy) : null,
    overrideAt: r.ovAt ? new Date(String(r.ovAt)) : null,
    overrideReason: r.ovReason ? String(r.ovReason) : null,
  };
}

/**
 * Record a refused attempt (403) in the audit log. Runs outside the refused transaction, which was rolled back.
 * Never throws: auditing a refusal must not mask the refusal.
 */
export async function auditRefusal(
  db: Db,
  actor: Actor,
  action: string,
  err: unknown,
  entity: { type: string; id?: string | null; target?: string | null; attempted?: unknown },
): Promise<void> {
  if (!(err instanceof AppError) || err.status !== 403) return;
  try {
    await writeAudit(db, {
      actor: auditActor(actor),
      action,
      outcome: 'denied',
      entityType: entity.type,
      entityId: entity.id ?? null,
      target: entity.target ?? null,
      newValue: { code: err.code, message: err.message, attempted: entity.attempted },
      requestId: actor.requestId,
    });
  } catch {
    /* ignore */
  }
}

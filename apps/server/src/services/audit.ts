/**
 * Audit log writer. Every security-relevant event and every write is recorded in `activity_log`, inside the same
 * transaction as the change. Audit rows are append-only: the application exposes no update or delete for them.
 * Values are sanitised: keys that could hold secrets are dropped and long values are truncated.
 */
import type { Prisma } from '../generated/prisma/client.js';
import type { Db } from '../db.js';

export type Tx = Prisma.TransactionClient | Db;
export type AuditOutcome = 'success' | 'failure' | 'denied';

export interface AuditActor {
  id: number | null;
  name: string;
}
export const SYSTEM_ACTOR: AuditActor = { id: null, name: 'system' };
export const ANONYMOUS_ACTOR: AuditActor = { id: null, name: 'anonymous' };

export interface AuditEvent {
  actor: AuditActor;
  action: string;
  outcome?: AuditOutcome;
  entityType?: string;
  entityId?: string | number | null;
  target?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  requestId?: string | null;
}

const SECRET_KEY =
  /(pass(word)?|secret|token|csrf|sid|session_?id|code_?verifier|nonce|cookie|authorization)/i;
const MAX = 4000;

export function sanitize(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = JSON.stringify(v, (k, val) => (k && SECRET_KEY.test(k) ? undefined : val));
  if (s === undefined) return null;
  return s.length > MAX ? s.slice(0, MAX - 1) + '…' : s;
}

/**
 * Request ids whose refusal a service has already audited, so the route-level refusal audit
 * (services/refusal-audit.ts) does not write a second row for the same request.
 */
const deniedAudited = new Set<string>();
export function takeDeniedAudited(requestId: string): boolean {
  return deniedAudited.delete(requestId);
}
export function clearDeniedAudited(): void {
  deniedAudited.clear();
}

export async function writeAudit(tx: Tx, e: AuditEvent): Promise<void> {
  if (e.outcome === 'denied' && e.requestId) {
    if (deniedAudited.size >= 5000) deniedAudited.clear();
    deniedAudited.add(e.requestId);
  }
  await tx.activityLog.create({
    data: {
      userId: e.actor.id,
      byName: e.actor.name.slice(0, 191),
      action: e.action,
      outcome: e.outcome ?? 'success',
      entityType: e.entityType ?? null,
      entityId: e.entityId === undefined || e.entityId === null ? null : String(e.entityId),
      target: e.target ? e.target.slice(0, 255) : null,
      oldValue: sanitize(e.oldValue),
      newValue: sanitize(e.newValue),
      reason: e.reason ? e.reason.slice(0, 500) : null,
      requestId: e.requestId ? e.requestId.slice(0, 64) : null,
    },
  });
}

/**
 * Data retention (B-19, provisional — Phase 7). One place that knows how long each kind of operational record is
 * kept and how to remove what is older, safely:
 *
 *  - dry run by default: every run reports the cut-off date and the number of rows per category;
 *  - deleting needs an explicit operator run (`npm run retention -- --apply --operator "<name>"`, server console
 *    only — there is no web route) and is audited (`retention.cleanup`, counts only);
 *  - categories marked `needsApproval` (audit log, MIS import history, snapshots) are NEVER deleted until the owner
 *    approves the policy and the operator sets RETENTION_POLICY_APPROVED=true — until then they are reported only;
 *  - planning history (bookings, projects, clients, people), users and settings are not in any category and are
 *    never deleted (no hard deletes, CLAUDE.md);
 *  - referenced or still-useful rows are protected: the two newest snapshots (What changed compares them), any
 *    import a kept snapshot points to, and imports still awaiting a decision.
 *
 * Periods are configurable through the environment (RETENTION_*_DAYS) with the owner's provisional defaults.
 */
import type { Db } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import { writeAudit } from './audit.js';

export const RETENTION_DEFAULTS = {
  /** Operational audit rows (planning, master data, users, settings, MIS, reports): 24 months. */
  auditOperationalDays: 730,
  /** Security and sign-in audit rows (auth.*, session.*, access.denied): 12 months. */
  auditSecurityDays: 365,
  /** MIS import history rows (metadata only; workbooks are never stored): 24 months. */
  importDays: 730,
  /** "What changed" snapshots: 24 months (the two newest are always kept). */
  snapshotDays: 730,
  /** Unconfirmed import previews lose their parsed data after this many hours (also the misPreviewHours setting). */
  previewHours: 24,
  /** Expired sessions and sign-in flows: removed within this many days (housekeeping does it every 15 minutes). */
  sessionDays: 7,
  /** Rate-limit windows: removed once their window has closed (at most this many days). */
  rateLimitDays: 1,
} as const;

export type RetentionPolicy = { -readonly [K in keyof typeof RETENTION_DEFAULTS]: number } & {
  /** Owner approval of the destructive categories (RETENTION_POLICY_APPROVED=true). */
  approved: boolean;
};

const ENV: Record<keyof typeof RETENTION_DEFAULTS, string> = {
  auditOperationalDays: 'RETENTION_AUDIT_OPERATIONAL_DAYS',
  auditSecurityDays: 'RETENTION_AUDIT_SECURITY_DAYS',
  importDays: 'RETENTION_IMPORT_DAYS',
  snapshotDays: 'RETENTION_SNAPSHOT_DAYS',
  previewHours: 'RETENTION_PREVIEW_HOURS',
  sessionDays: 'RETENTION_SESSION_DAYS',
  rateLimitDays: 'RETENTION_RATE_LIMIT_DAYS',
};
/** Floors that a mistyped variable cannot go below (no "delete everything" by accident). */
const MIN: Record<keyof typeof RETENTION_DEFAULTS, number> = {
  auditOperationalDays: 180,
  auditSecurityDays: 90,
  importDays: 90,
  snapshotDays: 90,
  previewHours: 1,
  sessionDays: 1,
  rateLimitDays: 1,
};

export function retentionPolicy(env: NodeJS.ProcessEnv = process.env): RetentionPolicy {
  const out: RetentionPolicy = { ...RETENTION_DEFAULTS, approved: false };
  for (const k of Object.keys(ENV) as (keyof typeof RETENTION_DEFAULTS)[]) {
    const raw = env[ENV[k]];
    if (raw === undefined || raw === '') continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < MIN[k] || n > 36500)
      throw new Error(`${ENV[k]} must be a whole number between ${MIN[k]} and 36500.`);
    out[k] = n;
  }
  out.approved = env.RETENTION_POLICY_APPROVED === 'true';
  return out;
}

export const SECURITY_ACTION_PREFIXES = ['auth.', 'session.', 'access.denied'];
const securityWhere: Prisma.ActivityLogWhereInput = {
  OR: SECURITY_ACTION_PREFIXES.map((p) => ({ action: { startsWith: p } })),
};
const operationalWhere: Prisma.ActivityLogWhereInput = {
  NOT: SECURITY_ACTION_PREFIXES.map((p) => ({ action: { startsWith: p } })),
};

export interface CategoryResult {
  category: string;
  keepFor: string;
  cutoff: string;
  count: number;
  needsApproval: boolean;
  outcome: 'reported' | 'deleted' | 'blocked: policy not approved';
}

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

/** Snapshot ids (dates) that must be kept: the two newest, whatever their age. */
async function protectedSnapshots(db: Db): Promise<Date[]> {
  return (await db.snapshot.findMany({ select: { id: true }, orderBy: { id: 'desc' }, take: 2 })).map(
    (s) => s.id,
  );
}

async function snapshotWhere(db: Db, cutoff: Date): Promise<Prisma.SnapshotWhereInput> {
  return { createdAt: { lt: cutoff }, id: { notIn: await protectedSnapshots(db) } };
}

async function importWhere(db: Db, cutoff: Date, snapCutoff: Date): Promise<Prisma.ImportWhereInput> {
  // Imports referenced by a snapshot that stays (newer than its own cut-off, or protected) are kept.
  const keptSnaps = await db.snapshot.findMany({
    where: {
      OR: [{ createdAt: { gte: snapCutoff } }, { id: { in: await protectedSnapshots(db) } }],
      importId: { not: null },
    },
    select: { importId: true },
  });
  return {
    createdAt: { lt: cutoff },
    status: { notIn: ['uploaded', 'previewed'] },
    id: { notIn: keptSnaps.map((s) => s.importId!) },
  };
}

/**
 * Report (and with `apply`, delete) what the policy says has expired. Returns one line per category.
 * `apply` deletes the always-allowed categories; the `needsApproval` ones only when `policy.approved`.
 */
export async function runRetention(
  db: Db,
  opts: { apply: boolean; operator?: string; policy?: RetentionPolicy; now?: Date },
): Promise<CategoryResult[]> {
  const policy = opts.policy ?? retentionPolicy();
  const now = opts.now ?? new Date();
  if (opts.apply && !opts.operator?.trim()) throw new Error('--operator "<name>" is required with --apply.');
  const c = {
    auditOperational: daysAgo(now, policy.auditOperationalDays),
    auditSecurity: daysAgo(now, policy.auditSecurityDays),
    imports: daysAgo(now, policy.importDays),
    snapshots: daysAgo(now, policy.snapshotDays),
    previews: new Date(now.getTime() - policy.previewHours * 3_600_000),
    sessions: daysAgo(now, policy.sessionDays),
  };
  const auditOp = { AND: [operationalWhere, { at: { lt: c.auditOperational } }] };
  const auditSec = { AND: [securityWhere, { at: { lt: c.auditSecurity } }] };
  const snapW = await snapshotWhere(db, c.snapshots);
  const impW = await importWhere(db, c.imports, c.snapshots);
  const previewW: Prisma.ImportWhereInput = {
    status: { in: ['uploaded', 'previewed'] },
    OR: [{ expiresAt: { lt: now } }, { createdAt: { lt: c.previews } }],
  };
  const sessionW: Prisma.SessionWhereInput = { expiresAt: { lt: c.sessions } };

  type Cat = {
    category: string;
    keepFor: string;
    cutoff: Date;
    needsApproval: boolean;
    count: () => Promise<number>;
    remove: () => Promise<number>;
  };
  const cats: Cat[] = [
    {
      category: 'Expired sessions and sign-in flows',
      keepFor: `${policy.sessionDays} days after expiry`,
      cutoff: c.sessions,
      needsApproval: false,
      count: async () =>
        (await db.session.count({ where: sessionW })) +
        (await db.authFlow.count({ where: { expiresAt: { lt: c.sessions } } })),
      remove: async () =>
        (await db.session.deleteMany({ where: sessionW })).count +
        (await db.authFlow.deleteMany({ where: { expiresAt: { lt: c.sessions } } })).count,
    },
    {
      category: 'Closed rate-limit windows',
      keepFor: 'until the window closes',
      cutoff: now,
      needsApproval: false,
      count: () => db.rateLimit.count({ where: { resetAt: { lte: now } } }),
      remove: async () => (await db.rateLimit.deleteMany({ where: { resetAt: { lte: now } } })).count,
    },
    {
      category: 'Unconfirmed MIS import previews (parsed data cleared, history row kept)',
      keepFor: `${policy.previewHours} hours`,
      cutoff: c.previews,
      needsApproval: false,
      count: () => db.import.count({ where: previewW }),
      remove: async () =>
        (
          await db.import.updateMany({
            where: previewW,
            data: { status: 'discarded', payload: Prisma.DbNull, error: 'Preview expired' },
          })
        ).count,
    },
    {
      category: 'Activity log — operational',
      keepFor: `${policy.auditOperationalDays} days`,
      cutoff: c.auditOperational,
      needsApproval: true,
      count: () => db.activityLog.count({ where: auditOp }),
      remove: () => batchDeleteAudit(db, auditOp),
    },
    {
      category: 'Activity log — security and sign-in',
      keepFor: `${policy.auditSecurityDays} days`,
      cutoff: c.auditSecurity,
      needsApproval: true,
      count: () => db.activityLog.count({ where: auditSec }),
      remove: () => batchDeleteAudit(db, auditSec),
    },
    {
      category: 'MIS comparison snapshots (two newest always kept)',
      keepFor: `${policy.snapshotDays} days`,
      cutoff: c.snapshots,
      needsApproval: true,
      count: () => db.snapshot.count({ where: snapW }),
      remove: async () => (await db.snapshot.deleteMany({ where: snapW })).count,
    },
    {
      category: 'MIS import history (metadata; imports of kept snapshots are kept)',
      keepFor: `${policy.importDays} days`,
      cutoff: c.imports,
      needsApproval: true,
      count: () => db.import.count({ where: impW }),
      // Re-evaluated after snapshots are removed, so an import only goes once nothing kept points to it.
      remove: async () =>
        (await db.import.deleteMany({ where: await importWhere(db, c.imports, c.snapshots) })).count,
    },
  ];

  const out: CategoryResult[] = [];
  for (const cat of cats) {
    const count = await cat.count();
    let outcome: CategoryResult['outcome'] = 'reported';
    if (opts.apply) {
      if (cat.needsApproval && !policy.approved) outcome = 'blocked: policy not approved';
      else {
        await cat.remove();
        outcome = 'deleted';
      }
    }
    out.push({
      category: cat.category,
      keepFor: cat.keepFor,
      cutoff: cat.cutoff.toISOString(),
      count,
      needsApproval: cat.needsApproval,
      outcome,
    });
  }
  if (opts.apply) {
    await writeAudit(db, {
      actor: { id: null, name: `server console (retention: ${opts.operator!.trim().slice(0, 120)})` },
      action: 'retention.cleanup',
      entityType: 'retention',
      newValue: {
        approved: policy.approved,
        results: out.map((r) => ({ category: r.category, count: r.count, outcome: r.outcome })),
      },
    });
  }
  return out;
}

/** Delete audit rows in bounded batches (keeps each statement short on a busy server). */
async function batchDeleteAudit(db: Db, where: Prisma.ActivityLogWhereInput): Promise<number> {
  let total = 0;
  for (;;) {
    const ids = (await db.activityLog.findMany({ where, select: { id: true }, take: 5000 })).map((r) => r.id);
    if (!ids.length) return total;
    total += (await db.activityLog.deleteMany({ where: { id: { in: ids } } })).count;
  }
}

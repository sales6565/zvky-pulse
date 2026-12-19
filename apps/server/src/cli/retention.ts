/**
 * Data-retention clean-up — server console only (no web route). See services/retention.ts and
 * docs/operations/BACKUP_AND_RESTORE.md ("Retention").
 *
 *   npm run retention                                     dry run: cut-offs and row counts per category
 *   npm run retention -- --apply --operator "Name"        delete what is allowed; audited
 *   (production, after `npm run build`: node apps/server/dist/cli/retention.js …)
 *
 * The audit log, MIS import history and snapshots are only deleted once the owner has approved the retention
 * policy and the operator has set RETENTION_POLICY_APPROVED=true. Take a backup before the first --apply.
 * Runs with production dependencies only. Reads DATABASE_URL (and RETENTION_*) from the environment.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertExpectedDatabase } from '../config.js';
import { createDb } from '../db.js';
import { retentionPolicy, runRetention } from '../services/retention.js';

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
  assertExpectedDatabase();
  const apply = process.argv.includes('--apply');
  const operator = arg('operator');
  const policy = retentionPolicy();
  const db = createDb(process.env.DATABASE_URL);
  try {
    const rows = await runRetention(db, { apply, operator, policy });
    process.stdout.write(
      `${apply ? 'Retention clean-up' : 'Retention dry run (nothing deleted)'} — policy ${
        policy.approved ? 'APPROVED' : 'not yet approved (audit log, imports and snapshots are kept)'
      }\n\n`,
    );
    for (const r of rows)
      process.stdout.write(
        `${r.category}\n  keep ${r.keepFor}; older than ${r.cutoff.slice(0, 10)}: ${r.count} row(s) — ${r.outcome}\n`,
      );
    if (!apply) process.stdout.write('\nRe-run with --apply --operator "<your name>" to delete.\n');
  } finally {
    await db.$disconnect();
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const envFile = path.resolve(process.cwd(), '.env');
  if (!process.env.DATABASE_URL && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  main().catch((e: unknown) => {
    process.stderr.write(`${(e as Error).message}\n`);
    process.exit(1);
  });
}

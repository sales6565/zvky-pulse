/**
 * Administrator recovery — for operators with server access only (there is no web route for this).
 * Use when no active Super Administrator can sign in (e.g. the only admin left the company).
 *
 *   npm run admin:recover -- --email someone@<approved-domain> --name "Display Name" --confirm
 *   (production, after `npm run build`: node apps/server/dist/cli/admin-recover.js --email … --confirm)
 *
 * Runs with production dependencies only (compiled into the server build; no tsx, no dotenv).
 *
 * Effect, in one transaction: the user is created (status "invited", role admin) or, if it exists, set to role
 * admin and re-activated; an `admin.recovery` audit row records it. The person then signs in with Google as usual
 * (domain, verification and identity checks still apply). The first-administrator bootstrap is NOT reopened.
 * Reads DATABASE_URL from the environment (the hosting control panel in production; a local .env file is loaded
 * with Node's built-in loader when present).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertExpectedDatabase } from '../config.js';
import { createDb, type Db } from '../db.js';
import { writeAudit } from '../services/audit.js';

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  assertExpectedDatabase();
  const email = (arg('email') ?? '').trim().toLowerCase();
  const name = (arg('name') ?? '').trim() || email;
  if (!/^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email))
    throw new Error('Usage: --email <address> [--name "Name"] --confirm');
  const domains = (process.env.GOOGLE_ALLOWED_DOMAINS ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  if (domains.length && !domains.includes(email.split('@')[1]!))
    throw new Error('The e-mail is not in GOOGLE_ALLOWED_DOMAINS; that person could not sign in.');
  if (!process.argv.includes('--confirm')) {
    process.stdout.write(`Dry run: would make ${email} a Super Administrator. Re-run with --confirm.\n`);
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
  const db = createDb(process.env.DATABASE_URL);
  try {
    await recoverAdmin(db, email, name);
    process.stdout.write(`${email} is now a Super Administrator. They can sign in with Google.\n`);
  } finally {
    await db.$disconnect();
  }
}

/** Make `email` a Super Administrator (created as invited, or promoted and re-activated), audited. */
export async function recoverAdmin(db: Db, email: string, name: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email } });
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: {
            role: 'admin',
            status: existing.googleSub ? 'active' : 'invited',
            deactivatedAt: null,
            deactivatedBy: null,
            version: { increment: 1 },
          },
        })
      : await tx.user.create({ data: { email, name, role: 'admin', status: 'invited' } });
    await writeAudit(tx, {
      actor: { id: null, name: 'server console (admin recovery)' },
      action: 'admin.recovery',
      entityType: 'user',
      entityId: user.id,
      target: email,
      oldValue: existing ? { role: existing.role, status: existing.status } : null,
      newValue: { role: 'admin', status: user.status },
    });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const envFile = path.resolve(process.cwd(), '.env');
  if (!process.env.DATABASE_URL && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

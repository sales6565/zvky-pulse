/**
 * Administrator recovery — for operators with server access only (there is no web route for this).
 * Use when no active Super Administrator can sign in (e.g. the only admin left the company).
 *
 *   npm run admin:recover -- --email someone@<approved-domain> --name "Display Name" --confirm
 *
 * Effect, in one transaction: the user is created (status "invited", role admin) or, if it exists, set to role
 * admin and re-activated; an `admin.recovery` audit row records it. The person then signs in with Google as usual
 * (domain, verification and identity checks still apply). The first-administrator bootstrap is NOT reopened.
 * Reads DATABASE_URL from the environment (.env locally, the hosting control panel in production).
 */
import 'dotenv/config';
import { createDb } from '../apps/server/src/db.js';
import { writeAudit } from '../apps/server/src/services/audit.js';

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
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
    console.log(`Dry run: would make ${email} a Super Administrator. Re-run with --confirm.`);
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
  const db = createDb(process.env.DATABASE_URL);
  try {
    await db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email } });
      const now = new Date();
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
        : await tx.user.create({ data: { email, name, role: 'admin', status: 'invited', createdAt: now } });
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
    console.log(`${email} is now a Super Administrator. They can sign in with Google.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

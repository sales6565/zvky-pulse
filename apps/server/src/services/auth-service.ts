/**
 * Sign-in decisions: map a verified Google identity to an approved Pulse user, or reject it.
 *
 * Rules:
 *  - The stable Google subject (`sub`) is the external identity. The first sign-in of an approved (invited) user
 *    binds their `sub`; later sign-ins match on `sub`. An e-mail that is already bound to a different `sub` is
 *    rejected (identity_mismatch).
 *  - No public registration: unknown identities are rejected (not_approved), except the first-administrator
 *    bootstrap below. Deactivated users are rejected (inactive).
 *  - First-administrator bootstrap (B-22): while meta.admin_bootstrap = 'pending', an identity whose e-mail is in
 *    BOOTSTRAP_ADMIN_EMAILS becomes the first Super Administrator. The meta row is locked FOR UPDATE inside the
 *    transaction, so concurrent attempts serialise and only one administrator is created; the flag then becomes
 *    'done' permanently. Deactivating or demoting administrators never re-opens the bootstrap.
 */
import type { Db } from '../db.js';
import { LoginError, type VerifiedIdentity } from '../auth/oidc.js';
import { writeAudit, type Tx } from './audit.js';

export interface SignInUser {
  id: number;
  name: string;
  bootstrapped: boolean;
}

export async function resolveSignIn(
  db: Db,
  identity: VerifiedIdentity,
  opts: { bootstrapEmails: readonly string[]; requestId?: string },
): Promise<SignInUser> {
  return db.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { googleSub: identity.sub } });
    if (!user) {
      const byEmail = await tx.user.findUnique({ where: { email: identity.email } });
      if (byEmail?.googleSub && byEmail.googleSub !== identity.sub) {
        throw new LoginError('identity_mismatch', 'e-mail bound to another Google account', {
          email: identity.email,
        });
      }
      user = byEmail;
    }

    if (!user) {
      if (!opts.bootstrapEmails.includes(identity.email)) {
        throw new LoginError('not_approved', 'no approved account', { email: identity.email });
      }
      const created = await bootstrapFirstAdmin(tx, identity, opts.requestId);
      if (!created)
        throw new LoginError('not_approved', 'bootstrap already completed', { email: identity.email });
      return { id: created.id, name: created.name, bootstrapped: true };
    }

    if (user.status === 'disabled') {
      throw new LoginError('inactive', 'account deactivated', { email: identity.email, userId: user.id });
    }

    const now = new Date();
    const activating = user.status === 'invited';
    await tx.user.update({
      where: { id: user.id },
      data: {
        googleSub: identity.sub,
        email: identity.email,
        status: 'active',
        lastLoginAt: now,
        ...(activating ? { version: { increment: 1 } } : {}),
      },
    });
    if (activating) {
      await writeAudit(tx, {
        actor: { id: user.id, name: user.name },
        action: 'user.activated_on_first_sign_in',
        entityType: 'user',
        entityId: user.id,
        target: user.email,
        oldValue: { status: 'invited' },
        newValue: { status: 'active' },
        requestId: opts.requestId,
      });
    }
    return { id: user.id, name: user.name, bootstrapped: false };
  });
}

async function bootstrapFirstAdmin(
  tx: Tx,
  identity: VerifiedIdentity,
  requestId?: string,
): Promise<{ id: number; name: string } | null> {
  // Serialise concurrent bootstrap attempts on the meta row.
  const rows = await tx.$queryRaw<{ value: string }[]>`
    SELECT value FROM meta WHERE \`key\` = 'admin_bootstrap' FOR UPDATE`;
  if (rows[0]?.value !== 'pending') return null;
  const now = new Date();
  const user = await tx.user.create({
    data: {
      email: identity.email,
      googleSub: identity.sub,
      name: identity.name,
      role: 'admin',
      status: 'active',
      lastLoginAt: now,
      createdAt: now,
    },
  });
  // The first administrator also owns the executive report and its access list (handoff doc 07, B-05).
  await tx.reportAccess.create({ data: { userId: user.id, isOwner: true, grantedAt: now } });
  await tx.meta.update({ where: { key: 'admin_bootstrap' }, data: { value: 'done' } });
  await writeAudit(tx, {
    actor: { id: user.id, name: user.name },
    action: 'admin.bootstrap',
    entityType: 'user',
    entityId: user.id,
    target: user.email,
    newValue: { role: 'admin', status: 'active', executiveAccess: true, reportOwner: true },
    requestId,
  });
  return { id: user.id, name: user.name };
}

export async function bootstrapState(db: Db): Promise<'pending' | 'done'> {
  const m = await db.meta.findUnique({ where: { key: 'admin_bootstrap' } });
  return m?.value === 'pending' ? 'pending' : 'done';
}

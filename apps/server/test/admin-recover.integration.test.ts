/** The server-console admin recovery (compiled into the server build; production dependencies only). */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { recoverAdmin } from '../src/cli/admin-recover.js';
import { createDb, resetAuthTables } from './support/auth-harness.js';

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('admin recovery command', () => {
  let db: Db;
  beforeAll(() => {
    db = createDb(TEST_DB!);
  });
  afterAll(async () => db?.$disconnect());
  beforeEach(async () => resetAuthTables(db));

  it('creates an invited administrator, audited, without reopening the bootstrap', async () => {
    await db.meta.update({ where: { key: 'admin_bootstrap' }, data: { value: 'done' } });
    await recoverAdmin(db, 'rescue@example.test', 'Rescue Admin');
    expect(await db.user.findUniqueOrThrow({ where: { email: 'rescue@example.test' } })).toMatchObject({
      role: 'admin',
      status: 'invited',
    });
    expect((await db.meta.findUnique({ where: { key: 'admin_bootstrap' } }))?.value).toBe('done');
    const a = await db.activityLog.findFirstOrThrow({ where: { action: 'admin.recovery' } });
    expect(a.byName).toBe('server console (admin recovery)');
  });

  it('promotes and re-activates an existing deactivated user', async () => {
    await db.user.create({
      data: {
        email: 'old@example.test',
        name: 'Old',
        role: 'viewer',
        status: 'disabled',
        googleSub: 'sub-old',
      },
    });
    await recoverAdmin(db, 'old@example.test', 'Old');
    expect(await db.user.findUniqueOrThrow({ where: { email: 'old@example.test' } })).toMatchObject({
      role: 'admin',
      status: 'active',
      deactivatedAt: null,
    });
  });
});

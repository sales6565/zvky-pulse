/**
 * Planning-table helpers for tests that import whole MIS files (the import plans against the whole studio, so the
 * tables must be empty first). The tables are copied to backup tables before and copied back afterwards, so the
 * synthetic seed data the browser tests rely on is left exactly as it was. Test databases only (_test).
 * Everything runs in one transaction: FOREIGN_KEY_CHECKS is per connection.
 */
import type { Db } from '../../src/db.js';

// User scope tables are auth tables (reset by resetAuthTables), so they are emptied but not backed up.
const SCOPES = ['user_project_scopes', 'user_team_scopes'] as const;
const TABLES = [
  'allocations',
  'team_members',
  'teams',
  'resource_emp_ids',
  'project_owners',
  'projects',
  'clients',
  'snapshots',
  'imports',
  'holidays',
  'resources',
  'settings',
] as const;
const BAK = (t: string) => `zz_bak_${t}`;

async function guard(db: Db) {
  const [{ name }] = await db.$queryRawUnsafe<{ name: string }[]>('SELECT DATABASE() AS name');
  if (!/_test$/.test(name))
    throw new Error(`Refusing to touch planning tables of "${name}" (not a _test database).`);
}

export async function backupPlanning(db: Db) {
  await guard(db);
  // A backup left by an interrupted run is restored first, so the seed data is never lost.
  await restorePlanning(db);
  for (const t of TABLES) {
    await db.$executeRawUnsafe(`CREATE TABLE \`${BAK(t)}\` LIKE \`${t}\``);
    await db.$executeRawUnsafe(`INSERT INTO \`${BAK(t)}\` SELECT * FROM \`${t}\``);
  }
}

export async function restorePlanning(db: Db) {
  await guard(db);
  const restored = await db.$transaction(
    async (tx) => {
      const [{ n }] = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = '${BAK('resources')}'`,
      );
      if (!Number(n)) return false;
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
      for (const t of SCOPES) await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
      await tx.$executeRawUnsafe('UPDATE users SET resource_id = NULL');
      for (const t of TABLES) {
        await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
        await tx.$executeRawUnsafe(`INSERT INTO \`${t}\` SELECT * FROM \`${BAK(t)}\``);
      }
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
      return true;
    },
    { timeout: 60_000 },
  );
  // DDL commits implicitly in MariaDB, so the backup tables are dropped after the restore has committed.
  if (restored) for (const t of TABLES) await db.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${BAK(t)}\``);
}

/** Empty the planning tables (settings are kept; MIS format and removed holidays are cleared). */
export async function wipePlanning(db: Db) {
  await guard(db);
  await db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
      for (const t of [...SCOPES, ...TABLES])
        if (t !== 'settings') await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
      await tx.$executeRawUnsafe('UPDATE users SET resource_id = NULL');
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
      await tx.setting.deleteMany({ where: { key: { in: ['misFormat', 'removedHolidays'] } } });
    },
    { timeout: 60_000 },
  );
}

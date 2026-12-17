/**
 * Phase 7 database integrity: the constraints the application relies on exist in the migrated database and are
 * enforced by MariaDB itself (not only by the services): foreign keys, unique keys, CHECK constraints, the
 * optimistic-locking version columns, and the absence of any cascade that could delete planning history.
 * Real MariaDB (TEST_DATABASE_URL); every probe runs in a rolled-back transaction.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db.js';

const TEST_DB = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DB)('Phase 7: database integrity (MariaDB)', () => {
  let db: Db;
  let schema = '';
  beforeAll(async () => {
    db = createDb(TEST_DB!);
    schema = new URL(TEST_DB!).pathname.slice(1);
  });
  afterAll(async () => db?.$disconnect());

  const q = <T>(sql: string, ...p: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...p);

  it('every table has a primary key and uses InnoDB with utf8mb4', async () => {
    const tables = await q<{ t: string; engine: string; coll: string }>(
      `SELECT TABLE_NAME t, ENGINE engine, TABLE_COLLATION coll FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'`,
      schema,
    );
    expect(tables.length).toBeGreaterThan(20);
    const pks = new Set(
      (
        await q<{ t: string }>(
          `SELECT TABLE_NAME t FROM information_schema.TABLE_CONSTRAINTS
           WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'PRIMARY KEY'`,
          schema,
        )
      ).map((r) => r.t),
    );
    for (const t of tables) {
      expect(pks.has(t.t), `${t.t} has a primary key`).toBe(true);
      expect(t.engine, t.t).toBe('InnoDB');
      if (t.t !== '_prisma_migrations') expect(t.coll, t.t).toMatch(/^utf8mb4/);
    }
  });

  it('planning history is protected by RESTRICT foreign keys (no cascade can delete it)', async () => {
    const fks = await q<{ t: string; ref: string; del: string }>(
      `SELECT TABLE_NAME t, REFERENCED_TABLE_NAME ref, DELETE_RULE del FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = ?`,
      schema,
    );
    const rule = (t: string, ref: string) => fks.find((f) => f.t === t && f.ref === ref)?.del;
    expect(rule('allocations', 'resources')).toBe('RESTRICT');
    expect(rule('allocations', 'projects')).toBe('RESTRICT');
    expect(rule('allocations', 'clients')).toBe('RESTRICT');
    expect(rule('projects', 'clients')).toBe('RESTRICT');
    expect(rule('resource_emp_ids', 'resources')).toBe('RESTRICT');
    expect(rule('team_members', 'resources')).toBe('RESTRICT');
    // The audit log deliberately has no foreign key: entries outlive the rows they describe.
    expect(fks.filter((f) => f.t === 'activity_log')).toEqual([]);
    // Cascades exist only on child rows of records that are never deleted through the application.
    for (const f of fks.filter((x) => x.del === 'CASCADE'))
      expect([
        'project_owners',
        'team_members',
        'sessions',
        'user_permissions',
        'user_project_scopes',
        'user_team_scopes',
        'user_preferences',
        'report_access',
        'auth_flows',
      ]).toContain(f.t);
  });

  it('unique keys hold: employee IDs (current and ever issued), project match keys, team names, user e-mails', async () => {
    const uniq = await q<{ t: string; c: string }>(
      `SELECT TABLE_NAME t, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) c FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = ? AND NON_UNIQUE = 0 GROUP BY TABLE_NAME, INDEX_NAME`,
      schema,
    );
    const has = (t: string, c: string) => uniq.some((u) => u.t === t && u.c === c);
    expect(has('resources', 'emp_id')).toBe(true);
    expect(has('resource_emp_ids', 'emp_id')).toBe(true);
    expect(has('projects', 'match_key')).toBe(true);
    expect(has('teams', 'name')).toBe(true);
    expect(has('users', 'email')).toBe(true);
  });

  it('MariaDB itself refuses impossible bookings and negative versions (CHECK constraints)', async () => {
    const probe = async (sql: string) => {
      try {
        await db.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(sql);
          throw new Error('ROLLBACK');
        });
        return 'accepted';
      } catch (e) {
        return (e as Error).message === 'ROLLBACK' ? 'accepted' : 'refused';
      }
    };
    const r = await db.resource.findFirst({ select: { id: true } });
    expect(r, 'seed has resources').toBeTruthy();
    const ins = (s: string, e: string, pct: number) =>
      `INSERT INTO allocations (id, resource_id, s, e, t, pct, seq, updated_at) VALUES ('chk-t7', '${r!.id}', '${s}', '${e}', 'internal', ${pct}, 999, NOW(3))`;
    expect(await probe(ins('2027-03-02', '2027-03-01', 100))).toBe('refused');
    expect(await probe(ins('2027-03-01', '2027-03-02', 0))).toBe('refused');
    expect(await probe(ins('2027-03-01', '2027-03-02', 101))).toBe('refused');
    expect(await probe(ins('2027-03-01', '2027-03-01', 50))).toBe('accepted');
    expect(await probe(`UPDATE resources SET version = -1 WHERE id = '${r!.id}'`)).toBe('refused');
    expect(await probe(`UPDATE settings SET version = -1 LIMIT 1`)).toBe('refused');
  });

  it('the migrated database has no rows that break the application rules', async () => {
    const bad = await q<{ n: bigint }>(
      `SELECT COUNT(*) n FROM allocations a LEFT JOIN projects p ON p.id = a.project_id
       WHERE (a.project_id IS NOT NULL AND p.client_id <> a.client_id AND a.client_id IS NOT NULL)`,
    );
    expect(Number(bad[0]!.n), 'bookings whose project belongs to another client').toBe(0);
    const reused = await q<{ n: bigint }>(
      `SELECT COUNT(*) n FROM resources r JOIN resource_emp_ids e ON e.emp_id = r.emp_id WHERE e.resource_id <> r.id`,
    );
    expect(Number(reused[0]!.n), 'employee IDs registered to someone else').toBe(0);
  });
});

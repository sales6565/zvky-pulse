/**
 * Migration upgrade check (Phase 7) — local/CI only, synthetic data only.
 *
 * Proves that a database populated by the PREVIOUS application version upgrades to the current schema with
 * `prisma migrate deploy` without losing or altering existing data, and that the result has no schema drift:
 *
 *   1. empty the target database (its name must end in _test);
 *   2. check out the previous version (git ref, default: origin/<branch> or the given --from) into a temporary
 *      worktree and run ITS migrations and ITS synthetic seed there;
 *   3. record row counts and per-table checksums;
 *   4. run the CURRENT `prisma migrate deploy`;
 *   5. compare: every pre-existing table keeps its row count, unchanged tables keep their checksum, and
 *      `prisma migrate diff` between the database and schema.prisma is empty.
 *
 *   UPGRADE_DATABASE_URL=mysql://user:pass@127.0.0.1:3306/pulse_upgrade_test \
 *     npx tsx scripts/migration-upgrade-check.ts --from 323b490
 *
 * The previous version's migrations must be byte-identical to the current ones (migrations are never edited);
 * the check fails otherwise.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mariadb from 'mariadb';

const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const url = process.env.UPGRADE_DATABASE_URL;
if (!url) throw new Error('Set UPGRADE_DATABASE_URL (a disposable database whose name ends in _test).');
const u = new URL(url);
const dbName = u.pathname.slice(1);
if (!/_test$/.test(dbName)) throw new Error('Refusing: the database name must end in _test.');
const from = arg('from') ?? 'HEAD~1';
const root = path.resolve(import.meta.dirname, '..');
const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) =>
  execFileSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString();

async function conn() {
  return mariadb.createConnection({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: dbName,
  });
}

async function emptyDatabase() {
  const c = await conn();
  try {
    await c.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const r of (await c.query('SHOW FULL TABLES WHERE Table_type = "BASE TABLE"')) as Record<
      string,
      string
    >[])
      await c.query(`DROP TABLE \`${Object.values(r)[0]}\``);
    await c.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await c.end();
  }
}

async function profile(): Promise<Map<string, { rows: number; checksum: string }>> {
  const c = await conn();
  try {
    const out = new Map<string, { rows: number; checksum: string }>();
    const tables = ((await c.query('SHOW TABLES')) as Record<string, string>[]).map(
      (r) => Object.values(r)[0]!,
    );
    for (const t of tables) {
      if (t === '_prisma_migrations') continue;
      const [{ n }] = (await c.query(`SELECT COUNT(*) AS n FROM \`${t}\``)) as { n: bigint }[];
      const [cs] = (await c.query(`CHECKSUM TABLE \`${t}\``)) as { Checksum: bigint | null }[];
      out.set(t, { rows: Number(n), checksum: String(cs?.Checksum ?? '') });
    }
    return out;
  } finally {
    await c.end();
  }
}

async function main() {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-upgrade-'));
  const env = { DATABASE_URL: url!, MIGRATION_DATABASE_URL: url!, NODE_ENV: 'test' };
  try {
    run('git', ['worktree', 'add', '--detach', wt, from], root);
    // Migrations are forward-only: the previous version's files must be unchanged here.
    const prevDir = path.join(wt, 'prisma/migrations');
    const prev = fs.readdirSync(prevDir).filter((d) => /^\d+_/.test(d));
    const curr = fs.readdirSync(path.join(root, 'prisma/migrations')).filter((d) => /^\d+_/.test(d));
    for (const m of prev) {
      const a = fs.readFileSync(path.join(prevDir, m, 'migration.sql'));
      const b = fs.readFileSync(path.join(root, 'prisma/migrations', m, 'migration.sql'));
      if (!a.equals(b)) throw new Error(`Migration ${m} was edited after release.`);
    }
    const added = curr.filter((m) => !prev.includes(m));
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(wt, 'node_modules'));

    await emptyDatabase();
    process.stdout.write(`1. previous version ${from}: ${prev.length} migrations + synthetic seed\n`);
    run('npx', ['prisma', 'generate'], wt, env);
    run('npx', ['prisma', 'migrate', 'deploy'], wt, env);
    run('npx', ['tsx', 'prisma/seed/seed.ts', '--reset'], wt, env);
    const before = await profile();

    process.stdout.write(
      `2. current version: migrate deploy (${added.length} new: ${added.join(', ') || 'none'})\n`,
    );
    run('npx', ['prisma', 'migrate', 'deploy'], root, env);
    const after = await profile();

    const problems: string[] = [];
    const changedTables = new Set(['allocations']); // tables the new migrations alter (backfilled columns)
    for (const [t, b] of before) {
      const a = after.get(t);
      if (!a) problems.push(`table ${t} disappeared`);
      else if (a.rows !== b.rows) problems.push(`${t}: ${b.rows} rows before, ${a.rows} after`);
      else if (!changedTables.has(t) && a.checksum !== b.checksum) problems.push(`${t}: data changed`);
    }
    const drift = (() => {
      try {
        run(
          'npx',
          [
            'prisma',
            'migrate',
            'diff',
            '--from-config-datasource',
            '--to-schema',
            'prisma/schema.prisma',
            '--exit-code',
          ],
          root,
          env,
        );
        return '';
      } catch (e) {
        return String((e as { stdout?: Buffer }).stdout ?? e);
      }
    })();
    if (drift) problems.push(`schema drift after upgrade:\n${drift}`);

    const total = [...before.values()].reduce((s, x) => s + x.rows, 0);
    process.stdout.write(`3. ${before.size} tables, ${total} rows checked\n`);
    if (problems.length) {
      process.stdout.write(`FAILED\n  - ${problems.join('\n  - ')}\n`);
      process.exitCode = 1;
    } else process.stdout.write('PASSED: no rows lost, unchanged tables identical, no schema drift\n');
  } finally {
    try {
      run('git', ['worktree', 'remove', '--force', wt], root);
    } catch {
      fs.rmSync(wt, { recursive: true, force: true });
    }
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`${(e as Error).message}\n`);
  process.exit(1);
});

/**
 * Database access: Prisma 7 client over the pure-JavaScript MariaDB driver adapter (no native query engine, which
 * matters on shared hosting). Repositories (from Phase 2) receive this client; nothing else imports Prisma, so the
 * ORM can be swapped (e.g. Prisma 6 or mysql2) if the hosting environment requires it — see DECISIONS T-03.
 */
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.js';

export type Db = PrismaClient;

export function createDb(databaseUrl: string): Db {
  const u = new URL(databaseUrl);
  const adapter = new PrismaMariaDb({
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    connectionLimit: Number(u.searchParams.get('connection_limit') || 5),
    connectTimeout: 3000,
    acquireTimeout: 5000,
    // Dates are calendar dates and timestamps are UTC throughout the application.
    timezone: 'Z',
  });
  return new PrismaClient({ adapter });
}

export interface DbHealth {
  ok: boolean;
  migrations?: { applied: number; pending: number; failed: number };
  error?: string;
}

/** Readiness: database reachable and every migration applied successfully. Never exposes connection details. */
export async function checkDb(db: Db, timeoutMs = 4000): Promise<DbHealth> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<DbHealth>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: 'database unavailable' }), timeoutMs);
  });
  try {
    return await Promise.race([probe(db), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function probe(db: Db): Promise<DbHealth> {
  try {
    await db.$queryRaw`SELECT 1`;
    const rows = await db.$queryRaw<
      { finished: Date | null; rolled_back: Date | null }[]
    >`SELECT finished_at AS finished, rolled_back_at AS rolled_back FROM _prisma_migrations`;
    const applied = rows.filter((r) => r.finished && !r.rolled_back).length;
    const failed = rows.filter((r) => !r.finished && !r.rolled_back).length;
    return { ok: failed === 0 && applied > 0, migrations: { applied, pending: 0, failed } };
  } catch {
    return { ok: false, error: 'database unavailable' };
  }
}

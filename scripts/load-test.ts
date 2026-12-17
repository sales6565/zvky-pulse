/**
 * Load test (Phase 7) — local only, synthetic data only. Measures the BUILT server (`npm run build` first) as a
 * separate process, over real HTTP, signed in through the development mock identity provider.
 *
 * For each studio size (people) it empties a disposable database, imports a synthetic MIS pair (a year of
 * planner columns) through the real preview → apply path, then for each concurrency level runs virtual users
 * for a fixed time. Each virtual user repeats a weighted mix of what people do in Pulse:
 *   dashboard / booking grid / studio load / idle (GET /api/state — the screens compute from it in the browser),
 *   person profile, holidays, search-like reads, booking create + cancel, leave create + cancel,
 *   executive report, executive Excel export, MIS export, activity-log search, and (MIS users) an import preview.
 * It records per-request latency (median, p95, max), errors (5xx, network) separately from expected refusals
 * and conflicts (409), the server's CPU and memory (from /proc), event-loop responsiveness (a /api/health probe
 * every 100 ms while loaded) and the MariaDB connections in use.
 *
 *   LOAD_DATABASE_URL=mysql://user:pass@127.0.0.1:3306/pulse_load_test npx tsx scripts/load-test.ts \
 *     [--sizes 105,150,250,500] [--users 1,5,10,20,40] [--seconds 20] [--out docs/phase-7/load-results.json]
 *
 * The database name must end in _test; everything in it is replaced.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mariadb from 'mariadb';
import { generateSyntheticMis } from '../tests/support/synthetic-mis.js';

const arg = (n: string, d: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const URL_ = process.env.LOAD_DATABASE_URL;
if (!URL_) throw new Error('Set LOAD_DATABASE_URL (a disposable database whose name ends in _test).');
const dbu = new URL(URL_);
if (!/_test$/.test(dbu.pathname.slice(1))) throw new Error('Refusing: the database name must end in _test.');
const SIZES = arg('sizes', '105,150,250,500').split(',').map(Number);
const USERS = arg('users', '1,5,10,20,40').split(',').map(Number);
const SECONDS = Number(arg('seconds', '20'));
const OUT = arg('out', '');
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const root = path.resolve(import.meta.dirname, '..');
const ADMIN = 'load.admin@example.test';
const START = '2026-12-21'; // planner Monday after "today", so nothing needs the past-date policy

// ------------------------------------------------------------------ database helpers
const sql = async <T>(q: string, p: unknown[] = []) => {
  const c = await mariadb.createConnection({
    host: dbu.hostname,
    port: Number(dbu.port || 3306),
    user: decodeURIComponent(dbu.username),
    password: decodeURIComponent(dbu.password),
    database: dbu.pathname.slice(1),
  });
  try {
    return (await c.query(q, p)) as T;
  } finally {
    await c.end();
  }
};
async function freshDatabase() {
  await sql('SET FOREIGN_KEY_CHECKS = 0');
  const c = await mariadb.createConnection({
    host: dbu.hostname,
    port: Number(dbu.port || 3306),
    user: decodeURIComponent(dbu.username),
    password: decodeURIComponent(dbu.password),
    database: dbu.pathname.slice(1),
  });
  try {
    await c.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const r of (await c.query('SHOW FULL TABLES WHERE Table_type = "BASE TABLE"')) as Record<
      string,
      string
    >[])
      await c.query(`DROP TABLE \`${Object.values(r)[0]}\``);
  } finally {
    await c.end();
  }
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: URL_ },
    stdio: 'ignore',
  });
}

// ------------------------------------------------------------------ server process
function startServer(): Promise<ChildProcess> {
  const child = spawn(process.execPath, ['apps/server/dist/index.js'], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'test',
      PORT: String(PORT),
      APP_BASE_URL: BASE,
      DATABASE_URL: `${URL_}?connection_limit=5`,
      AUTH_MOCK_ENABLED: 'true',
      GOOGLE_CLIENT_ID: 'pulse-load-client',
      GOOGLE_CLIENT_SECRET: 'pulse-load-secret-not-real',
      GOOGLE_ALLOWED_DOMAINS: 'example.test',
      BOOTSTRAP_ADMIN_EMAILS: ADMIN,
      SESSION_SECRET: 'load-test-session-secret-0123456789abcdef',
      // All virtual users share one IP here; the per-IP API limit would otherwise throttle the test itself.
      RATE_LIMIT_API_MAX: '100000',
      RATE_LIMIT_AUTH_MAX: '10000',
      LOG_LEVEL: 'warn',
      MONITOR_INTERVAL_MINUTES: '0',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = async () => {
      try {
        if ((await fetch(`${BASE}/api/health/ready`)).ok) return resolve(child);
      } catch {
        /* not up yet */
      }
      if (Date.now() - t0 > 20000) return reject(new Error('server did not start'));
      setTimeout(poll, 200);
    };
    void poll();
  });
}

// ------------------------------------------------------------------ HTTP client with cookies
class Client {
  cookies = new Map<string, string>();
  csrf = '';
  private header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  private keep(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      this.cookies.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
  }
  async req(method: string, p: string, body?: unknown) {
    const res = await fetch(BASE + p, {
      method,
      redirect: 'manual',
      headers: {
        cookie: this.header(),
        origin: BASE,
        'x-csrf-token': this.csrf,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this.keep(res);
    return res;
  }
  async login(email: string, name: string) {
    const start = await this.req('GET', '/api/auth/login');
    const auth = new URL(start.headers.get('location')!, BASE);
    const form = new URLSearchParams({
      client_id: auth.searchParams.get('client_id')!,
      redirect_uri: auth.searchParams.get('redirect_uri')!,
      state: auth.searchParams.get('state')!,
      nonce: auth.searchParams.get('nonce') ?? '',
      code_challenge: auth.searchParams.get('code_challenge')!,
      email,
      name,
      tamper: 'none',
      email_verified: 'true',
    });
    const approve = await fetch(new URL('authorize', auth.toString().replace(/authorize.*$/, '')), {
      method: 'POST',
      body: form,
      redirect: 'manual',
    });
    const cb = new URL(approve.headers.get('location')!);
    const done = await this.req('GET', cb.pathname + cb.search);
    if (!this.cookies.get('pulse_sid')) throw new Error(`login failed for ${email}: ${done.status}`);
    this.csrf = ((await (await this.req('GET', '/api/me')).json()) as { csrfToken: string }).csrfToken;
  }
}

// ------------------------------------------------------------------ measurement helpers
const pct = (a: number[], p: number) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!);
};
function procStats(pid: number) {
  const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' ');
  const ticks = Number(stat[11]) + Number(stat[12]); // utime + stime
  const rssKb = Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))![1]);
  return { cpuSeconds: ticks / 100, rssMb: Math.round(rssKb / 1024) };
}

interface Op {
  name: string;
  weight: number;
  roles: string[];
  run: (c: Client, ctx: Ctx) => Promise<Response | Response[]>;
}
interface Ctx {
  people: { id: string; allocVersion: number }[];
  project: string;
  files: { name: string; data: string }[];
}

type Result = {
  alloc: Record<string, { id: string; t: string; s: string; label?: string }[]>;
  allocVersions: Record<string, number>;
};
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
const OPS: Op[] = [
  { name: 'state (dashboard/grid/load)', weight: 30, roles: ['*'], run: (c) => c.req('GET', '/api/state') },
  {
    name: 'person profile',
    weight: 10,
    roles: ['*'],
    run: (c, x) => c.req('GET', `/api/resources/${pick(x.people).id}`),
  },
  { name: 'holidays', weight: 5, roles: ['*'], run: (c) => c.req('GET', '/api/holidays') },
  { name: 'me', weight: 5, roles: ['*'], run: (c) => c.req('GET', '/api/me') },
  {
    name: 'booking create+cancel',
    weight: 12,
    roles: ['producer', 'mis', 'admin'],
    run: async (c, x) => {
      const p = pick(x.people);
      const st = (await (await c.req('GET', `/api/resources/${p.id}`)).json()) as {
        resource?: { allocVersion: number };
      };
      const v = st.resource?.allocVersion ?? p.allocVersion;
      const r = await c.req('POST', '/api/bookings', {
        kind: 'internal',
        label: 'Load test',
        s: '2027-06-07',
        e: '2027-06-08',
        resources: [{ id: p.id, allocVersion: v }],
        mode: 'replace',
        confirm: true,
      });
      if (r.status !== 201) return r;
      const out = (await r.json()) as Result;
      const mine = out.alloc?.[p.id]?.find((q) => q.label === 'Load test');
      if (!mine) return r;
      return [
        r,
        await c.req('POST', `/api/bookings/${mine.id}/cancel`, {
          resourceId: p.id,
          allocVersion: out.allocVersions[p.id],
          confirm: true,
        }),
      ];
    },
  },
  {
    name: 'leave create+cancel',
    weight: 6,
    roles: ['mis', 'admin'],
    run: async (c, x) => {
      const p = pick(x.people);
      const st = (await (await c.req('GET', `/api/resources/${p.id}`)).json()) as {
        resource?: { allocVersion: number };
      };
      const r = await c.req('POST', '/api/leave', {
        resourceId: p.id,
        allocVersion: st.resource?.allocVersion ?? 0,
        type: 'Planned Leave',
        s: '2027-06-14',
        e: '2027-06-14',
        confirm: true,
      });
      if (r.status !== 201) return r;
      const out = (await r.json()) as Result;
      const mine = out.alloc?.[p.id]?.find((q) => q.t === 'leave' && q.s === '2027-06-14');
      if (!mine) return r;
      return [
        r,
        await c.req('POST', `/api/leave/${mine.id}/cancel`, {
          resourceId: p.id,
          allocVersion: out.allocVersions[p.id],
          confirm: true,
        }),
      ];
    },
  },
  {
    name: 'executive report',
    weight: 6,
    roles: ['manager', 'admin'],
    run: (c) => c.req('GET', '/api/reports/executive?weeks=6'),
  },
  {
    name: 'executive Excel',
    weight: 2,
    roles: ['manager', 'admin'],
    run: (c) => c.req('GET', '/api/reports/executive/export?weeks=6'),
  },
  {
    name: 'MIS export',
    weight: 2,
    roles: ['mis'],
    run: (c) => c.req('GET', `/api/mis/export?which=planner&start=${START}&weeks=6`),
  },
  {
    name: 'activity log search',
    weight: 4,
    roles: ['admin'],
    run: (c) => c.req('GET', '/api/admin/audit?limit=50'),
  },
  {
    name: 'MIS import preview',
    weight: 1,
    roles: ['mis'],
    run: async (c, x) => {
      const r = await c.req('POST', '/api/mis/imports/preview', { files: x.files });
      if (r.status === 200) {
        const b = (await r.json()) as { id: number };
        await c.req('POST', `/api/mis/imports/${b.id}/discard`, {});
      }
      return r;
    },
  },
];

// ------------------------------------------------------------------ main
async function main() {
  const results: Record<string, unknown>[] = [];
  for (const people of SIZES) {
    process.stdout.write(`\n== ${people} people\n`);
    await freshDatabase();
    const server = await startServer();
    try {
      const admin = new Client();
      await admin.login(ADMIN, 'Load Admin');
      // 40 users: the realistic role mix (fewer admins and MIS, most are producers/leads/viewers).
      const roles = [
        'admin',
        'mis',
        'mis',
        'manager',
        'manager',
        ...Array(15).fill('producer'),
        ...Array(10).fill('lead'),
        ...Array(10).fill('viewer'),
      ];
      const clients: { role: string; c: Client }[] = [{ role: 'admin', c: admin }];
      for (let i = 1; i < 40; i++) {
        const role = roles[i % roles.length]!;
        const email = `load.user${i}@example.test`;
        const r = await admin.req('POST', '/api/admin/users', { email, name: `Load User ${i}`, role });
        if (r.status !== 201) throw new Error(`create user ${i}: ${r.status}`);
        const u = ((await r.json()) as { user: { id: number; version: number } }).user;
        if (role === 'manager')
          await admin.req('PUT', `/api/admin/users/${u.id}/executive-access`, {
            version: u.version,
            access: true,
          });
        if (role === 'producer' || role === 'lead')
          await admin.req('PUT', `/api/admin/users/${u.id}/permissions`, {
            version: u.version + (role === 'manager' ? 1 : 0),
            grants: ['bookings.edit_any'],
            denies: [],
          });
        const c = new Client();
        await c.login(email, `Load User ${i}`);
        clients.push({ role, c });
      }

      // Data: a year of synthetic planner columns through the real import path (timed).
      const syn = await generateSyntheticMis({ seed: 7000 + people, people, days: 365, start: START });
      const files = [
        { name: 'Studio Planner 12_21.xlsx', data: Buffer.from(syn.planner).toString('base64') },
        { name: 'Running Project List.xlsx', data: Buffer.from(syn.running).toString('base64') },
      ];
      const mem0 = procStats(server.pid!);
      let t0 = performance.now();
      const pv = await admin.req('POST', '/api/mis/imports/preview', { files });
      const previewMs = Math.round(performance.now() - t0);
      if (pv.status !== 200) throw new Error(`preview ${pv.status}: ${(await pv.text()).slice(0, 300)}`);
      const pvb = (await pv.json()) as { id: number; decisions: unknown };
      t0 = performance.now();
      const ap = await admin.req('POST', `/api/mis/imports/${pvb.id}/apply`, { decisions: pvb.decisions });
      const applyMs = Math.round(performance.now() - t0);
      if (ap.status !== 200) throw new Error(`apply ${ap.status}: ${(await ap.text()).slice(0, 300)}`);
      const memImport = procStats(server.pid!);
      const state = (await (await admin.req('GET', '/api/state')).json()) as {
        resources: { id: string; allocVersion: number; status?: string }[];
        projects?: { id: string }[];
      };
      const ctx: Ctx = {
        people: state.resources
          .filter((r) => r.status !== 'Inactive')
          .map((r) => ({ id: r.id, allocVersion: r.allocVersion })),
        project: state.projects?.[0]?.id ?? '',
        files,
      };
      const workbookKb = Math.round((syn.planner.length + syn.running.length) / 1024);
      process.stdout.write(
        `   import: ${workbookKb} KB workbooks, preview ${previewMs} ms, apply ${applyMs} ms; ${ctx.people.length} active people\n`,
      );

      for (const users of USERS) {
        const lat = new Map<string, number[]>();
        let ok = 0,
          expected = 0,
          errors = 0;
        const errorSamples: string[] = [];
        const probe: number[] = [];
        let peakRss = 0,
          peakConn = 0;
        const s0 = procStats(server.pid!);
        const stopAt = Date.now() + SECONDS * 1000;
        const sampler = setInterval(async () => {
          const t = performance.now();
          try {
            await fetch(`${BASE}/api/health`);
            probe.push(performance.now() - t);
          } catch {
            /* counted as error elsewhere */
          }
          peakRss = Math.max(peakRss, procStats(server.pid!).rssMb);
        }, 100);
        const connSampler = setInterval(async () => {
          try {
            const [r] = await sql<{ Value: string }[]>(
              `SELECT COUNT(*) AS Value FROM information_schema.PROCESSLIST WHERE DB = ? AND USER = ?`,
              [dbu.pathname.slice(1), decodeURIComponent(dbu.username)],
            );
            peakConn = Math.max(peakConn, Number(r!.Value) - 1); // minus the sampler's own connection
          } catch {
            /* ignore */
          }
        }, 500);
        const vu = async (i: number) => {
          const { role, c } = clients[i % clients.length]!;
          const ops = OPS.filter((o) => o.roles.includes('*') || o.roles.includes(role));
          const total = ops.reduce((s, o) => s + o.weight, 0);
          while (Date.now() < stopAt) {
            let r = Math.random() * total;
            const op = ops.find((o) => (r -= o.weight) < 0) ?? ops[0]!;
            const t = performance.now();
            try {
              const res = await op.run(c, ctx);
              const ms = performance.now() - t;
              const list = Array.isArray(res) ? res : [res];
              for (const x of list) {
                if (x.status >= 500) {
                  errors++;
                  if (errorSamples.length < 5) errorSamples.push(`${op.name}: ${x.status}`);
                } else if (x.status === 409 || x.status === 403) expected++;
                else ok++;
                await x.arrayBuffer().catch(() => undefined);
              }
              if (!lat.has(op.name)) lat.set(op.name, []);
              lat.get(op.name)!.push(ms);
            } catch (e) {
              errors++;
              if (errorSamples.length < 5) errorSamples.push(`${op.name}: ${(e as Error).message}`);
            }
          }
        };
        await Promise.all(Array.from({ length: users }, (_, i) => vu(i)));
        clearInterval(sampler);
        clearInterval(connSampler);
        const s1 = procStats(server.pid!);
        const all = [...lat.values()].flat();
        const row = {
          people,
          users,
          seconds: SECONDS,
          requests: ok + expected + errors,
          throughputPerSec: Math.round(((ok + expected + errors) / SECONDS) * 10) / 10,
          medianMs: pct(all, 50),
          p95Ms: pct(all, 95),
          maxMs: Math.round(Math.max(0, ...all)),
          errorRatePct: Math.round((errors / Math.max(1, ok + expected + errors)) * 10000) / 100,
          expectedConflictsOrRefusals: expected,
          errorSamples,
          serverCpuPct: Math.round(((s1.cpuSeconds - s0.cpuSeconds) / SECONDS) * 100),
          serverPeakRssMb: peakRss,
          dbConnectionsPeak: peakConn,
          healthProbeP95Ms: pct(probe, 95),
          healthProbeMaxMs: Math.round(Math.max(0, ...probe)),
          byOperation: Object.fromEntries(
            [...lat].map(([k, v]) => [
              k,
              { n: v.length, medianMs: pct(v, 50), p95Ms: pct(v, 95), maxMs: Math.round(Math.max(...v)) },
            ]),
          ),
          import:
            users === USERS[0]
              ? { workbookKb, previewMs, applyMs, rssBeforeMb: mem0.rssMb, rssAfterMb: memImport.rssMb }
              : undefined,
        };
        results.push(row);
        process.stdout.write(
          `   ${String(users).padStart(2)} users: ${row.requests} req, median ${row.medianMs} ms, p95 ${row.p95Ms} ms, max ${row.maxMs} ms, errors ${row.errorRatePct}%, CPU ${row.serverCpuPct}%, RSS ${row.serverPeakRssMb} MB, DB conns ${row.dbConnectionsPeak}, loop p95 ${row.healthProbeP95Ms} ms\n`,
        );
      }
    } finally {
      server.kill('SIGTERM');
      await new Promise((r) => server.once('exit', r));
    }
  }
  const meta = {
    generatedAt: new Date().toISOString(),
    machine: {
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model,
      totalMemMb: Math.round(os.totalmem() / 1048576),
    },
    node: process.version,
    mariadb: (await sql<{ v: string }[]>('SELECT VERSION() v'))[0]!.v,
    connectionLimit: 5,
    note: 'Development container, server and database on the same machine. Not a GoDaddy measurement.',
  };
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ meta, results }, null, 2) + '\n');
  process.stdout.write(`\nDone${OUT ? ` → ${OUT}` : ''}\n`);
}

main().catch((e: unknown) => {
  process.stderr.write(`${(e as Error).stack ?? e}\n`);
  process.exit(1);
});

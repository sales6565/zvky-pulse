import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { assertExpectedDatabase, loadConfig } from '../src/config.js';
import { createDb } from '../src/db.js';
import { createLogger } from '../src/logger.js';

const quiet = () => createLogger('silent');
const cfg = (env: Record<string, string> = {}) => loadConfig({ NODE_ENV: 'test', ...env });

describe('health endpoints', () => {
  const app = createApp({ config: cfg(), logger: quiet() });

  it('GET /api/health is public and reports liveness', async () => {
    const r = await request(app).get('/api/health').expect(200);
    expect(r.body).toMatchObject({ status: 'ok' });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('GET /api/health/ready is 503 without a database and reveals no connection details', async () => {
    const r = await request(app).get('/api/health/ready').expect(503);
    expect(r.body).toEqual({ status: 'unavailable', database: 'not_configured' });
  });

  it('reports an unreachable database as 503 without leaking the URL', async () => {
    const db = createDb('mysql://nobody:secret-pw@127.0.0.1:1/none');
    const app2 = createApp({ config: cfg(), logger: quiet(), db });
    const r = await request(app2).get('/api/health/ready').expect(503);
    expect(r.body.database).toBe('unreachable');
    expect(JSON.stringify(r.body)).not.toContain('secret-pw');
    await db.$disconnect();
  }, 15000);
});

const TEST_DB = process.env.TEST_DATABASE_URL;
describe.skipIf(!TEST_DB)('readiness against a migrated MariaDB (TEST_DATABASE_URL)', () => {
  const db = TEST_DB ? createDb(TEST_DB) : undefined;
  afterAll(async () => {
    await db?.$disconnect();
  });
  it('is ready when the database is reachable and migrations are applied', async () => {
    const app = createApp({ config: cfg(), logger: quiet(), db });
    const r = await request(app).get('/api/health/ready').expect(200);
    expect(r.body).toMatchObject({ status: 'ready', database: 'ok' });
    expect(r.body.migrationsApplied).toBeGreaterThan(0);
  });
});

describe('security and error handling', () => {
  const app = createApp({ config: cfg(), logger: quiet() });

  it('sends security headers and hides the framework', async () => {
    const r = await request(app).get('/api/health');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('same-origin');
  });

  it('gives every response a request id (and keeps a well-formed incoming one)', async () => {
    const r = await request(app).get('/api/health');
    expect(r.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const r2 = await request(app).get('/api/health').set('X-Request-Id', 'abc12345-test');
    expect(r2.headers['x-request-id']).toBe('abc12345-test');
    const r3 = await request(app).get('/api/health').set('X-Request-Id', '<script>');
    expect(r3.headers['x-request-id']).not.toBe('<script>');
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const r = await request(app).get('/api/nope').expect(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects malformed and oversized JSON without leaking internals', async () => {
    const bad = await request(app)
      .post('/api/nope')
      .set('Content-Type', 'application/json')
      .send('{"a":')
      .expect(400);
    expect(bad.body.error.code).toBe('BAD_JSON');
    expect(JSON.stringify(bad.body)).not.toMatch(/at |node_modules|\.ts:/);
    const big = await request(app)
      .post('/api/nope')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(1_100_000) }))
      .expect(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('serves the built SPA with an index fallback for client routes, but never for /api', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-web-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Pulse</title>');
    const spa = createApp({ config: cfg({ WEB_DIST_DIR: dir }), logger: quiet() });
    const r = await request(spa).get('/bookings').expect(200);
    expect(r.text).toContain('<title>Pulse</title>');
    expect(r.headers['cache-control']).toBe('no-store');
    await request(spa).get('/api/missing').expect(404);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('configuration', () => {
  it('refuses a DATABASE_URL that names another database than EXPECTED_DATABASE_NAME (Phase 8)', () => {
    const url = 'mysql://u:secret-pw@db.example:3306/pulse_production?connection_limit=5';
    expect(() => loadConfig({ DATABASE_URL: url, EXPECTED_DATABASE_NAME: 'pulse_staging' })).toThrow(
      /EXPECTED_DATABASE_NAME is "pulse_staging"/,
    );
    try {
      loadConfig({ DATABASE_URL: url, EXPECTED_DATABASE_NAME: 'pulse_staging' });
    } catch (e) {
      expect(String(e)).not.toContain('secret-pw');
    }
    expect(loadConfig({ DATABASE_URL: url, EXPECTED_DATABASE_NAME: 'pulse_production' }).DATABASE_URL).toBe(
      url,
    );
    expect(() => loadConfig({ EXPECTED_DATABASE_NAME: 'bad name;' })).toThrow(/plain database name/);
    expect(() =>
      assertExpectedDatabase({ DATABASE_URL: url, EXPECTED_DATABASE_NAME: 'pulse_staging' }),
    ).toThrow(/Refusing to run/);
    expect(() => assertExpectedDatabase({ DATABASE_URL: url })).not.toThrow();
  });

  it('applies safe defaults in development', () => {
    const c = loadConfig({});
    expect(c.NODE_ENV).toBe('development');
    expect(c.PORT).toBe(3000);
    expect(c.GOOGLE_ALLOWED_DOMAINS).toEqual([]);
  });
  it('parses the allowed Google Workspace domains from the environment', () => {
    expect(
      loadConfig({ GOOGLE_ALLOWED_DOMAINS: ' Example.com, example.org ,' }).GOOGLE_ALLOWED_DOMAINS,
    ).toEqual(['example.com', 'example.org']);
  });
  it('refuses to start in production without database, session secret and https, without printing values', () => {
    let msg = '';
    try {
      loadConfig({
        NODE_ENV: 'production',
        APP_BASE_URL: 'http://x.example',
        SESSION_SECRET: 'short-secret-value',
      });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain('DATABASE_URL');
    expect(msg).toContain('SESSION_SECRET');
    expect(msg).toContain('APP_BASE_URL');
    expect(msg).not.toContain('short-secret-value');
  });
  it('rejects non-MySQL database URLs', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://u:p@h/db' })).toThrow(/mysql/);
  });
});

describe('logging', () => {
  it('redacts credentials and session data', () => {
    let out = '';
    const sink = new Writable({
      write(chunk, _e, cb) {
        out += chunk.toString();
        cb();
      },
    });
    const log = createLogger('info', { destination: sink });
    log.info(
      {
        req: { headers: { authorization: 'Bearer abc', cookie: 'sid=xyz' } },
        cfg: { password: 'p@ss', DATABASE_URL: 'mysql://u:pw@h/db' },
      },
      'x',
    );
    expect(out).not.toMatch(/Bearer abc|sid=xyz|p@ss|u:pw/);
    expect(out).toContain('[redacted]');
  });
});

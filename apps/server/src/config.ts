/**
 * Environment configuration, validated at start-up. The process refuses to start with an invalid configuration,
 * and production requires the security-relevant settings. Secrets are never logged.
 */
import { z } from 'zod';

const csv = z
  .string()
  .optional()
  .transform((v) =>
    v
      ? v
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : [],
  );

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_BASE_URL: z.url().default('http://localhost:3000'),
    /** Number of reverse-proxy hops to trust for client IPs (0 = none). Set per hosting (Passenger/Apache = 1). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    DATABASE_URL: z.string().optional(),
    /**
     * Phase 8: the database this installation must use (e.g. the staging database name). When set, the server and
     * the console commands refuse to start if DATABASE_URL names any other database — a staging install cannot be
     * pointed at production by a pasted URL. Set it in every staging and production environment.
     */
    EXPECTED_DATABASE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_$-]{1,64}$/, 'must be a plain database name')
      .optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Approved Google Workspace domains (decision B-15). Exact values are supplied by the owner at deployment. */
    GOOGLE_ALLOWED_DOMAINS: csv,
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    /** OIDC issuer. Google by default; the mock identity provider's URL in development/test. */
    OIDC_ISSUER: z.url().optional(),
    /**
     * Mock identity provider for local development and automated tests only. Refused in production (the process
     * will not start), and its routes are never mounted when NODE_ENV=production.
     */
    AUTH_MOCK_ENABLED: bool,
    /** First-administrator bootstrap (B-22): e-mail(s) allowed to become the first administrator. */
    BOOTSTRAP_ADMIN_EMAILS: csv,
    /** HMAC key for session ids at rest. Required in production; a random per-process key otherwise. */
    SESSION_SECRET: z.string().optional(),
    SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(1440).default(480),
    SESSION_ABSOLUTE_TIMEOUT_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    /** Sign-in attempts (login + callback) per client IP per window. */
    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).max(10000).default(30),
    /** API requests per client IP per window. */
    RATE_LIMIT_API_MAX: z.coerce.number().int().min(10).max(100000).default(1200),
    MIS_UPLOAD_MAX_MB: z.coerce.number().positive().max(50).default(15),
    MIS_UNCOMPRESSED_MAX_MB: z.coerce.number().positive().max(1000).default(150),
    MIS_MAX_ZIP_ENTRIES: z.coerce.number().int().positive().max(100000).default(3000),
    MIS_MAX_CELLS: z.coerce.number().int().positive().max(20000000).default(2000000),
    /** Longest a single request may take before Node closes it (Phase 7). Imports of large workbooks fit well inside. */
    REQUEST_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(600).default(120),
    /** Requests slower than this are logged as "slow request" (warn). */
    SLOW_REQUEST_MS: z.coerce.number().int().min(100).max(600000).default(2000),
    /** How often runtime statistics (memory, event-loop delay, DB pool) are logged; 0 = never. */
    MONITOR_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(15),
    /** Directory with the built web app; defaults to apps/web/dist next to this package. */
    WEB_DIST_DIR: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.SESSION_SECRET !== undefined && c.SESSION_SECRET.length < 32) {
      ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'must be at least 32 characters' });
    }
    if (c.NODE_ENV === 'production') {
      if (!c.DATABASE_URL)
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'required in production' });
      if (!c.SESSION_SECRET)
        ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'required in production' });
      if (!c.APP_BASE_URL.startsWith('https://'))
        ctx.addIssue({ code: 'custom', path: ['APP_BASE_URL'], message: 'must be https in production' });
      if (c.AUTH_MOCK_ENABLED)
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_MOCK_ENABLED'],
          message: 'the mock identity provider cannot be enabled in production',
        });
      if (!c.GOOGLE_CLIENT_ID)
        ctx.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_ID'], message: 'required in production' });
      if (!c.GOOGLE_CLIENT_SECRET)
        ctx.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_SECRET'], message: 'required in production' });
      if (c.GOOGLE_ALLOWED_DOMAINS.length === 0)
        ctx.addIssue({ code: 'custom', path: ['GOOGLE_ALLOWED_DOMAINS'], message: 'required in production' });
      if (c.OIDC_ISSUER && c.OIDC_ISSUER !== 'https://accounts.google.com')
        ctx.addIssue({
          code: 'custom',
          path: ['OIDC_ISSUER'],
          message: 'must be https://accounts.google.com in production',
        });
    }
    for (const d of c.GOOGLE_ALLOWED_DOMAINS) {
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d))
        ctx.addIssue({ code: 'custom', path: ['GOOGLE_ALLOWED_DOMAINS'], message: 'invalid domain in list' });
    }
    for (const e of c.BOOTSTRAP_ADMIN_EMAILS) {
      if (!/^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e))
        ctx.addIssue({ code: 'custom', path: ['BOOTSTRAP_ADMIN_EMAILS'], message: 'invalid e-mail in list' });
    }
    const mismatch = databaseMismatch(c.DATABASE_URL, c.EXPECTED_DATABASE_NAME);
    if (mismatch) ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: mismatch });
    if (c.DATABASE_URL && !/^mysql:\/\//.test(c.DATABASE_URL) && !/^mariadb:\/\//.test(c.DATABASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'must be a mysql:// or mariadb:// URL',
      });
    }
  });

export type Config = z.infer<typeof schema>;

/** Database name in a mysql:// or mariadb:// URL (path without the leading slash, before any query). */
export function databaseName(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

/** A message (never containing the URL or its password) when DATABASE_URL is not the expected database. */
export function databaseMismatch(url: string | undefined, expected: string | undefined): string | null {
  if (!expected || !url) return null;
  const actual = databaseName(url);
  return actual === expected
    ? null
    : `names database "${actual || '(none)'}" but EXPECTED_DATABASE_NAME is "${expected}"`;
}

/** For the console commands, which read the environment directly: throw on a database mismatch. */
export function assertExpectedDatabase(env: NodeJS.ProcessEnv = process.env): void {
  const m = databaseMismatch(env.DATABASE_URL, env.EXPECTED_DATABASE_NAME);
  if (m) throw new Error(`Refusing to run: DATABASE_URL ${m}.`);
}

/** The issuer actually used: explicit OIDC_ISSUER, else the in-app mock (dev/test), else Google. */
export function oidcIssuer(c: Config): string {
  if (c.OIDC_ISSUER) return c.OIDC_ISSUER;
  if (c.AUTH_MOCK_ENABLED) return new URL('/__mock-idp', c.APP_BASE_URL).toString();
  return 'https://accounts.google.com';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    // Only field names and messages are printed — never values.
    const issues = r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  return r.data;
}

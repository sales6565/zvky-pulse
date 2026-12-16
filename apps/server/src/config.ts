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

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_BASE_URL: z.url().default('http://localhost:3000'),
    /** Number of reverse-proxy hops to trust for client IPs (0 = none). Set per hosting (Passenger/Apache = 1). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    DATABASE_URL: z.string().optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Approved Google Workspace domains (decision B-15). Exact values are supplied by the owner at deployment. */
    GOOGLE_ALLOWED_DOMAINS: csv,
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    SESSION_SECRET: z.string().optional(),
    MIS_UPLOAD_MAX_MB: z.coerce.number().positive().max(50).default(10),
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
    }
    if (c.DATABASE_URL && !/^mysql:\/\//.test(c.DATABASE_URL) && !/^mariadb:\/\//.test(c.DATABASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'must be a mysql:// or mariadb:// URL',
      });
    }
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    // Only field names and messages are printed — never values.
    const issues = r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  return r.data;
}

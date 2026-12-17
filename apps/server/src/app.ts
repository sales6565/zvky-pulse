/**
 * Express application factory: one process serves the JSON API under /api and the built React app.
 * Security middleware order: helmet (CSP, HSTS…) → request id + logging → body limits → routes → errors.
 * With a database: session → rate limit → CSRF → auth / me / admin routes (Phase 2) → planning routes (Phase 3).
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { AppError } from './errors.js';
import { createMockIdp } from './auth/mock-idp.js';
import { apiRateLimit, attachSession, csrfProtection } from './auth/middleware.js';
import { OidcClient } from './auth/oidc.js';
import { sessionKeys, type SessionKeys } from './auth/session.js';
import { oidcIssuer } from './config.js';
import { apiNotFound, errorHandler } from './middleware/error-handler.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { meRouter } from './routes/me.js';
import { planningRouter } from './routes/planning.js';
import { misRouter, UPLOAD_PATHS } from './routes/mis.js';
import { reportsRouter } from './routes/reports.js';
import { routeLabel } from './services/refusal-audit.js';

export interface AppDeps {
  config: Config;
  logger: Logger;
  db?: Db;
  startedAt?: Date;
  /** Injected in tests; derived from config otherwise. */
  keys?: SessionKeys;
  /** Clock for the historical-editing policy (tests only). */
  now?: () => Date;
}

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
  config,
  logger,
  db,
  startedAt = new Date(),
  keys: injectedKeys,
  now,
}: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:'],
          'font-src': ["'self'"],
          'connect-src': ["'self'"],
          'form-action': ["'self'", 'https://accounts.google.com'],
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
          'upgrade-insecure-requests': config.NODE_ENV === 'production' ? [] : null,
        },
      },
      strictTransportSecurity:
        config.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'same-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  // Slow-request log (route pattern only: no ids, no query strings, no bodies).
  app.use((req, res, next) => {
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (ms >= config.SLOW_REQUEST_MS)
        req.log?.warn({ route: routeLabel(req), status: res.statusCode, ms: Math.round(ms) }, 'slow request');
    });
    next();
  });

  // MIS upload routes parse their (larger) bodies themselves, after sign-in, CSRF and the permission check.
  const json1mb = express.json({ limit: '1mb', strict: true });
  app.use('/api', (req, res, next) =>
    req.method === 'POST' && UPLOAD_PATHS.has(req.originalUrl.split('?')[0]!)
      ? next()
      : json1mb(req, res, next),
  );
  app.use('/api', healthRouter({ db, startedAt }));

  if (db) {
    const keys = injectedKeys ?? sessionKeys(config);
    const oidc = new OidcClient(config);
    app.use('/api', attachSession(db, keys));
    app.use('/api', apiRateLimit(db, config));
    app.use('/api', csrfProtection(config));
    app.use('/api', authRouter({ db, config, keys, oidc }));
    app.use('/api', meRouter({ db, keys, idleMinutes: config.SESSION_IDLE_TIMEOUT_MINUTES }));
    app.use('/api', adminRouter({ db }));
    app.use('/api', planningRouter({ db, now }));
    app.use('/api', reportsRouter({ db, now }));
    app.use(
      '/api',
      misRouter({
        db,
        now,
        maxUploadMb: config.MIS_UPLOAD_MAX_MB,
        limits: {
          maxBytes: config.MIS_UPLOAD_MAX_MB * 1048576,
          maxUncompressedBytes: config.MIS_UNCOMPRESSED_MAX_MB * 1048576,
          maxEntries: config.MIS_MAX_ZIP_ENTRIES,
          maxCells: config.MIS_MAX_CELLS,
        },
      }),
    );
  } else {
    app.use(
      [
        '/api/auth',
        '/api/me',
        '/api/admin',
        '/api/state',
        '/api/resources',
        '/api/lists',
        '/api/clients',
        '/api/projects',
        '/api/bookings',
        '/api/mis',
      ],
      (_req, _res, next) => next(new AppError(503, 'DB_UNAVAILABLE', 'The database is not available.')),
    );
  }
  app.use('/api', apiNotFound);

  // Mock identity provider: development/test only. Never mounted in production (config also refuses it).
  if (config.AUTH_MOCK_ENABLED && config.NODE_ENV !== 'production') {
    const issuer = oidcIssuer(config);
    const local = new URL(issuer);
    if (local.origin === new URL(config.APP_BASE_URL).origin) {
      app.use(
        local.pathname,
        createMockIdp({
          issuer,
          clientId: config.GOOGLE_CLIENT_ID ?? '',
          clientSecret: config.GOOGLE_CLIENT_SECRET ?? '',
          nodeEnv: config.NODE_ENV,
        }),
      );
      logger.warn({ issuer }, 'MOCK identity provider enabled (development/test only)');
    }
  }

  // Built single-page app (production). In development Vite serves the UI and proxies /api here.
  const webDist = config.WEB_DIST_DIR
    ? path.resolve(config.WEB_DIST_DIR)
    : path.resolve(here, '../../web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(
      express.static(webDist, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, file) => {
          if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
        },
      }),
    );
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(errorHandler(db));
  return app;
}

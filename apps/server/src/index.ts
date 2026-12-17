/**
 * Process entry point. Works under a plain `node dist/index.js`, Phusion Passenger ("Setup Node.js App" on cPanel)
 * or any process manager: listens on PORT, shuts down gracefully on SIGTERM/SIGINT.
 */
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, type Db } from './db.js';
import { createLogger } from './logger.js';
import { purgeExpired, sessionKeys } from './auth/session.js';
import { purgeRateLimits } from './auth/rate-limit.js';
import { startRuntimeMonitor } from './monitor.js';
import { expireOld } from './services/mis/import-service.js';

let config;
try {
  config = loadConfig();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const logger = createLogger(config.LOG_LEVEL);
const db: Db | undefined = config.DATABASE_URL ? createDb(config.DATABASE_URL) : undefined;
if (!db)
  logger.warn('DATABASE_URL is not set: running without a database (readiness will report unavailable)');

const keys = sessionKeys(config);
const app = createApp({ config, logger, db, keys });

// Housekeeping: expired sessions, sign-in flows, rate-limit windows and import previews (every 15 minutes).
const housekeeping = db
  ? setInterval(() => {
      Promise.all([purgeExpired(db, keys), purgeRateLimits(db), expireOld(db, new Date())]).catch(
        (err: unknown) => logger.warn({ err }, 'housekeeping failed'),
      );
    }, 15 * 60_000)
  : undefined;
housekeeping?.unref();
const server = app.listen(config.PORT, () =>
  logger.info({ port: config.PORT, env: config.NODE_ENV }, 'ZVKY PULSE server started'),
);
// Bounded request lifetime (slow-loris and stuck requests); keep-alive a little above a typical proxy's 60 s.
server.requestTimeout = config.REQUEST_TIMEOUT_SECONDS * 1000;
server.headersTimeout = 30_000;
server.keepAliveTimeout = 65_000;
const stopMonitor = startRuntimeMonitor(logger, config.MONITOR_INTERVAL_MINUTES);

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  stopMonitor();
  if (housekeeping) clearInterval(housekeeping);
  server.close(async () => {
    await db?.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'unhandled promise rejection'));
// An uncaught exception leaves the process in an unknown state: log it and exit so the host restarts it.
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception — exiting');
  setTimeout(() => process.exit(1), 200).unref();
});

/**
 * Structured JSON logging (pino). Secrets and personal data are redacted; request logs carry a request id and
 * the user id (from Phase 2) but no request bodies.
 */
import { pino, type Logger } from 'pino';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.secret',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.idToken',
  '*.clientSecret',
  '*.sessionSecret',
  '*.DATABASE_URL',
  '*.databaseUrl',
];

export function createLogger(level: string, extra: { destination?: NodeJS.WritableStream } = {}): Logger {
  return pino(
    {
      level,
      base: { app: 'zvky-pulse' },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    extra.destination as pino.DestinationStream | undefined,
  );
}

import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiError } from '@pulse/shared';
import { AppError } from '../errors.js';

function isTxConflict(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return (
    e.code === 'P2034' || (typeof e.message === 'string' && /deadlock|lock wait timeout/i.test(e.message))
  );
}

/** 404 for unknown API routes (the SPA fallback handles everything else). */
export const apiNotFound: RequestHandler = (req, res) => {
  const body: ApiError = { error: { code: 'NOT_FOUND', message: 'Unknown API endpoint.' } };
  res.status(404).json(body);
};

/**
 * Last-resort error handler: clients receive a code, a safe message and the request id — never stack traces,
 * SQL, file paths or configuration values. Full details go to the log.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const requestId = String(req.id ?? '');
  let status = 500;
  let body: ApiError = {
    error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.', requestId },
  };
  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details, requestId } };
  } else if (isTxConflict(err)) {
    // Deadlock / write conflict detected by the database: nothing was committed; the client may retry.
    status = 409;
    body = {
      error: {
        code: 'CONFLICT',
        message: 'Someone else changed this at the same time. Please try again.',
        requestId,
      },
    };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request is not valid.',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        requestId,
      },
    };
  } else if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    status = 413;
    body = { error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.', requestId } };
  } else if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    status = 400;
    body = { error: { code: 'BAD_JSON', message: 'The request body is not valid JSON.', requestId } };
  }
  if (status >= 500) req.log?.error({ err }, 'request failed');
  else req.log?.warn({ code: body.error.code }, 'request rejected');
  if (res.headersSent) return;
  res.status(status).json(body);
};

/**
 * src/middleware/errorHandler.ts
 *
 * REQ-CLOUD-016: Uniform error envelope. The Flutter CloudApi treats any
 * non-2xx as a failure and surfaces the body text, so we always emit
 * JSON and never leak stack traces to the device.
 */

import type { NextFunction, Request, Response } from 'express';

import { HttpError } from '../domain/errors';

interface ErrorWithStatus extends Error {
  statusCode?: number;
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ status: 'error', error: 'Endpoint not found.' });
}

export function errorHandler(
  err: ErrorWithStatus,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const status = err.statusCode ?? 500;

  /**
   * An error we threw on purpose carries a message that is safe and
   * useful to the caller — including 503 from the AI gateway. Only
   * *unexpected* server failures get masked, because those may leak
   * internals. Masking a deliberate 503 tells the client nothing.
   */
  const deliberate = err instanceof HttpError;

  if (status >= 500 && !deliberate) {
    console.error('[gateway] unhandled error:', err);
  }

  const safeMessage =
    deliberate || status < 500 ? err.message : 'Internal gateway error.';

  res.status(status).json({ status: 'error', error: safeMessage });
}

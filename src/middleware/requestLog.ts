/**
 * src/middleware/requestLog.ts
 * REQ-LOG-002: Request audit trail (Data Management - Logging).
 *
 * One structured line per completed request: method, path, status,
 * duration, caller. This is the audit surface IDS-style review reads.
 */

import type { NextFunction, Request, Response } from 'express';

import type { Logger } from '../platform/logger';

export function createRequestLog(logger: Logger) {
  return function requestLog(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info('request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ms: Date.now() - startedAt,
        uid: req.principal?.uid ?? null,
        ip: req.ip ?? null,
      });
    });
    next();
  };
}

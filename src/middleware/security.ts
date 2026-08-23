/**
 * src/middleware/security.ts
 * REQ-SEC-002: HTTP wiring for the security services.
 *
 * Order in the app:
 *   intrusionGuard   FIRST (blocks banned IPs before any work)
 *   ...auth, principal...
 *   rateLimit        AFTER principal (throttles per uid, else per IP)
 *
 * Auth outcomes are observed via the response: a finished 401 counts as
 * a failure for that IP; any authenticated 2xx clears it.
 */

import type { NextFunction, Request, Response } from 'express';

import type { IntrusionDetector, RateLimiter } from '../platform/security';
import type { Logger } from '../platform/logger';

function callerIp(req: Request): string {
  return req.ip ?? 'unknown';
}

export function createIntrusionGuard(
  detector: IntrusionDetector,
  logger: Logger,
) {
  return function intrusionGuard(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const ip = callerIp(req);

    if (detector.isBlocked(ip)) {
      logger.warn('blocked-ip rejected', { ip, path: req.path });
      res.status(403).json({
        status: 'error',
        error: 'Too many failed authentication attempts. Try again later.',
      });
      return;
    }

    res.on('finish', () => {
      if (res.statusCode === 401) detector.reportAuthFailure(ip);
      else if (res.statusCode < 400 && req.principal)
        detector.reportAuthSuccess(ip);
    });

    next();
  };
}

export function createRateLimit(limiter: RateLimiter, logger: Logger) {
  return function rateLimit(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const key = req.principal?.uid ?? callerIp(req);
    const decision = limiter.check(key);

    if (!decision.allowed) {
      logger.warn('rate limited', { key, path: req.path });
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      res.status(429).json({
        status: 'error',
        error: 'Rate limit exceeded.',
      });
      return;
    }
    next();
  };
}

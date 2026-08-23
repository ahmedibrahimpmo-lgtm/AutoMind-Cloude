/**
 * src/middleware/requireRole.ts
 * REQ-ADMIN-001: Role gate for the admin surface.
 */

import type { NextFunction, Request, Response } from 'express';

import type { Role } from '../domain/principal';
import { ForbiddenError, UnauthorizedError } from '../domain/errors';

export function requireRole(...allowed: Role[]) {
  return function guard(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void {
    const p = req.principal;
    if (!p) {
      next(new UnauthorizedError('No authenticated principal.'));
      return;
    }
    if (!allowed.some((role) => p.roles.includes(role))) {
      next(new ForbiddenError(`Requires role: ${allowed.join(' | ')}`));
      return;
    }
    next();
  };
}

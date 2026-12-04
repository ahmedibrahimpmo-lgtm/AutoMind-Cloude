/**
 * src/middleware/principal.ts
 * REQ-AUTH-002: Converts a verified request into a Principal.
 * Runs immediately AFTER createAuthMiddleware, which has already
 * validated the credential and stamped req.authKind.
 */

import type { NextFunction, Request, Response } from 'express';

import type { AppConfig } from '../config';
import type { Principal } from '../domain/principal';
import { UnauthorizedError } from '../domain/errors';
import type { UserService } from '../services/userService';

export function createPrincipalMiddleware(
  config: AppConfig,
  users: UserService,
) {
  return async function principal(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      let p: Principal;

      if (req.authKind === 'orgkey' && req.uid) {
        // A company dashboard key: an ordinary user whose only access is
        // its org membership. Never service, never admin.
        req.principal = { uid: req.uid, roles: ['user'], method: 'orgkey' };
        next();
        return;
      }

      switch (config.authMode) {
        case 'none':
          // Dev only; config.ts blocks this mode in production.
          // REQ-ORG-007 (dev only): allow overriding the uid via a header
          // so multi-user fleet access can be exercised locally. This branch
          // is unreachable in production because AUTH_MODE=none refuses to
          // boot there (see middleware/auth.ts), and the header is ignored
          // under any real auth mode.
          const devUid = req.header('X-Debug-Uid');
          p = {
            uid: devUid && devUid.trim() ? devUid.trim() : 'dev-user',
            roles: ['admin', 'service', 'user'],
            method: 'dev',
          };
          break;

        case 'apikey':
          p =
            req.authKind === 'adminkey'
              ? { uid: 'admin-key', roles: ['admin', 'service'], method: 'adminkey' }
              : // The mobile app holds this key. It must NOT be admin.
                { uid: 'service', roles: ['service'], method: 'apikey' };
          break;

        case 'firebase': {
          const uid = req.uid;
          if (!uid) throw new UnauthorizedError('Missing verified uid.');
          const record = await users.ensureUser(uid);
          p = { uid, roles: record.roles, method: 'firebase' };
          break;
        }
      }

      req.principal = p;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Throws rather than returning undefined, so routes stay clean. */
export function requirePrincipal(req: Request): Principal {
  const p = req.principal;
  if (!p) throw new UnauthorizedError('No authenticated principal.');
  return p;
}

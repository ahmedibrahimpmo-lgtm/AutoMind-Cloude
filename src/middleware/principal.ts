/**
 * src/middleware/principal.ts
 * REQ-AUTH-002: Converts a verified request into a Principal.
 * Runs immediately AFTER createAuthMiddleware, which has already
 * validated the credential and stamped req.authKind.
 */

import type { NextFunction, Request, Response } from 'express';

import type { AppConfig } from '../config';
import type { Principal, Role } from '../domain/principal';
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

      if (req.authKind === 'firebase' && config.authMode !== 'none') {
        // REQ-SEC-001: a verified Firebase identity, in either real mode.
        const uid = req.uid;
        if (!uid) throw new UnauthorizedError('Missing verified uid.');
        const record = await cachedUser(users, uid);
        req.principal = { uid, roles: record.roles, method: 'firebase' };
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

        case 'firebase':
          // Handled above; any other credential is not valid here.
          throw new UnauthorizedError('Missing verified uid.');
      }

      req.principal = p;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Roles change rarely; reading the user document on every request would
 * spend the database quota on nothing. Cached per instance for 5 minutes.
 */
const USER_TTL_MS = 5 * 60_000;
const userCache = new Map<string, { at: number; roles: readonly Role[] }>();

async function cachedUser(
  users: UserService,
  uid: string,
): Promise<{ roles: readonly Role[] }> {
  const hit = userCache.get(uid);
  if (hit && Date.now() - hit.at < USER_TTL_MS) return hit;
  const record = await users.ensureUser(uid);
  const entry = { at: Date.now(), roles: record.roles };
  if (userCache.size > 10_000) userCache.clear();
  userCache.set(uid, entry);
  return entry;
}

/** Throws rather than returning undefined, so routes stay clean. */
export function requirePrincipal(req: Request): Principal {
  const p = req.principal;
  if (!p) throw new UnauthorizedError('No authenticated principal.');
  return p;
}

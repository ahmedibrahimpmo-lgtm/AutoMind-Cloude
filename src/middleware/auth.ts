/**
 * src/middleware/auth.ts
 *
 * REQ-CLOUD-015: The gateway is the security boundary. Firestore rules
 * deny all client access, so every request must be authenticated here.
 *
 *   apikey   - shared bearer secret (simple, real, sufficient for v1)
 *   firebase - verifies a Firebase Auth ID token
 *   none     - LOCAL DEV ONLY; refuses to run under NODE_ENV=production
 *
 * REQ-SEC-001: in apikey mode a Firebase ID token (a JWT) is ALSO
 * accepted and becomes a per-user principal — the phone app's own
 * identity (anonymous or phone sign-in) instead of the shared key that
 * any APK leaks. The shared app key keeps working only while
 * LEGACY_APP_KEY is not "off", so old builds survive the switch-over and
 * the key can then be retired without redeploying.
 */

import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import * as admin from 'firebase-admin';

import type { AppConfig } from '../config';

export class AuthError extends Error {
  public readonly statusCode = 401;
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

/** Constant-time compare so the key cannot be guessed byte-by-byte. */
function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function bearer(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const parts = header.split(' ');
  const scheme = parts[0];
  const token = parts[1];
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

/** Resolves a company dashboard key to its membership uid, or null. */
export interface OrgKeyResolver {
  resolveKey(raw: string): Promise<string | null>;
}

/** Verifies a Firebase ID token; throws when it is invalid or expired. */
export interface IdTokenVerifier {
  verify(idToken: string): Promise<{ uid: string }>;
}

export const firebaseIdTokenVerifier: IdTokenVerifier = {
  async verify(idToken) {
    if (admin.apps.length === 0) admin.initializeApp();
    const decoded = await admin.auth().verifyIdToken(idToken);
    return { uid: decoded.uid };
  },
};

/** A Firebase ID token is a JWT: three base64url parts, header first. */
export function looksLikeIdToken(token: string): boolean {
  return token.startsWith('eyJ') && token.split('.').length === 3;
}

export function createAuthMiddleware(
  config: AppConfig,
  orgKeys?: OrgKeyResolver,
  verifier: IdTokenVerifier = firebaseIdTokenVerifier,
) {
  if (config.authMode === 'none' && process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_MODE=none is forbidden in production.');
  }

  return async function auth(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      if (config.authMode === 'none') {
        req.authKind = 'dev';
        next();
        return;
      }

      const token = bearer(req);
      if (!token) throw new AuthError('Missing bearer token.');

      // REQ-FLEETDASH-005: company dashboard keys, in every auth mode.
      // A third credential, separate from the app key and the admin key:
      // it only ever acts as a member of its own organization.
      if (orgKeys && token.startsWith('ok_')) {
        const uid = await orgKeys.resolveKey(token);
        if (!uid) throw new AuthError('Invalid or revoked dashboard key.');
        req.uid = uid;
        req.authKind = 'orgkey';
        next();
        return;
      }

      if (config.authMode === 'apikey') {
        // REQ-SEC-001: the app's own per-user identity.
        if (looksLikeIdToken(token)) {
          const { uid } = await verifier.verify(token);
          req.uid = uid;
          req.authKind = 'firebase';
          next();
          return;
        }
        // REQ-ADMIN-001: two distinct credentials, two distinct role sets.
        if (
          config.legacyAppKey &&
          config.apiKey &&
          safeEquals(token, config.apiKey)
        ) {
          req.authKind = 'apikey';
          next();
          return;
        }
        if (config.adminApiKey && safeEquals(token, config.adminApiKey)) {
          req.authKind = 'adminkey';
          next();
          return;
        }
        throw new AuthError('Invalid API key.');
      }

      // firebase mode
      const { uid } = await verifier.verify(token);
      req.uid = uid;
      req.authKind = 'firebase';
      next();
    } catch (err) {
      next(err instanceof AuthError ? err : new AuthError('Unauthorized.'));
    }
  };
}

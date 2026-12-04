/**
 * src/middleware/appCheck.ts
 * REQ-SEC-003: Firebase App Check — is this request coming from the
 * genuine AutoMind app on a real device, or from a script?
 *
 * The phone sends `X-Firebase-AppCheck: <token>` (Play Integrity on
 * Android, App Attest / DeviceCheck on iPhone). Modes, from APP_CHECK:
 *
 *   off      ignore the header
 *   monitor  verify when present, count the outcome, never block (default)
 *   enforce  app traffic (per-user Firebase identities) must carry a valid
 *            token; admin and company-dashboard keys are exempt
 *
 * Monitor first: attestation only succeeds for builds installed from the
 * stores, so enforcing before the app is published would lock out every
 * sideloaded test phone. /healthz shows the counters so the switch to
 * enforce can be made on evidence.
 */

import type { NextFunction, Request, Response } from 'express';
import * as admin from 'firebase-admin';

import { AuthError } from './auth';

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

export interface AppCheckVerifier {
  verify(token: string): Promise<{ appId: string }>;
}

export const firebaseAppCheckVerifier: AppCheckVerifier = {
  async verify(token) {
    if (admin.apps.length === 0) admin.initializeApp();
    const decoded = await admin.appCheck().verifyToken(token);
    return { appId: decoded.appId };
  },
};

export interface AppCheckStats {
  mode: AppCheckMode;
  verified: number;
  missing: number;
  invalid: number;
}

export const appCheckStats: AppCheckStats = {
  mode: 'monitor',
  verified: 0,
  missing: 0,
  invalid: 0,
};

export function parseAppCheckMode(raw: string | undefined): AppCheckMode {
  return raw === 'off' || raw === 'enforce' ? raw : 'monitor';
}

export function createAppCheckMiddleware(
  mode: AppCheckMode,
  verifier: AppCheckVerifier = firebaseAppCheckVerifier,
) {
  appCheckStats.mode = mode;
  return async function appCheck(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    // Only the phone app's own identity is subject to App Check.
    if (mode === 'off' || req.authKind !== 'firebase') {
      next();
      return;
    }
    const token = req.header('x-firebase-appcheck');
    if (!token) {
      appCheckStats.missing++;
      if (mode === 'enforce') {
        next(new AuthError('App Check token required.'));
        return;
      }
      next();
      return;
    }
    try {
      await verifier.verify(token);
      appCheckStats.verified++;
      next();
    } catch {
      appCheckStats.invalid++;
      if (mode === 'enforce') {
        next(new AuthError('Invalid App Check token.'));
        return;
      }
      next();
    }
  };
}

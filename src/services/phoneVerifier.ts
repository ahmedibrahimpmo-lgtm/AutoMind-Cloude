/**
 * src/services/phoneVerifier.ts
 * REQ-DRIVER-002: proves a driver owns a phone number.
 *
 * The app signs the driver in with Firebase phone authentication (SMS
 * code) and sends the resulting ID token. Only the server checks it: a
 * token for another project, an expired one, or one not from a phone
 * sign-in is refused. The number comes from the token, never from the
 * request body, so a typed number can never be claimed.
 */

import * as admin from 'firebase-admin';

import { UnauthorizedError } from '../domain/errors';
import { normalizePhone } from '../domain/driver';

export interface VerifiedPhone {
  readonly uid: string;
  readonly phone: string;
}

export interface PhoneVerifier {
  verify(idToken: string): Promise<VerifiedPhone>;
}

export class FirebasePhoneVerifier implements PhoneVerifier {
  async verify(idToken: string): Promise<VerifiedPhone> {
    if (admin.apps.length === 0) admin.initializeApp();
    let decoded: admin.auth.DecodedIdToken;
    try {
      decoded = await admin.auth().verifyIdToken(idToken, true);
    } catch {
      throw new UnauthorizedError('Phone sign-in could not be verified. Sign in again.');
    }
    const provider = decoded.firebase?.sign_in_provider;
    const phone = decoded.phone_number ? normalizePhone(decoded.phone_number) : null;
    if (provider !== 'phone' || !phone) {
      throw new UnauthorizedError('This sign-in is not a verified phone number.');
    }
    return { uid: decoded.uid, phone };
  }
}

/**
 * LOCAL DEMOS ONLY (in-memory storage + DEV_FAKE_PHONE_TOKENS=1): accepts
 * "dev-phone:<number>" as a verified sign-in. Never wired with Firestore.
 */
export class DevPhoneVerifier implements PhoneVerifier {
  async verify(idToken: string): Promise<VerifiedPhone> {
    const m = /^dev-phone:(.+)$/.exec(idToken);
    const phone = m ? normalizePhone(m[1]!) : null;
    if (!phone) throw new UnauthorizedError('Invalid dev phone token.');
    return { uid: `dev-${phone}`, phone };
  }
}

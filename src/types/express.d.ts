/**
 * src/types/express.d.ts
 * REQ-AUTH-002: request augmentation for the authenticated principal.
 */

import type { Principal, AuthMethod } from '../domain/principal';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: Principal;
      authKind?: AuthMethod;
      uid?: string;
    }
  }
}

export {};

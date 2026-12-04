/**
 * src/services/authService.ts
 * REQ-AUTH-003 / REQ-AUTH-004: Vehicle credential issuance and access control.
 *
 * SECURITY NOTE (deliberate, documented):
 * Before this module existed, GET /v1/vehicles/{token}/state would serve
 * ANY vehicle to ANY caller holding the shared API key. Ownership is now
 * enforced for `user` principals.
 *
 * Backward compatibility: the current mobile build authenticates with the
 * shared AUTOMIND_API_KEY and therefore carries the `service` role, which
 * bypasses ownership by design (it *is* the platform). Once the app moves
 * to Firebase Auth, set ALLOW_UNREGISTERED_VEHICLE_TOKENS=false and
 * ownership becomes mandatory for every request.
 */

import { randomBytes } from 'node:crypto';

import type { Principal } from '../domain/principal';
import { isPrivileged } from '../domain/principal';
import type { VehicleTokenRecord } from '../domain/vehicle';
import type { VehicleRepository } from '../repositories/platform';
import { ForbiddenError, NotFoundError } from '../domain/errors';

export interface VehicleAccess {
  readonly vehicleToken: string;
  /** null when the token is unregistered and the caller is privileged. */
  readonly record: VehicleTokenRecord | null;
}

/** Owner uid the shared app key registers cars under (legacy builds). */
export const LEGACY_SERVICE_OWNER = 'service';

/**
 * REQ-SEC-002: a personal scratch token for a signed-in phone that has
 * not registered its car yet: `vtu_<uid>` or `vtu_<uid>_<suffix>`. It is
 * unregistered, but scoped to its owner, so one user's test scans are
 * never visible to another (the old shared demo token was).
 */
export function isPersonalScratchToken(token: string, uid: string): boolean {
  const base = `vtu_${uid}`;
  return token === base || token.startsWith(`${base}_`);
}

/**
 * Decides whether a car registered under [ownerUid] may move to the
 * caller who proves possession of its token. True for the legacy shared
 * owner; the app wires in a check for anonymous Firebase accounts, so a
 * driver who later signs in with a phone number keeps their cars.
 */
export type ClaimPolicy = (ownerUid: string) => Promise<boolean>;

export class AuthService {
  constructor(
    private readonly repo: VehicleRepository,
    private readonly allowUnregisteredTokens: boolean,
    private readonly claimable: ClaimPolicy = async (owner) =>
      owner === LEGACY_SERVICE_OWNER,
  ) {}

  /** REQ-AUTH-003: cryptographically random, URL-safe pairing credential. */
  async issueVehicleToken(
    vehicleId: string,
    ownerUid: string,
  ): Promise<VehicleTokenRecord> {
    const token = `vt_${randomBytes(24).toString('base64url')}`;
    const record: VehicleTokenRecord = {
      token,
      vehicleId,
      ownerUid,
      createdAt: new Date().toISOString(),
      revokedAt: null,
    };
    await this.repo.saveVehicleToken(record);
    return record;
  }

  async revokeVehicleToken(token: string): Promise<void> {
    const record = await this.repo.resolveVehicleToken(token);
    if (!record) throw new NotFoundError('Vehicle token not found.');
    await this.repo.revokeVehicleToken(token, new Date().toISOString());
  }

  /**
   * REQ-AUTH-004: the single authorization gate for vehicle-scoped data.
   * Throws ForbiddenError / NotFoundError; returns the resolved record.
   */
  async assertVehicleAccess(
    principal: Principal,
    vehicleToken: string,
  ): Promise<VehicleAccess> {
    const record = await this.repo.resolveVehicleToken(vehicleToken);

    if (!record) {
      if (isPrivileged(principal) && this.allowUnregisteredTokens) {
        // Legacy/unmanaged token. Permitted only for platform callers.
        return { vehicleToken, record: null };
      }
      if (
        principal.method === 'firebase' &&
        isPersonalScratchToken(vehicleToken, principal.uid)
      ) {
        return { vehicleToken, record: null };
      }
      throw new NotFoundError('Unknown vehicle token.');
    }

    if (record.revokedAt !== null) {
      throw new ForbiddenError('This vehicle token has been revoked.');
    }

    if (isPrivileged(principal)) return { vehicleToken, record };

    if (record.ownerUid !== principal.uid) {
      // REQ-SEC-002: migration. A car registered by an old build (shared
      // key) or by the phone's earlier anonymous identity moves to the
      // signed-in caller who holds its secret token — once, atomically
      // enough for a single-phone credential.
      if (
        principal.method === 'firebase' &&
        (await this.claimable(record.ownerUid))
      ) {
        const claimed = await this.transferOwnership(record, principal.uid);
        return { vehicleToken, record: claimed };
      }
      throw new ForbiddenError('You do not own this vehicle.');
    }

    return { vehicleToken, record };
  }

  private async transferOwnership(
    record: VehicleTokenRecord,
    newOwner: string,
  ): Promise<VehicleTokenRecord> {
    const vehicle = await this.repo.getVehicle(record.vehicleId);
    if (vehicle && vehicle.ownerUid !== newOwner) {
      await this.repo.createVehicle({ ...vehicle, ownerUid: newOwner });
    }
    const claimed: VehicleTokenRecord = { ...record, ownerUid: newOwner };
    await this.repo.saveVehicleToken(claimed);
    return claimed;
  }

  /** Resolves the owner of a token, or null when unregistered. */
  async ownerOf(vehicleToken: string): Promise<string | null> {
    const record = await this.repo.resolveVehicleToken(vehicleToken);
    if (!record || record.revokedAt !== null) return null;
    return record.ownerUid;
  }
}

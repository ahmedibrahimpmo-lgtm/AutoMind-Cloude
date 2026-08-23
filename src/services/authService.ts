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

export class AuthService {
  constructor(
    private readonly repo: VehicleRepository,
    private readonly allowUnregisteredTokens: boolean,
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
      throw new NotFoundError('Unknown vehicle token.');
    }

    if (record.revokedAt !== null) {
      throw new ForbiddenError('This vehicle token has been revoked.');
    }

    if (isPrivileged(principal)) return { vehicleToken, record };

    if (record.ownerUid !== principal.uid) {
      throw new ForbiddenError('You do not own this vehicle.');
    }

    return { vehicleToken, record };
  }

  /** Resolves the owner of a token, or null when unregistered. */
  async ownerOf(vehicleToken: string): Promise<string | null> {
    const record = await this.repo.resolveVehicleToken(vehicleToken);
    if (!record || record.revokedAt !== null) return null;
    return record.ownerUid;
  }
}

/**
 * src/services/vehicleService.ts
 * REQ-VEHICLE-002: Vehicle registry lifecycle.
 *
 * GP-1 note: the platform stores make/model/year/VIN as DATA. It does not
 * ask the phone to interpret them, and the phone never decodes a VIN.
 */

import { randomUUID } from 'node:crypto';

import type { Principal } from '../domain/principal';
import { isPrivileged } from '../domain/principal';
import type {
  VehicleRecord,
  VehicleRegistration,
  VehicleTokenRecord,
} from '../domain/vehicle';
import type { VehicleRepository } from '../repositories/platform';
import { BadRequestError, ForbiddenError, NotFoundError } from '../domain/errors';
import type { AuthService } from './authService';
import type { CohortService } from './cohortService';

const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

export interface RegisteredVehicle {
  readonly vehicle: VehicleRecord;
  readonly token: VehicleTokenRecord;
  /** False when the VIN was already registered: nothing new was created. */
  readonly created: boolean;
}

export class VehicleService {
  constructor(
    private readonly repo: VehicleRepository,
    private readonly auth: AuthService,
    /** REQ-COHORT-005: registration joins the make/model/year cohort. */
    private readonly cohorts?: CohortService,
  ) {}

  private validate(reg: VehicleRegistration): void {
    if (!reg.make || reg.make.trim().length === 0) {
      throw new BadRequestError('make is required.');
    }
    if (!reg.model || reg.model.trim().length === 0) {
      throw new BadRequestError('model is required.');
    }
    const currentYear = new Date().getUTCFullYear();
    if (
      !Number.isInteger(reg.year) ||
      reg.year < 1950 ||
      reg.year > currentYear + 1
    ) {
      throw new BadRequestError(`year must be between 1950 and ${currentYear + 1}.`);
    }
    if (reg.vin !== undefined && !VIN_PATTERN.test(reg.vin.toUpperCase())) {
      throw new BadRequestError(
        'vin must be 17 chars, excluding I, O and Q.',
      );
    }
  }

  /** Registers a vehicle and issues its first pairing token. */
  async register(
    ownerUid: string,
    reg: VehicleRegistration,
  ): Promise<RegisteredVehicle> {
    this.validate(reg);

    // Idempotent by VIN: the same car registered again (reinstalled app,
    // second phone, retry after a timeout) returns the SAME vehicle and a
    // live token. Nothing is created and the cohort is not counted twice,
    // so registration can be retried freely.
    if (reg.vin) {
      const vin = reg.vin.toUpperCase();
      const existing = await this.repo.findVehicleByOwnerAndVin(ownerUid, vin);
      if (existing) {
        const live = (await this.repo.listVehicleTokens(existing.vehicleId))
          .filter((t) => t.revokedAt === null)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
        const token =
          live ??
          (await this.auth.issueVehicleToken(existing.vehicleId, ownerUid));
        return { vehicle: existing, token, created: false };
      }
    }

    const vehicle: VehicleRecord = {
      vehicleId: randomUUID(),
      ownerUid,
      make: reg.make.trim(),
      model: reg.model.trim(),
      year: reg.year,
      vin: reg.vin ? reg.vin.toUpperCase() : null,
      createdAt: new Date().toISOString(),
    };

    await this.repo.createVehicle(vehicle);
    const token = await this.auth.issueVehicleToken(
      vehicle.vehicleId,
      ownerUid,
    );

    // Best-effort cohort membership; a failed counter never blocks
    // registration.
    if (this.cohorts) {
      try {
        await this.cohorts.registerVehicle(
          this.cohorts.idFor(vehicle.make, vehicle.model, vehicle.year),
        );
      } catch (err) {
        console.error('[vehicles] cohort join failed:', (err as Error).message);
      }
    }

    return { vehicle, token, created: true };
  }

  async listMine(ownerUid: string): Promise<VehicleRecord[]> {
    return this.repo.listVehiclesByOwner(ownerUid);
  }

  private async loadOwned(
    principal: Principal,
    vehicleId: string,
  ): Promise<VehicleRecord> {
    const vehicle = await this.repo.getVehicle(vehicleId);
    if (!vehicle) throw new NotFoundError('Vehicle not found.');
    if (!isPrivileged(principal) && vehicle.ownerUid !== principal.uid) {
      throw new ForbiddenError('You do not own this vehicle.');
    }
    return vehicle;
  }

  async get(principal: Principal, vehicleId: string): Promise<VehicleRecord> {
    return this.loadOwned(principal, vehicleId);
  }

  async tokens(
    principal: Principal,
    vehicleId: string,
  ): Promise<VehicleTokenRecord[]> {
    await this.loadOwned(principal, vehicleId);
    return this.repo.listVehicleTokens(vehicleId);
  }

  async issueToken(
    principal: Principal,
    vehicleId: string,
  ): Promise<VehicleTokenRecord> {
    const vehicle = await this.loadOwned(principal, vehicleId);
    return this.auth.issueVehicleToken(vehicle.vehicleId, vehicle.ownerUid);
  }

  /** Revokes every token, then removes the registry entry. */
  async remove(principal: Principal, vehicleId: string): Promise<void> {
    await this.loadOwned(principal, vehicleId);
    const tokens = await this.repo.listVehicleTokens(vehicleId);
    const now = new Date().toISOString();
    for (const t of tokens) {
      if (t.revokedAt === null) {
        await this.repo.revokeVehicleToken(t.token, now);
      }
    }
    await this.repo.deleteVehicle(vehicleId);
  }
}

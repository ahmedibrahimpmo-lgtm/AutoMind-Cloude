/**
 * src/services/vehicleProfileService.ts
 * REQ-PROFILE-003: vehicleToken -> vehicle -> profile.
 *
 * This chain already existed; nothing new is asked of the phone:
 *
 *   ACP envelope.vehicle.token
 *     -> vehicleTokens/{token}   (module 1, Authentication)
 *     -> vehicleRegistry/{id}    (module 3, Vehicles)
 *     -> make / model / year
 *     -> VehicleProfile          (topology + DTC pack order)
 *
 * An unregistered legacy token resolves to DEFAULT_PROFILE. That is not
 * an error; the analysis reports it as an assumption.
 */

import type { VehicleRepository } from '../repositories/platform';
import {
  DEFAULT_PROFILE,
  profileFor,
  type VehicleProfile,
} from '../knowledge/vehicleProfiles';

export class VehicleProfileService {
  constructor(private readonly repo: VehicleRepository) {}

  async forToken(vehicleToken: string): Promise<VehicleProfile> {
    const tokenRecord = await this.repo.resolveVehicleToken(vehicleToken);
    if (!tokenRecord || tokenRecord.revokedAt !== null) return DEFAULT_PROFILE;

    const vehicle = await this.repo.getVehicle(tokenRecord.vehicleId);
    if (!vehicle) return DEFAULT_PROFILE;

    return profileFor({
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
    });
  }
}

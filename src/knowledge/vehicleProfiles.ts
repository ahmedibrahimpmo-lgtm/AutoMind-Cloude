/**
 * src/knowledge/vehicleProfiles.ts
 * REQ-PROFILE-001: "Each car has its own DTC file."
 *
 * A profile binds a make/model/year range to:
 *   - its CAN topology
 *   - its ordered list of DTC packs (most specific first)
 *
 * A profile may REQUEST a pack that is not loaded. That is not a failure:
 * the resolver falls back to generic and the response reports the missing
 * pack by name, so you can see exactly which data you still need.
 */

import {
  DEFAULT_OBD2_TOPOLOGY,
  type CanModule,
} from '../domain/canTopology';
import { GENERIC_PACK_ID } from './packs/genericPack';
import { ARABIC_PACK_ID } from './packs/arabicPack';

export interface VehicleProfile {
  readonly profileId: string;
  readonly make: string;
  /** Lowercased model names this profile covers. */
  readonly models: readonly string[];
  readonly yearFrom: number;
  readonly yearTo: number;
  readonly topology: readonly CanModule[];
  readonly topologySource: 'default-obd2' | 'documented';
  /** Resolution order. Most specific first, generic last. */
  readonly dtcPackIds: readonly string[];
}

export interface VehicleIdentity {
  readonly make: string;
  readonly model: string;
  readonly year: number;
}

/** Used when the vehicle is unknown or unregistered. */
export const DEFAULT_PROFILE: VehicleProfile = Object.freeze({
  profileId: 'default.obd2',
  make: '*',
  models: ['*'],
  yearFrom: 1996,
  yearTo: 2100,
  topology: DEFAULT_OBD2_TOPOLOGY,
  topologySource: 'default-obd2',
  // Curated pack first, then the Arabic overlay, then the community
  // generic and manufacturer tiers.
  dtcPackIds: [
    GENERIC_PACK_ID,
    ARABIC_PACK_ID,
    'community.core.generic.v1',
    'community.core.manufacturer.v1',
  ],
});

/**
 * REQ-PROFILE-002: registered profiles.
 *
 * The Lancer profile declares the manufacturer pack it WANTS. That pack
 * is not shipped, because no licensed Mitsubishi DTC data exists in this
 * repository and inventing severity ratings for a car someone drives is
 * not acceptable. The profile exists so that dropping in the licensed
 * JSON is a one-line registration, not a refactor.
 *
 * The topology is the conservative OBD-II default, not documented
 * Mitsubishi bus data. The analysis says so on every response.
 */
const PROFILES: readonly VehicleProfile[] = Object.freeze([
  {
    profileId: 'mitsubishi.lancer.2008-2016',
    make: 'mitsubishi',
    models: ['lancer', 'lancer ex', 'lancer evolution'],
    yearFrom: 2008,
    yearTo: 2016,
    topology: DEFAULT_OBD2_TOPOLOGY,
    topologySource: 'default-obd2',
    dtcPackIds: [
      'mitsubishi.lancer.2008-2016',
      GENERIC_PACK_ID,
      ARABIC_PACK_ID,
      'community.core.generic.v1',
      'community.core.manufacturer.v1',
    ],
  },
]);

export function profileFor(identity: VehicleIdentity | null): VehicleProfile {
  if (!identity) return DEFAULT_PROFILE;

  const make = identity.make.trim().toLowerCase();
  const model = identity.model.trim().toLowerCase();

  const match = PROFILES.find(
    (p) =>
      p.make === make &&
      p.models.includes(model) &&
      identity.year >= p.yearFrom &&
      identity.year <= p.yearTo,
  );

  return match ?? DEFAULT_PROFILE;
}

export function allProfiles(): readonly VehicleProfile[] {
  return PROFILES;
}

/**
 * src/domain/vehicle.ts
 * REQ-VEHICLE-001 / REQ-STATUS-010.
 *
 * Identity model:
 *   vehicleId    - registry primary key (owner, make, model, year)
 *   vehicleToken - opaque credential the gateway puts in the ACP envelope.
 *                  Many tokens may map to one vehicleId (re-pairing).
 *
 * Runtime diagnostic data remains keyed by vehicleToken (as written by
 * the pre-existing FirestoreRepository); the registry maps token -> id.
 */

import type { Severity, VehicleAnalytics } from './types';

export interface VehicleRecord {
  readonly vehicleId: string;
  readonly ownerUid: string;
  readonly make: string;
  readonly model: string;
  readonly year: number;
  /** Raw VIN if the platform decoded one. Never decoded on the phone. */
  readonly vin: string | null;
  readonly createdAt: string;
}

export interface VehicleTokenRecord {
  readonly token: string;
  readonly vehicleId: string;
  readonly ownerUid: string;
  readonly createdAt: string;
  readonly revokedAt: string | null;
}

export interface VehicleRegistration {
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly vin?: string;
}

export type VehicleOnlineState = 'ONLINE' | 'OFFLINE' | 'NEVER_CONNECTED';

export type ServerSyncHealth = 'HEALTHY' | 'STALE' | 'UNKNOWN';

/** REQ-STATUS-010: server-derived status, mirrors the on-device engine. */
export interface VehicleStatusView {
  readonly vehicleToken: string;
  readonly onlineState: VehicleOnlineState;
  readonly lastSeenAt: string | null;
  readonly lastDiagnosticAt: string | null;
  readonly lastKnownSeverity: Severity | null;
  readonly syncHealth: ServerSyncHealth;
  readonly analytics: VehicleAnalytics;
}

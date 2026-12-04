/**
 * src/domain/fleetSnapshot.ts
 * REQ-FLEETDASH-001: One summary document per vehicle, kept current as
 * scans and trips arrive, so a company dashboard over 1,000 cars is ONE
 * query (≈1,000 small reads) instead of recomputing every car on every
 * page load (≈6 reads per car).
 *
 * Written for every registered vehicle; orgId/fleetId are set when the
 * vehicle is enrolled in a company fleet. Only the company that owns the
 * fleet can read it (the org gate is enforced by the service).
 */

import type { Severity } from './types';
import type { CohortHealthBand, CohortStatus } from './cohort';

export interface SnapshotFault {
  readonly code: string;
  readonly titleAr: string;
  readonly severity: Severity;
  /** false = severity is a placeholder, not an assessment. */
  readonly severityKnown: boolean;
  readonly system: string | null;
}

export interface VehicleSnapshot {
  readonly vehicleId: string;
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly vin: string | null;
  readonly fuelType: string | null;
  readonly orgId: string | null;
  readonly fleetId: string | null;

  // ---- latest scan ----
  readonly score: number | null;
  readonly band: CohortHealthBand | null;
  readonly status: CohortStatus | null;
  readonly faultCount: number;
  readonly criticalFaults: number;
  readonly warningFaults: number;
  /** Worst first, capped. */
  readonly faults: readonly SnapshotFault[];
  readonly lastDiagnosticAt: string | null;
  /** Scans recorded since the snapshot started. */
  readonly scanCount: number;

  // ---- trips (running totals) ----
  readonly tripCount: number;
  readonly tripKm: number;
  readonly fuelLitres: number;
  readonly fuelKm: number;
  readonly lastTripAt: string | null;
  readonly lastOdometerKm: number | null;

  /** Most recent scan or trip. */
  readonly lastSeenAt: string | null;

  // ---- driver (REQ-DRIVER) — set only while the company's roster has
  // this car's verified phone; cleared when the company removes it ----
  readonly driverName?: string | null;
  readonly driverPhone?: string | null;
  readonly updatedAt: string;
}

/** A trip's contribution to the running totals. */
export interface SnapshotTripDelta {
  readonly km: number;
  /** Litres measured over [fuelKm]; 0/0 when the car did not report fuel. */
  readonly fuelLitres: number;
  readonly fuelKm: number;
}

/** A company dashboard login (the key itself is never stored, only its hash). */
export interface OrgAccessKeyRecord {
  readonly keyHash: string;
  readonly keyId: string;
  readonly orgId: string;
  readonly role: string;
  readonly label: string;
  readonly createdAt: string;
  readonly revokedAt: string | null;
}

/** A VIN a company enrolled before that car ever connected. */
export interface PendingEnrollment {
  readonly vin: string;
  readonly orgId: string;
  readonly fleetId: string;
  readonly createdAt: string;
}

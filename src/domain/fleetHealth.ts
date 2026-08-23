/**
 * src/domain/fleetHealth.ts
 * REQ-FLEETHEALTH-001: What an operator sees instead of one car's screen.
 *
 * A fleet dashboard is a TRIAGE surface: which cars need attention now,
 * ranked worst-first, plus counts an operations manager acts on. It never
 * scans every car on read at request time for aggregate counts — those
 * ride the same incremental cohort aggregates already in the platform.
 */

import type { HealthBand } from '../services/healthScoreService';

/** One row in the fleet triage list. */
export interface FleetVehicleHealth {
  readonly vehicleId: string;
  readonly label: string; // make model year
  readonly score: number;
  readonly band: HealthBand;
  readonly criticalFaults: number;
  readonly overdueMaintenance: number;
  readonly lastDiagnosticAt: string | null;
}

export interface FleetHealthSummary {
  readonly fleetId: string;
  readonly fleetName: string;
  readonly vehicleCount: number;
  readonly scoredCount: number;
  /** Band distribution across scored vehicles. */
  readonly bands: Record<HealthBand, number>;
  readonly criticalVehicles: number;
  readonly overdueVehicles: number;
  /** Worst-first, capped — the triage queue. */
  readonly worstVehicles: readonly FleetVehicleHealth[];
  readonly notesAr: readonly string[];
}

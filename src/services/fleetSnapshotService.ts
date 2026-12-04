/**
 * src/services/fleetSnapshotService.ts
 * REQ-FLEETDASH-003: keeps each vehicle's summary current.
 *
 * Called after a scan is analysed and after a NEW trip is stored. Each
 * event is one merge write on one document, so the company dashboard
 * reads finished numbers instead of recomputing 1,000 cars per request.
 * Best-effort by contract: a failed summary write never fails the scan
 * or the trip that triggered it (callers catch).
 *
 * The score is the same HealthScoreService the driver sees (faults only,
 * maintenance excluded), so a dashboard 62 means exactly what an app 62
 * means.
 */

import type { DiagnosisReport } from '../domain/types';
import { SEVERITY_RANK } from '../domain/types';
import type { TripRecord } from '../domain/trip';
import type { VehicleRecord } from '../domain/vehicle';
import type {
  SnapshotFault,
  VehicleSnapshot,
} from '../domain/fleetSnapshot';
import type {
  FleetDashboardRepository,
  VehicleRepository,
} from '../repositories/platform';
import type { HealthScoreService } from './healthScoreService';
import { CohortService, statusOfReports } from './cohortService';

/** Faults kept on the summary; the full list is on the detail view. */
export const SNAPSHOT_FAULT_LIMIT = 10;

export class FleetSnapshotService {
  constructor(
    private readonly repo: FleetDashboardRepository & VehicleRepository,
    private readonly scorer: HealthScoreService,
  ) {}

  /** Identity fields (never orgId/fleetId: those belong to enrollment). */
  static identity(v: VehicleRecord): Partial<VehicleSnapshot> {
    return {
      make: v.make,
      model: v.model,
      year: v.year,
      vin: v.vin,
      fuelType: v.fuelType ?? null,
    };
  }

  /** Pure: what one analysed scan says about the car. */
  static fromScan(
    reports: readonly DiagnosisReport[],
    scorer: HealthScoreService,
    at: string,
  ): Partial<VehicleSnapshot> {
    const score = scorer.compute(reports, [], null);
    const known = (r: DiagnosisReport) => r.severityKnown !== false;
    const faults: SnapshotFault[] = [...reports]
      .sort(
        (a, b) =>
          Number(known(b)) - Number(known(a)) ||
          SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity],
      )
      .slice(0, SNAPSHOT_FAULT_LIMIT)
      .map((r) => ({
        code: r.code,
        titleAr: r.title_ar,
        severity: r.severity,
        severityKnown: known(r),
        system: r.system ?? null,
      }));
    return {
      score: score.score,
      band: score.band,
      status: statusOfReports(reports),
      faultCount: reports.length,
      criticalFaults: reports.filter((r) => known(r) && r.severity === 'CRITICAL').length,
      warningFaults: reports.filter((r) => known(r) && r.severity === 'WARNING').length,
      faults,
      lastDiagnosticAt: at,
      lastSeenAt: at,
      updatedAt: at,
    };
  }

  private async vehicleOf(vehicleToken: string): Promise<VehicleRecord | null> {
    const t = await this.repo.resolveVehicleToken(vehicleToken);
    if (!t || t.revokedAt !== null) return null;
    return this.repo.getVehicle(t.vehicleId);
  }

  async onScan(vehicleToken: string, reports: readonly DiagnosisReport[]): Promise<void> {
    const v = await this.vehicleOf(vehicleToken);
    if (!v) return; // unregistered token: no vehicle to summarise
    const now = new Date().toISOString();
    await this.repo.addSnapshotScan(v.vehicleId, {
      ...FleetSnapshotService.identity(v),
      ...FleetSnapshotService.fromScan(reports, this.scorer, now),
    });
  }

  async onTrip(vehicleToken: string, trip: TripRecord): Promise<void> {
    const v = await this.vehicleOf(vehicleToken);
    if (!v) return;
    const km =
      typeof trip.distanceKm === 'number' && Number.isFinite(trip.distanceKm) && trip.distanceKm > 0
        ? trip.distanceKm
        : 0;
    // Fuel only when it passes the same plausibility gate as the cohorts.
    const sample = CohortService.sampleFromTrip(trip);
    const litres = sample?.fuelLitres ?? null;
    const now = new Date().toISOString();
    await this.repo.addSnapshotTrip(
      v.vehicleId,
      {
        km,
        fuelLitres: litres ?? 0,
        fuelKm: litres === null ? 0 : km,
      },
      {
        ...FleetSnapshotService.identity(v),
        lastTripAt: trip.endedAt,
        ...(typeof trip.endOdometerKm === 'number'
          ? { lastOdometerKm: trip.endOdometerKm }
          : {}),
        lastSeenAt: now,
        updatedAt: now,
      },
    );
  }

  /** A new or updated registration (identity only). */
  async onRegistered(v: VehicleRecord): Promise<void> {
    await this.repo.mergeVehicleSnapshot(v.vehicleId, {
      ...FleetSnapshotService.identity(v),
      updatedAt: new Date().toISOString(),
    });
  }

  /** The car joined (or moved to) a company fleet. */
  async onEnrolled(v: VehicleRecord, orgId: string, fleetId: string): Promise<void> {
    await this.repo.mergeVehicleSnapshot(v.vehicleId, {
      ...FleetSnapshotService.identity(v),
      orgId,
      fleetId,
      updatedAt: new Date().toISOString(),
    });
  }
}

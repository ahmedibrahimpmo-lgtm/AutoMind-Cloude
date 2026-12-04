/**
 * src/services/tripService.ts
 * REQ-TRIP-003: Trip ingestion and history.
 *
 * Idempotent by construction: tripId = sha256(vehicleToken|clientTripId),
 * so the offline retry queue can resend a trip forever without creating
 * duplicates. Every accepted trip is appended to the vehicle's change
 * feed so other devices can pull it.
 */

import { createHash } from 'node:crypto';

import type { DrivingEvents, TripRecord, TripSubmission } from '../domain/trip';
import type { TripRepository, VehicleRepository } from '../repositories/platform';
import { BadRequestError } from '../domain/errors';
import { CohortService } from './cohortService';
import type { FleetSnapshotService } from './fleetSnapshotService';
import type { SyncEngineService } from './syncEngineService';

const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;
export const MAX_TRIP_PAGE = 100;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optionalNumber(v: unknown, field: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new BadRequestError(`"${field}" must be a non-negative number.`);
  }
  return v;
}

const FUEL_METHODS = new Set(['ecu_fuel_rate', 'mass_air_flow', 'manifold_pressure']);

function optionalFuelMethod(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || !FUEL_METHODS.has(v)) {
    throw new BadRequestError(
      '"fuelMethod" must be ecu_fuel_rate, mass_air_flow or manifold_pressure.',
    );
  }
  return v;
}

function parseDrivingEvents(v: unknown): DrivingEvents | null {
  if (v === undefined || v === null) return null;
  if (!isRecord(v)) throw new BadRequestError('"drivingEvents" must be an object.');
  const count = (field: string, max: number): number => {
    const n = v[field] ?? 0;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max) {
      throw new BadRequestError(`"drivingEvents.${field}" must be a number from 0 to ${max}.`);
    }
    return Math.round(n);
  };
  const coolant = v.maxCoolantC;
  if (
    coolant !== undefined && coolant !== null &&
    (typeof coolant !== 'number' || !Number.isFinite(coolant) || coolant < -40 || coolant > 215)
  ) {
    throw new BadRequestError('"drivingEvents.maxCoolantC" must be between -40 and 215.');
  }
  return {
    highRpmSeconds: count('highRpmSeconds', 86_400),
    harshBrakes: count('harshBrakes', 10_000),
    harshAccels: count('harshAccels', 10_000),
    idleSeconds: count('idleSeconds', 86_400),
    maxCoolantC: typeof coolant === 'number' ? coolant : null,
  };
}

/** Parses an untrusted body into a TripSubmission. Throws 400 on violation. */
export function parseTripSubmission(body: unknown): TripSubmission {
  if (!isRecord(body)) throw new BadRequestError('Body must be an object.');

  const clientTripId = body.clientTripId;
  if (typeof clientTripId !== 'string' || clientTripId.trim().length < 4) {
    throw new BadRequestError('"clientTripId" is required (min 4 chars).');
  }

  const startedAt = body.startedAt;
  const endedAt = body.endedAt;
  if (typeof startedAt !== 'string' || Number.isNaN(Date.parse(startedAt))) {
    throw new BadRequestError('"startedAt" must be an ISO timestamp.');
  }
  if (typeof endedAt !== 'string' || Number.isNaN(Date.parse(endedAt))) {
    throw new BadRequestError('"endedAt" must be an ISO timestamp.');
  }
  if (Date.parse(endedAt) < Date.parse(startedAt)) {
    throw new BadRequestError('"endedAt" must not precede "startedAt".');
  }

  const dtcCodes: string[] = [];
  if (body.dtcCodes !== undefined) {
    if (!Array.isArray(body.dtcCodes)) {
      throw new BadRequestError('"dtcCodes" must be an array.');
    }
    for (const raw of body.dtcCodes) {
      if (typeof raw !== 'string' || !DTC_PATTERN.test(raw.toUpperCase())) {
        throw new BadRequestError(`Malformed DTC in trip: "${String(raw)}"`);
      }
      dtcCodes.push(raw.toUpperCase());
    }
  }

  const startOdo = optionalNumber(body.startOdometerKm, 'startOdometerKm');
  const endOdo = optionalNumber(body.endOdometerKm, 'endOdometerKm');
  if (startOdo !== null && endOdo !== null && endOdo < startOdo) {
    throw new BadRequestError('endOdometerKm must not be below startOdometerKm.');
  }

  return {
    clientTripId: clientTripId.trim(),
    startedAt,
    endedAt,
    distanceKm: optionalNumber(body.distanceKm, 'distanceKm'),
    startOdometerKm: startOdo,
    endOdometerKm: endOdo,
    maxSpeedKph: optionalNumber(body.maxSpeedKph, 'maxSpeedKph'),
    avgSpeedKph: optionalNumber(body.avgSpeedKph, 'avgSpeedKph'),
    fuelUsedL: optionalNumber(body.fuelUsedL, 'fuelUsedL'),
    fuelMethod: optionalFuelMethod(body.fuelMethod),
    dtcCodes,
    drivingEvents: parseDrivingEvents(body.drivingEvents),
  };
}

export class TripService {
  constructor(
    private readonly repo: TripRepository,
    private readonly sync: SyncEngineService,
    /** Both optional: without them trips are stored but not compared. */
    private readonly cohorts?: CohortService,
    private readonly vehicles?: VehicleRepository,
    /** REQ-FLEETDASH-003: the per-vehicle summary the dashboard reads. */
    private readonly snapshots?: FleetSnapshotService,
  ) {}

  tripIdFor(vehicleToken: string, clientTripId: string): string {
    return createHash('sha256')
      .update(`${vehicleToken}|${clientTripId}`)
      .digest('hex')
      .slice(0, 32);
  }

  /** Returns the stored record and whether it was a fresh insert. */
  async ingest(
    vehicleToken: string,
    submission: TripSubmission,
  ): Promise<{ trip: TripRecord; duplicate: boolean }> {
    const tripId = this.tripIdFor(vehicleToken, submission.clientTripId);

    const existing = await this.repo.getTrip(vehicleToken, tripId);
    if (existing) return { trip: existing, duplicate: true };

    const trip: TripRecord = {
      ...submission,
      tripId,
      vehicleToken,
      recordedAt: new Date().toISOString(),
    };
    await this.repo.saveTrip(trip);

    // REQ-COHORT-011: feed the cohort once per NEW trip. Best-effort: the
    // trip is already durable, a failed counter must never lose it.
    await this.feedCohort(vehicleToken, trip);
    if (this.snapshots) {
      try {
        await this.snapshots.onTrip(vehicleToken, trip);
      } catch (err) {
        console.error('[trips] snapshot update failed:', (err as Error).message);
      }
    }

    // Best-effort: a failed feed append must not lose the trip.
    try {
      await this.sync.record(vehicleToken, 'STATUS', {
        event: 'TRIP_RECORDED',
        tripId,
        endedAt: trip.endedAt,
        distanceKm: trip.distanceKm,
      });
    } catch {
      /* trip is already durable */
    }

    return { trip, duplicate: false };
  }

  private async feedCohort(vehicleToken: string, trip: TripRecord): Promise<void> {
    if (!this.cohorts || !this.vehicles) return;
    try {
      const sample = CohortService.sampleFromTrip(trip);
      if (!sample) return;
      const tokenRecord = await this.vehicles.resolveVehicleToken(vehicleToken);
      if (!tokenRecord || tokenRecord.revokedAt !== null) return;
      const vehicle = await this.vehicles.getVehicle(tokenRecord.vehicleId);
      if (!vehicle) return;
      for (const cohortId of this.cohorts.idsFor(vehicle)) {
        await this.cohorts.recordTrip(cohortId, sample);
      }
    } catch (err) {
      console.error('[trips] cohort update failed:', (err as Error).message);
    }
  }

  async list(vehicleToken: string, limit: number): Promise<TripRecord[]> {
    const capped = Math.min(Math.max(limit, 1), MAX_TRIP_PAGE);
    return this.repo.listTrips(vehicleToken, capped);
  }

  async get(vehicleToken: string, tripId: string): Promise<TripRecord | null> {
    return this.repo.getTrip(vehicleToken, tripId);
  }
}

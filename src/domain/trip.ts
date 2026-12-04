/**
 * src/domain/trip.ts
 * REQ-TRIP-001: Trip records (AutoMind Ecosystem: "Trips").
 *
 * GP-1 note: the phone MEASURES (odometer, timestamps, speeds from the
 * OBD stream) and ships a completed trip summary. It interprets nothing.
 * All analysis of trips happens in the cloud.
 *
 * Idempotency: tripId is derived server-side from
 * sha256(vehicleToken | clientTripId), so a retried upload of the same
 * trip overwrites itself instead of duplicating.
 */

export interface TripSubmission {
  /** Phone-generated id, unique per device. Basis of idempotency. */
  readonly clientTripId: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly distanceKm: number | null;
  readonly startOdometerKm: number | null;
  readonly endOdometerKm: number | null;
  readonly maxSpeedKph: number | null;
  readonly avgSpeedKph: number | null;
  /**
   * Fuel burned over the trip, litres, as MEASURED by the phone from the
   * engine computer (REQ-COHORT-011). null when the car does not report
   * enough to measure it. Never an estimate from a catalogue figure.
   */
  readonly fuelUsedL: number | null;
  /** How the phone measured it: 'ecu_fuel_rate' | 'mass_air_flow' | 'manifold_pressure'. */
  readonly fuelMethod: string | null;
  /** DTC codes observed during the trip, if any. Opaque strings (GP-1). */
  readonly dtcCodes: readonly string[];
}

export interface TripRecord extends TripSubmission {
  readonly tripId: string;
  readonly vehicleToken: string;
  readonly recordedAt: string;
}

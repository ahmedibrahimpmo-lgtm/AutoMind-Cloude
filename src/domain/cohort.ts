/**
 * src/domain/cohort.ts
 * REQ-COHORT-001: Fleet cohorts — "compare this car with other cars of
 * the same type".
 *
 * SCALE DESIGN (the 50,000-car constraint): comparison NEVER scans
 * vehicles. Every cohort keeps incremental aggregates, updated inside the
 * same transaction path as the diagnostic that changes them. Reading a
 * comparison is one document read regardless of fleet size.
 *
 * PRIVACY: a cohort stores only counts. No vehicle identity, no token,
 * no owner ever appears in cohort data, so comparing exposes nothing
 * about any other driver.
 *
 * HONESTY: percentiles come from a fixed histogram of faults-per-scan,
 * so they are APPROXIMATE and labelled as such. A cohort below the
 * minimum sample size refuses to compare rather than mislead.
 */

/** cohortId = normalize(make)|normalize(model)|year */
export function cohortIdOf(make: string, model: string, year: number): string {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${norm(make)}|${norm(model)}|${year}`;
}

/**
 * The finer group: same model AND same fuel family. A car is counted in
 * both its model cohort and (when its fuel family is known) this one, so
 * comparison can use the like-for-like group once it is big enough and
 * fall back to the whole model until then — no group is ever split.
 */
export function fuelCohortIdOf(
  make: string,
  model: string,
  year: number,
  fuel: string,
): string {
  return `${cohortIdOf(make, model, year)}|${fuel}`;
}

/** Histogram buckets over faults found in ONE scan. */
export type FaultBucket = 'h0' | 'h1' | 'h2' | 'h3_5' | 'h6_10' | 'h11p';

export function bucketOf(faultCount: number): FaultBucket {
  if (faultCount <= 0) return 'h0';
  if (faultCount === 1) return 'h1';
  if (faultCount === 2) return 'h2';
  if (faultCount <= 5) return 'h3_5';
  if (faultCount <= 10) return 'h6_10';
  return 'h11p';
}

/** Health bands, mirrored from HealthScoreService (kept here: no import cycle). */
export type CohortHealthBand =
  | 'EXCELLENT'
  | 'GOOD'
  | 'NEEDS_ATTENTION'
  | 'CRITICAL';

export const HEALTH_BAND_ORDER: readonly CohortHealthBand[] = [
  'CRITICAL', 'NEEDS_ATTENTION', 'GOOD', 'EXCELLENT',
];

/** Worst active severity of ONE scan: the car's "status". */
export type CohortStatus = 'OK' | 'WARNING' | 'CRITICAL';

/** Histogram buckets over litres per 100 km of ONE trip. */
export type FuelBucket = 'f0' | 'f1' | 'f2' | 'f3' | 'f4' | 'f5';

/** Upper bound (exclusive) of each bucket, in L/100 km. */
export const FUEL_BUCKET_UPPER: Record<FuelBucket, number> = {
  f0: 5, f1: 7, f2: 9, f3: 11, f4: 14, f5: Infinity,
};
export const FUEL_BUCKET_ORDER: readonly FuelBucket[] = [
  'f0', 'f1', 'f2', 'f3', 'f4', 'f5',
];

export function fuelBucketOf(lPer100: number): FuelBucket {
  for (const b of FUEL_BUCKET_ORDER) {
    if (lPer100 < FUEL_BUCKET_UPPER[b]) return b;
  }
  return 'f5';
}

/**
 * What one finished trip adds to its cohort. Only counts and sums: no
 * vehicle, no token, no time. Fuel is present only for a plausible trip.
 */
export interface CohortTripSample {
  readonly distanceKm: number;
  readonly avgSpeedKph: number | null;
  readonly maxSpeedKph: number | null;
  readonly fuelLitres: number | null;
}

/** What one committed diagnostic adds beyond the fault counts. */
export interface CohortDiagnosticExtra {
  /** Fault-only health score of this scan (0..100). */
  readonly healthScore: number;
  readonly healthBand: CohortHealthBand;
  readonly status: CohortStatus;
}

export interface CohortStats {
  readonly cohortId: string;
  readonly vehicleCount: number;
  readonly diagnosticCount: number;
  readonly faultCount: number;
  readonly criticalCount: number;
  /** code -> occurrences across the cohort. */
  readonly codeFrequency: Readonly<Record<string, number>>;
  /** distribution of faults-per-scan. */
  readonly histogram: Readonly<Record<FaultBucket, number>>;

  // ---- health + status (per scan) ----
  /** scans that carried a health score (older scans did not). */
  readonly healthCount: number;
  readonly healthScoreSum: number;
  readonly healthBands: Readonly<Record<CohortHealthBand, number>>;
  readonly statusCounts: Readonly<Record<CohortStatus, number>>;

  // ---- driving + fuel (per trip) ----
  readonly tripCount: number;
  readonly tripKmSum: number;
  readonly avgSpeedSum: number;
  readonly avgSpeedCount: number;
  readonly maxSpeedSum: number;
  readonly maxSpeedCount: number;
  readonly fuelTripCount: number;
  readonly fuelLitresSum: number;
  readonly fuelKmSum: number;
  readonly fuelHistogram: Readonly<Record<FuelBucket, number>>;

  readonly updatedAt: string;
}

export const EMPTY_HISTOGRAM: Record<FaultBucket, number> = {
  h0: 0, h1: 0, h2: 0, h3_5: 0, h6_10: 0, h11p: 0,
};
export const EMPTY_HEALTH_BANDS: Record<CohortHealthBand, number> = {
  EXCELLENT: 0, GOOD: 0, NEEDS_ATTENTION: 0, CRITICAL: 0,
};
export const EMPTY_STATUS_COUNTS: Record<CohortStatus, number> = {
  OK: 0, WARNING: 0, CRITICAL: 0,
};
export const EMPTY_FUEL_HISTOGRAM: Record<FuelBucket, number> = {
  f0: 0, f1: 0, f2: 0, f3: 0, f4: 0, f5: 0,
};

/** Below these thresholds a comparison is refused, not fudged. */
export const MIN_COHORT_VEHICLES = 5;
export const MIN_COHORT_DIAGNOSTICS = 20;
/** Fuel and driving comparisons need this many cohort trips. */
export const MIN_COHORT_TRIPS = 20;
/** A trip shorter than this says nothing about consumption. */
export const MIN_FUEL_TRIP_KM = 2;
/** L/100 km outside this range is a sensor error, not a car. */
export const PLAUSIBLE_L_PER_100 = { min: 1, max: 60 } as const;

/** better = good for the driver; for driving style the words are neutral. */
export type PeerVerdict = 'BETTER' | 'SIMILAR' | 'WORSE';
export type StyleVerdict = 'LOWER' | 'SIMILAR' | 'HIGHER';

export interface HealthComparison {
  readonly available: boolean;
  readonly reasonAr: string | null;
  /** average fault-only health over this car's recent scans. */
  readonly vehicleAvgScore: number | null;
  readonly cohortAvgScore: number | null;
  readonly verdict: PeerVerdict | null;
  /** approx % of peer scans with a worse health band than this car. */
  readonly approxBetterThanPercent: number | null;
  readonly summaryAr: string;
}

export interface StatusComparison {
  readonly available: boolean;
  readonly reasonAr: string | null;
  /** share of scans (0..1) with a CRITICAL / WARNING worst status. */
  readonly vehicleCriticalShare: number | null;
  readonly cohortCriticalShare: number | null;
  readonly vehicleWarningShare: number | null;
  readonly cohortWarningShare: number | null;
  readonly verdict: PeerVerdict | null;
  readonly summaryAr: string;
}

export interface DrivingComparison {
  readonly available: boolean;
  readonly reasonAr: string | null;
  readonly vehicleAvgSpeedKph: number | null;
  readonly cohortAvgSpeedKph: number | null;
  readonly vehicleMaxSpeedKph: number | null;
  readonly cohortMaxSpeedKph: number | null;
  readonly vehicleAvgTripKm: number | null;
  readonly cohortAvgTripKm: number | null;
  readonly verdict: StyleVerdict | null;
  readonly summaryAr: string;
}

export interface FuelComparison {
  readonly available: boolean;
  readonly reasonAr: string | null;
  readonly vehicleLPer100km: number | null;
  readonly cohortLPer100km: number | null;
  /** (vehicle - cohort) / cohort, e.g. 0.18 = 18 % thirstier. */
  readonly differenceRatio: number | null;
  readonly verdict: PeerVerdict | null;
  /** approx % of peer trips that burned MORE fuel per 100 km. */
  readonly approxBetterThanPercent: number | null;
  readonly summaryAr: string;
}

export interface CohortComparison {
  readonly cohortId: string;
  readonly sampleVehicles: number;
  readonly sampleDiagnostics: number;
  /** null when the cohort is too small to compare honestly. */
  readonly available: boolean;
  readonly unavailableReasonAr: string | null;
  readonly vehicleAvgFaultsPerScan: number | null;
  readonly cohortAvgFaultsPerScan: number | null;
  readonly vehicleCriticalRate: number | null;
  readonly cohortCriticalRate: number | null;
  /** % of cohort scans that had FEWER faults than this vehicle's average. */
  readonly approxPercentileWorseThan: number | null;
  /** codes this vehicle has that are RARE in the cohort (car-specific). */
  readonly unusualCodes: readonly string[];
  /** codes common across the cohort (model-typical, not this car's fault). */
  readonly commonCohortCodes: readonly string[];
  readonly summaryAr: string;
  /**
   * REQ-COHORT-010: the same peer comparison for health, status, driving
   * and fuel. null when the whole cohort is below the minimum sample;
   * otherwise each section carries its own available/reason.
   */
  readonly health: HealthComparison | null;
  readonly status: StatusComparison | null;
  readonly driving: DrivingComparison | null;
  readonly fuel: FuelComparison | null;
  /** One Arabic sentence over all sections; null when not available. */
  readonly overallAr: string | null;
  /**
   * Which group the car was compared with: 'fuel' = same model AND same
   * fuel family; 'model' = every car of the model (fuel unknown, or the
   * fuel group still too small). Set by the caller that picks the group.
   */
  readonly scope?: 'fuel' | 'model';
  readonly fuelType?: string | null;
}

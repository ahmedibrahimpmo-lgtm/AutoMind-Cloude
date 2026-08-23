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
  readonly updatedAt: string;
}

export const EMPTY_HISTOGRAM: Record<FaultBucket, number> = {
  h0: 0, h1: 0, h2: 0, h3_5: 0, h6_10: 0, h11p: 0,
};

/** Below these thresholds a comparison is refused, not fudged. */
export const MIN_COHORT_VEHICLES = 5;
export const MIN_COHORT_DIAGNOSTICS = 20;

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
}

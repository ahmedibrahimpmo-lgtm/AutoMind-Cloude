/**
 * src/services/cohortService.ts
 * REQ-COHORT-002: Incremental cohort aggregation + honest comparison.
 *
 * Write path: one aggregate update per diagnostic (called from the
 * pipeline's best-effort effects). Read path: one document, O(1) in
 * fleet size — this is what makes 50,000 cars a non-event.
 */

import {
  bucketOf,
  cohortIdOf,
  MIN_COHORT_DIAGNOSTICS,
  MIN_COHORT_VEHICLES,
  type CohortComparison,
  type CohortStats,
  type FaultBucket,
} from '../domain/cohort';
import type { VehicleAnalytics } from '../domain/types';
import type { CohortRepository } from '../repositories/platform';

/** A code is "common in cohort" if it appears in >= this share of scans. */
const COMMON_RATE = 0.15;
/** A code is "unusual" if the cohort has seen it in < this share of scans. */
const RARE_RATE = 0.03;

const BUCKET_ORDER: readonly FaultBucket[] = [
  'h0', 'h1', 'h2', 'h3_5', 'h6_10', 'h11p',
];
const BUCKET_UPPER: Record<FaultBucket, number> = {
  h0: 0, h1: 1, h2: 2, h3_5: 5, h6_10: 10, h11p: Infinity,
};

export class CohortService {
  constructor(private readonly repo: CohortRepository) {}

  idFor(make: string, model: string, year: number): string {
    return cohortIdOf(make, model, year);
  }

  async registerVehicle(cohortId: string): Promise<void> {
    await this.repo.incrementCohortVehicles(cohortId);
  }

  /** Called by the pipeline after each committed diagnostic. */
  async recordDiagnostic(
    cohortId: string,
    codes: readonly string[],
    criticalCount: number,
  ): Promise<void> {
    await this.repo.recordCohortDiagnostic(
      cohortId,
      codes,
      criticalCount,
      bucketOf(codes.length),
    );
  }

  /**
   * Compares one vehicle's analytics against its cohort. Refuses (with a
   * stated reason) when the sample is too small to be meaningful.
   */
  /**
   * @param own optional per-code counts + scan count for THIS vehicle,
   * used to subtract self-contribution (REQ-COHORT-006). Without it, a
   * small cohort makes a sick car's own codes look "common in cohort".
   */
  async compare(
    cohortId: string,
    vehicle: VehicleAnalytics,
    own?: { codeCounts: Readonly<Record<string, number>>; scanCount: number },
  ): Promise<CohortComparison> {
    const stats = await this.repo.getCohortStats(cohortId);

    const refuse = (reasonAr: string): CohortComparison => ({
      cohortId,
      sampleVehicles: stats?.vehicleCount ?? 0,
      sampleDiagnostics: stats?.diagnosticCount ?? 0,
      available: false,
      unavailableReasonAr: reasonAr,
      vehicleAvgFaultsPerScan: null,
      cohortAvgFaultsPerScan: null,
      vehicleCriticalRate: null,
      cohortCriticalRate: null,
      approxPercentileWorseThan: null,
      unusualCodes: [],
      commonCohortCodes: [],
      summaryAr: reasonAr,
    });

    if (!stats) {
      return refuse('لا توجد بيانات كافية عن سيارات مماثلة بعد.');
    }
    if (
      stats.vehicleCount < MIN_COHORT_VEHICLES ||
      stats.diagnosticCount < MIN_COHORT_DIAGNOSTICS
    ) {
      return refuse(
        `عدد السيارات المماثلة المسجّلة (${stats.vehicleCount}) أو عدد فحوصاتها ` +
          `(${stats.diagnosticCount}) أقل من الحد الأدنى لمقارنة عادلة.`,
      );
    }
    if (vehicle.totalDiagnostics === 0) {
      return refuse('لا توجد فحوصات لهذه السيارة بعد لمقارنتها.');
    }

    const vehicleAvg = vehicle.totalFaults / vehicle.totalDiagnostics;
    const vehicleCritRate = vehicle.criticalCount / vehicle.totalDiagnostics;

    // REQ-COHORT-006: exclude the vehicle's own scans from the cohort side
    // of the comparison, so a car is measured against its PEERS.
    const peerScans = Math.max(1, stats.diagnosticCount - vehicle.totalDiagnostics);
    const peerFaults = Math.max(0, stats.faultCount - vehicle.totalFaults);
    const peerCriticals = Math.max(0, stats.criticalCount - vehicle.criticalCount);
    const cohortAvg = peerFaults / peerScans;
    const cohortCritRate = peerCriticals / peerScans;

    // Approximate percentile from the histogram: share of cohort scans with
    // strictly fewer faults than this vehicle's average scan.
    let below = 0;
    for (const b of BUCKET_ORDER) {
      if (BUCKET_UPPER[b] < vehicleAvg) below += stats.histogram[b];
    }
    const percentile = Math.round((below / stats.diagnosticCount) * 100);

    // Code rarity relative to PEERS (own occurrences subtracted).
    const peerFreq = (code: string): number => {
      const total = stats.codeFrequency[code] ?? 0;
      const mine = own?.codeCounts[code] ?? 0;
      return Math.max(0, total - mine);
    };
    const unusualCodes: string[] = [];
    const commonCohortCodes: string[] = [];
    for (const code of vehicle.distinctCodes) {
      if (peerFreq(code) / peerScans < RARE_RATE) unusualCodes.push(code);
    }
    for (const code of Object.keys(stats.codeFrequency)) {
      if (peerFreq(code) / peerScans >= COMMON_RATE) {
        commonCohortCodes.push(code);
      }
    }
    commonCohortCodes.sort((a, b) => peerFreq(b) - peerFreq(a));

    const better = vehicleAvg <= cohortAvg;
    const summaryAr = better
      ? `حالة سيارتك أفضل من المعتاد لسيارات مماثلة: متوسط أعطالك لكل فحص ${vehicleAvg.toFixed(1)} مقابل ${cohortAvg.toFixed(1)} للفئة.`
      : `سيارتك تُظهر أعطالاً أكثر من المعتاد لسيارات مماثلة: ${vehicleAvg.toFixed(1)} لكل فحص مقابل ${cohortAvg.toFixed(1)} للفئة (أسوأ من نحو ${percentile}% من فحوصات الفئة، تقديرياً).`;

    return {
      cohortId,
      sampleVehicles: stats.vehicleCount,
      sampleDiagnostics: stats.diagnosticCount,
      available: true,
      unavailableReasonAr: null,
      vehicleAvgFaultsPerScan: Math.round(vehicleAvg * 100) / 100,
      cohortAvgFaultsPerScan: Math.round(cohortAvg * 100) / 100,
      vehicleCriticalRate: Math.round(vehicleCritRate * 100) / 100,
      cohortCriticalRate: Math.round(cohortCritRate * 100) / 100,
      approxPercentileWorseThan: percentile,
      unusualCodes: unusualCodes.slice(0, 10),
      commonCohortCodes: commonCohortCodes.slice(0, 10),
      summaryAr,
    };
  }
}

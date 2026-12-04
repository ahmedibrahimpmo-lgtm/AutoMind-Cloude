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
  fuelCohortIdOf,
  FUEL_BUCKET_ORDER,
  fuelBucketOf,
  HEALTH_BAND_ORDER,
  MIN_COHORT_DIAGNOSTICS,
  MIN_COHORT_TRIPS,
  MIN_COHORT_VEHICLES,
  MIN_FUEL_TRIP_KM,
  PLAUSIBLE_L_PER_100,
  type CohortComparison,
  type CohortDiagnosticExtra,
  type CohortHealthBand,
  type CohortStats,
  type CohortStatus,
  type CohortTripSample,
  type DrivingComparison,
  type FaultBucket,
  type FuelComparison,
  type HealthComparison,
  type PeerVerdict,
  type StatusComparison,
  type StyleVerdict,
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

/** What this one car contributed itself, subtracted so it meets its PEERS. */
export interface OwnCohortData {
  readonly codeCounts: Readonly<Record<string, number>>;
  readonly scanCount: number;
  /** fault-only health score of each of this car's recent scans. */
  readonly healthScores?: readonly number[];
  /** worst status of each of those scans. */
  readonly statuses?: readonly CohortStatus[];
  /** this car's recent trips, already passed through sampleFromTrip. */
  readonly trips?: readonly CohortTripSample[];
}

/** Fields of a stored/submitted trip that the cohort cares about. */
export interface TripLike {
  readonly distanceKm: number | null;
  readonly avgSpeedKph: number | null;
  readonly maxSpeedKph: number | null;
  readonly fuelUsedL?: number | null;
}

/** Worst KNOWN severity among a scan's reports: the car's status then. */
export function statusOfReports(
  reports: readonly { severity: string; severityKnown?: boolean }[],
): CohortStatus {
  const known = reports.filter((r) => r.severityKnown !== false);
  if (known.some((r) => r.severity === 'CRITICAL')) return 'CRITICAL';
  if (known.some((r) => r.severity === 'WARNING')) return 'WARNING';
  return 'OK';
}

/** Health band of a 0..100 score, same cut-offs as HealthScoreService. */
export function bandOfScore(score: number): CohortHealthBand {
  return score >= 85 ? 'EXCELLENT'
    : score >= 70 ? 'GOOD'
    : score >= 50 ? 'NEEDS_ATTENTION'
    : 'CRITICAL';
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const pct = (ratio: number): number => Math.round(ratio * 100);

export class CohortService {
  constructor(private readonly repo: CohortRepository) {}

  idFor(make: string, model: string, year: number): string {
    return cohortIdOf(make, model, year);
  }

  /** Every cohort the car counts in: its model, plus model+fuel if known. */
  idsFor(v: {
    readonly make: string;
    readonly model: string;
    readonly year: number;
    readonly fuelType?: string | null;
  }): string[] {
    const base = cohortIdOf(v.make, v.model, v.year);
    return v.fuelType
      ? [base, fuelCohortIdOf(v.make, v.model, v.year, v.fuelType)]
      : [base];
  }

  /**
   * Compares with the like-for-like group (same fuel) when it is big
   * enough, otherwise with the whole model. Says which one it used.
   */
  async compareBest(
    v: {
      readonly make: string;
      readonly model: string;
      readonly year: number;
      readonly fuelType?: string | null;
    },
    analytics: VehicleAnalytics,
    own?: OwnCohortData,
  ): Promise<CohortComparison> {
    const fuel = v.fuelType ?? null;
    if (fuel) {
      const fine = await this.compare(
        fuelCohortIdOf(v.make, v.model, v.year, fuel),
        analytics,
        own,
      );
      if (fine.available) return { ...fine, scope: 'fuel', fuelType: fuel };
    }
    const base = await this.compare(
      cohortIdOf(v.make, v.model, v.year),
      analytics,
      own,
    );
    return { ...base, scope: 'model', fuelType: fuel };
  }

  async registerVehicle(cohortId: string): Promise<void> {
    await this.repo.incrementCohortVehicles(cohortId);
  }

  /** Called by the pipeline after each committed diagnostic. */
  async recordDiagnostic(
    cohortId: string,
    codes: readonly string[],
    criticalCount: number,
    extra?: CohortDiagnosticExtra,
  ): Promise<void> {
    await this.repo.recordCohortDiagnostic(
      cohortId,
      codes,
      criticalCount,
      bucketOf(codes.length),
      extra,
    );
  }

  /**
   * Turns a trip into what the cohort may keep, or null when the trip is
   * too short to say anything. Fuel is dropped (not the trip) when the
   * figure is implausible: a sensor glitch must not skew a whole model.
   */
  static sampleFromTrip(trip: TripLike): CohortTripSample | null {
    const km = trip.distanceKm;
    if (km === null || !Number.isFinite(km) || km < MIN_FUEL_TRIP_KM) return null;
    const ok = (v: number | null | undefined): number | null =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    let litres = ok(trip.fuelUsedL);
    if (litres !== null) {
      const per100 = (litres / km) * 100;
      if (
        litres <= 0 ||
        per100 < PLAUSIBLE_L_PER_100.min ||
        per100 > PLAUSIBLE_L_PER_100.max
      ) {
        litres = null;
      }
    }
    return {
      distanceKm: km,
      avgSpeedKph: ok(trip.avgSpeedKph),
      maxSpeedKph: ok(trip.maxSpeedKph),
      fuelLitres: litres,
    };
  }

  /** Called when a trip is stored (never for a duplicate upload). */
  async recordTrip(cohortId: string, sample: CohortTripSample): Promise<void> {
    await this.repo.recordCohortTrip(cohortId, sample);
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
    own?: OwnCohortData,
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
      health: null,
      status: null,
      driving: null,
      fuel: null,
      overallAr: null,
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
      ...this.peerSections(stats, own),
    };
  }

  /** REQ-COHORT-010: health, status, driving and fuel against the peers. */
  private peerSections(
    stats: CohortStats,
    own: OwnCohortData | undefined,
  ): Pick<CohortComparison, 'health' | 'status' | 'driving' | 'fuel' | 'overallAr'> {
    const health = this.compareHealth(stats, own);
    const status = this.compareStatus(stats, own);
    const driving = this.compareDriving(stats, own);
    const fuel = this.compareFuel(stats, own);

    const word = (v: PeerVerdict | null, kind: 'general' | 'fuel'): string | null => {
      if (v === null) return null;
      if (kind === 'fuel') {
        return v === 'BETTER' ? 'أقل' : v === 'WORSE' ? 'أعلى' : 'مماثل';
      }
      return v === 'BETTER' ? 'أفضل' : v === 'WORSE' ? 'أقل' : 'مماثلة';
    };
    const drivingWord = (v: StyleVerdict | null): string | null =>
      v === null ? null : v === 'HIGHER' ? 'أسرع' : v === 'LOWER' ? 'أهدأ' : 'مماثلة';

    const parts = [
      word(health.verdict, 'general') && `الصحة: ${word(health.verdict, 'general')}`,
      word(status.verdict, 'general') && `الحالة: ${word(status.verdict, 'general')}`,
      word(fuel.verdict, 'fuel') && `الاستهلاك: ${word(fuel.verdict, 'fuel')}`,
      drivingWord(driving.verdict) && `القيادة: ${drivingWord(driving.verdict)}`,
    ].filter((x): x is string => typeof x === 'string' && x.length > 0);

    return {
      health,
      status,
      driving,
      fuel,
      overallAr:
        parts.length > 0
          ? `مقارنةً بسيارات مماثلة — ${parts.join('، ')}.`
          : null,
    };
  }

  private compareHealth(
    stats: CohortStats,
    own: OwnCohortData | undefined,
  ): HealthComparison {
    const none = (reasonAr: string): HealthComparison => ({
      available: false,
      reasonAr,
      vehicleAvgScore: null,
      cohortAvgScore: null,
      verdict: null,
      approxBetterThanPercent: null,
      summaryAr: reasonAr,
    });
    const scores = own?.healthScores ?? [];
    if (scores.length === 0) {
      return none('لا توجد فحوصات كافية لهذه السيارة لحساب صحتها ومقارنتها.');
    }
    if (stats.healthCount < MIN_COHORT_DIAGNOSTICS) {
      return none('عدد فحوصات الصحة لسيارات الفئة أقل من الحد الأدنى لمقارنة عادلة.');
    }
    const ownSum = scores.reduce((a, b) => a + b, 0);
    const vehicleAvg = ownSum / scores.length;

    // Peers only. A car scanned before health was recorded makes this
    // subtraction slightly generous; it is clamped so it can never go
    // negative or beyond the 0..100 range.
    const peerCount = Math.max(1, stats.healthCount - scores.length);
    const peerSum = Math.min(
      100 * peerCount,
      Math.max(0, stats.healthScoreSum - ownSum),
    );
    const cohortAvg = peerSum / peerCount;

    const delta = vehicleAvg - cohortAvg;
    const verdict: PeerVerdict =
      delta >= 5 ? 'BETTER' : delta <= -5 ? 'WORSE' : 'SIMILAR';

    // Share of PEER scans in a strictly worse band, plus half of the same
    // band: an approximation from four bands, labelled as such. This car's
    // own scans are taken out of the histogram first.
    const peerBands: Record<CohortHealthBand, number> = { ...stats.healthBands };
    for (const sc of scores) {
      const b = bandOfScore(sc);
      peerBands[b] = Math.max(0, peerBands[b] - 1);
    }
    const ownBand = bandOfScore(vehicleAvg);
    const ownRank = HEALTH_BAND_ORDER.indexOf(ownBand);
    let worse = 0;
    let bandTotal = 0;
    for (const band of HEALTH_BAND_ORDER) {
      const rank = HEALTH_BAND_ORDER.indexOf(band);
      bandTotal += peerBands[band];
      if (rank < ownRank) worse += peerBands[band];
      else if (rank === ownRank) worse += peerBands[band] / 2;
    }
    const betterThan = Math.round((worse / Math.max(1, bandTotal)) * 100);

    const v = Math.round(vehicleAvg);
    const c = Math.round(cohortAvg);
    const summaryAr =
      verdict === 'BETTER'
        ? `صحة سيارتك أفضل من متوسط سيارات الفئة (${v} من 100 مقابل ${c}).`
        : verdict === 'WORSE'
          ? `صحة سيارتك أقل من متوسط سيارات الفئة (${v} من 100 مقابل ${c}).`
          : `صحة سيارتك قريبة من متوسط سيارات الفئة (${v} من 100 مقابل ${c}).`;

    return {
      available: true,
      reasonAr: null,
      vehicleAvgScore: round1(vehicleAvg),
      cohortAvgScore: round1(cohortAvg),
      verdict,
      approxBetterThanPercent: betterThan,
      summaryAr,
    };
  }

  private compareStatus(
    stats: CohortStats,
    own: OwnCohortData | undefined,
  ): StatusComparison {
    const none = (reasonAr: string): StatusComparison => ({
      available: false,
      reasonAr,
      vehicleCriticalShare: null,
      cohortCriticalShare: null,
      vehicleWarningShare: null,
      cohortWarningShare: null,
      verdict: null,
      summaryAr: reasonAr,
    });
    const statuses = own?.statuses ?? [];
    if (statuses.length === 0) {
      return none('لا توجد فحوصات كافية لهذه السيارة لمقارنة حالتها.');
    }
    const total =
      stats.statusCounts.OK + stats.statusCounts.WARNING + stats.statusCounts.CRITICAL;
    if (total < MIN_COHORT_DIAGNOSTICS) {
      return none('عدد فحوصات سيارات الفئة أقل من الحد الأدنى لمقارنة حالة عادلة.');
    }
    const ownCount = (s: CohortStatus): number =>
      statuses.filter((x) => x === s).length;
    const peerTotal = Math.max(1, total - statuses.length);
    const peer = (s: CohortStatus): number =>
      Math.max(0, stats.statusCounts[s] - ownCount(s)) / peerTotal;

    const vCrit = ownCount('CRITICAL') / statuses.length;
    const vWarn = ownCount('WARNING') / statuses.length;
    const cCrit = peer('CRITICAL');
    const cWarn = peer('WARNING');

    const diff = vCrit + vWarn - (cCrit + cWarn);
    const verdict: PeerVerdict =
      diff <= -0.1 ? 'BETTER' : diff >= 0.1 ? 'WORSE' : 'SIMILAR';

    return {
      available: true,
      reasonAr: null,
      vehicleCriticalShare: round2(vCrit),
      cohortCriticalShare: round2(cCrit),
      vehicleWarningShare: round2(vWarn),
      cohortWarningShare: round2(cWarn),
      verdict,
      summaryAr:
        `نسبة الفحوصات التي ظهر فيها عطل حرج أو تحذيري: ` +
        `${pct(vCrit + vWarn)}% لسيارتك مقابل ${pct(cCrit + cWarn)}% للفئة.`,
    };
  }

  private compareDriving(
    stats: CohortStats,
    own: OwnCohortData | undefined,
  ): DrivingComparison {
    const none = (reasonAr: string): DrivingComparison => ({
      available: false,
      reasonAr,
      vehicleAvgSpeedKph: null,
      cohortAvgSpeedKph: null,
      vehicleMaxSpeedKph: null,
      cohortMaxSpeedKph: null,
      vehicleAvgTripKm: null,
      cohortAvgTripKm: null,
      verdict: null,
      summaryAr: reasonAr,
    });
    const trips = own?.trips ?? [];
    if (trips.length === 0) {
      return none('لا توجد رحلات مسجّلة لهذه السيارة لمقارنة الأداء.');
    }
    if (stats.tripCount < MIN_COHORT_TRIPS) {
      return none('عدد رحلات سيارات الفئة أقل من الحد الأدنى لمقارنة أداء عادلة.');
    }
    const mean = (xs: number[]): number | null =>
      xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
    const vAvgSpeed = mean(
      trips.map((t) => t.avgSpeedKph).filter((x): x is number => x !== null),
    );
    const vMaxSpeed = mean(
      trips.map((t) => t.maxSpeedKph).filter((x): x is number => x !== null),
    );
    const vTripKm = mean(trips.map((t) => t.distanceKm));

    // Peer side: subtract this car's own trips (REQ-COHORT-006 again).
    const ownAvgSpeedSum = trips.reduce((a, t) => a + (t.avgSpeedKph ?? 0), 0);
    const ownAvgSpeedN = trips.filter((t) => t.avgSpeedKph !== null).length;
    const ownMaxSpeedSum = trips.reduce((a, t) => a + (t.maxSpeedKph ?? 0), 0);
    const ownMaxSpeedN = trips.filter((t) => t.maxSpeedKph !== null).length;
    const ownKmSum = trips.reduce((a, t) => a + t.distanceKm, 0);

    const peerTrips = Math.max(1, stats.tripCount - trips.length);
    const peerAvgSpeedN = stats.avgSpeedCount - ownAvgSpeedN;
    const peerMaxSpeedN = stats.maxSpeedCount - ownMaxSpeedN;
    const cAvgSpeed =
      peerAvgSpeedN > 0
        ? Math.max(0, stats.avgSpeedSum - ownAvgSpeedSum) / peerAvgSpeedN
        : null;
    const cMaxSpeed =
      peerMaxSpeedN > 0
        ? Math.max(0, stats.maxSpeedSum - ownMaxSpeedSum) / peerMaxSpeedN
        : null;
    const cTripKm = Math.max(0, stats.tripKmSum - ownKmSum) / peerTrips;

    let verdict: StyleVerdict | null = null;
    if (vAvgSpeed !== null && cAvgSpeed !== null && cAvgSpeed > 0) {
      const ratio = vAvgSpeed / cAvgSpeed - 1;
      verdict = ratio >= 0.2 ? 'HIGHER' : ratio <= -0.2 ? 'LOWER' : 'SIMILAR';
    }

    const parts: string[] = [];
    if (vAvgSpeed !== null && cAvgSpeed !== null) {
      parts.push(
        `متوسط سرعتك ${Math.round(vAvgSpeed)} كم/س مقابل ${Math.round(cAvgSpeed)} للفئة`,
      );
    }
    if (vTripKm !== null) {
      parts.push(
        `متوسط رحلتك ${round1(vTripKm)} كم مقابل ${round1(cTripKm)} للفئة`,
      );
    }
    return {
      available: true,
      reasonAr: null,
      vehicleAvgSpeedKph: vAvgSpeed === null ? null : round1(vAvgSpeed),
      cohortAvgSpeedKph: cAvgSpeed === null ? null : round1(cAvgSpeed),
      vehicleMaxSpeedKph: vMaxSpeed === null ? null : round1(vMaxSpeed),
      cohortMaxSpeedKph: cMaxSpeed === null ? null : round1(cMaxSpeed),
      vehicleAvgTripKm: vTripKm === null ? null : round1(vTripKm),
      cohortAvgTripKm: round1(cTripKm),
      verdict,
      summaryAr: parts.length > 0 ? `${parts.join('، ')}.` : 'لا توجد بيانات سرعة كافية.',
    };
  }

  private compareFuel(
    stats: CohortStats,
    own: OwnCohortData | undefined,
  ): FuelComparison {
    const none = (reasonAr: string): FuelComparison => ({
      available: false,
      reasonAr,
      vehicleLPer100km: null,
      cohortLPer100km: null,
      differenceRatio: null,
      verdict: null,
      approxBetterThanPercent: null,
      summaryAr: reasonAr,
    });
    const fuelTrips = (own?.trips ?? []).filter(
      (t): t is CohortTripSample & { fuelLitres: number } => t.fuelLitres !== null,
    );
    if (fuelTrips.length === 0) {
      return none('لا توجد رحلات بقياس وقود لهذه السيارة بعد.');
    }
    const ownL = fuelTrips.reduce((a, t) => a + t.fuelLitres, 0);
    const ownKm = fuelTrips.reduce((a, t) => a + t.distanceKm, 0);
    const peerTrips = stats.fuelTripCount - fuelTrips.length;
    if (peerTrips < MIN_COHORT_TRIPS) {
      return none('عدد رحلات الوقود لسيارات الفئة أقل من الحد الأدنى لمقارنة استهلاك عادلة.');
    }
    const peerKm = stats.fuelKmSum - ownKm;
    const peerL = stats.fuelLitresSum - ownL;
    if (peerKm <= 0 || peerL <= 0) {
      return none('لا توجد بيانات وقود كافية لسيارات الفئة.');
    }

    const vehicleL100 = (ownL / ownKm) * 100;
    const cohortL100 = (peerL / peerKm) * 100;
    const ratio = vehicleL100 / cohortL100 - 1;
    const verdict: PeerVerdict =
      ratio <= -0.1 ? 'BETTER' : ratio >= 0.1 ? 'WORSE' : 'SIMILAR';

    // Share of PEER trips that burned MORE per 100 km than this car (own
    // trips are taken out of the histogram first). Approximate: six buckets.
    const peerHist = { ...stats.fuelHistogram };
    for (const t of fuelTrips) {
      const b = fuelBucketOf((t.fuelLitres / t.distanceKm) * 100);
      peerHist[b] = Math.max(0, peerHist[b] - 1);
    }
    const ownBucket = fuelBucketOf(vehicleL100);
    const ownRank = FUEL_BUCKET_ORDER.indexOf(ownBucket);
    let thirstier = 0;
    let histTotal = 0;
    for (const b of FUEL_BUCKET_ORDER) {
      const rank = FUEL_BUCKET_ORDER.indexOf(b);
      histTotal += peerHist[b];
      if (rank > ownRank) thirstier += peerHist[b];
      else if (rank === ownRank) thirstier += peerHist[b] / 2;
    }
    const betterThan = Math.round((thirstier / Math.max(1, histTotal)) * 100);

    const v = round1(vehicleL100);
    const c = round1(cohortL100);
    const summaryAr =
      verdict === 'BETTER'
        ? `استهلاكك ${v} لتر/100 كم، أقل من متوسط الفئة (${c}).`
        : verdict === 'WORSE'
          ? `استهلاكك ${v} لتر/100 كم، أعلى بنحو ${pct(ratio)}% من متوسط الفئة (${c}). راجع أسباب زيادة الاستهلاك.`
          : `استهلاكك ${v} لتر/100 كم، قريب من متوسط الفئة (${c}).`;

    return {
      available: true,
      reasonAr: null,
      vehicleLPer100km: v,
      cohortLPer100km: c,
      differenceRatio: round2(ratio),
      verdict,
      approxBetterThanPercent: betterThan,
      summaryAr,
    };
  }
}

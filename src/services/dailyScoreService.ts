/**
 * src/services/dailyScoreService.ts
 * REQ-DAILY-001: The two scores beside Car Health on the app's "Today"
 * screen.
 *
 *   Trip Readiness  0..100, higher = better. Can I take the car out now?
 *                   From active faults, battery voltage and coolant
 *                   temperature.
 *   Driving Strain  0..100, higher = harder on the car. From the driving
 *                   events of the last 24 h of trips (time over
 *                   4000 rpm, harsh braking/acceleration, idling, heat).
 *
 * Same contract as the health score (REQ-HEALTH-001): deterministic,
 * every point itemized as a condition key, nothing estimated. A reading
 * the phone did not send is reported missing, never defaulted.
 */

import type { DiagnosisReport } from '../domain/types';
import type { DueItem } from '../domain/maintenance';
import type { TripRecord, DrivingEvents } from '../domain/trip';
import type { ConditionKey, ScoreLevel } from '../domain/improvement';
import type { HealthScore } from './healthScoreService';

/** Live readings the phone sends with the request; all optional. */
export interface LiveReadings {
  /** Module voltage now (PID 42 or ATRV), volts. */
  readonly batteryVolts: number | null;
  /** Engine speed now, rpm. Decides whether voltage is a rest or a charging reading. */
  readonly rpm: number | null;
  readonly coolantC: number | null;
  /** From the in-app battery test, when one ran. */
  readonly restVolts: number | null;
}

export interface ScoreIssue {
  readonly key: ConditionKey;
  /** Points this issue costs (readiness) or adds (strain). */
  readonly points: number;
}

export interface ReadinessScore {
  readonly score: number;
  readonly level: ScoreLevel;
  readonly issues: readonly ScoreIssue[];
  /** Readings that were not available, so the score covers less. */
  readonly missing: readonly ('battery' | 'coolant')[];
}

export interface StrainScore {
  /** null when no trip in the window carried driving events. */
  readonly score: number | null;
  readonly level: ScoreLevel | null;
  readonly issues: readonly ScoreIssue[];
  readonly trips: number;
  readonly distanceKm: number;
  readonly driveMinutes: number;
  readonly totals: DrivingEvents | null;
}

export const STRAIN_WINDOW_HOURS = 24;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export function readinessLevel(score: number): ScoreLevel {
  return score >= 85 ? 'GOOD' : score >= 60 ? 'WATCH' : 'BAD';
}

export function healthLevel(score: number): ScoreLevel {
  return score >= 85 ? 'GOOD' : score >= 70 ? 'WATCH' : 'BAD';
}

export function strainLevel(score: number): ScoreLevel {
  return score <= 33 ? 'GOOD' : score <= 66 ? 'WATCH' : 'BAD';
}

export class DailyScoreService {
  readiness(
    reports: readonly DiagnosisReport[],
    maintenance: readonly DueItem[],
    live: LiveReadings,
  ): ReadinessScore {
    const issues: ScoreIssue[] = [];
    const missing: ('battery' | 'coolant')[] = [];

    const criticals = reports.filter(
      (r) => r.severity === 'CRITICAL' && r.severityKnown !== false,
    ).length;
    if (criticals > 0) issues.push({ key: 'CRITICAL_FAULT', points: 45 });

    // ---- battery / charging ----
    const running = live.rpm !== null && live.rpm > 400;
    const volts = live.batteryVolts;
    if (volts === null && live.restVolts === null) {
      missing.push('battery');
    } else {
      if (running && volts !== null) {
        if (volts < 13.2) issues.push({ key: 'CHARGING_LOW', points: 25 });
        else if (volts > 15.0) issues.push({ key: 'CHARGING_HIGH', points: 20 });
      }
      const rest = live.restVolts ?? (!running ? volts : null);
      if (rest !== null) {
        if (rest < 12.0) issues.push({ key: 'BATTERY_WEAK', points: 35 });
        else if (rest < 12.4) issues.push({ key: 'BATTERY_WEAK', points: 15 });
      }
    }

    // ---- temperature ----
    if (live.coolantC === null) {
      missing.push('coolant');
    } else if (live.coolantC >= 108) {
      issues.push({ key: 'OVERHEAT', points: 40 });
    } else if (live.coolantC >= 102) {
      issues.push({ key: 'OVERHEAT', points: 15 });
    }

    // Overdue maintenance lowers readiness a little; it is itemized as a
    // plan by the improvement service, not as a condition here.
    const overdue = maintenance.filter((m) => m.state === 'OVERDUE').length;
    const total =
      issues.reduce((s, i) => s + i.points, 0) + Math.min(10, overdue * 5);
    let score = clamp(100 - total, 0, 100);
    // Never "ready" with a critical fault, whatever the arithmetic says.
    if (criticals > 0) score = Math.min(score, 55);

    return { score, level: readinessLevel(score), issues, missing };
  }

  strain(trips: readonly TripRecord[], now: Date = new Date()): StrainScore {
    const since = now.getTime() - STRAIN_WINDOW_HOURS * 3600_000;
    const recent = trips.filter(
      (t) => Date.parse(t.endedAt) >= since && t.drivingEvents,
    );
    if (recent.length === 0) {
      return {
        score: null, level: null, issues: [], trips: 0,
        distanceKm: 0, driveMinutes: 0, totals: null,
      };
    }

    let driveSeconds = 0;
    let distanceKm = 0;
    const totals = {
      highRpmSeconds: 0, harshBrakes: 0, harshAccels: 0,
      idleSeconds: 0, maxCoolantC: null as number | null,
    };
    for (const t of recent) {
      const e = t.drivingEvents!;
      driveSeconds += Math.max(
        0,
        (Date.parse(t.endedAt) - Date.parse(t.startedAt)) / 1000,
      );
      distanceKm += t.distanceKm ?? 0;
      totals.highRpmSeconds += e.highRpmSeconds;
      totals.harshBrakes += e.harshBrakes;
      totals.harshAccels += e.harshAccels;
      totals.idleSeconds += e.idleSeconds;
      if (e.maxCoolantC !== null) {
        totals.maxCoolantC = Math.max(totals.maxCoolantC ?? -999, e.maxCoolantC);
      }
    }

    const secs = Math.max(60, driveSeconds);
    const per10km = Math.max(1, distanceKm / 10);
    const issues: ScoreIssue[] = [];

    const rpmPts = Math.round(clamp((totals.highRpmSeconds / secs) * 400, 0, 40));
    if (rpmPts >= 5) issues.push({ key: 'HIGH_RPM', points: rpmPts });

    const brakePts = Math.round(clamp((totals.harshBrakes / per10km) * 8, 0, 20));
    if (brakePts >= 5) issues.push({ key: 'HARSH_BRAKING', points: brakePts });

    const accelPts = Math.round(clamp((totals.harshAccels / per10km) * 6, 0, 15));
    if (accelPts >= 5) issues.push({ key: 'HARSH_ACCEL', points: accelPts });

    const idleShare = totals.idleSeconds / secs;
    const idlePts = Math.round(clamp((idleShare - 0.1) * 50, 0, 15));
    if (idlePts >= 3 && totals.idleSeconds >= 180) {
      issues.push({ key: 'IDLING', points: idlePts });
    }

    const heatPts =
      totals.maxCoolantC !== null && totals.maxCoolantC >= 105 ? 10 : 0;
    if (heatPts > 0) issues.push({ key: 'OVERHEAT', points: heatPts });

    // Below-threshold contributions still count towards the score; only
    // the issue (and its plan) is withheld for noise-level amounts.
    const score = clamp(
      rpmPts + brakePts + accelPts + (idlePts >= 3 ? idlePts : 0) + heatPts,
      0,
      100,
    );

    issues.sort((a, b) => b.points - a.points);
    return {
      score,
      level: strainLevel(score),
      issues,
      trips: recent.length,
      distanceKm: Math.round(distanceKm * 10) / 10,
      driveMinutes: Math.round(driveSeconds / 60),
      totals,
    };
  }

  /** One sentence for the top of the Today screen. */
  verdict(
    health: HealthScore,
    readiness: ReadinessScore,
    strain: StrainScore,
    topPlanTitle: { ar: string; en: string; eg?: string } | null,
  ): { ar: string; en: string; eg: string; level: ScoreLevel } {
    if (readiness.issues.some((i) => i.key === 'CRITICAL_FAULT')) {
      return {
        ar: 'لا تسافر بالسيارة قبل إصلاح العطل الحرج.',
        en: 'Do not take the car on a trip before the critical fault is repaired.',
        eg: 'متسافرش بالعربية قبل ما العطل الخطير يتصلّح.',
        level: 'BAD',
      };
    }
    if (readiness.issues.some((i) => i.key === 'OVERHEAT' && i.points >= 40)) {
      return {
        ar: 'حرارة المحرك مرتفعة. أوقف السيارة ودعها تبرد.',
        en: 'Engine temperature is high. Stop the car and let it cool.',
        eg: 'حرارة الموتور عالية. اركن العربية وسيبها تبرد.',
        level: 'BAD',
      };
    }
    const worst = [
      healthLevel(health.score),
      readiness.level,
      strain.level ?? 'GOOD',
    ];
    if (worst.includes('BAD') || worst.includes('WATCH')) {
      const level: ScoreLevel = worst.includes('BAD') ? 'BAD' : 'WATCH';
      return topPlanTitle
        ? {
            ar: `سيارتك تمشي، والأهم الآن: ${topPlanTitle.ar}.`,
            en: `Your car is drivable. Most important now: ${topPlanTitle.en}.`,
            eg: `عربيتك ماشية، والأهم دلوقتي: ${topPlanTitle.eg ?? topPlanTitle.ar}.`,
            level,
          }
        : {
            ar: 'سيارتك تمشي، لكن بعض البنود تحتاج انتباهك.',
            en: 'Your car is drivable, but a few items need attention.',
            eg: 'عربيتك ماشية، بس فيه كام حاجة محتاجة تاخد بالك منها.',
            level,
          };
    }
    return {
      ar: 'سيارتك جاهزة للطريق.',
      en: 'Your car is ready for the road.',
      eg: 'عربيتك جاهزة للطريق.',
      level: 'GOOD',
    };
  }
}

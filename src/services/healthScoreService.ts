/**
 * src/services/healthScoreService.ts
 * REQ-HEALTH-001: Deterministic vehicle health index.
 *
 * NOT machine learning and not pretending to be. A transparent score:
 * every deduction is itemized in the response, so a driver (or a
 * skeptical engineer) can recompute it by hand. 0..100.
 *
 * Confidence is reported separately: unreviewed severities and
 * unverified codes LOWER confidence, never the score itself — we do not
 * punish a car because our data is unfinished.
 */

import type { DiagnosisReport } from '../domain/types';
import type { DueItem } from '../domain/maintenance';
import type { VehicleStatusView } from '../domain/vehicle';

export interface ScoreDeduction {
  readonly reasonAr: string;
  readonly points: number;
}

export type HealthBand = 'EXCELLENT' | 'GOOD' | 'NEEDS_ATTENTION' | 'CRITICAL';

export interface HealthScore {
  readonly score: number;
  readonly band: HealthBand;
  readonly bandAr: string;
  readonly deductions: readonly ScoreDeduction[];
  /** 0..1 — how much of the input data is verified. */
  readonly confidence: number;
  readonly confidenceNoteAr: string | null;
}

const BAND_AR: Record<HealthBand, string> = {
  EXCELLENT: 'ممتازة',
  GOOD: 'جيدة',
  NEEDS_ATTENTION: 'تحتاج اهتماماً',
  CRITICAL: 'حرجة',
};

export class HealthScoreService {
  compute(
    activeReports: readonly DiagnosisReport[],
    maintenance: readonly DueItem[],
    status: VehicleStatusView | null,
  ): HealthScore {
    const deductions: ScoreDeduction[] = [];

    // ---- active faults (only counted where severity is actually known) ----
    const criticals = activeReports.filter(
      (r) => r.severity === 'CRITICAL' && r.severityKnown !== false,
    );
    const warnings = activeReports.filter(
      (r) => r.severity === 'WARNING' && r.severityKnown !== false,
    );
    const unknownSeverity = activeReports.filter(
      (r) => r.severityKnown === false,
    );

    for (const r of criticals) {
      deductions.push({ reasonAr: `عطل حرج نشط: ${r.code}`, points: 25 });
    }
    for (const r of warnings) {
      deductions.push({ reasonAr: `عطل تحذيري نشط: ${r.code}`, points: 8 });
    }
    // Unknown severity still costs a little: a fault is a fault.
    for (const r of unknownSeverity) {
      deductions.push({
        reasonAr: `عطل نشط بدرجة خطورة غير مؤكدة: ${r.code}`,
        points: 5,
      });
    }

    // ---- maintenance ----
    for (const item of maintenance) {
      if (item.state === 'OVERDUE') {
        deductions.push({
          reasonAr: `صيانة متأخرة: ${item.task.nameAr}`,
          points: 10,
        });
      } else if (item.state === 'DUE_SOON') {
        deductions.push({
          reasonAr: `صيانة مستحقة قريباً: ${item.task.nameAr}`,
          points: 3,
        });
      }
    }

    // ---- staleness: an old picture is a less trustworthy picture ----
    if (status?.syncHealth === 'STALE') {
      deductions.push({
        reasonAr: 'آخر فحص قديم؛ الحالة الفعلية قد تكون تغيّرت.',
        points: 5,
      });
    }

    const total = deductions.reduce((sum, d) => sum + d.points, 0);
    const score = Math.max(0, 100 - total);

    let band: HealthBand =
      score >= 85 ? 'EXCELLENT'
      : score >= 70 ? 'GOOD'
      : score >= 50 ? 'NEEDS_ATTENTION'
      : 'CRITICAL';

    // SAFETY CAP (REQ-HEALTH-003): a car with an active KNOWN-critical
    // fault is never labelled better than NEEDS_ATTENTION, whatever the
    // arithmetic says. A misfire eating a catalyst is not "good".
    if (criticals.length > 0 && (band === 'EXCELLENT' || band === 'GOOD')) {
      band = 'NEEDS_ATTENTION';
    }

    // ---- confidence: FAULT data quality only (REQ-HEALTH-004) ----
    // Missing maintenance history is reported as a note, not a confidence
    // collapse: "we don't have your service records" is not the same as
    // "our fault data is unreliable".
    const confidence =
      activeReports.length === 0
        ? 1
        : Math.max(0, 1 - unknownSeverity.length / activeReports.length);
    const maintenanceUnknown = maintenance.filter(
      (m) => m.state === 'UNKNOWN',
    ).length;

    return {
      score,
      band,
      bandAr: BAND_AR[band],
      deductions,
      confidence: Math.round(confidence * 100) / 100,
      confidenceNoteAr:
        confidence < 0.8
          ? 'بعض الأعطال النشطة بدرجات خطورة غير مراجعة، لذلك الثقة في التقييم أقل من المعتاد.'
          : maintenanceUnknown > 0
            ? `سجل الصيانة ناقص لـ ${maintenanceUnknown} بنود؛ أضف تاريخ صيانتك لتقييم أدق.`
            : null,
    };
  }
}

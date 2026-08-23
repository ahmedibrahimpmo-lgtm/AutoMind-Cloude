/**
 * src/services/driverAdvisorService.ts
 * REQ-ADVISOR-001: The driver-facing summary — "what should I actually do
 * to keep my car in good condition?"
 *
 * Fully deterministic composition of things the platform already knows:
 *   1. root causes first (fix causes, not symptoms — the causal graph)
 *   2. overdue maintenance
 *   3. cohort insight (model-typical vs car-specific problems)
 *   4. general care advice only when the car is actually healthy
 *
 * Every recommendation carries its source, so nothing looks like magic.
 */

import type { CanPathAnalysis } from '../domain/dtcPack';
import type { DiagnosisReport } from '../domain/types';
import type { DueItem } from '../domain/maintenance';
import type { CohortComparison } from '../domain/cohort';
import type { HealthScore } from './healthScoreService';

export type AdviceSource =
  | 'FAULT_ROOT_CAUSE'
  | 'FAULT_ACTIVE'
  | 'MAINTENANCE'
  | 'COHORT'
  | 'GENERAL';

export interface Advice {
  readonly priority: number; // 1 = do first
  readonly source: AdviceSource;
  readonly titleAr: string;
  readonly detailAr: string;
}

export interface DriverSummary {
  readonly headlineAr: string;
  readonly advice: readonly Advice[];
}

export class DriverAdvisorService {
  build(
    score: HealthScore,
    reports: readonly DiagnosisReport[],
    analysis: CanPathAnalysis | null,
    maintenance: readonly DueItem[],
    cohort: CohortComparison | null,
  ): DriverSummary {
    const advice: Advice[] = [];
    let priority = 1;

    // ---- 1. Root causes first: the causal graph's whole point ----
    const rootCodes = new Set(analysis?.rootCauses.map((r) => r.code) ?? []);
    const symptomCodes = new Set(analysis?.symptoms.map((s) => s.code) ?? []);

    for (const r of reports) {
      if (!rootCodes.has(r.code)) continue;
      advice.push({
        priority: priority++,
        source: 'FAULT_ROOT_CAUSE',
        titleAr: `عالج السبب الجذري: ${r.code}`,
        detailAr:
          `${r.title_ar}. ${r.recommendedAction_ar}` +
          (symptomCodes.size > 0
            ? ' إصلاح هذا العطل قد يزيل أعطالاً أخرى ظهرت كنتيجة له.'
            : ''),
      });
    }

    // Symptoms explicitly demoted: do NOT pay for these first.
    for (const s of analysis?.symptoms ?? []) {
      advice.push({
        priority: priority++,
        source: 'FAULT_ACTIVE',
        titleAr: `لا تستبدل قطعاً بسبب ${s.code} قبل إصلاح سببه`,
        detailAr: s.explanationAr,
      });
    }

    // Active faults that are neither roots nor symptoms (single faults).
    for (const r of reports) {
      if (rootCodes.has(r.code) || symptomCodes.has(r.code)) continue;
      advice.push({
        priority: priority++,
        source: 'FAULT_ACTIVE',
        titleAr: `عطل نشط: ${r.code}`,
        detailAr: `${r.title_ar}. ${r.recommendedAction_ar}`,
      });
    }

    // ---- 2. Maintenance: overdue then due-soon ----
    for (const m of maintenance) {
      if (m.state !== 'OVERDUE') continue;
      advice.push({
        priority: priority++,
        source: 'MAINTENANCE',
        titleAr: `صيانة متأخرة: ${m.task.nameAr}`,
        detailAr:
          m.remainingKm !== null
            ? `متأخرة بنحو ${Math.abs(m.remainingKm)} كم عن الفترة الاسترشادية.`
            : m.noteAr,
      });
    }
    for (const m of maintenance) {
      if (m.state !== 'DUE_SOON') continue;
      advice.push({
        priority: priority++,
        source: 'MAINTENANCE',
        titleAr: `قريباً: ${m.task.nameAr}`,
        detailAr: m.noteAr,
      });
    }

    // ---- 3. Cohort insight, only when honestly available ----
    if (cohort?.available) {
      if (cohort.unusualCodes.length > 0) {
        advice.push({
          priority: priority++,
          source: 'COHORT',
          titleAr: 'أعطال غير معتادة لهذا الطراز',
          detailAr:
            `الأكواد (${cohort.unusualCodes.join('، ')}) نادرة في السيارات المماثلة، ` +
            'ما يرجّح أن سببها خاص بسيارتك (صيانة سابقة، قطعة غيار، ظروف استخدام) وليس عيباً شائعاً في الطراز.',
        });
      }
      const modelTypical = cohort.commonCohortCodes.filter((c) =>
        reports.some((r) => r.code === c),
      );
      if (modelTypical.length > 0) {
        advice.push({
          priority: priority++,
          source: 'COHORT',
          titleAr: 'أعطال شائعة في هذا الطراز',
          detailAr:
            `الأكواد (${modelTypical.join('، ')}) تظهر كثيراً في نفس الطراز؛ ` +
            'اسأل الفني عن الحلول المعروفة لهذا الموديل تحديداً بدلاً من التجربة.',
        });
      }
    }

    // ---- 4. General care ONLY for a healthy car (no noise on a sick one) ----
    if (advice.length === 0) {
      advice.push({
        priority: priority++,
        source: 'GENERAL',
        titleAr: 'حافظ على الوتيرة الحالية',
        detailAr:
          'لا أعطال نشطة ولا صيانة متأخرة. التزم بتغيير الزيت في موعده وافحص ضغط الإطارات شهرياً.',
      });
    }

    const headlineAr =
      `حالة سيارتك ${score.bandAr} (${score.score}/100).` +
      (cohort?.available ? ` ${cohort.summaryAr}` : '');

    return { headlineAr, advice };
  }
}

/**
 * src/services/improvementService.ts
 * REQ-IMPROVE-002: Turns everything that is not "good" into an ordered
 * improvement plan list, each with the points it gives back.
 *
 * Order: critical faults → other faults → readiness conditions →
 * overdue maintenance → driving habits → due-soon maintenance → stale
 * scan. Within a group, biggest gain first.
 *
 * Gains come straight from the score arithmetic (the health deduction
 * for that code, the readiness/strain points of that condition), so
 * "fix this, gain 8" is exactly what the score will do.
 */

import type { DiagnosisReport } from '../domain/types';
import type { DueItem } from '../domain/maintenance';
import {
  CONDITION_TIPS,
  tipForCode,
  tipForMaintenance,
  type ImprovementPlan,
  type ImproveArea,
  type ScoreLevel,
} from '../domain/improvement';
import { withEgyptian } from '../domain/improvementEgyptian';
import type { HealthScore } from './healthScoreService';
import type { ReadinessScore, StrainScore } from './dailyScoreService';

export interface ImprovementResult {
  readonly plans: readonly ImprovementPlan[];
  /** Health score once every HEALTH plan is done. */
  readonly healthAfterFixes: number;
}

interface Draft {
  readonly group: number;
  readonly plan: Omit<ImprovementPlan, 'priority'>;
}

function faultLevel(r: DiagnosisReport): ScoreLevel {
  if (r.severity === 'CRITICAL' && r.severityKnown !== false) return 'BAD';
  return 'WATCH';
}

export class ImprovementService {
  build(
    health: HealthScore,
    reports: readonly DiagnosisReport[],
    maintenance: readonly DueItem[],
    readiness: ReadinessScore,
    strain: StrainScore,
  ): ImprovementResult {
    const drafts: Draft[] = [];

    // ---- faults (HEALTH) ----
    const seen = new Set<string>();
    for (const r of reports) {
      const code = r.code.toUpperCase();
      if (seen.has(code)) continue;
      seen.add(code);
      const gain = health.deductions
        .filter((d) => d.reasonAr.endsWith(`: ${code}`))
        .reduce((s, d) => s + d.points, 0);
      const level = faultLevel(r);
      drafts.push({
        group: level === 'BAD' ? 0 : 1,
        plan: {
          ...tipForCode(code),
          id: `fault:${code}`,
          area: 'HEALTH',
          level,
          code,
          gain,
        },
      });
    }

    // ---- readiness conditions ----
    const condition = (
      key: keyof typeof CONDITION_TIPS,
      area: ImproveArea,
      points: number,
      level: ScoreLevel,
      group: number,
    ) =>
      drafts.push({
        group,
        plan: {
          ...CONDITION_TIPS[key],
          id: `cond:${key}${area === 'STRAIN' ? ':strain' : ''}`,
          area,
          level,
          code: null,
          gain: points,
        },
      });

    for (const i of readiness.issues) {
      condition(i.key, 'READINESS', i.points, i.points >= 30 ? 'BAD' : 'WATCH', 2);
    }

    // ---- maintenance ----
    for (const m of maintenance) {
      if (m.state !== 'OVERDUE' && m.state !== 'DUE_SOON') continue;
      const overdue = m.state === 'OVERDUE';
      const gain = health.deductions
        .filter((d) => d.reasonAr.endsWith(m.task.nameAr))
        .reduce((s, d) => s + d.points, 0);
      drafts.push({
        group: overdue ? 3 : 5,
        plan: {
          ...tipForMaintenance(m.task.nameAr, overdue, m.noteAr),
          id: `maint:${m.task.taskId}`,
          area: 'HEALTH',
          level: overdue ? 'WATCH' : 'GOOD',
          code: null,
          gain,
        },
      });
    }

    // ---- driving habits (STRAIN) ----
    for (const i of strain.issues) {
      // Overheating already raised by readiness is one problem, not two.
      if (i.key === 'OVERHEAT' && readiness.issues.some((r) => r.key === 'OVERHEAT')) {
        continue;
      }
      condition(i.key, 'STRAIN', i.points, i.points >= 20 ? 'BAD' : 'WATCH', 4);
    }

    // ---- stale picture ----
    const stale = health.deductions.find((d) => d.reasonAr.startsWith('آخر فحص قديم'));
    if (stale) condition('STALE_SCAN', 'HEALTH', stale.points, 'WATCH', 6);

    drafts.sort((a, b) => a.group - b.group || b.plan.gain - a.plan.gain);
    const plans: ImprovementPlan[] = drafts.map((d, i) => ({
      // REQ-L10N-EG-002: every plan carries its Egyptian copy.
      ...withEgyptian(d.plan),
      priority: i + 1,
    }));

    const healthGain = plans
      .filter((p) => p.area === 'HEALTH')
      .reduce((s, p) => s + p.gain, 0);
    return {
      plans,
      healthAfterFixes: Math.min(100, health.score + healthGain),
    };
  }
}

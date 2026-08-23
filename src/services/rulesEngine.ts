/**
 * src/services/rulesEngine.ts
 * REQ-RULES-001..004: Deterministic Rules Engine.
 *
 * Rules are pure functions of RuleContext. No IO, no mutation, no clock.
 * That makes every rule unit-testable, and it means the engine can be
 * replayed over historical data to backfill notifications.
 *
 * GP-1 holds: rules live in the cloud. The phone never evaluates them.
 */

import type { Rule, RuleAction, RuleContext } from '../domain/rules';

/** Cylinder misfire codes P0300..P0312. */
const MISFIRE_PATTERN = /^P03(0[0-9]|1[0-2])$/;
/** Loss-of-communication codes U0100..U01FF. */
const NETWORK_LOSS_PATTERN = /^U01[0-9A-F]{2}$/;

const CHRONIC_THRESHOLD = 3;
const MULTI_FAULT_THRESHOLD = 5;

/** REQ-RULES-010 */
const criticalFaultRule: Rule = {
  id: 'R-001-CRITICAL-FAULT',
  descriptionAr: 'ينبّه المالك عند رصد أي عطل حرج.',
  evaluate(ctx: RuleContext): RuleAction[] {
    const critical = ctx.reports.filter((r) => r.severity === 'CRITICAL');
    if (critical.length === 0) return [];
    const codes = critical.map((r) => r.code).join(', ');
    return [
      {
        type: 'NOTIFY_OWNER',
        ruleId: 'R-001-CRITICAL-FAULT',
        priority: 'HIGH',
        titleAr: 'تنبيه: عطل حرج في سيارتك',
        bodyAr:
          `تم رصد ${critical.length} عطل حرج (${codes}). ` +
          'يُنصح بعدم القيادة الطويلة والتوجه للفحص.',
        data: { ruleId: 'R-001', codes, severity: 'CRITICAL' },
      },
    ];
  },
};

/** REQ-RULES-011: misfire is the fastest way to destroy a catalyst. */
const catalystRiskRule: Rule = {
  id: 'R-002-CATALYST-RISK',
  descriptionAr: 'يحذّر من تلف الحفّاز عند وجود أعطال احتراق.',
  evaluate(ctx: RuleContext): RuleAction[] {
    const misfires = ctx.reports.filter((r) => MISFIRE_PATTERN.test(r.code));
    if (misfires.length === 0) return [];
    const codes = misfires.map((r) => r.code).join(', ');
    return [
      {
        type: 'NOTIFY_OWNER',
        ruleId: 'R-002-CATALYST-RISK',
        priority: 'HIGH',
        titleAr: 'خطر تلف الحفّاز',
        bodyAr:
          `أعطال احتراق نشطة (${codes}). الوقود غير المحترق قد يتلف ` +
          'الحفّاز خلال وقت قصير. قلّل القيادة حتى الإصلاح.',
        data: { ruleId: 'R-002', codes },
      },
    ];
  },
};

/** REQ-RULES-012: a code that keeps coming back is a different problem. */
const chronicCodeRule: Rule = {
  id: 'R-003-CHRONIC-CODE',
  descriptionAr: 'يرصد الأكواد المتكررة التي تعود بعد الإصلاح.',
  evaluate(ctx: RuleContext): RuleAction[] {
    const counts = new Map<string, number>();
    for (const code of ctx.recentCodes) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }

    const chronic = ctx.reports
      .map((r) => r.code)
      .filter((code) => (counts.get(code) ?? 0) >= CHRONIC_THRESHOLD);

    if (chronic.length === 0) return [];
    const codes = Array.from(new Set(chronic)).sort().join(', ');
    return [
      {
        type: 'FLAG_CHRONIC',
        ruleId: 'R-003-CHRONIC-CODE',
        priority: 'NORMAL',
        titleAr: 'عطل متكرر',
        bodyAr:
          `الأكواد (${codes}) تكررت ${CHRONIC_THRESHOLD} مرات أو أكثر. ` +
          'الإصلاح السابق غالباً لم يعالج السبب الجذري.',
        data: { ruleId: 'R-003', codes },
      },
    ];
  },
};

/** REQ-RULES-013 */
const networkLossRule: Rule = {
  id: 'R-004-NETWORK-LOSS',
  descriptionAr: 'ينبّه عند فقدان الاتصال بوحدات التحكم.',
  evaluate(ctx: RuleContext): RuleAction[] {
    const lost = ctx.reports.filter((r) => NETWORK_LOSS_PATTERN.test(r.code));
    if (lost.length === 0) return [];
    const codes = lost.map((r) => r.code).join(', ');
    return [
      {
        type: 'NOTIFY_OWNER',
        ruleId: 'R-004-NETWORK-LOSS',
        priority: 'HIGH',
        titleAr: 'انقطاع اتصال بوحدات التحكم',
        bodyAr:
          `شبكة السيارة فقدت الاتصال (${codes}). قد تتعطل أنظمة أساسية. ` +
          'راجع فنياً فوراً.',
        data: { ruleId: 'R-004', codes },
      },
    ];
  },
};

/** REQ-RULES-014 */
const multiFaultRule: Rule = {
  id: 'R-005-MULTI-FAULT',
  descriptionAr: 'يوصي بصيانة شاملة عند تعدد الأعطال في فحص واحد.',
  evaluate(ctx: RuleContext): RuleAction[] {
    if (ctx.reports.length < MULTI_FAULT_THRESHOLD) return [];
    return [
      {
        type: 'RECOMMEND_SERVICE',
        ruleId: 'R-005-MULTI-FAULT',
        priority: 'NORMAL',
        titleAr: 'يُنصح بصيانة شاملة',
        bodyAr:
          `تم رصد ${ctx.reports.length} أعطال في فحص واحد. ` +
          'يُفضّل فحص شامل لدى مركز صيانة.',
        data: {
          ruleId: 'R-005',
          faultCount: String(ctx.reports.length),
        },
      },
    ];
  },
};

export const DEFAULT_RULES: readonly Rule[] = Object.freeze([
  criticalFaultRule,
  catalystRiskRule,
  chronicCodeRule,
  networkLossRule,
  multiFaultRule,
]);

export class RulesEngine {
  constructor(private readonly rules: readonly Rule[] = DEFAULT_RULES) {}

  get ruleIds(): string[] {
    return this.rules.map((r) => r.id);
  }

  /**
   * A single rule throwing must never take down the diagnosis. Failures
   * are logged and that rule contributes nothing.
   */
  evaluate(ctx: RuleContext): RuleAction[] {
    const actions: RuleAction[] = [];
    for (const rule of this.rules) {
      try {
        actions.push(...rule.evaluate(ctx));
      } catch (err) {
        console.error(`[rules] ${rule.id} threw:`, (err as Error).message);
      }
    }
    return actions;
  }
}

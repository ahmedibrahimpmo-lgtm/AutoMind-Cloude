/**
 * src/domain/rules.ts
 * REQ-RULES-001: Deterministic rule vocabulary.
 *
 * Rules are pure functions of a RuleContext. They never perform IO and
 * never mutate. The pipeline executes the actions they return, so rule
 * evaluation is fully unit-testable without a database.
 */

import type { DiagnosisReport, VehicleAnalytics } from './types';
import type { NotificationPriority } from './notification';

export type RuleActionType =
  | 'NOTIFY_OWNER'
  | 'FLAG_CHRONIC'
  | 'RECOMMEND_SERVICE';

export interface RuleAction {
  readonly type: RuleActionType;
  readonly ruleId: string;
  readonly priority: NotificationPriority;
  readonly titleAr: string;
  readonly bodyAr: string;
  readonly data: Readonly<Record<string, string>>;
}

export interface RuleContext {
  readonly vehicleToken: string;
  readonly reports: readonly DiagnosisReport[];
  readonly analytics: VehicleAnalytics;
  /** Codes from recent diagnostics, newest first, duplicates preserved. */
  readonly recentCodes: readonly string[];
}

export interface Rule {
  readonly id: string;
  readonly descriptionAr: string;
  evaluate(ctx: RuleContext): RuleAction[];
}

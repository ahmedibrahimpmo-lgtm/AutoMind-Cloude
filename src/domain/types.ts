/**
 * src/domain/types.ts
 *
 * REQ-CLOUD-011: The canonical shapes the gateway returns.
 * These field names are load-bearing: the Flutter dashboard reads
 * `title_ar`, `description_ar`, `severity`, `recommendedAction_ar`
 * directly from this contract.
 */

import type { CanPathAnalysis } from './dtcPack';

export type Severity = 'CRITICAL' | 'WARNING' | 'INFO';

export type VehicleSystem =
  | 'powertrain'
  | 'chassis'
  | 'body'
  | 'network';

/** One analyzed fault, ready for display. Arabic is authored here. */
export interface DiagnosisReport {
  readonly code: string;
  readonly title_ar: string;
  readonly description_ar: string;
  readonly severity: Severity;
  readonly recommendedAction_ar: string;
  /** true when the code was resolved structurally, not from the KB. */
  readonly inferred: boolean;
  readonly system: VehicleSystem;
  /** Present only when AI enrichment ran. */
  readonly enriched?: boolean;
  /** REQ-CAN-006: which CAN module this fault belongs to. */
  readonly module?: string;
  /** REQ-PACK-007: which DTC pack resolved this code. null = structural. */
  readonly packId?: string | null;
  /**
   * REQ-PACK-013: honesty flags for the mobile UI.
   * `severityKnown=false` means the displayed severity is a placeholder,
   * not an assessment — the app should not render a red "critical" banner.
   * `reviewed=false` means no technician signed off on this entry.
   * `brandVerified=false` means a manufacturer code with no confirmed brand
   * (indicative only). `descriptionLang` tells the app whether it received
   * Arabic or English text.
   */
  readonly severityKnown?: boolean;
  readonly reviewed?: boolean;
  readonly brandVerified?: boolean;
  readonly descriptionLang?: 'ar' | 'en';
}

/** POST /v1/diagnose response body. */
export interface DiagnoseResponse {
  readonly status: 'ok';
  readonly correlationId: string;
  readonly protocol: string;
  readonly analyzedAt: string;
  readonly reports: DiagnosisReport[];
  /**
   * REQ-CAN-010: whole-bus analysis. Optional, so the existing mobile
   * decoder (which reads `status` + `reports`) is unaffected.
   */
  readonly analysis?: CanPathAnalysis;
  /**
   * REQ-OBS-001: expert findings from payload.observations (pending /
   * permanent codes, freeze frame, misfire per cylinder, readiness).
   * Present only when the gateway sent observations that yield advice.
   */
  readonly findings?: ReadonlyArray<{
    readonly kind: string;
    readonly severity: 'info' | 'warning' | 'critical';
    readonly titleAr: string;
    readonly detailAr: string;
  }>;
}

/** POST /v1/sync/batch item + ack. */
export interface SyncItem {
  readonly clientId: number;
  readonly kind: string;
  readonly payload: unknown;
  readonly queuedAt?: string;
}

export interface SyncAck {
  readonly clientId: number;
  readonly accepted: boolean;
  readonly reason?: string;
}

export interface SyncResponse {
  readonly status: 'ok';
  readonly acks: SyncAck[];
}

/** GET /v1/vehicles/{token}/state response body. */
export interface VehicleStateResponse {
  readonly status: 'ok';
  readonly vehicleToken: string;
  readonly lastUpdatedAt: string | null;
  readonly lastKnownSeverity: Severity | null;
  readonly reports: DiagnosisReport[];
  readonly analytics: VehicleAnalytics;
}

export interface VehicleAnalytics {
  readonly totalDiagnostics: number;
  readonly totalFaults: number;
  readonly criticalCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly distinctCodes: string[];
}

/** An append-only timeline entry (REQ-CLOUD-012). */
export interface TimelineEvent {
  readonly type: 'DIAGNOSTIC';
  readonly occurredAt: string;
  readonly codes: string[];
  readonly worstSeverity: Severity | null;
  readonly correlationId: string;
}

/** A persisted diagnostic record. */
export interface DiagnosticRecord {
  readonly correlationId: string;
  readonly vehicleToken: string;
  readonly recordedAt: string;
  readonly capturedAt: string;
  readonly codes: string[];
  readonly reports: DiagnosisReport[];
}

export const SEVERITY_RANK: Record<Severity, number> = {
  INFO: 0,
  WARNING: 1,
  CRITICAL: 2,
};

export function worstSeverity(
  reports: readonly DiagnosisReport[],
): Severity | null {
  let worst: Severity | null = null;
  for (const r of reports) {
    if (worst === null || SEVERITY_RANK[r.severity] > SEVERITY_RANK[worst]) {
      worst = r.severity;
    }
  }
  return worst;
}

/**
 * src/repositories/types.ts
 *
 * REQ-CLOUD-002: Firebase must be replaceable. Every service depends on
 * this interface, never on firebase-admin. Swapping to Postgres/Mongo
 * means writing one new class that implements AutoMindRepository.
 */

import type {
  DiagnosticRecord,
  TimelineEvent,
  VehicleAnalytics,
} from '../domain/types';

export interface AutoMindRepository {
  /**
   * REQ-SYNC-010: Idempotent write guard. Returns true if this exact
   * operation was already committed (so the caller must ACK, not re-run).
   * The offline retry queue WILL resend items whose ack was lost.
   */
  hasProcessed(idempotencyKey: string): Promise<boolean>;

  markProcessed(idempotencyKey: string, correlationId: string): Promise<void>;

  /** Persists a diagnostic and updates vehicle state + timeline + analytics. */
  saveDiagnostic(record: DiagnosticRecord): Promise<void>;

  appendTimeline(vehicleToken: string, event: TimelineEvent): Promise<void>;

  /** Latest diagnostic for GET /v1/vehicles/{token}/state. */
  latestDiagnostic(vehicleToken: string): Promise<DiagnosticRecord | null>;

  /**
   * REQ-RULES-002 / REQ-ADMIN-003: recent diagnostics, newest first.
   * The Rules Engine needs history to detect chronic faults.
   */
  listDiagnostics(
    vehicleToken: string,
    limit: number,
  ): Promise<DiagnosticRecord[]>;

  analytics(vehicleToken: string): Promise<VehicleAnalytics>;

  /** Health probe used by GET /healthz. */
  ping(): Promise<void>;
}

export const EMPTY_ANALYTICS: VehicleAnalytics = {
  totalDiagnostics: 0,
  totalFaults: 0,
  criticalCount: 0,
  warningCount: 0,
  infoCount: 0,
  distinctCodes: [],
};

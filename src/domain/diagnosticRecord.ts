/**
 * src/domain/diagnosticRecord.ts
 * REQ-MT-001: Multi-tenant diagnostic record.
 *
 * The record a fleet operator (Uber, InDrive, DiDi) or a Personal user
 * submits. It carries the three tenancy fields the ingestion endpoint
 * requires: user_id, org_id (default "Personal"), and vin.
 *
 * This is separate from the existing token-based diagnostic pipeline; it
 * is the simple, org-scoped ingestion the fleet feature asked for.
 */

export interface DiagnosticRecord {
  /** Server-generated id, so retries do not collide. */
  readonly recordId: string;
  readonly userId: string;
  /** Tenant. Defaults to "Personal" when the caller omits it. */
  readonly orgId: string;
  readonly vin: string;
  readonly dtcs: readonly string[];
  /** ISO 8601 timestamp the event occurred (from the client). */
  readonly timestamp: string;
  /** ISO 8601 timestamp the server stored it. */
  readonly recordedAt: string;
}

export const DEFAULT_ORG_ID = 'Personal';

/**
 * src/services/diagnosticRecordService.ts
 * REQ-MT-002: Ingest + fetch multi-tenant diagnostic records.
 *
 * - parseDiagnosticBody: validates the incoming JSON, defaults org_id to
 *   "Personal", and rejects malformed input with a 400.
 * - ingest: stores the record.
 * - metricsForOrg: returns records filtered STRICTLY by org_id — one
 *   tenant can never read another tenant's data.
 *
 * Storage is an in-process Map for the MVP (matches the deployed memory
 * store). Swapping to Firestore later means implementing the same three
 * methods against a collection; nothing else changes.
 */

import { randomUUID } from 'node:crypto';

import {
  DEFAULT_ORG_ID,
  type DiagnosticRecord,
} from '../domain/diagnosticRecord';
import { BadRequestError } from '../domain/errors';

// Same DTC shape the rest of the platform enforces.
const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;
const MAX_PAGE = 500;

export interface DiagnosticSubmission {
  readonly userId: string;
  readonly orgId: string;
  readonly vin: string;
  readonly dtcs: string[];
  readonly timestamp: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * REQ-MT-003: validate the ingestion body. Throws BadRequestError (400) on
 * any violation. Defaults org_id to "Personal" when missing or blank.
 */
export function parseDiagnosticBody(body: unknown): DiagnosticSubmission {
  if (!isRecord(body)) {
    throw new BadRequestError('Body must be a JSON object.');
  }

  const userId = body.user_id;
  if (typeof userId !== 'string' || userId.trim().length === 0) {
    throw new BadRequestError('"user_id" is required.');
  }

  // org_id is optional -> default to "Personal".
  let orgId = DEFAULT_ORG_ID;
  if (body.org_id !== undefined && body.org_id !== null) {
    if (typeof body.org_id !== 'string') {
      throw new BadRequestError('"org_id" must be a string.');
    }
    const trimmed = body.org_id.trim();
    if (trimmed.length > 0) orgId = trimmed;
  }

  const vin = body.vin;
  if (typeof vin !== 'string' || vin.trim().length === 0) {
    throw new BadRequestError('"vin" is required.');
  }

  if (!Array.isArray(body.dtcs) || body.dtcs.length === 0) {
    throw new BadRequestError('"dtcs" must be a non-empty array.');
  }
  const dtcs: string[] = [];
  for (const raw of body.dtcs) {
    if (typeof raw !== 'string' || !DTC_PATTERN.test(raw.toUpperCase())) {
      throw new BadRequestError(`Malformed DTC code: "${String(raw)}"`);
    }
    dtcs.push(raw.toUpperCase());
  }

  // timestamp is optional; default to now, but validate if provided.
  let timestamp = new Date().toISOString();
  if (body.timestamp !== undefined && body.timestamp !== null) {
    if (
      typeof body.timestamp !== 'string' ||
      Number.isNaN(Date.parse(body.timestamp))
    ) {
      throw new BadRequestError('"timestamp" must be an ISO 8601 string.');
    }
    timestamp = body.timestamp;
  }

  return { userId: userId.trim(), orgId, vin: vin.trim(), dtcs, timestamp };
}

export class DiagnosticRecordService {
  // orgId -> records for that tenant. Keying by org makes the strict
  // per-tenant fetch a direct lookup and keeps tenants isolated.
  private readonly byOrg = new Map<string, DiagnosticRecord[]>();

  async ingest(submission: DiagnosticSubmission): Promise<DiagnosticRecord> {
    const record: DiagnosticRecord = {
      recordId: randomUUID(),
      userId: submission.userId,
      orgId: submission.orgId,
      vin: submission.vin,
      dtcs: submission.dtcs,
      timestamp: submission.timestamp,
      recordedAt: new Date().toISOString(),
    };

    const list = this.byOrg.get(record.orgId) ?? [];
    list.push(record);
    list.sort((a, b) => b.timestamp.localeCompare(a.timestamp)); // newest first
    this.byOrg.set(record.orgId, list);

    return record;
  }

  /**
   * REQ-MT-004: records for ONE org only. A tenant asking for "Uber" can
   * never receive "InDrive" data — the map is keyed by org and nothing
   * merges across keys.
   */
  async metricsForOrg(
    orgId: string,
    limit = 100,
  ): Promise<DiagnosticRecord[]> {
    const capped = Math.min(Math.max(limit, 1), MAX_PAGE);
    return (this.byOrg.get(orgId) ?? []).slice(0, capped);
  }
}

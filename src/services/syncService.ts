/**
 * src/services/syncService.ts
 *
 * REQ-SYNC-011: Drains the mobile app's durable offline queue.
 *
 * Critical correctness note: the mobile SyncEngine deletes any item it
 * receives an ack for — accepted true OR false. So an ack is a
 * "stop retrying this" signal, not "it was good". We therefore only
 * ack items we have definitively resolved. Anything we could not
 * resolve is left UNACKED so the phone keeps it queued and retries.
 *
 * Duplicates (retried after a lost ack) return accepted:true, because
 * the work was in fact committed on a previous attempt.
 */

import type { SyncAck, SyncItem } from '../domain/types';
import { parseAcpMessage, AcpValidationError } from '../protocol/acp';
import type { AutoMindRepository } from '../repositories/types';
import { envelopeIdempotencyKey } from './diagnosisService';
import type { DiagnosisRunner } from './diagnosticPipeline';
import { parseTripSubmission, type TripService } from './tripService';
import { BadRequestError } from '../domain/errors';

export const SUPPORTED_KINDS = ['acp_diagnostic', 'trip_record'] as const;

export class SyncService {
  constructor(
    private readonly repo: AutoMindRepository,
    /**
     * REQ-RULES-005: accepts DiagnosisService or DiagnosticPipeline.
     * Injecting the pipeline means items drained from the offline queue
     * also evaluate rules and fire notifications, exactly as live scans do.
     */
    private readonly diagnosis: DiagnosisRunner,
    /**
     * REQ-TRIP-005: optional. When present, the offline queue can carry
     * kind='trip_record' items: { vehicleToken, ...TripSubmission }.
     * Idempotent via the trip's derived id, so lost acks are safe.
     */
    private readonly trips?: TripService,
  ) {}

  async ingest(items: readonly SyncItem[]): Promise<SyncAck[]> {
    const acks: SyncAck[] = [];

    for (const item of items) {
      try {
        if (!SUPPORTED_KINDS.includes(item.kind as 'acp_diagnostic')) {
          // Permanently unprocessable: ack so the phone stops retrying
          // forever, but mark it rejected for observability.
          acks.push({
            clientId: item.clientId,
            accepted: false,
            reason: `Unsupported kind "${item.kind}"`,
          });
          continue;
        }

        if (item.kind === 'trip_record') {
          if (!this.trips) {
            acks.push({
              clientId: item.clientId,
              accepted: false,
              reason: 'Trip ingestion not enabled on this deployment.',
            });
            continue;
          }
          const payload = item.payload;
          if (
            typeof payload !== 'object' || payload === null ||
            typeof (payload as Record<string, unknown>).vehicleToken !== 'string'
          ) {
            acks.push({
              clientId: item.clientId,
              accepted: false,
              reason: 'trip_record payload needs "vehicleToken".',
            });
            continue;
          }
          try {
            const token = (payload as Record<string, unknown>).vehicleToken as string;
            const submission = parseTripSubmission(payload);
            const result = await this.trips.ingest(token, submission);
            acks.push({
              clientId: item.clientId,
              accepted: true,
              ...(result.duplicate ? { reason: 'duplicate' } : {}),
            });
          } catch (err) {
            if (err instanceof BadRequestError) {
              // Permanently malformed: ack it away so the phone stops.
              acks.push({ clientId: item.clientId, accepted: false, reason: err.message });
            }
            // else: transient -> no ack, stays queued (same contract as diagnostics)
          }
          continue;
        }

        const envelope = parseAcpMessage(item.payload);
        const key = envelopeIdempotencyKey(envelope);

        if (await this.repo.hasProcessed(key)) {
          // Committed on an earlier attempt whose ack never landed.
          acks.push({
            clientId: item.clientId,
            accepted: true,
            reason: 'duplicate',
          });
          continue;
        }

        await this.diagnosis.analyze(envelope);
        acks.push({ clientId: item.clientId, accepted: true });
      } catch (err) {
        if (err instanceof AcpValidationError) {
          // Malformed payload will never succeed. Ack it away.
          acks.push({
            clientId: item.clientId,
            accepted: false,
            reason: err.message,
          });
          continue;
        }

        // Transient failure (DB down, network). Do NOT ack — leaving the
        // item unacked keeps it in the phone's queue for the next retry.
        console.error(
          `[SyncService] transient failure on clientId=${item.clientId}:`,
          (err as Error).message,
        );
      }
    }

    return acks;
  }
}

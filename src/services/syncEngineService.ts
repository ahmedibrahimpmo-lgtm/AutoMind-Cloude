/**
 * src/services/syncEngineService.ts
 * REQ-SYNC-020..022: Server-side Cloud Sync Engine (PULL channel).
 *
 * The device already PUSHES via POST /v1/sync/batch (syncService.ts).
 * This is the other half: a per-vehicle, monotonically sequenced change
 * feed the device drains with a cursor.
 *
 * Conflict resolution (REQ-SYNC-022): the platform is authoritative.
 * The feed is append-only and never rewritten, so a device that replays
 * from an old cursor converges on server truth without special cases.
 */

import type { ChangeEntry, ChangeFeedPage, ChangeType } from '../domain/sync';
import type { ChangeFeedRepository } from '../repositories/platform';
import { BadRequestError } from '../domain/errors';

export const MAX_CHANGE_PAGE = 200;

export class SyncEngineService {
  constructor(private readonly repo: ChangeFeedRepository) {}

  async record(
    vehicleToken: string,
    type: ChangeType,
    payload: Record<string, unknown>,
  ): Promise<ChangeEntry> {
    return this.repo.appendChange(vehicleToken, {
      type,
      vehicleToken,
      occurredAt: new Date().toISOString(),
      payload,
    });
  }

  async changesSince(
    vehicleToken: string,
    sinceSeq: number,
    limit: number,
  ): Promise<ChangeFeedPage> {
    if (!Number.isInteger(sinceSeq) || sinceSeq < 0) {
      throw new BadRequestError('"since" must be a non-negative integer.');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_CHANGE_PAGE) {
      throw new BadRequestError(`"limit" must be 1..${MAX_CHANGE_PAGE}.`);
    }

    // Fetch one extra to detect hasMore without a second round trip.
    const rows = await this.repo.listChanges(vehicleToken, sinceSeq, limit + 1);
    const hasMore = rows.length > limit;
    const changes = hasMore ? rows.slice(0, limit) : rows;

    const last = changes[changes.length - 1];
    return {
      changes,
      cursor: last ? last.seq : sinceSeq,
      hasMore,
    };
  }
}

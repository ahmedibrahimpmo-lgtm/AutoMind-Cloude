/**
 * src/domain/sync.ts
 * REQ-SYNC-020: Server-side change feed.
 *
 * The mobile SyncEngine pushes with POST /v1/sync/batch. This is the
 * matching PULL channel: a per-vehicle, monotonically sequenced feed the
 * device drains with a cursor. Monotonic integer sequence (not a
 * timestamp) so two changes in the same millisecond can never be skipped.
 */

export type ChangeType = 'DIAGNOSTIC' | 'STATUS' | 'CONFIG';

export interface ChangeEntry {
  readonly seq: number;
  readonly type: ChangeType;
  readonly occurredAt: string;
  readonly vehicleToken: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface ChangeFeedPage {
  readonly changes: ChangeEntry[];
  /** Pass back as `since` on the next call. */
  readonly cursor: number;
  readonly hasMore: boolean;
}

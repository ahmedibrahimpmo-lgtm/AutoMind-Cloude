/**
 * src/domain/reading.ts
 * REQ-HIGHLIGHT-001: one check of the car, as the phone sent it with
 * POST /v1/vehicles/:token/today — the live readings plus the Car Health
 * score the platform computed for it. Kept per vehicle so trends can be
 * found over weeks (battery at rest, health).
 */

export interface ReadingRecord {
  /** One per vehicle per 10-minute window: repeats overwrite, never pile up. */
  readonly readingId: string;
  readonly vehicleToken: string;
  /** ISO-8601. */
  readonly at: string;
  readonly batteryVolts: number | null;
  readonly restVolts: number | null;
  readonly rpm: number | null;
  readonly coolantC: number | null;
  readonly healthScore: number | null;
}

export type HighlightLevel = 'GOOD' | 'WATCH' | 'BAD';

export type HighlightKey = 'BATTERY_REST' | 'HEALTH' | 'DRIVING' | 'FUEL';

/** One trend worth telling the driver, with the numbers behind it. */
export interface Highlight {
  readonly key: HighlightKey;
  readonly level: HighlightLevel;
  /** Short tag: "البطارية". */
  readonly tagAr: string;
  readonly tagEn: string;
  readonly tagEg: string;
  /** One sentence. */
  readonly textAr: string;
  readonly textEn: string;
  readonly textEg: string;
  /** Oldest first, at most 20 points, in [unit]. */
  readonly series: readonly number[];
  readonly unit: string;
}

/**
 * src/domain/maintenance.ts
 * REQ-MAINT-001: Maintenance (AutoMind Ecosystem: "Maintenance").
 *
 * Two record kinds:
 *   MaintenanceTask   - a template: what gets serviced and how often.
 *   ServiceRecord     - a fact: this task was done at this km on this date.
 *
 * Due-ness is DERIVED from the last ServiceRecord per task plus the
 * interval. Intervals here are GENERIC guidance, clearly flagged; real
 * per-model schedules come from licensed service data, same as DTC packs.
 */

export interface MaintenanceTask {
  readonly taskId: string;
  readonly nameAr: string;
  readonly intervalKm: number | null;
  readonly intervalMonths: number | null;
  /** true = generic engineering guidance, not a manufacturer schedule. */
  readonly genericGuidance: boolean;
}

export interface ServiceRecord {
  readonly recordId: string;
  readonly vehicleId: string;
  readonly taskId: string;
  readonly atKm: number | null;
  readonly atDate: string;
  readonly notes: string | null;
  readonly recordedAt: string;
}

export type DueState = 'OVERDUE' | 'DUE_SOON' | 'OK' | 'UNKNOWN';

export interface DueItem {
  readonly task: MaintenanceTask;
  readonly state: DueState;
  readonly lastServiceAtKm: number | null;
  readonly lastServiceAtDate: string | null;
  readonly remainingKm: number | null;
  readonly remainingDays: number | null;
  readonly noteAr: string;
}

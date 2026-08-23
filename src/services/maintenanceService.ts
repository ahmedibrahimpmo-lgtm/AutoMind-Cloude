/**
 * src/services/maintenanceService.ts
 * REQ-MAINT-003: Maintenance schedule + service history.
 *
 * The task list below is GENERIC engineering guidance (flagged as such on
 * every task and in every response note). A real per-model schedule comes
 * from licensed service data, exactly like manufacturer DTC packs, and
 * would be registered per vehicle profile.
 *
 * Due-ness is DERIVED, never guessed: last service record + interval vs
 * the current odometer/date the caller supplies. Unknown history yields
 * state=UNKNOWN, not a fabricated "OK".
 */

import { randomUUID } from 'node:crypto';

import type {
  DueItem,
  DueState,
  MaintenanceTask,
  ServiceRecord,
} from '../domain/maintenance';
import type { MaintenanceRepository } from '../repositories/platform';
import { BadRequestError } from '../domain/errors';

/** Generic intervals. genericGuidance=true on every one, deliberately. */
export const GENERIC_TASKS: readonly MaintenanceTask[] = Object.freeze([
  { taskId: 'oil_change', nameAr: 'تغيير زيت المحرك والفلتر', intervalKm: 10_000, intervalMonths: 12, genericGuidance: true },
  { taskId: 'air_filter', nameAr: 'فلتر الهواء', intervalKm: 20_000, intervalMonths: 24, genericGuidance: true },
  { taskId: 'cabin_filter', nameAr: 'فلتر التكييف', intervalKm: 20_000, intervalMonths: 24, genericGuidance: true },
  { taskId: 'brake_inspection', nameAr: 'فحص الفرامل والتيل', intervalKm: 20_000, intervalMonths: 12, genericGuidance: true },
  { taskId: 'coolant', nameAr: 'سائل التبريد', intervalKm: 40_000, intervalMonths: 24, genericGuidance: true },
  { taskId: 'spark_plugs', nameAr: 'البواجي', intervalKm: 40_000, intervalMonths: null, genericGuidance: true },
  { taskId: 'brake_fluid', nameAr: 'زيت الفرامل', intervalKm: null, intervalMonths: 24, genericGuidance: true },
  { taskId: 'transmission_fluid', nameAr: 'زيت ناقل الحركة', intervalKm: 60_000, intervalMonths: null, genericGuidance: true },
]);

const DUE_SOON_KM = 1_000;
const DUE_SOON_DAYS = 30;
const MS_PER_DAY = 86_400_000;

export class MaintenanceService {
  constructor(private readonly repo: MaintenanceRepository) {}

  get tasks(): readonly MaintenanceTask[] {
    return GENERIC_TASKS;
  }

  taskById(taskId: string): MaintenanceTask | undefined {
    return GENERIC_TASKS.find((t) => t.taskId === taskId);
  }

  async recordService(
    vehicleId: string,
    taskId: string,
    atKm: number | null,
    atDate: string,
    notes: string | null,
  ): Promise<ServiceRecord> {
    if (!this.taskById(taskId)) {
      throw new BadRequestError(
        `Unknown taskId "${taskId}". Valid: ${GENERIC_TASKS.map((t) => t.taskId).join(', ')}`,
      );
    }
    if (Number.isNaN(Date.parse(atDate))) {
      throw new BadRequestError('"atDate" must be an ISO date.');
    }
    if (atKm !== null && (!Number.isFinite(atKm) || atKm < 0)) {
      throw new BadRequestError('"atKm" must be a non-negative number.');
    }

    const record: ServiceRecord = {
      recordId: randomUUID(),
      vehicleId,
      taskId,
      atKm,
      atDate,
      notes: notes?.trim() || null,
      recordedAt: new Date().toISOString(),
    };
    await this.repo.saveServiceRecord(record);
    return record;
  }

  async history(vehicleId: string, limit: number): Promise<ServiceRecord[]> {
    return this.repo.listServiceRecords(vehicleId, Math.min(Math.max(limit, 1), 100));
  }

  /**
   * REQ-MAINT-004: derive due state per task.
   * currentKm null = odometer unknown; km-based checks become UNKNOWN.
   */
  async upcoming(vehicleId: string, currentKm: number | null): Promise<DueItem[]> {
    const records = await this.repo.listServiceRecords(vehicleId, 200);
    const now = Date.now();
    const items: DueItem[] = [];

    for (const task of GENERIC_TASKS) {
      const last = records.find((r) => r.taskId === task.taskId) ?? null;

      let remainingKm: number | null = null;
      let remainingDays: number | null = null;

      if (task.intervalKm !== null && last?.atKm != null && currentKm !== null) {
        remainingKm = last.atKm + task.intervalKm - currentKm;
      }
      if (task.intervalMonths !== null && last !== null) {
        const dueAt =
          Date.parse(last.atDate) + task.intervalMonths * 30.44 * MS_PER_DAY;
        remainingDays = Math.round((dueAt - now) / MS_PER_DAY);
      }

      let state: DueState;
      let noteAr: string;

      if (last === null) {
        state = 'UNKNOWN';
        noteAr = 'لا يوجد سجل سابق لهذه الصيانة؛ يُنصح بالفحص لتحديد الحالة.';
      } else if (
        (remainingKm !== null && remainingKm <= 0) ||
        (remainingDays !== null && remainingDays <= 0)
      ) {
        state = 'OVERDUE';
        noteAr = 'تجاوزت موعد هذه الصيانة وفقاً للفترات الاسترشادية العامة.';
      } else if (
        (remainingKm !== null && remainingKm <= DUE_SOON_KM) ||
        (remainingDays !== null && remainingDays <= DUE_SOON_DAYS)
      ) {
        state = 'DUE_SOON';
        noteAr = 'اقترب موعد هذه الصيانة.';
      } else if (remainingKm === null && remainingDays === null) {
        state = 'UNKNOWN';
        noteAr = 'لا يمكن حساب الاستحقاق بدون قراءة عداد حديثة.';
      } else {
        state = 'OK';
        noteAr = 'ضمن الفترة الاسترشادية.';
      }

      items.push({
        task,
        state,
        lastServiceAtKm: last?.atKm ?? null,
        lastServiceAtDate: last?.atDate ?? null,
        remainingKm,
        remainingDays,
        noteAr,
      });
    }

    const rank: Record<DueState, number> = { OVERDUE: 0, DUE_SOON: 1, UNKNOWN: 2, OK: 3 };
    items.sort((a, b) => rank[a.state] - rank[b.state]);
    return items;
  }
}

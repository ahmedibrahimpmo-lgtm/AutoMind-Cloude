/**
 * src/domain/canTopology.ts
 * REQ-CAN-001: The CAN bus as a dependency graph.
 *
 * A DTC is never just a string. It belongs to a MODULE, and modules
 * depend on each other over the bus. When the ECM goes silent, the TCM
 * and the instrument cluster do not "have faults" — they are *starved*.
 * Telling a driver to replace a transmission module because it reported
 * P0700 while the ECM was offline is how you sell someone a part they
 * did not need.
 *
 * This file is what lets the platform tell the difference.
 */

export type ModuleId =
  | 'ECM' // engine control module
  | 'TCM' // transmission control module
  | 'ABS' // anti-lock brakes / stability
  | 'SRS' // airbags / restraints
  | 'BCM' // body control module
  | 'IPC' // instrument panel cluster
  | 'EPS' // electric power steering
  | 'UNKNOWN';

export interface CanModule {
  readonly id: ModuleId;
  readonly nameAr: string;
  readonly nameEn: string;
  /** Modules whose data this module needs to function correctly. */
  readonly dependsOn: readonly ModuleId[];
  /** Losing this module has safety consequences, not just comfort. */
  readonly safetyCritical: boolean;
  /** What the driver loses when this module is down. */
  readonly degradedFunctionAr: string;
}

/**
 * REQ-CAN-002: A conservative default topology for ISO 15765-4 passenger
 * cars. It is DEFAULT, not documented truth about any specific vehicle.
 *
 * A real per-vehicle topology comes from the same licensed service data
 * as the manufacturer DTC pack. Until that exists, this default is used
 * and the analysis says so.
 */
export const DEFAULT_OBD2_TOPOLOGY: readonly CanModule[] = Object.freeze([
  {
    id: 'ECM',
    nameAr: 'وحدة التحكم في المحرك',
    nameEn: 'Engine control module',
    dependsOn: [],
    safetyCritical: true,
    degradedFunctionAr: 'المحرك قد لا يعمل أو يدخل وضع الطوارئ',
  },
  {
    id: 'TCM',
    nameAr: 'وحدة التحكم في ناقل الحركة',
    nameEn: 'Transmission control module',
    dependsOn: ['ECM'],
    safetyCritical: false,
    degradedFunctionAr: 'نقلات خشنة أو دخول ناقل الحركة في وضع الطوارئ',
  },
  {
    id: 'ABS',
    nameAr: 'وحدة المكابح المانعة للانغلاق',
    nameEn: 'Anti-lock brake / stability module',
    dependsOn: ['ECM'],
    safetyCritical: true,
    degradedFunctionAr: 'المكابح الأساسية تعمل، لكن ABS ونظام الثبات معطّلان',
  },
  {
    id: 'SRS',
    nameAr: 'وحدة الوسائد الهوائية',
    nameEn: 'Supplemental restraint system',
    dependsOn: [],
    safetyCritical: true,
    degradedFunctionAr: 'الوسائد الهوائية قد لا تنفتح عند الاصطدام',
  },
  {
    id: 'BCM',
    nameAr: 'وحدة التحكم في جسم السيارة',
    nameEn: 'Body control module',
    dependsOn: [],
    safetyCritical: false,
    degradedFunctionAr: 'أعطال في الإضاءة أو الأقفال أو النوافذ',
  },
  {
    id: 'IPC',
    nameAr: 'لوحة العدادات',
    nameEn: 'Instrument panel cluster',
    dependsOn: ['ECM', 'TCM', 'ABS'],
    safetyCritical: false,
    degradedFunctionAr: 'قراءات العدادات قد تكون خاطئة أو مفقودة',
  },
  {
    id: 'EPS',
    nameAr: 'وحدة مقود القوة الكهربائي',
    nameEn: 'Electric power steering',
    dependsOn: ['ECM'],
    safetyCritical: true,
    degradedFunctionAr: 'ثقل مفاجئ في المقود',
  },
  {
    id: 'UNKNOWN',
    nameAr: 'وحدة غير معروفة',
    nameEn: 'Unknown module',
    dependsOn: [],
    safetyCritical: false,
    degradedFunctionAr: 'أثر غير معروف',
  },
]);

export function moduleById(
  topology: readonly CanModule[],
  id: ModuleId,
): CanModule | undefined {
  return topology.find((m) => m.id === id);
}

/**
 * REQ-CAN-003: every module that transitively depends on `offline`.
 * Cycle-safe: a visited set means a badly authored topology cannot hang
 * the request thread.
 */
export function transitiveDependents(
  topology: readonly CanModule[],
  offline: ModuleId,
): ModuleId[] {
  const result = new Set<ModuleId>();
  const queue: ModuleId[] = [offline];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;

    for (const m of topology) {
      if (m.id === current) continue;
      if (!m.dependsOn.includes(current)) continue;
      if (result.has(m.id)) continue;
      result.add(m.id);
      queue.push(m.id);
    }
  }

  return Array.from(result);
}

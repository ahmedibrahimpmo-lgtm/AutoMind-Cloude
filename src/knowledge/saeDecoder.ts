/**
 * src/knowledge/saeDecoder.ts
 *
 * REQ-CLOUD-021: Honest fallback. When a code is not in the curated
 * knowledge base, we do NOT invent a diagnosis and we do NOT return
 * "unknown". We decode what SAE J2012 structurally guarantees about
 * any well-formed code, and say plainly that the detailed entry is
 * not yet curated.
 *
 * Structure of a DTC, e.g. P0301:
 *   [0] system letter  P powertrain | C chassis | B body | U network
 *   [1] 0 or 2 = SAE generic, 1 or 3 = manufacturer specific
 *   [2] subsystem (for P-codes)
 *   [3..4] fault index
 */

import type { Severity, VehicleSystem } from '../domain/types';

export interface StructuralInference {
  readonly system: VehicleSystem;
  readonly systemAr: string;
  readonly isManufacturerSpecific: boolean;
  readonly subsystemAr: string | null;
  readonly severity: Severity;
}

const SYSTEM_MAP: Readonly<
  Record<string, { system: VehicleSystem; ar: string; severity: Severity }>
> = {
  P: { system: 'powertrain', ar: 'مجموعة نقل الحركة والمحرك', severity: 'WARNING' },
  C: { system: 'chassis', ar: 'الهيكل وأنظمة المكابح والتعليق', severity: 'CRITICAL' },
  B: { system: 'body', ar: 'أنظمة جسم السيارة والسلامة', severity: 'WARNING' },
  U: { system: 'network', ar: 'شبكة الاتصال بين وحدات التحكم', severity: 'CRITICAL' },
};

/** Third digit of a P-code identifies the subsystem (SAE J2012). */
const P_SUBSYSTEM_AR: Readonly<Record<string, string>> = {
  '0': 'قياس الوقود والهواء والتحكم الإضافي بالانبعاثات',
  '1': 'قياس الوقود والهواء',
  '2': 'دوائر بخاخات الوقود',
  '3': 'نظام الإشعال وأعطال الاحتراق',
  '4': 'أنظمة التحكم الإضافية بالانبعاثات',
  '5': 'التحكم في السرعة والرالنتي',
  '6': 'دوائر ووحدات التحكم الإلكترونية',
  '7': 'ناقل الحركة',
  '8': 'ناقل الحركة',
  '9': 'ناقل الحركة ووحدات التحكم',
  A: 'أنظمة الدفع الهجين/الكهربائي',
  B: 'أنظمة الدفع الهجين/الكهربائي',
  C: 'أنظمة الدفع الهجين/الكهربائي',
};

/**
 * Decodes structural facts guaranteed by the SAE standard.
 * Returns null when the code is not well-formed.
 */
export function decodeStructure(code: string): StructuralInference | null {
  const c = code.toUpperCase();
  if (!/^[PCBU][0-3][0-9A-F]{3}$/.test(c)) return null;

  const letter = c[0] as string;
  const secondDigit = c[1] as string;
  const thirdChar = c[2] as string;

  const entry = SYSTEM_MAP[letter];
  if (!entry) return null;

  const isManufacturerSpecific =
    secondDigit === '1' || secondDigit === '3';

  const subsystemAr =
    letter === 'P' ? P_SUBSYSTEM_AR[thirdChar] ?? null : null;

  return {
    system: entry.system,
    systemAr: entry.ar,
    isManufacturerSpecific,
    subsystemAr,
    severity: entry.severity,
  };
}

/** Builds the Arabic description for a structurally-inferred code. */
export function describeInferred(
  code: string,
  s: StructuralInference,
): { titleAr: string; descriptionAr: string; recommendedActionAr: string } {
  const origin = s.isManufacturerSpecific
    ? 'كود خاص بالشركة المصنّعة'
    : 'كود قياسي عام (SAE)';

  const subsystemLine = s.subsystemAr
    ? ` يقع العطل ضمن: ${s.subsystemAr}.`
    : '';

  return {
    titleAr: `كود عطل ${code} — ${s.systemAr}`,
    descriptionAr:
      `${origin}. تم التعرف على موقع العطل من بنية الكود، ` +
      `لكن الشرح التفصيلي لهذا الكود غير مُدرج بعد في قاعدة المعرفة.${subsystemLine} ` +
      'المعلومات المعروضة مستنتجة من المعيار القياسي ولم يتم تخمين أي تفاصيل إضافية.',
    recommendedActionAr: s.isManufacturerSpecific
      ? 'هذا الكود يعتمد على الشركة المصنّعة. راجع دليل الصيانة الخاص بطراز سيارتك أو فنياً معتمداً.'
      : 'راجع فنياً مختصاً لتشخيص هذا الكود بدقة باستخدام جهاز فحص متقدم.',
  };
}

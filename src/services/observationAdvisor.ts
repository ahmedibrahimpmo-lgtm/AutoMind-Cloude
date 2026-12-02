/**
 * src/services/observationAdvisor.ts
 * REQ-OBS-001: Expert findings from what the gateway observed beyond the
 * stored codes (ACP payload.observations): pending and permanent codes,
 * the freeze frame, per-cylinder misfire counters and readiness monitors.
 *
 * GP-1: the phone measures and decodes (SAE units only); this module is
 * where those measurements become advice. Pure function, no I/O.
 *
 * Thresholds are the ones a workshop uses:
 *   - fuel trim beyond ±10 % (short + long) = the ECU is compensating;
 *     beyond ±25 % it has run out of authority (P0171/P0172 territory)
 *   - misfire concentrated in one cylinder = a component of that
 *     cylinder (plug, coil, injector); spread over several = a shared
 *     cause (fuel pressure, vacuum leak, MAF, timing)
 *   - coolant below 60 °C in a freeze frame = the fault happened cold
 */

export interface FreezeFrameObservation {
  readonly dtc?: string;
  /** SAE J1979 PID (hex, e.g. "0C") -> value in SAE units. */
  readonly values: Readonly<Record<string, number>>;
}

export interface MisfireObservation {
  readonly cylinder: number;
  readonly count: number;
}

export interface ReadinessObservation {
  readonly total: number;
  readonly incomplete: number;
  readonly incompleteMonitors: readonly string[];
}

export interface Observations {
  readonly pendingCodes?: readonly string[];
  readonly permanentCodes?: readonly string[];
  readonly freezeFrame?: FreezeFrameObservation;
  readonly misfire?: readonly MisfireObservation[];
  readonly readiness?: ReadinessObservation;
}

export type FindingSeverity = 'info' | 'warning' | 'critical';

export interface Finding {
  readonly kind:
    | 'pending'
    | 'permanent'
    | 'freeze_frame'
    | 'misfire'
    | 'readiness'
    | 'fuel_trim';
  readonly severity: FindingSeverity;
  readonly titleAr: string;
  readonly detailAr: string;
}

const DTC = /^[PCBU][0-9A-F]{4}$/;

function codes(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const c of v) {
    if (typeof c === 'string' && DTC.test(c.trim().toUpperCase())) {
      out.push(c.trim().toUpperCase());
    }
  }
  return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Lenient parse: an invalid part is dropped, never a 400 — observations
 * are optional extras and must not block a diagnosis.
 */
export function parseObservations(v: unknown): Observations | undefined {
  if (!isRecord(v)) return undefined;
  let freezeFrame: FreezeFrameObservation | undefined;
  if (isRecord(v.freezeFrame) && isRecord(v.freezeFrame.values)) {
    const values: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.freezeFrame.values)) {
      if (/^[0-9A-F]{2}$/i.test(k) && typeof n === 'number' && Number.isFinite(n)) {
        values[k.toUpperCase()] = n;
      }
    }
    const dtc = typeof v.freezeFrame.dtc === 'string' &&
      DTC.test(v.freezeFrame.dtc.toUpperCase())
      ? v.freezeFrame.dtc.toUpperCase()
      : undefined;
    freezeFrame = { dtc, values };
  }
  let misfire: MisfireObservation[] | undefined;
  if (Array.isArray(v.misfire)) {
    misfire = v.misfire
      .filter(isRecord)
      .filter((m) => Number.isInteger(m.cylinder) && Number.isInteger(m.count))
      .map((m) => ({ cylinder: m.cylinder as number, count: m.count as number }))
      .filter((m) => m.cylinder >= 1 && m.cylinder <= 16 && m.count >= 0);
  }
  let readiness: ReadinessObservation | undefined;
  if (isRecord(v.readiness) &&
      Number.isInteger(v.readiness.total) &&
      Number.isInteger(v.readiness.incomplete)) {
    readiness = {
      total: v.readiness.total as number,
      incomplete: v.readiness.incomplete as number,
      incompleteMonitors: Array.isArray(v.readiness.incompleteMonitors)
        ? v.readiness.incompleteMonitors.filter((s): s is string => typeof s === 'string')
        : [],
    };
  }
  return {
    pendingCodes: codes(v.pendingCodes),
    permanentCodes: codes(v.permanentCodes),
    freezeFrame,
    misfire,
    readiness,
  };
}

const MONITOR_AR: Record<string, string> = {
  catalyst: 'الكتاليست',
  heated_cat: 'تسخين الكتاليست',
  evap: 'أبخرة الوقود',
  secondary_air: 'الهواء الثانوي',
  o2: 'حساسات الأكسجين',
  o2_heater: 'سخان حساس الأكسجين',
  egr: 'EGR',
  misfire: 'احتراق السلندرات',
  fuel: 'نظام الوقود',
  components: 'المكونات الشاملة',
  nmhc: 'كتاليست الهيدروكربونات',
  nox: 'NOx/SCR',
  boost: 'ضغط التيربو',
  egs: 'حساس العادم',
  pm: 'فلتر DPF',
};

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function adviseObservations(
  obs: Observations | undefined,
  storedCodes: readonly string[],
): Finding[] {
  if (!obs) return [];
  const stored = new Set(storedCodes.map((c) => c.toUpperCase()));
  const out: Finding[] = [];

  // 1. Misfire per cylinder — the most actionable number a scan can give.
  const misfire = (obs.misfire ?? []).filter((m) => m.count > 0);
  if (misfire.length > 0) {
    const total = misfire.reduce((s, m) => s + m.count, 0);
    const worst = [...misfire].sort((a, b) => b.count - a.count)[0]!;
    const concentrated = worst.count >= total * 0.7;
    out.push(
      concentrated
        ? {
            kind: 'misfire',
            severity: worst.count >= 20 ? 'critical' : 'warning',
            titleAr: `تقطيع مركّز في السلندر ${worst.cylinder}`,
            detailAr:
              `${worst.count} مرة من أصل ${total} في هذه الرحلة. السبب غالباً في مكوّن هذا السلندر وحده: ` +
              'ابدأ بالبوجيه، ثم بدّل الموبينة مع سلندر مجاور — إن انتقل التقطيع معها فهي العطلانة، وإن بقي فافحص البخاخ والضغط.',
          }
        : {
            kind: 'misfire',
            severity: 'warning',
            titleAr: 'تقطيع موزّع على أكثر من سلندر',
            detailAr:
              `${total} مرة على ${misfire.length} سلندرات. السبب غالباً مشترك وليس قطعة واحدة: ` +
              'ضغط الوقود، تسريب هواء بعد حساس MAF، حساس MAF متسخ، أو جودة البنزين.',
          },
    );
    if (worst.count >= 20) {
      out.push({
        kind: 'misfire',
        severity: 'critical',
        titleAr: 'خطر على الكتاليست',
        detailAr:
          'التقطيع المستمر يرسل وقوداً غير محترق إلى الكتاليست فيسخنه ويتلفه. تجنّب الأحمال العالية حتى الإصلاح.',
      });
    }
  }

  // 2. Freeze frame — the conditions at the moment the code was stored.
  const ff = obs.freezeFrame;
  if (ff && Object.keys(ff.values).length > 0) {
    const v = ff.values;
    const parts: string[] = [];
    if (v['0C'] !== undefined) parts.push(`${round(v['0C'])} دورة/دقيقة`);
    if (v['0D'] !== undefined) parts.push(`سرعة ${round(v['0D'])} كم/س`);
    if (v['04'] !== undefined) parts.push(`حمل ${round(v['04'])}%`);
    if (v['05'] !== undefined) parts.push(`حرارة المحرك ${round(v['05'])}°`);
    const hints: string[] = [];
    if (v['05'] !== undefined && v['05'] < 60) {
      hints.push('حدث والمحرك بارد — أعطال البرودة تشير غالباً للبوجيهات أو حساس الحرارة أو تسريب هواء يغلق عند التمدد.');
    }
    if (v['04'] !== undefined && v['04'] >= 70) {
      hints.push('حدث تحت حمل عالٍ — افحص الإشعال (موبينة/بوجيه) وضغط الوقود عند التسارع.');
    } else if (v['0C'] !== undefined && v['0C'] < 1000 && (v['0D'] ?? 0) === 0) {
      hints.push('حدث في السلانسيه — افحص تسريب الهواء وحساس الثروتل ونظافة البوابة.');
    }
    out.push({
      kind: 'freeze_frame',
      severity: 'info',
      titleAr: ff.dtc ? `ظروف تسجيل ${ff.dtc}` : 'ظروف تسجيل العطل',
      detailAr: [parts.join('، '), ...hints].filter((s) => s.length > 0).join(' '),
    });

    // 3. Fuel trims in the frame: is the ECU compensating?
    const trim = (s?: number, l?: number) =>
      s === undefined && l === undefined ? undefined : (s ?? 0) + (l ?? 0);
    const b1 = trim(v['06'], v['07']);
    const b2 = trim(v['08'], v['09']);
    const worstTrim = [b1, b2]
      .filter((t): t is number => t !== undefined)
      .sort((a, b) => Math.abs(b) - Math.abs(a))[0];
    if (worstTrim !== undefined && Math.abs(worstTrim) > 10) {
      const lean = worstTrim > 0;
      out.push({
        kind: 'fuel_trim',
        severity: Math.abs(worstTrim) > 25 ? 'critical' : 'warning',
        titleAr: lean ? 'الخليط فقير (هواء زائد)' : 'الخليط غني (وقود زائد)',
        detailAr: lean
          ? `الكمبيوتر يضيف ${round(worstTrim)}% وقوداً ليعوّض. الأسباب الأشهر: تسريب هواء (خراطيم الفاكيوم، جوان المشعب)، حساس MAF متسخ، أو ضعف طرمبة البنزين/الفلتر.`
          : `الكمبيوتر ينقص ${round(-worstTrim)}% من الوقود. الأسباب الأشهر: بخاخ يسرّب، منظم ضغط وقود، فلتر هواء مسدود، أو حساس أكسجين معطل.`,
      });
    }
  }

  // 4. Pending codes not (yet) stored.
  const pending = (obs.pendingCodes ?? []).filter((c) => !stored.has(c));
  if (pending.length > 0) {
    out.push({
      kind: 'pending',
      severity: 'warning',
      titleAr: `أكواد معلّقة: ${pending.join('، ')}`,
      detailAr:
        'اكتُشفت مرة ولم تتأكد بعد. إن ظهرت في رحلتين متتاليتين ستضيء لمبة العطل. لا تمسح الأكواد الآن — المسح يخفي هذا الإنذار المبكر.',
    });
  }

  // 5. Permanent codes: has the repair been verified?
  const permanent = obs.permanentCodes ?? [];
  const lingering = permanent.filter((c) => !stored.has(c));
  if (lingering.length > 0) {
    out.push({
      kind: 'permanent',
      severity: 'info',
      titleAr: `أكواد دائمة بانتظار التحقق: ${lingering.join('، ')}`,
      detailAr:
        'مُسحت من الأكواد المخزنة لكن الكمبيوتر لم يتأكد بعد أن الإصلاح نجح. تختفي تلقائياً بعد عدة رحلات سليمة؛ إن عادت للمخزّنة فالإصلاح لم يكتمل.',
    });
  }

  // 6. Readiness.
  const r = obs.readiness;
  if (r && r.total > 0 && r.incomplete > 0) {
    const names = r.incompleteMonitors.map((m) => MONITOR_AR[m] ?? m).join('، ');
    out.push({
      kind: 'readiness',
      severity: 'info',
      titleAr: `${r.incomplete} من ${r.total} اختبارات ذاتية لم تكتمل`,
      detailAr:
        (names ? `غير مكتمل: ${names}. ` : '') +
        'قُد يومين قيادة مختلطة (مدينة ثم طريق سريع بسرعة ثابتة 80–100 كم/س لعشر دقائق) لتكتمل. لا تذهب للفحص الفني قبلها. ' +
        'في سيارة مستعملة معروضة للبيع قد يعني ذلك أن الأكواد مُسحت مؤخراً.',
    });
  }

  return out;
}

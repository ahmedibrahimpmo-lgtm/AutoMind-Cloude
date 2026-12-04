/**
 * src/domain/improvement.ts
 * REQ-IMPROVE-001: "How do I make this better?" — a curated, reviewed
 * catalogue of improvement plans, one per fault code family and per
 * condition the platform can detect.
 *
 * Deliberately NOT generated per request by a language model: repair
 * advice that is wrong costs the driver money. Every entry here is fixed
 * text, ordered cheapest-first (what the driver can do alone, then the
 * workshop), and ends with how AutoMind verifies the fix.
 *
 * Bilingual: Arabic is the primary language, English mirrors it.
 */

export type ImproveArea = 'HEALTH' | 'READINESS' | 'STRAIN';
export type StepActor = 'DRIVER' | 'WORKSHOP' | 'APP';
export type ScoreLevel = 'GOOD' | 'WATCH' | 'BAD';

export interface ImproveStep {
  readonly ar: string;
  readonly en: string;
  readonly detailAr: string;
  readonly detailEn: string;
  readonly who: StepActor;
  /** Egyptian Arabic (REQ-L10N-EG-002); absent = use the formal Arabic. */
  readonly eg?: string;
  readonly detailEg?: string;
}

export interface TipEntry {
  readonly titleAr: string;
  readonly titleEn: string;
  readonly meaningAr: string;
  readonly meaningEn: string;
  readonly steps: readonly ImproveStep[];
  readonly verifyAr: string;
  readonly verifyEn: string;
  /** Egyptian Arabic (REQ-L10N-EG-002); absent = use the formal Arabic. */
  readonly titleEg?: string;
  readonly meaningEg?: string;
  readonly verifyEg?: string;
}

/** One concrete thing to improve, as returned to the app. */
export interface ImprovementPlan extends TipEntry {
  /** Stable id: `fault:P0420`, `cond:BATTERY_WEAK`, `maint:<taskId>`. */
  readonly id: string;
  readonly area: ImproveArea;
  readonly level: ScoreLevel;
  /** The fault code this plan addresses, when it addresses one. */
  readonly code: string | null;
  /** 1 = do first. */
  readonly priority: number;
  /** Points the area's score gains once this is fixed. */
  readonly gain: number;
}

/** Conditions the platform detects from live readings and trips. */
export type ConditionKey =
  | 'CRITICAL_FAULT'
  | 'BATTERY_WEAK'
  | 'CHARGING_LOW'
  | 'CHARGING_HIGH'
  | 'OVERHEAT'
  | 'HIGH_RPM'
  | 'HARSH_BRAKING'
  | 'HARSH_ACCEL'
  | 'IDLING'
  | 'STALE_SCAN';

const step = (
  ar: string,
  en: string,
  detailAr: string,
  detailEn: string,
  who: StepActor,
): ImproveStep => ({ ar, en, detailAr, detailEn, who });

const RESCAN = step(
  'أعد الفحص بعد 50 كم',
  'Re-scan after 50 km',
  'AutoMind يتأكد أن العطل لم يرجع ويحدّث الدرجة.',
  'AutoMind confirms the fault has not returned and updates the score.',
  'APP',
);

const VERIFY_SCAN = {
  verifyAr: 'بعد الإصلاح افحص السيارة من التطبيق؛ ستختفي الخطة إذا لم يرجع العطل.',
  verifyEn: 'After the repair, scan the car from the app; this plan disappears if the fault does not return.',
};

// ---------------------------------------------------------------------
// Specific codes (most common on the Egyptian market first).
// ---------------------------------------------------------------------

const CATALYST: TipEntry = {
  titleAr: 'الحفّاز (الشكمان) يعمل بكفاءة أقل',
  titleEn: 'Catalytic converter efficiency is low',
  meaningAr:
    'الحفّاز لا ينظّف العادم كما يجب. السيارة تمشي عادي الآن، لكن لو تُرك سيزيد الاستهلاك وقد يتلف الحفّاز.',
  meaningEn:
    'The catalytic converter is not cleaning the exhaust properly. The car drives normally for now, but left alone it raises fuel use and can ruin the converter.',
  steps: [
    step('قُد 20 دقيقة على طريق سريع', 'Drive 20 minutes on a highway',
      'يسخّن الحفّاز ويحرق الترسبات. أحياناً يختفي العطل وحده.',
      'Heats the converter and burns off deposits. Sometimes the fault clears on its own.', 'DRIVER'),
    step('افحص حساس الأكسجين الخلفي', 'Check the rear oxygen sensor',
      'أشهر سبب لهذا الكود. أرخص بكثير من تغيير الحفّاز.',
      'The most common cause of this code, and far cheaper than a new converter.', 'WORKSHOP'),
    step('افحص تسريب العادم قبل الحفّاز', 'Check for an exhaust leak before the converter',
      'صوت طقطقة عند التشغيل البارد علامة تسريب.',
      'A ticking sound on a cold start is a sign of a leak.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const LEAN: TipEntry = {
  titleAr: 'خليط الوقود فقير (هواء زيادة)',
  titleEn: 'Fuel mixture is lean (too much air)',
  meaningAr: 'المحرك يأخذ هواء أكثر من الوقود. يسبب رعشة وضعف عزم، ولو استمر يرفع حرارة المحرك.',
  meaningEn: 'The engine is getting more air than fuel. It causes rough running and weak pull, and over time raises engine temperature.',
  steps: [
    step('تأكد من غطاء فتحة الزيت وخراطيم الهواء', 'Check the oil cap and air hoses',
      'خرطوم مشروخ بعد حساس الهواء هو السبب الأشهر.',
      'A cracked hose after the air-flow sensor is the most common cause.', 'DRIVER'),
    step('نظّف حساس كمية الهواء (MAF)', 'Clean the mass air-flow sensor',
      'بسبراي مخصص فقط، بدون لمس السلك.',
      'With dedicated spray only, without touching the wire.', 'WORKSHOP'),
    step('افحص ضغط طرمبة البنزين والفلتر', 'Check fuel pump pressure and the fuel filter',
      'فلتر بنزين مسدود يقلل الوقود الواصل للمحرك.',
      'A clogged fuel filter reduces the fuel reaching the engine.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const RICH: TipEntry = {
  titleAr: 'خليط الوقود غني (بنزين زيادة)',
  titleEn: 'Fuel mixture is rich (too much fuel)',
  meaningAr: 'المحرك يحرق بنزين أكثر من اللازم. يرفع الاستهلاك ويوسّخ البوجيهات والحفّاز.',
  meaningEn: 'The engine is burning more fuel than it needs. It raises fuel use and fouls the spark plugs and converter.',
  steps: [
    step('غيّر فلتر الهواء إذا كان متسخاً', 'Replace the air filter if dirty',
      'أرخص خطوة وتحل جزءاً كبيراً من الحالات.',
      'The cheapest step, and it solves a good share of cases.', 'DRIVER'),
    step('افحص حساس الأكسجين الأمامي', 'Check the front oxygen sensor',
      'حساس بطيء يجعل الكمبيوتر يضخ وقوداً زائداً.',
      'A slow sensor makes the computer add extra fuel.', 'WORKSHOP'),
    step('افحص الرشاشات (البخاخات) ومنظم الضغط', 'Check the injectors and pressure regulator',
      'رشاش يسرّب يسبب الخليط الغني.',
      'A leaking injector causes a rich mixture.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const MISFIRE: TipEntry = {
  titleAr: 'تقطيع في الاحتراق (Misfire)',
  titleEn: 'Engine misfire',
  meaningAr:
    'سلندر أو أكثر لا يشتعل صح. تحس رعشة، والبنزين غير المحترق قد يتلف الحفّاز بسرعة. لا تضغط على المحرك حتى يُصلح.',
  meaningEn:
    'One or more cylinders are not firing properly. You feel shaking, and unburned fuel can damage the converter quickly. Go easy on the engine until it is fixed.',
  steps: [
    step('خفّف السرعة والأحمال', 'Drive gently, avoid heavy loads',
      'لا سرعات عالية ولا صعود منحدرات بحمل لحين الإصلاح.',
      'No high speeds and no loaded hill climbs until the repair.', 'DRIVER'),
    step('افحص البوجيهات والموبينة', 'Check spark plugs and ignition coils',
      'بدّل موبينة السلندر المعطّل مع سلندر سليم: لو انتقل العطل فالموبينة هي السبب.',
      'Swap the faulty cylinder\'s coil with a healthy one: if the fault moves, the coil is the cause.', 'WORKSHOP'),
    step('افحص الرشاش وضغط السلندر', 'Check the injector and cylinder compression',
      'إذا كانت البوجيه والموبينة سليمتين.',
      'If the plug and coil are both fine.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const THERMOSTAT: TipEntry = {
  titleAr: 'المحرك لا يصل لحرارة التشغيل',
  titleEn: 'Engine is not reaching operating temperature',
  meaningAr: 'غالباً البلف (الثرموستات) مفتوح دائماً. يزيد الاستهلاك ويضعف التدفئة.',
  meaningEn: 'Usually the thermostat is stuck open. It raises fuel use and weakens the heater.',
  steps: [
    step('راقب مؤشر الحرارة في التطبيق', 'Watch the temperature in the app',
      'لو بقيت تحت 80° بعد 15 دقيقة قيادة فالثرموستات مفتوح.',
      'If it stays under 80° after 15 minutes of driving, the thermostat is stuck open.', 'APP'),
    step('غيّر الثرموستات', 'Replace the thermostat',
      'قطعة رخيصة؛ يُفضل تغيير الجوان معها.',
      'An inexpensive part; replace the gasket with it.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const O2: TipEntry = {
  titleAr: 'حساس الأكسجين لا يعمل كما يجب',
  titleEn: 'Oxygen sensor is not working properly',
  meaningAr: 'الكمبيوتر يعتمد عليه لضبط البنزين. عطله يرفع الاستهلاك ويظهر أعطال حفّاز لاحقاً.',
  meaningEn: 'The computer uses it to meter fuel. A fault raises fuel use and later triggers converter faults.',
  steps: [
    step('افحص الفيشة والسلك', 'Check the connector and wiring',
      'سلك محروق من حرارة الشكمان سبب شائع ورخيص.',
      'A wire burned by exhaust heat is a common, cheap cause.', 'WORKSHOP'),
    step('غيّر الحساس إذا ثبت عطله', 'Replace the sensor if confirmed faulty',
      'استخدم حساساً مطابقاً لرقم القطعة الأصلي.',
      'Use a sensor matching the original part number.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const EVAP: TipEntry = {
  titleAr: 'تسريب في نظام أبخرة البنزين',
  titleEn: 'Fuel vapour (EVAP) system leak',
  meaningAr: 'أبخرة البنزين تتسرب. غير خطير على المحرك، وكثيراً ما يكون السبب غطاء التانك.',
  meaningEn: 'Fuel vapour is escaping. Not harmful to the engine, and the cause is often just the fuel cap.',
  steps: [
    step('اربط غطاء التانك حتى تسمع تكّة', 'Tighten the fuel cap until it clicks',
      'وتأكد من سلامة جلدته. هذا يحل أغلب الحالات مجاناً.',
      'And check its rubber seal. This fixes most cases for free.', 'DRIVER'),
    step('افحص خراطيم وعلبة الفحم (الكانستر)', 'Check the hoses and charcoal canister',
      'إذا رجع العطل بعد ربط الغطاء.',
      'If the fault returns after tightening the cap.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const VVT: TipEntry = {
  titleAr: 'توقيت عمود الكامات خارج المدى',
  titleEn: 'Camshaft timing out of range',
  meaningAr: 'نظام التوقيت المتغيّر يعتمد على الزيت. زيت قديم أو ناقص هو السبب الأشهر.',
  meaningEn: 'Variable valve timing runs on engine oil. Old or low oil is the most common cause.',
  steps: [
    step('افحص مستوى الزيت الآن', 'Check the oil level now',
      'السيارة على أرض مستوية والمحرك بارد.',
      'Car on level ground, engine cold.', 'DRIVER'),
    step('غيّر الزيت والفلتر باللزوجة الصحيحة', 'Change oil and filter with the correct viscosity',
      'اللزوجة المكتوبة في كتيّب السيارة.',
      'The viscosity listed in the owner\'s manual.', 'WORKSHOP'),
    step('افحص صمام التحكم (OCV)', 'Check the oil control valve',
      'إذا رجع العطل بعد تغيير الزيت.',
      'If the fault returns after the oil change.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const SENSOR = (
  nameAr: string,
  nameEn: string,
  effectAr: string,
  effectEn: string,
): TipEntry => ({
  titleAr: `عطل في ${nameAr}`,
  titleEn: `${nameEn} fault`,
  meaningAr: `الكمبيوتر يقرأ قيمة غير منطقية من ${nameAr}. ${effectAr}`,
  meaningEn: `The computer is reading an implausible value from the ${nameEn.toLowerCase()}. ${effectEn}`,
  steps: [
    step('افحص الفيشة والسلك', 'Check the connector and wiring',
      'فيشة مفكوكة أو صدأ سبب شائع ورخيص.',
      'A loose or corroded connector is a common, cheap cause.', 'WORKSHOP'),
    step('اختبر الحساس وغيّره إذا ثبت عطله', 'Test the sensor and replace it if faulty',
      'لا تغيّره قبل الاختبار؛ السلك قد يكون السبب.',
      'Do not replace it before testing; the wiring may be the cause.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
});

const MAF = SENSOR('حساس كمية الهواء', 'Mass air-flow sensor',
  'يسبب ضعف عزم وزيادة استهلاك.', 'It causes weak pull and higher fuel use.');
const IAT = SENSOR('حساس حرارة الهواء', 'Intake air temperature sensor',
  'تأثيره بسيط على الاستهلاك.', 'Its effect on fuel use is small.');
const ECT = SENSOR('حساس حرارة المحرك', 'Coolant temperature sensor',
  'قد يُظهر حرارة خاطئة ويشغّل المروحة في غير وقتها.',
  'It can show the wrong temperature and run the fan at the wrong time.');
const TPS = SENSOR('حساس دواسة البنزين', 'Throttle position sensor',
  'يسبب تأخر استجابة أو رعشة عند الضغط.', 'It causes delayed response or jerking on acceleration.');
const KNOCK = SENSOR('حساس الطرق (النوك)', 'Knock sensor',
  'الكمبيوتر يؤخر الشرارة احتياطاً فيقل العزم.', 'The computer retards ignition as a precaution, so power drops.');
const CRANK = SENSOR('حساس عمود الكرنك', 'Crankshaft position sensor',
  'قد تنطفئ السيارة فجأة أو لا تدور. افحصه قريباً.',
  'The car may stall suddenly or not start. Have it checked soon.');
const CAM = SENSOR('حساس عمود الكامات', 'Camshaft position sensor',
  'يسبب صعوبة دوران وضعف عزم.', 'It causes hard starting and weak pull.');
const VSS = SENSOR('حساس السرعة', 'Vehicle speed sensor',
  'قد يتوقف العداد ويتأثر تغيير السرعات.', 'The speedometer may stop and gear shifts may suffer.');

const EGR: TipEntry = {
  titleAr: 'عطل في صمام إعادة تدوير العادم (EGR)',
  titleEn: 'Exhaust gas recirculation (EGR) fault',
  meaningAr: 'الصمام مسدود بالكربون غالباً. يسبب رعشة في السلانسيه أو نوك عند التحميل.',
  meaningEn: 'The valve is usually clogged with carbon. It causes rough idle or knocking under load.',
  steps: [
    step('نظّف صمام EGR ومجراه', 'Clean the EGR valve and passage',
      'التنظيف يحل أغلب الحالات بدون تغيير.',
      'Cleaning fixes most cases without a replacement.', 'WORKSHOP'),
    step('قُد على طريق سريع بانتظام', 'Drive on a highway regularly',
      'المشاوير القصيرة فقط تراكم الكربون.',
      'Only short trips build up carbon.', 'DRIVER'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const IDLE: TipEntry = {
  titleAr: 'السلانسيه غير مستقر',
  titleEn: 'Idle speed is unstable',
  meaningAr: 'سرعة المحرك وهو واقف ليست في المدى الصحيح. غالباً بوابة البنزين متسخة.',
  meaningEn: 'Engine speed at idle is out of range. Usually the throttle body is dirty.',
  steps: [
    step('نظّف بوابة البنزين (الثروتل)', 'Clean the throttle body',
      'ثم اعمل إعادة تعلّم للسلانسيه في الورشة.',
      'Then have the idle relearn done at the workshop.', 'WORKSHOP'),
    step('افحص تسريب الهواء', 'Check for vacuum leaks',
      'صوت صفير من المحرك علامة تسريب.',
      'A whistling sound from the engine is a sign of a leak.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

const VOLTAGE_CODE: TipEntry = {
  titleAr: 'جهد كهرباء السيارة غير طبيعي',
  titleEn: 'System voltage is abnormal',
  meaningAr: 'الكمبيوتر رصد جهداً منخفضاً أو مرتفعاً. السبب عادة البطارية أو الدينامو أو أطراف الكهرباء.',
  meaningEn: 'The computer saw low or high voltage. The cause is usually the battery, the alternator or the terminals.',
  steps: [
    step('نظّف واربط أطراف البطارية', 'Clean and tighten the battery terminals',
      'صدأ أبيض أو أخضر على الأطراف يضعف الشحن.',
      'White or green corrosion on the terminals weakens charging.', 'DRIVER'),
    step('اعمل اختبار البطارية من التطبيق', 'Run the battery test in the app',
      'يقيس الجهد وقت الراحة وعند التشغيل وأثناء الدوران.',
      'Measures voltage at rest, while cranking and while running.', 'APP'),
    step('افحص الدينامو والسير', 'Check the alternator and belt',
      'إذا كان جهد الدوران أقل من 13.2 فولت.',
      'If running voltage is below 13.2 V.', 'WORKSHOP'),
  ],
  verifyAr: 'أعد اختبار البطارية؛ ستختفي الخطة عندما يصبح الجهد طبيعياً.',
  verifyEn: 'Repeat the battery test; this plan disappears once voltage is normal.',
};

const TRANSMISSION: TipEntry = {
  titleAr: 'عطل في ناقل الحركة (الفتيس)',
  titleEn: 'Transmission fault',
  meaningAr: 'كمبيوتر الفتيس سجّل عطلاً. قد يدخل وضع الحماية ويثبت على سرعة واحدة.',
  meaningEn: 'The gearbox computer logged a fault. It may enter limp mode and hold one gear.',
  steps: [
    step('افحص مستوى ولون زيت الفتيس', 'Check transmission fluid level and colour',
      'زيت داكن أو برائحة حرق يحتاج تغيير.',
      'Dark fluid or a burnt smell means it needs changing.', 'WORKSHOP'),
    step('اقرأ الأعطال من كمبيوتر الفتيس نفسه', 'Read the codes from the gearbox computer itself',
      'الفحص العميق في التطبيق يقرأ وحدة الفتيس إذا كانت السيارة تدعمه.',
      'The app\'s deep scan reads the gearbox module where the car supports it.', 'APP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

/** Exact-code entries. */
const BY_CODE: Record<string, TipEntry> = {
  P0420: CATALYST, P0421: CATALYST, P0430: CATALYST, P0431: CATALYST,
  P0171: LEAN, P0174: LEAN,
  P0172: RICH, P0175: RICH,
  P0128: THERMOSTAT,
  P0011: VVT, P0012: VVT, P0014: VVT, P0016: VVT, P0021: VVT, P0022: VVT,
  P0325: KNOCK, P0326: KNOCK, P0327: KNOCK, P0328: KNOCK, P0330: KNOCK,
  P0335: CRANK, P0336: CRANK, P0337: CRANK, P0338: CRANK, P0339: CRANK,
  P0340: CAM, P0341: CAM, P0342: CAM, P0343: CAM, P0345: CAM,
  P0505: IDLE, P0506: IDLE, P0507: IDLE,
  P0560: VOLTAGE_CODE, P0561: VOLTAGE_CODE, P0562: VOLTAGE_CODE, P0563: VOLTAGE_CODE,
};

/** Code ranges, checked after exact codes. [from, to] inclusive. */
const BY_RANGE: readonly (readonly [string, string, TipEntry])[] = [
  ['P0100', 'P0104', MAF],
  ['P0110', 'P0114', IAT],
  ['P0115', 'P0119', ECT],
  ['P0120', 'P0124', TPS],
  ['P0130', 'P0167', O2],
  ['P0300', 'P0312', MISFIRE],
  ['P0400', 'P0409', EGR],
  ['P0440', 'P0457', EVAP],
  ['P0500', 'P0503', VSS],
  ['P0700', 'P0799', TRANSMISSION],
];

const UNKNOWN_FAULT: TipEntry = {
  titleAr: 'عطل مسجّل يحتاج فحصاً',
  titleEn: 'Stored fault needs checking',
  meaningAr: 'كمبيوتر السيارة سجّل هذا العطل. التفاصيل في صفحة الفحص.',
  meaningEn: 'The car\'s computer stored this fault. Details are on the scan page.',
  steps: [
    step('اقرأ شرح العطل في صفحة الفحص', 'Read the fault explanation on the scan page',
      'فيه السبب المحتمل والإجراء المقترح.',
      'It lists the likely cause and the suggested action.', 'APP'),
    step('اعرض الكود على فني موثوق', 'Show the code to a trusted mechanic',
      'لا تغيّر قطعاً قبل التأكد من السبب.',
      'Do not replace parts before the cause is confirmed.', 'WORKSHOP'),
    RESCAN,
  ],
  ...VERIFY_SCAN,
};

/** The plan text for a fault code. Never null: unknown codes get a generic plan. */
export function tipForCode(code: string): TipEntry {
  const c = code.trim().toUpperCase();
  const exact = BY_CODE[c];
  if (exact) return exact;
  for (const [from, to, entry] of BY_RANGE) {
    if (c.length === from.length && c >= from && c <= to) return entry;
  }
  return UNKNOWN_FAULT;
}

/** True when the catalogue has a specific (non-generic) plan for the code. */
export function hasSpecificTip(code: string): boolean {
  return tipForCode(code) !== UNKNOWN_FAULT;
}

// ---------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------

export const CONDITION_TIPS: Record<ConditionKey, TipEntry> = {
  CRITICAL_FAULT: {
    titleAr: 'عطل حرج: لا تسافر بالسيارة الآن',
    titleEn: 'Critical fault: do not take the car on a trip now',
    meaningAr: 'يوجد عطل قد يضر المحرك أو سلامتك لو استمرت القيادة. المشاوير القريبة فقط حتى الإصلاح.',
    meaningEn: 'There is a fault that can damage the engine or affect your safety if you keep driving. Short local trips only until it is repaired.',
    steps: [
      step('افتح خطة إصلاح العطل الحرج', 'Open the repair plan for the critical fault',
        'تجدها في أعلى قائمة التحسين.', 'It is at the top of the improvement list.', 'APP'),
      step('اذهب للورشة اليوم', 'Go to a workshop today',
        'اعرض عليهم الكود وشرحه من التطبيق.', 'Show them the code and its explanation from the app.', 'WORKSHOP'),
    ],
    verifyAr: 'الجاهزية ترجع فور اختفاء العطل الحرج في الفحص.',
    verifyEn: 'Readiness recovers as soon as the critical fault no longer appears in a scan.',
  },
  BATTERY_WEAK: {
    titleAr: 'البطارية ضعيفة',
    titleEn: 'Battery is weak',
    meaningAr: 'جهد البطارية والمحرك مطفأ أقل من الطبيعي. قد لا تدور السيارة صباحاً، خصوصاً في البرد.',
    meaningEn: 'Battery voltage with the engine off is below normal. The car may not start in the morning, especially in cold weather.',
    steps: [
      step('قُد 30 دقيقة متواصلة', 'Drive for 30 minutes straight',
        'المشاوير القصيرة لا تكفي لشحن البطارية.', 'Short trips are not enough to charge the battery.', 'DRIVER'),
      step('نظّف واربط أطراف البطارية', 'Clean and tighten the battery terminals',
        'صدأ الأطراف يمنع الشحن الكامل.', 'Corroded terminals prevent a full charge.', 'DRIVER'),
      step('اختبر البطارية في محل بطاريات', 'Have the battery load-tested',
        'إذا كان عمرها أكثر من 3 سنوات فغالباً تحتاج تغيير.',
        'If it is more than 3 years old it most likely needs replacing.', 'WORKSHOP'),
    ],
    verifyAr: 'اعمل اختبار البطارية من التطبيق صباحاً قبل التشغيل.',
    verifyEn: 'Run the battery test in the app in the morning before starting the engine.',
  },
  CHARGING_LOW: {
    titleAr: 'الشحن ضعيف والمحرك يعمل',
    titleEn: 'Charging is low with the engine running',
    meaningAr: 'الدينامو لا يشحن كفاية. البطارية ستفرغ تدريجياً وقد تقف السيارة في الطريق.',
    meaningEn: 'The alternator is not charging enough. The battery will drain gradually and the car may stop on the road.',
    steps: [
      step('افحص سير الدينامو', 'Check the alternator belt',
        'سير مرتخٍ أو مشقوق يسبب صوت صفير وضعف شحن.', 'A loose or cracked belt squeals and undercharges.', 'WORKSHOP'),
      step('افحص الدينامو والمنظم', 'Check the alternator and regulator',
        'الجهد الطبيعي أثناء الدوران 13.5 إلى 14.7 فولت.', 'Normal running voltage is 13.5 to 14.7 V.', 'WORKSHOP'),
    ],
    verifyAr: 'أعد اختبار البطارية من التطبيق بعد الإصلاح.',
    verifyEn: 'Repeat the battery test in the app after the repair.',
  },
  CHARGING_HIGH: {
    titleAr: 'جهد الشحن مرتفع',
    titleEn: 'Charging voltage is too high',
    meaningAr: 'الدينامو يشحن أكثر من اللازم. هذا يتلف البطارية والأجهزة الكهربائية.',
    meaningEn: 'The alternator is overcharging. This damages the battery and the electronics.',
    steps: [
      step('افحص منظم الدينامو', 'Check the alternator regulator',
        'السبب الأشهر للشحن الزائد.', 'The most common cause of overcharging.', 'WORKSHOP'),
    ],
    verifyAr: 'أعد اختبار البطارية من التطبيق بعد الإصلاح.',
    verifyEn: 'Repeat the battery test in the app after the repair.',
  },
  OVERHEAT: {
    titleAr: 'حرارة المحرك مرتفعة',
    titleEn: 'Engine temperature is high',
    meaningAr: 'الحرارة فوق المدى الآمن. السخونة الزائدة قد تتلف وش السلندر. لا تفتح غطاء الردياتير والمحرك ساخن.',
    meaningEn: 'Temperature is above the safe range. Overheating can warp the cylinder head. Never open the radiator cap while the engine is hot.',
    steps: [
      step('أوقف السيارة إذا تخطت الحرارة 110°', 'Stop the car if it goes above 110°',
        'اترك المحرك يبرد 30 دقيقة.', 'Let the engine cool for 30 minutes.', 'DRIVER'),
      step('افحص مستوى المياه (المبرّد) والمحرك بارد', 'Check the coolant level with the engine cold',
        'من القربة الجانبية بين علامتي MIN و MAX.', 'In the overflow tank, between MIN and MAX.', 'DRIVER'),
      step('افحص المروحة والطرمبة والثرموستات', 'Check the fan, water pump and thermostat',
        'خصوصاً لو المروحة لا تعمل عند الوقوف.', 'Especially if the fan does not run when stopped.', 'WORKSHOP'),
    ],
    verifyAr: 'راقب الحرارة في البيانات الحية أثناء المشوار القادم.',
    verifyEn: 'Watch the temperature in live data during your next drive.',
  },
  HIGH_RPM: {
    titleAr: 'دوران عالٍ للمحرك',
    titleEn: 'High engine revs',
    meaningAr: 'وقت كثير فوق 4000 لفة يرفع الاستهلاك ويستهلك المحرك والفتيس أسرع.',
    meaningEn: 'A lot of time above 4,000 rpm raises fuel use and wears the engine and gearbox faster.',
    steps: [
      step('غيّر السرعة قبل 3000 لفة', 'Shift up before 3,000 rpm',
        'في المانيوال، أو خفّف الضغط على الدواسة في الأوتوماتيك.',
        'With a manual, or ease off the pedal with an automatic.', 'DRIVER'),
      step('تسارع بهدوء من الوقوف', 'Accelerate smoothly from a stop',
        'نصف الدواسة كافٍ في المدينة.', 'Half pedal is enough in the city.', 'DRIVER'),
    ],
    verifyAr: 'إجهاد القيادة يُحسب من كل مشوار تسجّله في التطبيق.',
    verifyEn: 'Driving strain is calculated from every trip you record in the app.',
  },
  HARSH_BRAKING: {
    titleAr: 'فرامل مفاجئة',
    titleEn: 'Harsh braking',
    meaningAr: 'الفرملة القوية المتكررة تستهلك التيل والطنابير والكاوتش أسرع.',
    meaningEn: 'Repeated hard braking wears pads, discs and tyres faster.',
    steps: [
      step('اترك مسافة أكبر من السيارة التي أمامك', 'Leave more distance to the car ahead',
        'ثانيتان على الأقل.', 'At least two seconds.', 'DRIVER'),
      step('ارفع قدمك من البنزين مبكراً', 'Lift off the accelerator earlier',
        'عند رؤية إشارة أو زحام.', 'When you see a light or traffic ahead.', 'DRIVER'),
    ],
    verifyAr: 'إجهاد القيادة يُحسب من كل مشوار تسجّله في التطبيق.',
    verifyEn: 'Driving strain is calculated from every trip you record in the app.',
  },
  HARSH_ACCEL: {
    titleAr: 'تسارع مفاجئ',
    titleEn: 'Harsh acceleration',
    meaningAr: 'الضغط الكامل على البنزين يرفع الاستهلاك ويجهد المحرك والعفشة.',
    meaningEn: 'Flooring the accelerator raises fuel use and strains the engine and suspension.',
    steps: [
      step('اضغط الدواسة تدريجياً', 'Press the pedal gradually',
        'خصوصاً والمحرك بارد في أول 5 دقائق.', 'Especially when the engine is cold in the first 5 minutes.', 'DRIVER'),
    ],
    verifyAr: 'إجهاد القيادة يُحسب من كل مشوار تسجّله في التطبيق.',
    verifyEn: 'Driving strain is calculated from every trip you record in the app.',
  },
  IDLING: {
    titleAr: 'وقوف طويل والمحرك يعمل',
    titleEn: 'Long idling',
    meaningAr: 'المحرك يعمل والسيارة واقفة يحرق بنزيناً بلا فائدة ويراكم الكربون.',
    meaningEn: 'Running the engine while parked burns fuel for nothing and builds up carbon.',
    steps: [
      step('أطفئ المحرك إذا انتظرت أكثر من دقيقة', 'Switch off if you wait more than a minute',
        'التشغيل يستهلك وقوداً أقل من دقيقة سلانسيه.', 'Restarting uses less fuel than a minute of idling.', 'DRIVER'),
    ],
    verifyAr: 'إجهاد القيادة يُحسب من كل مشوار تسجّله في التطبيق.',
    verifyEn: 'Driving strain is calculated from every trip you record in the app.',
  },
  STALE_SCAN: {
    titleAr: 'آخر فحص قديم',
    titleEn: 'Last scan is old',
    meaningAr: 'حالة السيارة قد تكون تغيّرت منذ آخر فحص.',
    meaningEn: 'The car\'s condition may have changed since the last scan.',
    steps: [
      step('افحص السيارة الآن', 'Scan the car now',
        'يستغرق أقل من دقيقة.', 'It takes less than a minute.', 'APP'),
    ],
    verifyAr: 'الدرجة تتحدث فور انتهاء الفحص.',
    verifyEn: 'The score updates as soon as the scan finishes.',
  },
};

/** A plan for maintenance that is due or overdue. */
export function tipForMaintenance(
  taskNameAr: string,
  overdue: boolean,
  noteAr: string,
): TipEntry {
  return {
    titleEg: overdue ? `صيانة متأخرة: ${taskNameAr}` : `صيانة جاية: ${taskNameAr}`,
    meaningEg: noteAr || (overdue
      ? 'تأخير الصيانة بيقصّر عمر القطع ويغلّي التصليح بعدين.'
      : 'ميعاد الصيانة دي قرّب.'),
    verifyEg: 'الخطة هتختفي أول ما تسجّل الصيانة.',
    titleAr: overdue ? `صيانة متأخرة: ${taskNameAr}` : `صيانة قريبة: ${taskNameAr}`,
    titleEn: overdue ? 'Overdue maintenance' : 'Maintenance due soon',
    meaningAr: noteAr || (overdue
      ? 'تأخير الصيانة الدورية يقصّر عمر القطع ويرفع تكلفة الإصلاح لاحقاً.'
      : 'موعد هذه الصيانة يقترب.'),
    meaningEn: overdue
      ? 'Delaying scheduled maintenance shortens part life and raises repair cost later.'
      : 'This service is coming up.',
    steps: [
      {
        ...step(`احجز ${taskNameAr}`, 'Book this service',
          'في أقرب ورشة تثق بها.', 'At the nearest workshop you trust.', 'WORKSHOP'),
        eg: `احجز ${taskNameAr}`,
        detailEg: 'في أقرب ورشة بتثق فيها.',
      },
      {
        ...step('سجّل الصيانة في التطبيق', 'Log the service in the app',
          'حتى يُحسب الموعد القادم بدقة.', 'So the next due date is calculated accurately.', 'APP'),
        eg: 'سجّل الصيانة في التطبيق',
        detailEg: 'عشان الميعاد الجاي يتحسب صح.',
      },
    ],
    verifyAr: 'تختفي الخطة فور تسجيل الصيانة.',
    verifyEn: 'This plan disappears as soon as the service is logged.',
  };
}

/**
 * src/knowledge/knowledgeBase.ts
 *
 * REQ-CLOUD-020: THE BRAIN. Per GP-1 (Platform-First), this knowledge
 * exists exactly once, here in the cloud. The mobile gateway must never
 * contain any of it.
 *
 * Codes are SAE J2012 standard (generic, second digit 0). Arabic is
 * authored technical Arabic, not machine translation.
 *
 * Severity policy:
 *   CRITICAL - risk of engine/catalyst damage, or a safety system is down
 *   WARNING  - degraded operation, fix soon, driving remains possible
 *   INFO     - emissions/comfort fault with no immediate mechanical risk
 */

import type { Severity, VehicleSystem } from '../domain/types';

export interface KnowledgeEntry {
  readonly titleAr: string;
  readonly descriptionAr: string;
  readonly severity: Severity;
  readonly recommendedActionAr: string;
  readonly system: VehicleSystem;
}

const P: VehicleSystem = 'powertrain';
const C: VehicleSystem = 'chassis';
const B: VehicleSystem = 'body';
const U: VehicleSystem = 'network';

const base: Record<string, KnowledgeEntry> = {
  // ---------------- Variable valve timing / correlation ----------------
  P0010: {
    titleAr: 'عطل في دائرة مُشغِّل توقيت عمود الكامات (المجموعة 1)',
    descriptionAr:
      'وحدة التحكم رصدت خللاً كهربائياً في ملف صمام توقيت الكامات المتغير. قد يؤدي ذلك إلى ضعف في الأداء وزيادة استهلاك الوقود.',
    severity: 'WARNING',
    recommendedActionAr:
      'افحص ملف صمام VVT وأسلاكه، وتأكد من نظافة زيت المحرك ومستواه.',
    system: P,
  },
  P0011: {
    titleAr: 'توقيت عمود الكامات متقدم أكثر من اللازم (المجموعة 1)',
    descriptionAr:
      'التوقيت الفعلي لعمود الكامات يسبق التوقيت المطلوب. السبب الأشهر هو زيت متسخ أو منخفض المستوى يعيق عمل مُشغِّل التوقيت.',
    severity: 'WARNING',
    recommendedActionAr:
      'غيّر زيت المحرك والفلتر أولاً، ثم افحص مُشغِّل ومستشعر توقيت الكامات.',
    system: P,
  },
  P0016: {
    titleAr: 'عدم تطابق بين عمود المرفق وعمود الكامات (المجموعة 1)',
    descriptionAr:
      'إشارتا عمود المرفق وعمود الكامات غير متزامنتين. قد يشير ذلك إلى تمدد جنزير التوقيت أو خلل في شداد التوقيت — وهو عطل يهدد المحرك.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'أوقف القيادة الطويلة. افحص جنزير/سير التوقيت وشدّاده فوراً قبل حدوث تلف داخلي.',
    system: P,
  },

  // ---------------- Fuel & air metering (P01xx) ----------------
  P0101: {
    titleAr: 'أداء حساس تدفق الهواء (MAF) خارج النطاق',
    descriptionAr:
      'قراءة حساس كتلة الهواء لا تتوافق مع الحِمل المتوقع للمحرك. غالباً بسبب اتساخ الحساس أو تسريب هواء بعده.',
    severity: 'WARNING',
    recommendedActionAr:
      'نظّف حساس MAF بمنظف مخصص، وافحص فلتر الهواء وخراطيم السحب بحثاً عن تسريب.',
    system: P,
  },
  P0102: {
    titleAr: 'إشارة حساس تدفق الهواء منخفضة',
    descriptionAr:
      'الجهد الوارد من حساس MAF أقل من الحد الأدنى. قد يكون الحساس متسخاً أو مفصولاً أو الأسلاك مقطوعة.',
    severity: 'WARNING',
    recommendedActionAr: 'تأكد من توصيل كابل الحساس ونظافته، ثم افحص استمرارية الأسلاك.',
    system: P,
  },
  P0103: {
    titleAr: 'إشارة حساس تدفق الهواء مرتفعة',
    descriptionAr:
      'الجهد الوارد من حساس MAF أعلى من الحد المسموح، ما يجعل الكمبيوتر يحقن وقوداً أكثر من اللازم.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس MAF وأسلاكه، وتأكد من عدم وجود قصر كهربائي.',
    system: P,
  },
  P0106: {
    titleAr: 'أداء حساس ضغط السحب (MAP) خارج النطاق',
    descriptionAr:
      'قراءة ضغط مشعب السحب غير منطقية مقارنة بسرعة المحرك وفتحة الخانق.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص خرطوم الفاكيوم الواصل للحساس بحثاً عن انسداد أو تشقق.',
    system: P,
  },
  P0113: {
    titleAr: 'إشارة حساس حرارة هواء السحب مرتفعة',
    descriptionAr:
      'حساس حرارة الهواء الداخل يرسل جهداً مرتفعاً، ما يعني حرارة منخفضة غير واقعية أو دائرة مفتوحة.',
    severity: 'INFO',
    recommendedActionAr: 'افحص موصل حساس IAT والأسلاك؛ استبدل الحساس إن لزم.',
    system: P,
  },
  P0117: {
    titleAr: 'إشارة حساس حرارة الماء منخفضة',
    descriptionAr:
      'حساس حرارة سائل التبريد يرسل جهداً منخفضاً يوحي بحرارة مرتفعة جداً. قد يسبب خلطة وقود خاطئة.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس ECT وأسلاكه، وتحقق من مستوى سائل التبريد.',
    system: P,
  },
  P0118: {
    titleAr: 'إشارة حساس حرارة الماء مرتفعة',
    descriptionAr:
      'دائرة حساس حرارة سائل التبريد مفتوحة أو مفصولة. الكمبيوتر يعمل بقيمة افتراضية ويضخ وقوداً زائداً.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص موصل الحساس والأسلاك، ثم استبدل الحساس عند الحاجة.',
    system: P,
  },
  P0121: {
    titleAr: 'أداء حساس موضع الخانق (TPS) خارج النطاق',
    descriptionAr:
      'قراءة حساس البدال/الخانق غير متوافقة مع باقي المستشعرات. يظهر عادة كتردد في الغاز أو تعثر عند التسارع.',
    severity: 'WARNING',
    recommendedActionAr: 'نظّف جسم الخانق، وافحص حساس TPS وأعد ضبطه (Relearn).',
    system: P,
  },
  P0125: {
    titleAr: 'حرارة المحرك غير كافية للدخول في الدائرة المغلقة',
    descriptionAr:
      'المحرك لا يصل لحرارة التشغيل خلال الزمن المتوقع. السبب الأشيع هو ثرموستات عالق مفتوحاً.',
    severity: 'INFO',
    recommendedActionAr: 'افحص الثرموستات وحساس حرارة الماء.',
    system: P,
  },
  P0128: {
    titleAr: 'الثرموستات لا يصل لحرارة التنظيم',
    descriptionAr:
      'حرارة المحرك تبقى أقل من المطلوب. يزيد استهلاك الوقود ويقلل كفاءة التدفئة.',
    severity: 'INFO',
    recommendedActionAr: 'استبدل الثرموستات؛ تحقق من مروحة التبريد إن كانت تعمل باستمرار.',
    system: P,
  },
  P0131: {
    titleAr: 'جهد منخفض في حساس الأكسجين (المجموعة 1 - الحساس 1)',
    descriptionAr:
      'حساس الأكسجين قبل الحفاز يقرأ خليطاً فقيراً باستمرار. قد يكون تسريب هواء أو حساس تالف.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص تسريبات الشكمان قبل الحساس، ثم اختبر الحساس نفسه.',
    system: P,
  },
  P0133: {
    titleAr: 'استجابة بطيئة من حساس الأكسجين (المجموعة 1 - الحساس 1)',
    descriptionAr:
      'الحساس يتفاعل ببطء مع تغيّر الخليط، ما يقلل دقة التحكم في الوقود ويرفع الانبعاثات.',
    severity: 'WARNING',
    recommendedActionAr: 'استبدل حساس الأكسجين الأمامي؛ الحساسات تتقادم بعد ~100 ألف كم.',
    system: P,
  },
  P0135: {
    titleAr: 'عطل في سخّان حساس الأكسجين (المجموعة 1 - الحساس 1)',
    descriptionAr:
      'دائرة تسخين حساس الأكسجين لا تعمل، فيتأخر الحساس في العمل بعد التشغيل البارد.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص فيوز ودائرة السخّان، ثم استبدل الحساس إن كان السخان مقطوعاً.',
    system: P,
  },
  P0141: {
    titleAr: 'عطل في سخّان حساس الأكسجين (المجموعة 1 - الحساس 2)',
    descriptionAr:
      'سخّان الحساس الخلفي (بعد الحفاز) لا يعمل. لا يؤثر على القيادة لكنه يفشل اختبار الانبعاثات.',
    severity: 'INFO',
    recommendedActionAr: 'افحص دائرة السخّان والفيوز؛ استبدل الحساس الخلفي عند اللزوم.',
    system: P,
  },
  P0171: {
    titleAr: 'الخليط فقير جداً (المجموعة 1)',
    descriptionAr:
      'الكمبيوتر يضيف وقوداً باستمرار لتعويض هواء زائد. الأسباب: تسريب هواء، حساس MAF متسخ، أو ضعف مضخة البنزين.',
    severity: 'WARNING',
    recommendedActionAr:
      'ابحث عن تسريب هواء بعد حساس MAF (اختبار دخان)، ونظّف الحساس، وافحص ضغط الوقود.',
    system: P,
  },
  P0172: {
    titleAr: 'الخليط غني جداً (المجموعة 1)',
    descriptionAr:
      'كمية الوقود أكبر من اللازم. قد يتلف الحفاز على المدى الطويل ويرفع الاستهلاك بشكل ملحوظ.',
    severity: 'WARNING',
    recommendedActionAr:
      'افحص منظم ضغط الوقود، البخاخات، فلتر الهواء، وحساس الأكسجين الأمامي.',
    system: P,
  },
  P0174: {
    titleAr: 'الخليط فقير جداً (المجموعة 2)',
    descriptionAr:
      'نفس مشكلة P0171 لكن على المجموعة الثانية من الأسطوانات (محركات V6/V8).',
    severity: 'WARNING',
    recommendedActionAr: 'ابحث عن تسريب هواء على المجموعة 2 وافحص ضغط الوقود.',
    system: P,
  },
  P0175: {
    titleAr: 'الخليط غني جداً (المجموعة 2)',
    descriptionAr: 'وقود زائد على المجموعة الثانية من الأسطوانات.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص البخاخات ومنظم ضغط الوقود على المجموعة 2.',
    system: P,
  },

  // ---------------- Ignition / knock / position sensors ----------------
  P0300: {
    titleAr: 'عطل احتراق عشوائي في أكثر من أسطوانة',
    descriptionAr:
      'المحرك يفقد الشرارة أو الوقود في أسطوانات متعددة. الوقود غير المحترق يدخل الشكمان ويمكن أن يتلف الحفاز بسرعة.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'قلّل القيادة. افحص البواجي وكويلات الإشعال وضغط الوقود فوراً.',
    system: P,
  },
  P0325: {
    titleAr: 'عطل في حساس الطرق (Knock Sensor 1)',
    descriptionAr:
      'حساس الطرق لا يرسل إشارة سليمة، فيقوم الكمبيوتر بتأخير التوقيت وقائياً وتفقد السيارة قوتها.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس الطرق وأسلاكه وعزم ربطه على بلوك المحرك.',
    system: P,
  },
  P0335: {
    titleAr: 'عطل في حساس وضعية عمود المرفق',
    descriptionAr:
      'الإشارة الأساسية لتحديد توقيت الإشعال والحقن مفقودة أو متقطعة. قد تتسبب في توقف المحرك المفاجئ أو رفضه الدوران.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'افحص حساس CKP وأسلاكه وترس التوقيت. لا تعتمد على السيارة في طرق سريعة قبل الإصلاح.',
    system: P,
  },
  P0340: {
    titleAr: 'عطل في حساس وضعية عمود الكامات',
    descriptionAr:
      'إشارة عمود الكامات مفقودة. قد يصعب تشغيل المحرك أو يعمل في وضع طوارئ بأداء منخفض.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس CMP وموصله؛ تحقق من توقيت المحرك.',
    system: P,
  },

  // ---------------- Auxiliary emissions (P04xx) ----------------
  P0401: {
    titleAr: 'تدفق إعادة تدوير العادم (EGR) غير كافٍ',
    descriptionAr:
      'صمام EGR أو ممراته مسدودة بالكربون، فترتفع حرارة الاحتراق وتزيد أكاسيد النيتروجين.',
    severity: 'WARNING',
    recommendedActionAr: 'نظّف صمام EGR وممرات العادم المتصلة به.',
    system: P,
  },
  P0420: {
    titleAr: 'كفاءة الحفّاز أقل من الحد المسموح (المجموعة 1)',
    descriptionAr:
      'الحفاز (الكتاليتك) لم يعد ينقّي العادم بكفاءة. غالباً نتيجة تراكم أعطال احتراق أو خليط خاطئ لفترة طويلة، وليس بالضرورة تلف الحفاز نفسه.',
    severity: 'WARNING',
    recommendedActionAr:
      'عالج أي أعطال احتراق أو خليط أولاً، وافحص حساسي الأكسجين قبل التفكير في استبدال الحفاز.',
    system: P,
  },
  P0430: {
    titleAr: 'كفاءة الحفّاز أقل من الحد المسموح (المجموعة 2)',
    descriptionAr: 'نفس مشكلة P0420 على المجموعة الثانية من الأسطوانات.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساسات الأكسجين للمجموعة 2 وعالج أسباب الخليط الخاطئ.',
    system: P,
  },
  P0442: {
    titleAr: 'تسريب صغير في نظام أبخرة الوقود (EVAP)',
    descriptionAr:
      'النظام رصد تسرباً صغيراً لأبخرة البنزين. السبب الأكثر شيوعاً على الإطلاق: غطاء خزان الوقود غير محكم.',
    severity: 'INFO',
    recommendedActionAr:
      'أحكم غلق غطاء البنزين أولاً وامسح العطل. إن عاد، افحص خراطيم EVAP وصمام التنفيس.',
    system: P,
  },
  P0446: {
    titleAr: 'عطل في دائرة صمام تنفيس نظام الأبخرة',
    descriptionAr: 'صمام التنفيس لا يستجيب كهربائياً أو ممره مسدود.',
    severity: 'INFO',
    recommendedActionAr: 'افحص صمام Vent وأسلاكه وفلتر الكربون.',
    system: P,
  },
  P0455: {
    titleAr: 'تسريب كبير في نظام أبخرة الوقود (EVAP)',
    descriptionAr:
      'تسريب واضح في نظام الأبخرة — غالباً غطاء وقود مفقود أو خرطوم مقطوع.',
    severity: 'INFO',
    recommendedActionAr: 'تأكد من وجود غطاء الوقود وإحكامه، ثم افحص خراطيم النظام.',
    system: P,
  },

  // ---------------- Speed / idle control (P05xx) ----------------
  P0500: {
    titleAr: 'عطل في حساس سرعة السيارة',
    descriptionAr:
      'إشارة سرعة السيارة مفقودة. قد يتأثر عداد السرعة وناقل الحركة الأوتوماتيكي و ABS.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس VSS وأسلاكه وموصله.',
    system: P,
  },
  P0505: {
    titleAr: 'عطل في نظام التحكم بهواء الرالنتي',
    descriptionAr:
      'المحرك لا يحافظ على سرعة تباطؤ ثابتة؛ قد يطفئ عند التوقف أو يرتفع دورانه بلا سبب.',
    severity: 'WARNING',
    recommendedActionAr: 'نظّف جسم الخانق وصمام IAC، وابحث عن تسريب هواء.',
    system: P,
  },

  // ---------------- Control module (P06xx) ----------------
  P0601: {
    titleAr: 'خطأ في ذاكرة وحدة التحكم (Checksum)',
    descriptionAr:
      'وحدة التحكم بالمحرك فشلت في التحقق من سلامة ذاكرتها الداخلية.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'أعد برمجة وحدة التحكم لدى فني مختص؛ قد تحتاج الوحدة إلى استبدال.',
    system: P,
  },

  // ---------------- Transmission (P07xx) ----------------
  P0700: {
    titleAr: 'طلب تنبيه من وحدة تحكم ناقل الحركة',
    descriptionAr:
      'وحدة ناقل الحركة سجّلت عطلاً وطلبت إضاءة لمبة المحرك. هذا الكود مؤشر عام؛ التفاصيل في أكواد الناقل نفسه.',
    severity: 'WARNING',
    recommendedActionAr:
      'اقرأ أكواد وحدة ناقل الحركة (TCM) للحصول على العطل الفعلي.',
    system: P,
  },
  P0715: {
    titleAr: 'عطل في حساس سرعة دخل ناقل الحركة',
    descriptionAr:
      'إشارة سرعة التوربين مفقودة، ما يسبب نقلات خشنة أو دخول الناقل في وضع الطوارئ.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص حساس سرعة الدخل ومستوى زيت الناقل.',
    system: P,
  },
  P0741: {
    titleAr: 'قابض محوّل العزم عالق مفتوحاً',
    descriptionAr:
      'قابض التوركن كونفرتر لا يقفل، فيرتفع الاستهلاك وتزيد حرارة الناقل.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص مستوى وجودة زيت الناقل وصمام TCC.',
    system: P,
  },

  // ---------------- Network / communication (Uxxxx) ----------------
  U0100: {
    titleAr: 'انقطاع الاتصال بوحدة التحكم في المحرك',
    descriptionAr:
      'شبكة CAN فقدت الاتصال بوحدة ECM/PCM. عطل جسيم يعطّل معظم أنظمة السيارة.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'افحص تغذية وأرضي وحدة التحكم وأسلاك شبكة CAN فوراً. لا تقُد السيارة.',
    system: U,
  },
  U0101: {
    titleAr: 'انقطاع الاتصال بوحدة تحكم ناقل الحركة',
    descriptionAr: 'لا توجد رسائل من وحدة TCM على الشبكة.',
    severity: 'CRITICAL',
    recommendedActionAr: 'افحص موصلات وحدة الناقل وأسلاك CAN والتغذية الكهربائية.',
    system: U,
  },
  U0121: {
    titleAr: 'انقطاع الاتصال بوحدة نظام المكابح (ABS)',
    descriptionAr:
      'وحدة ABS لا تتواصل مع الشبكة. أنظمة الثبات والمكابح المانعة للانغلاق معطلة.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'المكابح العادية تعمل لكن ABS/ESP معطّلان. افحص الوحدة وأسلاكها فوراً.',
    system: U,
  },
  U0155: {
    titleAr: 'انقطاع الاتصال بلوحة العدادات',
    descriptionAr: 'لوحة العدادات لا تتلقى بيانات من الشبكة.',
    severity: 'WARNING',
    recommendedActionAr: 'افحص فيوزات وموصلات لوحة العدادات وشبكة CAN.',
    system: U,
  },
};

/** Cylinder-indexed misfires: P0301..P0312 (SAE defines up to 12). */
function buildMisfires(): Record<string, KnowledgeEntry> {
  const out: Record<string, KnowledgeEntry> = {};
  for (let cyl = 1; cyl <= 12; cyl++) {
    const code = `P${(300 + cyl).toString().padStart(4, '0')}`;
    out[code] = {
      titleAr: `عطل في احتراق الأسطوانة رقم ${cyl}`,
      descriptionAr:
        `الأسطوانة ${cyl} تفقد الاحتراق. الوقود غير المحترق يمر إلى الشكمان ` +
        'ويمكن أن يتلف الحفّاز خلال وقت قصير إذا استمرت القيادة.',
      severity: 'CRITICAL',
      recommendedActionAr:
        `افحص بوجية وكويل الأسطوانة ${cyl}، ثم البخاخ وضغط الانضغاط. ` +
        'تجنّب القيادة الطويلة حتى الإصلاح.',
      system: P,
    };
  }
  return out;
}

/** Injector circuit faults: P0201..P0212. */
function buildInjectors(): Record<string, KnowledgeEntry> {
  const out: Record<string, KnowledgeEntry> = {};
  for (let cyl = 1; cyl <= 12; cyl++) {
    const code = `P${(200 + cyl).toString().padStart(4, '0')}`;
    out[code] = {
      titleAr: `عطل في دائرة بخاخ الأسطوانة رقم ${cyl}`,
      descriptionAr:
        `وحدة التحكم رصدت خللاً كهربائياً في دائرة بخاخ الأسطوانة ${cyl}.`,
      severity: 'WARNING',
      recommendedActionAr:
        `افحص موصل وأسلاك بخاخ الأسطوانة ${cyl} وقِس مقاومة ملف البخاخ.`,
      system: P,
    };
  }
  return out;
}

/** ABS wheel speed sensors: C0035 / C0040 / C0045 / C0050. */
function buildWheelSpeed(): Record<string, KnowledgeEntry> {
  const wheels: ReadonlyArray<readonly [string, string]> = [
    ['C0035', 'الأمامية اليسرى'],
    ['C0040', 'الأمامية اليمنى'],
    ['C0045', 'الخلفية اليسرى'],
    ['C0050', 'الخلفية اليمنى'],
  ];
  const out: Record<string, KnowledgeEntry> = {};
  for (const [code, wheelAr] of wheels) {
    out[code] = {
      titleAr: `عطل في حساس سرعة العجلة ${wheelAr}`,
      descriptionAr:
        `حساس سرعة العجلة ${wheelAr} لا يرسل إشارة صحيحة. نظام ABS ` +
        'ونظام الثبات قد يتوقفان عن العمل.',
      severity: 'CRITICAL',
      recommendedActionAr:
        `افحص حساس العجلة ${wheelAr} وأسلاكه وحلقة الترس المغناطيسية. ` +
        'المكابح الأساسية تعمل لكن بدون ABS.',
      system: C,
    };
  }
  return out;
}

const airbag: Record<string, KnowledgeEntry> = {
  B0001: {
    titleAr: 'عطل في دائرة تفجير وسادة السائق الهوائية',
    descriptionAr:
      'نظام الوسائد الهوائية رصد خللاً في دائرة وسادة السائق. الوسادة قد لا تنفتح عند الحادث.',
    severity: 'CRITICAL',
    recommendedActionAr:
      'توجّه لمركز صيانة معتمد فوراً. لا تحاول فك أجزاء نظام الوسائد بنفسك.',
    system: B,
  },
  B0010: {
    titleAr: 'عطل في دائرة تفجير وسادة الراكب الهوائية',
    descriptionAr:
      'خلل في دائرة وسادة الراكب الأمامي؛ قد لا تعمل عند الاصطدام.',
    severity: 'CRITICAL',
    recommendedActionAr: 'افحص النظام لدى مركز معتمد فوراً.',
    system: B,
  },
};

/** REQ-CLOUD-020: the assembled knowledge base. */
export const KNOWLEDGE_BASE: Readonly<Record<string, KnowledgeEntry>> =
  Object.freeze({
    ...base,
    ...buildMisfires(),
    ...buildInjectors(),
    ...buildWheelSpeed(),
    ...airbag,
  });

export function lookup(code: string): KnowledgeEntry | undefined {
  return KNOWLEDGE_BASE[code.toUpperCase()];
}

export const KNOWLEDGE_BASE_SIZE = Object.keys(KNOWLEDGE_BASE).length;

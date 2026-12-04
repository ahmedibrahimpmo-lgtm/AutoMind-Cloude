/*
 * AutoMind Fleet — company & owner dashboard (REQ-FLEETDASH-007/008).
 *
 * Plain JS, no dependencies, no external requests (strict CSP: own
 * scripts, styles and fonts only). Every figure comes from the platform
 * API with the signed-in key. All text goes in through textContent /
 * createTextNode — never innerHTML — so nothing a vehicle or a company
 * name contains can inject markup. Inline styles are set through the
 * CSSOM (el.style), which CSP allows.
 *
 * Routes (hash):  #/companies (owner) · #/overview · #/repair · #/cars
 *                 · #/faults · #/fleets · #/car/<vehicleId>
 */
(function () {
  'use strict';

  // ================================================================ i18n
  const T = {
    ar: {
      login_tag: 'كل سيارات شركتك، وحالتها الآن، في شاشة واحدة.',
      login_p1: 'السيارات التي تحتاج إصلاحاً فورياً أولاً', login_p2: 'الأعطال المنتشرة في الأسطول بالعربي', login_p3: 'كل أسطول وكل مستودع على حدة',
      signin_title: 'تسجيل الدخول', signin_hint: 'أدخل مفتاح الدخول الخاص بشركتك.', key_label: 'مفتاح الدخول',
      key_required: 'أدخل مفتاح الدخول.', remember: 'تذكّرني على هذا الجهاز', signin: 'دخول',
      lang_switch: 'English', theme_switch: 'الوضع الفاتح', theme_switch_dark: 'الوضع الداكن',
      signout: 'خروج', refresh: 'تحديث', close: 'إغلاق', add_cars: 'إضافة سيارات', add: 'إضافة',
      search_ph: 'ابحث برقم الشاسيه أو الموديل أو كود العطل…',
      footnote: 'التقييم من آخر فحص لكل سيارة (الأعطال فقط). تُحدَّث الأرقام كل دقيقة على الأكثر.',
      fleet: 'الأسطول', vins: 'أرقام الشاسيه (VIN) — رقم في كل سطر',
      enroll_hint: 'السيارات المسجّلة تنضم فوراً، والباقي ينضم تلقائياً عند أول اتصال بالتطبيق.',
      n_companies: 'كل الشركات', n_overview: 'نظرة عامة', n_repair: 'تحتاج إصلاح', n_cars: 'كل السيارات',
      n_faults: 'الأعطال', n_fleets: 'الأساطيل والموديلات', n_sect_fleet: 'الأسطول', n_sect_platform: 'المنصة', n_home: 'الرئيسية',
      company: 'الشركة', viewing: 'تعرض الآن', role_org_admin: 'مدير الشركة', role_fleet_manager: 'مدير أسطول',
      role_fleet_viewer: 'مشاهد', role_maintenance_manager: 'صيانة', role_platform_owner: 'مالك المنصة',
      hello_m: 'صباح الخير', hello_e: 'مساء الخير', hello_sub: 'هذه حالة أسطولك الآن',
      k_total: 'إجمالي السيارات', k_repair: 'تحتاج إصلاح فوري', k_attention: 'تحتاج متابعة', k_ok: 'سليمة',
      k_nodata: 'بدون فحص', k_stale: 'صامتة +7 أيام', k_avg: 'متوسط الصحة', k_km: 'كم مسجّلة',
      k_fuel: 'متوسط الاستهلاك', k_pending: 'بانتظار أول اتصال', k_share: 'من الأسطول', k_scanned: 'تم فحصها',
      health_mix: 'توزيع صحة الأسطول', repair_queue: 'طابور الإصلاح', see_all: 'عرض الكل',
      top_faults: 'الأعطال الأكثر انتشاراً', top_faults_hint: 'عدد السيارات التي بها العطل الآن',
      fleets: 'الأساطيل', models: 'الموديلات', cars_n: 'سيارة', repairs_n: 'إصلاح', silent_n: 'صامتة',
      b_EXCELLENT: 'ممتازة', b_GOOD: 'جيدة', b_NEEDS_ATTENTION: 'تحتاج انتباه', b_CRITICAL: 'حرجة', b_NO_DATA: 'بدون بيانات',
      p_all: 'الكل', p_repair: 'إصلاح فوري', p_attention: 'متابعة', p_nodata: 'بدون فحص', p_ok: 'سليمة',
      all_fleets: 'كل الأساطيل', stale_only: 'الصامتة فقط', export_csv: 'تصدير CSV',
      c_prio: 'الحالة', c_car: 'السيارة', c_vin: 'الشاسيه', c_fleet: 'الأسطول', c_score: 'الصحة',
      c_faults: 'الأعطال', c_reason: 'السبب', c_seen: 'آخر اتصال', c_km: 'كم', c_fuel: 'لتر/100',
      page: 'صفحة', of: 'من', none: 'لا يوجد.', no_repair: 'لا توجد سيارات تحتاج إصلاحاً فورياً.',
      repair_intro: 'السيارات التي بها عطل حرج أو صحة متدنية، الأخطر أولاً.',
      faults_intro: 'كل الأعطال الموجودة الآن في الأسطول. اضغط على عطل لعرض سياراته.',
      code: 'الكود', fault: 'العطل', vehicles: 'السيارات', critical: 'حرج',
      updated: 'محدّث', never: 'لم تتصل', just_now: 'الآن', ago_m: 'د', ago_h: 'س', ago_d: 'يوم',
      back: 'رجوع', d_current: 'الأعطال الحالية', d_recurring: 'أعطال تتكرر', d_trend: 'الصحة في آخر الفحوصات',
      d_scans: 'سجل الفحوصات', d_trips: 'آخر الرحلات', d_action: 'الإجراء', d_in: 'في', d_scans_w: 'فحوصات',
      f_health: 'الصحة', f_seen: 'آخر اتصال', f_odo: 'العداد', f_trips: 'رحلات', f_km: 'كم',
      f_l100: 'لتر/100 كم', f_scans: 'فحوصات', f_fuel: 'الوقود', f_reg: 'مسجّلة منذ',
      t_date: 'التاريخ', t_codes: 'الأكواد', t_score: 'الصحة', t_dist: 'المسافة', t_avg: 'متوسط', t_max: 'أقصى',
      unknown_sev: 'الخطورة غير مؤكدة', no_faults: 'لا توجد أعطال في آخر فحص.',
      r_enrolled: 'أُضيفت الآن', r_pending: 'تنضم عند أول اتصال', r_invalid: 'أرقام غير صحيحة', r_other: 'مسجّلة لشركة أخرى (لم تُنقل)',
      bad_key: 'المفتاح غير صحيح أو أُلغي.', net_err: 'تعذّر الوصول للمنصة. حاول مرة أخرى.',
      waking: 'المنصة تستيقظ بعد فترة خمول، قد يستغرق ذلك دقيقة…',
      o_title: 'كل الشركات', o_sub: 'نظرة واحدة على كل الشركات المتصلة بالمنصة', o_alerts: 'تنبيهات',
      o_open: 'فتح لوحة الشركة', o_no_alerts: 'لا توجد تنبيهات الآن.', no_companies: 'لا توجد شركات بعد.',
      a_repair: 'نسبة عالية تحتاج إصلاح', a_pending: 'أرقام شاسيه لم تتصل بعد', a_stale: 'سيارات صامتة أكثر من 7 أيام',
      u_km: 'كم', u_kmh: 'كم/س', n_fleets_short: 'الأساطيل',
      n_drivers: 'السائقون', drv_intro: 'ارفع أرقام سائقي الشركة. السائق الذي سجّل دخوله في التطبيق برقمه تنضم سيارته فوراً، والباقون ينضمون عند أول تسجيل دخول.',
      drv_upload: 'رفع أرقام السائقين', drv_paste: 'رقم الهاتف والاسم — سائق في كل سطر (يمكن اللصق من Excel)', drv_send: 'رفع القائمة',
      drv_name: 'السائق', drv_phone: 'الهاتف', drv_status: 'الحالة', drv_car: 'السيارة', drv_joined: 'متصل', drv_waiting: 'لم يسجّل بعد',
      drv_remove: 'حذف', drv_confirm: 'تأكيد الحذف؟', drv_none: 'لم تُرفع أرقام بعد.',
      r_joined: 'انضمت سياراتهم الآن', r_waiting: 'بانتظار تسجيل الدخول', r_badnum: 'أرقام غير صحيحة', r_otherorg: 'مسجّلة لشركة أخرى',
      whatsapp: 'واتساب', call: 'اتصال', no_driver: 'لا يوجد رقم سائق لهذه السيارة',
      wa_hi: 'مرحباً', wa_repair: 'سيارتك {car} بها عطل يحتاج إصلاح: {reason}. برجاء التوجه للصيانة في أقرب وقت.',
      wa_silent: 'لم تصلنا بيانات سيارتك {car} منذ {ago}. برجاء فتح تطبيق AutoMind وتوصيل الجهاز بالسيارة.',
      wa_general: 'بخصوص سيارتك {car}.',
      wa_invite: 'برجاء تحميل تطبيق AutoMind وتسجيل الدخول برقم هاتفك هذا، لربط سيارتك بأسطول {company}.',
      fuel_petrol: 'بنزين', fuel_diesel: 'ديزل', fuel_hybrid: 'هايبرد', fuel_electric: 'كهرباء', fuel_lpg: 'غاز LPG', fuel_cng: 'غاز طبيعي', fuel_bifuel: 'بنزين/غاز',
    },
    en: {
      login_tag: "Every car in your company, and how it's doing right now, on one screen.",
      login_p1: 'Cars that need repair now, first', login_p2: 'Faults spreading across the fleet', login_p3: 'Every fleet and depot on its own',
      signin_title: 'Sign in', signin_hint: "Enter your company's dashboard key.", key_label: 'Dashboard key',
      key_required: 'Enter your dashboard key.', remember: 'Remember me on this device', signin: 'Sign in',
      lang_switch: 'العربية', theme_switch: 'Light mode', theme_switch_dark: 'Dark mode',
      signout: 'Sign out', refresh: 'Refresh', close: 'Close', add_cars: 'Add cars', add: 'Add',
      search_ph: 'Search VIN, model or fault code…',
      footnote: "Scores come from each car's latest scan (faults only). Figures refresh at most every minute. Fault names are in Arabic, as the platform provides them.",
      fleet: 'Fleet', vins: 'VINs — one per line',
      enroll_hint: 'Registered cars join now; the rest join automatically the first time they connect to the app.',
      n_companies: 'All companies', n_overview: 'Overview', n_repair: 'Needs repair', n_cars: 'All cars',
      n_faults: 'Faults', n_fleets: 'Fleets & models', n_sect_fleet: 'Fleet', n_sect_platform: 'Platform', n_home: 'Home',
      company: 'Company', viewing: 'Viewing', role_org_admin: 'Company admin', role_fleet_manager: 'Fleet manager',
      role_fleet_viewer: 'Viewer', role_maintenance_manager: 'Maintenance', role_platform_owner: 'Platform owner',
      hello_m: 'Good morning', hello_e: 'Good evening', hello_sub: "Here's your fleet right now",
      k_total: 'Total cars', k_repair: 'Needs repair now', k_attention: 'Needs attention', k_ok: 'Healthy',
      k_nodata: 'Never scanned', k_stale: 'Silent 7+ days', k_avg: 'Average health', k_km: 'Km recorded',
      k_fuel: 'Average consumption', k_pending: 'Waiting first connect', k_share: 'of the fleet', k_scanned: 'scanned',
      health_mix: 'Fleet health mix', repair_queue: 'Repair queue', see_all: 'See all',
      top_faults: 'Most common faults', top_faults_hint: 'Cars with the fault right now',
      fleets: 'Fleets', models: 'Models', cars_n: 'cars', repairs_n: 'to repair', silent_n: 'silent',
      b_EXCELLENT: 'Excellent', b_GOOD: 'Good', b_NEEDS_ATTENTION: 'Needs attention', b_CRITICAL: 'Critical', b_NO_DATA: 'No data',
      p_all: 'All', p_repair: 'Repair now', p_attention: 'Attention', p_nodata: 'No scan', p_ok: 'Healthy',
      all_fleets: 'All fleets', stale_only: 'Silent only', export_csv: 'Export CSV',
      c_prio: 'Status', c_car: 'Car', c_vin: 'VIN', c_fleet: 'Fleet', c_score: 'Health',
      c_faults: 'Faults', c_reason: 'Reason', c_seen: 'Last seen', c_km: 'Km', c_fuel: 'L/100',
      page: 'Page', of: 'of', none: 'None.', no_repair: 'No car needs immediate repair.',
      repair_intro: 'Cars with a critical fault or low health, most urgent first.',
      faults_intro: 'Every fault in the fleet right now. Click one to see its cars.',
      code: 'Code', fault: 'Fault', vehicles: 'Cars', critical: 'Critical',
      updated: 'Updated', never: 'never', just_now: 'just now', ago_m: 'm', ago_h: 'h', ago_d: 'd',
      back: 'Back', d_current: 'Current faults', d_recurring: 'Recurring faults', d_trend: 'Health over recent scans',
      d_scans: 'Scan history', d_trips: 'Recent trips', d_action: 'Action', d_in: 'in', d_scans_w: 'scans',
      f_health: 'Health', f_seen: 'Last seen', f_odo: 'Odometer', f_trips: 'Trips', f_km: 'Km',
      f_l100: 'L/100 km', f_scans: 'Scans', f_fuel: 'Fuel', f_reg: 'Registered',
      t_date: 'Date', t_codes: 'Codes', t_score: 'Health', t_dist: 'Distance', t_avg: 'Avg', t_max: 'Max',
      unknown_sev: 'Severity not confirmed', no_faults: 'No faults in the latest scan.',
      r_enrolled: 'Added now', r_pending: 'Join on first connect', r_invalid: 'Invalid VINs', r_other: "In another company's fleet (not moved)",
      bad_key: 'The key is wrong or was revoked.', net_err: 'Could not reach the platform. Try again.',
      waking: 'The platform is waking up after being idle; this can take a minute…',
      o_title: 'All companies', o_sub: 'One view across every company on the platform', o_alerts: 'Alerts',
      o_open: 'Open company dashboard', o_no_alerts: 'No alerts right now.', no_companies: 'No companies yet.',
      a_repair: 'High share needs repair', a_pending: 'VINs not connected yet', a_stale: 'Cars silent for 7+ days',
      u_km: 'km', u_kmh: 'km/h', n_fleets_short: 'Fleets',
      n_drivers: 'Drivers', drv_intro: "Upload your drivers' phone numbers. A driver already signed in to the app with that number brings their car in at once; the rest join when they first sign in.",
      drv_upload: 'Upload driver numbers', drv_paste: 'Phone number and name — one driver per line (paste from Excel)', drv_send: 'Upload list',
      drv_name: 'Driver', drv_phone: 'Phone', drv_status: 'Status', drv_car: 'Car', drv_joined: 'Connected', drv_waiting: 'Not signed in yet',
      drv_remove: 'Remove', drv_confirm: 'Confirm remove?', drv_none: 'No numbers uploaded yet.',
      r_joined: 'Cars joined now', r_waiting: 'Waiting for sign-in', r_badnum: 'Invalid numbers', r_otherorg: "On another company's list",
      whatsapp: 'WhatsApp', call: 'Call', no_driver: 'No driver number for this car',
      fuel_petrol: 'Petrol', fuel_diesel: 'Diesel', fuel_hybrid: 'Hybrid', fuel_electric: 'Electric', fuel_lpg: 'LPG', fuel_cng: 'CNG', fuel_bifuel: 'Petrol/gas',
    },
  };

  const pref = {
    get(k, d) { try { return localStorage.getItem(k) || d; } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };
  const keyStore = {
    get() { try { return sessionStorage.getItem('am_key') || localStorage.getItem('am_key'); } catch (_) { return null; } },
    set(v, persist) { try { (persist ? localStorage : sessionStorage).setItem('am_key', v); } catch (_) {} },
    del() { try { sessionStorage.removeItem('am_key'); localStorage.removeItem('am_key'); } catch (_) {} },
  };

  let lang = pref.get('am_lang', 'ar');
  let theme = pref.get('am_theme', 'dark');
  const t = (k) => (T[lang] && T[lang][k]) || T.ar[k] || k;

  // ================================================================ DOM
  const $ = (id) => document.getElementById(id);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    add(el, kids);
    return el;
  }
  function add(el, kids) {
    for (const kid of kids.flat(3)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const put = (el, ...kids) => { el.replaceChildren(); return add(el, kids); };

  const SVGNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const ICONS = {
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
    car: 'M5 16h14M6.5 16l1.4-5.2A2 2 0 0 1 9.8 9.3h4.4a2 2 0 0 1 1.9 1.5L17.5 16M5 16v3M19 16v3M7.5 13.5h.01M16.5 13.5h.01',
    alert: 'M12 3l9.5 17h-19zM12 10v4.5M12 17.5h.01',
    layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
    building: 'M4 21V5l8-2v18M12 21h8V9l-8-2M8 9h.01M8 13h.01M8 17h.01M16 13h.01M16 17h.01',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.6-3.6',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
    sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
    logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
    x: 'M6 6l12 12M18 6 6 18',
    back: 'M9 6l6 6-6 6',
    clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
    plug: 'M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5',
    users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 3.8-6 7-6s6 2 7 6M16 3.5a4 4 0 0 1 0 7.5M18 15c2 .6 3.4 2.6 4 6',
    chat: 'M4 20l1.4-4.2A8 8 0 1 1 8.6 19L4 20zM9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1a3.5 3.5 0 0 1-2-2l1-1-1-2z',
    phone: 'M5 4h3l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  };
  const icon = (name) => s('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

  const locale = () => (lang === 'ar' ? 'ar-EG' : 'en-US');
  const fmt = (v, d) => v === null || v === undefined || Number.isNaN(v) ? '—'
    : Number(v).toLocaleString(locale(), { maximumFractionDigits: d ?? 0 });
  const num = (v, d) => h('span', { class: 'num', text: fmt(v, d) });
  const ltr = (v) => h('span', { class: 'num', text: v ?? '—' });
  const ltrText = (v) => h('span', { class: 'num', text: v });
  function ago(iso) {
    if (!iso) return t('never');
    const ms = Date.now() - Date.parse(iso);
    if (!(ms >= 0)) return '—';
    const m = Math.round(ms / 60000);
    if (m < 1) return t('just_now');
    if (m < 60) return `${fmt(m)} ${t('ago_m')}`;
    const hr = Math.round(m / 60);
    if (hr < 48) return `${fmt(hr)} ${t('ago_h')}`;
    return `${fmt(Math.round(hr / 24))} ${t('ago_d')}`;
  }
  const dateStr = (iso, short) => iso ? new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB',
    short ? { day: 'numeric', month: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }) : '—';

  // ================================================================ state & API
  const state = {
    key: keyStore.get(), session: null, orgId: null, data: null, companies: null,
    filter: { q: '', prio: 'all', fleet: '', stale: false }, sort: { col: null, asc: true }, page: 0,
  };
  const PAGE = 50;

  class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  async function api(path, opts) {
    const slow = setTimeout(() => banner(t('waking')), 4000);
    try {
      const res = await fetch(path, {
        ...opts,
        headers: {
          Accept: 'application/json', Authorization: `Bearer ${state.key}`,
          ...(opts && opts.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.error || body.message || res.statusText);
      return body;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, t('net_err'));
    } finally { clearTimeout(slow); banner(null); }
  }
  function banner(msg) { const b = $('banner'); if (!b) return; b.hidden = !msg; if (msg) b.textContent = msg; }

  const orgPath = (p) => `/v1/orgs/${encodeURIComponent(state.orgId)}${p}`;
  async function loadCompany(force) {
    if (!state.orgId) return null;
    if (!force && state.data && state.data.org.orgId === state.orgId) return state.data;
    state.data = (await api(orgPath('/dashboard'))).dashboard;
    $('updated').textContent = `${t('updated')} ${ago(state.data.generatedAt)}`;
    return state.data;
  }
  async function loadCompanies(force) {
    if (!state.session.platform) return null;
    if (!force && state.companies) return state.companies;
    state.companies = (await api('/v1/platform/companies')).companies;
    return state.companies;
  }

  // ================================================================ chrome
  function applyPrefs() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('[data-t]').forEach((el) => {
      el.textContent = el.classList.contains('theme-toggle') ? t(theme === 'dark' ? 'theme_switch' : 'theme_switch_dark') : t(el.dataset.t);
    });
    document.querySelectorAll('[data-tp]').forEach((el) => { el.placeholder = t(el.dataset.tp); });
    document.querySelectorAll('[data-ta]').forEach((el) => {
      const k = el.dataset.ta === 'theme_switch' && theme === 'light' ? 'theme_switch_dark' : el.dataset.ta;
      el.setAttribute('aria-label', t(k)); el.title = t(k);
    });
    document.querySelectorAll('.icon-btn.theme-toggle').forEach((b) => put(b, icon(theme === 'dark' ? 'sun' : 'moon')));
    document.querySelectorAll('.icon-btn.lang-toggle').forEach((b) => put(b, icon('globe')));
    [$('signout'), $('signout-m')].forEach((b) => b && put(b, icon('logout')));
    if ($('refresh')) put($('refresh'), icon('refresh'));
    if ($('enroll-close')) put($('enroll-close'), icon('x'));
    document.querySelectorAll('.search-ico').forEach((e) => put(e, icon('search')));
    document.querySelector('meta[name=theme-color]').setAttribute('content', theme === 'dark' ? '#0a0e13' : '#f3f5f8');
  }

  function navItems() {
    const d = state.data;
    const items = [];
    if (state.session.platform) items.push({ sect: 'n_sect_platform' }, { r: 'companies', ic: 'building', k: 'n_companies' });
    if (state.orgId) {
      items.push({ sect: 'n_sect_fleet' },
        { r: 'overview', ic: 'grid', k: 'n_overview' },
        { r: 'repair', ic: 'wrench', k: 'n_repair', count: d ? d.totals.needsRepair : null, red: true },
        { r: 'cars', ic: 'car', k: 'n_cars', count: d ? d.totals.vehicles : null },
        { r: 'faults', ic: 'alert', k: 'n_faults' },
        { r: 'fleets', ic: 'layers', k: 'n_fleets' },
        { r: 'drivers', ic: 'users', k: 'n_drivers' });
    }
    return items;
  }

  function renderChrome(route) {
    const items = navItems();
    put($('side-nav'), items.map((it) => it.sect
      ? (state.session.platform ? h('div', { class: 'sect', text: t(it.sect) }) : null)
      : h('a', { href: `#/${it.r}`, class: `nav-item ${route === it.r ? 'on' : ''}`, 'aria-current': route === it.r ? 'page' : null },
        icon(it.ic), h('span', { text: t(it.k) }),
        it.count !== null && it.count !== undefined ? h('span', { class: `count ${it.red && it.count ? 'red' : ''}` }, num(it.count)) : null)));

    const tabs = items.filter((it) => !it.sect).slice(0, 5);
    put($('tab-nav'), tabs.map((it) => h('a', { href: `#/${it.r}`, class: route === it.r ? 'on' : '' },
      icon(it.ic), h('span', { text: it.r === 'overview' ? t('n_home') : it.r === 'fleets' ? t('n_fleets_short') : t(it.k) }),
      it.red && it.count ? h('span', { class: 'dot' }, fmt(it.count > 99 ? 99 : it.count)) : null)));
    $('tab-nav').style.gridTemplateColumns = `repeat(${tabs.length}, 1fr)`;

    const box = $('company-box');
    if (state.session.platform) {
      const list = state.companies || state.session.companies || [];
      const sel = h('select', { 'aria-label': t('company'), onchange: (e) => { state.orgId = e.target.value; pref.set('am_org', state.orgId); state.data = null; go('overview'); } },
        state.orgId ? null : h('option', { value: '', text: '—' }),
        list.map((c) => h('option', { value: c.orgId, text: c.name, selected: c.orgId === state.orgId })));
      put(box, h('div', { class: 'lbl', text: t('viewing') }), list.length ? sel : h('div', { class: 'name', text: '—' }));
    } else {
      put(box, h('div', { class: 'lbl', text: t('company') }), h('div', { class: 'name', text: state.session.name }));
    }
    put($('who'), h('b', { text: state.session.platform ? 'AutoMind' : state.session.name }), t(`role_${state.session.role}`));
    $('updated').textContent = state.data && route !== 'companies' ? `${t('updated')} ${ago(state.data.generatedAt)}` : '';
    const canEnroll = state.orgId && (state.session.platform || ['org_admin', 'fleet_manager'].includes(state.session.role));
    $('enroll-open').hidden = !canEnroll || route === 'companies';
  }

  function setTitle(title, crumbs) {
    $('page-title').textContent = title;
    put($('crumb'), (crumbs || []).map((c, i) => [i ? ' / ' : null, c.r ? h('a', { href: `#/${c.r}`, text: c.text }) : c.text]));
    document.title = `${title} · AutoMind Fleet`;
  }

  // ================================================================ router
  function go(route) { if (location.hash === `#/${route}`) render(); else location.hash = `#/${route}`; }
  function parse() {
    const m = /^#\/([a-z]+)(?:\/(.+))?$/.exec(location.hash || '');
    return { route: m ? m[1] : '', arg: m && m[2] ? decodeURIComponent(m[2]) : null };
  }

  let renderSeq = 0;
  async function render() {
    const seq = ++renderSeq;
    let { route, arg } = parse();
    if (!route) route = state.session.platform ? 'companies' : 'overview';
    if (route !== 'companies' && !state.orgId) route = 'companies';
    renderChrome(route);
    const view = $('view');
    put(view, h('div', { class: 'grid g-4' }, [1, 2, 3, 4].map(() => h('div', { class: 'skel', style: 'height:118px' }))),
      h('div', { class: 'skel', style: 'height:340px' }));
    try {
      if (route === 'companies') { await loadCompanies(true); if (seq !== renderSeq) return; viewCompanies(view); }
      else {
        await loadCompany();
        let car = null;
        if (route === 'car') car = await api(orgPath(`/vehicles/${encodeURIComponent(arg)}`));
        if (seq !== renderSeq) return;
        renderChrome(route);
        if (route === 'repair') viewRepair(view);
        else if (route === 'cars') viewCars(view);
        else if (route === 'faults') viewFaults(view);
        else if (route === 'fleets') viewFleets(view);
        else if (route === 'drivers') await viewDrivers(view, seq);
        else if (route === 'car') viewCar(view, car);
        else viewOverview(view);
      }
    } catch (e) {
      if (seq !== renderSeq) return;
      if (e.status === 401) { signOut(); return; }
      put(view, h('div', { class: 'card empty err-t', text: e.message }));
    }
    window.scrollTo(0, 0);
  }

  // ================================================================ shared pieces
  const BANDS = ['EXCELLENT', 'GOOD', 'NEEDS_ATTENTION', 'CRITICAL', 'NO_DATA'];
  const BAND_VAR = { EXCELLENT: '--green', GOOD: '--green', NEEDS_ATTENTION: '--amber', CRITICAL: '--red', NO_DATA: '--grey' };
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function kpi(label, value, opts) {
    const o = opts || {};
    return h('div', { class: `card kpi ${o.cls || ''} ${o.onclick ? 'click' : ''}`, onclick: o.onclick, role: o.onclick ? 'button' : null,
      tabindex: o.onclick ? '0' : null, onkeydown: o.onclick ? (e) => { if (e.key === 'Enter') o.onclick(); } : null, style: o.k ? `--k: var(${o.k})` : null },
      h('div', { class: 'lbl' }, o.k ? h('i') : null, label), h('div', { class: 'val' }, value),
      o.foot ? h('div', { class: 'foot-l' }, o.foot) : null);
  }

  function ring(score) {
    const r = 30, c = 2 * Math.PI * r, v = score === null || score === undefined ? 0 : score;
    const color = v >= 70 ? cssVar('--green') : v >= 50 ? cssVar('--amber') : cssVar('--red');
    return s('svg', { class: 'ring', viewBox: '0 0 76 76', role: 'img', 'aria-label': `${fmt(score)} / 100` },
      s('circle', { class: 'bg', cx: 38, cy: 38, r }),
      s('circle', { cx: 38, cy: 38, r, stroke: color, 'stroke-linecap': 'round', 'stroke-dasharray': `${(v / 100) * c} ${c}`, transform: 'rotate(-90 38 38)' }),
      s('text', { x: 38, y: 39 }, fmt(score)));
  }

  function donut(bands, total) {
    const r = 52, c = 2 * Math.PI * r;
    let off = 0;
    const segs = BANDS.filter((b) => bands[b] > 0).map((b) => {
      const len = (bands[b] / Math.max(total, 1)) * c;
      const seg = s('circle', { cx: 66, cy: 66, r, fill: 'none', 'stroke-width': 16, stroke: cssVar(BAND_VAR[b]),
        'stroke-dasharray': `${Math.max(len - 2, 0.5)} ${c}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 66 66)',
        opacity: b === 'GOOD' ? '.6' : '1' });
      off += len; return seg;
    });
    return s('svg', { class: 'donut', viewBox: '0 0 132 132', role: 'img', 'aria-label': t('health_mix') },
      s('circle', { cx: 66, cy: 66, r, fill: 'none', 'stroke-width': 16, stroke: cssVar('--surface-3') }), ...segs,
      s('text', { class: 'big', x: 66, y: 68 }, fmt(total)), s('text', { class: 'lbl', x: 66, y: 86 }, t('cars_n')));
  }

  const mixbar = (counts) => h('div', { class: 'mixbar', 'aria-hidden': 'true' },
    [['repair', '--red'], ['attention', '--amber'], ['ok', '--green'], ['nodata', '--grey']]
      .filter(([k]) => counts[k] > 0).map(([k, v]) => h('span', { style: `flex:${counts[k]};background:var(${v})` })));

  const scoreBox = (r) => h('span', { class: `score ${r.priority === 'repair' ? 'CRITICAL' : r.band || ''}` }, r.score === null || r.score === undefined ? '—' : fmt(r.score));
  const pill = (p) => h('span', { class: `pill ${p}`, text: t('p_' + p) });
  const openCar = (id) => go(`car/${encodeURIComponent(id)}`);

  // ---------------- contact the driver (REQ-DRIVER) ----------------
  // The message is always Arabic: it goes to the driver, not the viewer.
  function waMessage(r) {
    const fill = (tpl) => tpl.replace('{car}', r.label).replace('{reason}', r.reasonAr).replace('{ago}', ago(r.lastSeenAt));
    const company = state.data ? state.data.org.name : '';
    const body = r.invite ? T.ar.wa_invite.replace('{company}', company)
      : r.priority === 'repair' || r.priority === 'attention' ? fill(T.ar.wa_repair)
      : r.stale ? fill(T.ar.wa_silent) : fill(T.ar.wa_general);
    const hello = r.driverName ? `${T.ar.wa_hi} ${r.driverName}،` : `${T.ar.wa_hi}،`;
    return `${hello} ${body}\n— ${state.data ? state.data.org.name : ''}`;
  }
  const waHref = (r) => `https://wa.me/${r.driverPhone.replace(/\D/g, '')}?text=${encodeURIComponent(waMessage(r))}`;
  function contactButtons(r, big) {
    if (!r || !r.driverPhone) return big ? h('span', { class: 'muted small', text: t('no_driver') }) : null;
    const stop = (e) => e.stopPropagation();
    return h('span', { class: `contact ${big ? 'big' : ''}`, onclick: stop },
      h('a', { class: 'c-btn wa', href: waHref(r), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${t('whatsapp')} ${r.driverName || ''}`, title: t('whatsapp') },
        icon('chat'), big ? h('span', { text: t('whatsapp') }) : null),
      h('a', { class: 'c-btn', href: `tel:${r.driverPhone}`, 'aria-label': `${t('call')} ${r.driverName || ''}`, title: t('call') },
        icon('phone'), big ? h('span', { text: t('call') }) : null));
  }

  function filterCars(patch) {
    state.filter = { q: '', prio: 'all', fleet: '', stale: false, ...patch };
    state.page = 0;
    go('cars');
  }

  // ================================================================ owner: companies
  function viewCompanies(view) {
    setTitle(t('o_title'), []);
    const list = state.companies || [];
    renderChrome('companies');
    if (!list.length) { put(view, h('div', { class: 'card empty', text: t('no_companies') })); return; }
    const sum = (k) => list.reduce((a, c) => a + (c[k] || 0), 0);
    const withData = sum('withData');
    const avgScore = withData ? list.reduce((a, c) => a + (c.avgScore || 0) * c.withData, 0) / withData : null;
    const vehicles = sum('vehicles'), repair = sum('needsRepair');

    const alerts = [];
    for (const c of list) {
      if (c.vehicles && c.needsRepair / c.vehicles >= 0.1) alerts.push({ cls: 'red', ic: 'wrench', title: `${c.name}: ${fmt(c.needsRepair)} ${t('repairs_n')}`, sub: `${t('a_repair')} · ${fmt(Math.round((c.needsRepair / c.vehicles) * 100))}%`, org: c.orgId });
      if (c.pendingVins) alerts.push({ cls: 'amber', ic: 'plug', title: `${c.name}: ${fmt(c.pendingVins)}`, sub: t('a_pending'), org: c.orgId });
      if (c.vehicles && c.stale / c.vehicles >= 0.05) alerts.push({ cls: 'amber', ic: 'clock', title: `${c.name}: ${fmt(c.stale)}`, sub: t('a_stale'), org: c.orgId });
    }
    const openOrg = (orgId) => { state.orgId = orgId; pref.set('am_org', orgId); state.data = null; go('overview'); };

    put(view,
      h('div', { class: 'hello' }, h('div', null, h('h2', { text: t('o_title') }), h('p', { text: t('o_sub') }))),
      h('div', { class: 'grid g-4' },
        kpi(t('n_companies'), num(list.length), { k: '--accent' }),
        kpi(t('k_total'), num(vehicles), { k: '--blue', foot: [num(withData), ' ', t('k_scanned')] }),
        kpi(t('k_repair'), num(repair), { cls: 'hot', foot: vehicles ? [num(Math.round((repair / vehicles) * 100)), '% ', t('k_share')] : null }),
        h('div', { class: 'card kpi' }, h('div', { class: 'lbl', text: t('k_avg') }),
          h('div', { class: 'kpi-ring', style: 'margin-top:8px' }, ring(avgScore === null ? null : Math.round(avgScore)),
            h('div', { class: 'muted small' }, num(sum('totalKm')), ` ${t('k_km')}`)))),
      h('div', { class: 'grid g-main' },
        h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(260px,1fr));align-content:start' },
          list.map((c) => h('div', { class: 'card fleet-card co-card', role: 'button', tabindex: '0', onclick: () => openOrg(c.orgId),
            onkeydown: (e) => { if (e.key === 'Enter') openOrg(c.orgId); } },
            h('div', { class: 'top' }, h('div', { class: 'name', text: c.name }), h('span', { class: 'muted small' }, num(c.vehicles), ` ${t('cars_n')}`)),
            h('div', { class: 'big' }, num(c.avgScore), h('span', { class: 'muted small', text: ` / 100 · ${t('k_avg')}` })),
            mixbar({ repair: c.needsRepair, attention: c.attention, ok: c.healthy, nodata: c.noData }),
            h('div', { class: 'stats' }, h('span', { class: 'r' }, num(c.needsRepair), ` ${t('repairs_n')}`),
              h('span', null, num(c.attention), ` ${t('p_attention')}`), h('span', null, num(c.stale), ` ${t('silent_n')}`)),
            h('div', { style: 'margin-top:14px' }, h('span', { class: 'link', text: `${t('o_open')} ${lang === 'ar' ? '←' : '→'}` }))))),
        h('div', { class: 'card', style: 'align-self:start' }, h('div', { class: 'card-head' }, h('h2', { text: t('o_alerts') })),
          alerts.length ? alerts.map((a) => h('div', { class: `alert ${a.cls}`, role: 'button', tabindex: '0', style: 'cursor:pointer', onclick: () => openOrg(a.org) },
            h('div', { class: 'ico' }, icon(a.ic)), h('div', null, h('b', { text: a.title }), h('span', { text: a.sub }))))
            : h('div', { class: 'empty ok', text: t('o_no_alerts') }))));
  }

  // ================================================================ company: overview
  function viewOverview(view) {
    const d = state.data, k = d.totals;
    setTitle(d.org.name, state.session.platform ? [{ r: 'companies', text: t('n_companies') }] : []);
    const hour = new Date().getHours();
    const queue = d.vehicles.filter((r) => r.priority === 'repair').slice(0, 7);
    const maxFault = Math.max(1, ...d.topFaults.map((f) => f.vehicles));
    const bandTotal = BANDS.reduce((a, b) => a + (d.bands[b] || 0), 0);

    put(view,
      h('div', { class: 'hello' },
        h('div', null, h('h2', { text: t(hour < 12 ? 'hello_m' : 'hello_e') }), h('p', null, t('hello_sub'), ' · ', num(d.fleets.length), ` ${t('fleets')}`))),
      h('div', { class: 'grid g-4' },
        kpi(t('k_total'), num(k.vehicles), { k: '--blue', onclick: () => filterCars({}), foot: k.pendingVins ? [num(k.pendingVins), ' ', t('k_pending')] : [num(k.withData), ' ', t('k_scanned')] }),
        kpi(t('k_repair'), num(k.needsRepair), { cls: 'hot', onclick: () => go('repair'), foot: k.vehicles ? [num(Math.round((k.needsRepair / k.vehicles) * 100)), '% ', t('k_share')] : null }),
        h('div', { class: 'card kpi' }, h('div', { class: 'lbl', text: t('k_avg') }),
          h('div', { class: 'kpi-ring', style: 'margin-top:8px' }, ring(k.avgScore === null ? null : Math.round(k.avgScore)),
            h('div', { class: 'muted small' }, num(k.withData), ` ${t('k_scanned')}`))),
        kpi(t('k_fuel'), k.avgLPer100 === null ? '—' : h('span', { dir: 'ltr' }, num(k.avgLPer100, 1), h('small', { text: ' L/100' })),
          { foot: [num(k.totalKm), ' ', t('k_km')] })),
      h('div', { class: 'chips' },
        chip(t('k_attention'), k.attention, '--amber', () => filterCars({ prio: 'attention' })),
        chip(t('k_ok'), k.healthy, '--green', () => filterCars({ prio: 'ok' })),
        chip(t('k_nodata'), k.noData, '--grey', () => filterCars({ prio: 'nodata' })),
        chip(t('k_stale'), k.stale, '--amber', () => filterCars({ stale: true }))),
      h('div', { class: 'grid g-main' },
        h('div', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { text: t('repair_queue') }), h('a', { href: '#/repair', class: 'small' }, `${t('see_all')} (`, num(k.needsRepair), ')')),
          queue.length ? h('div', { class: 'qlist' }, queue.map(queueRow))
            : h('div', { class: 'empty ok', text: t('no_repair') })),
        h('div', { class: 'stack' },
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('health_mix') })),
            h('div', { class: 'donut-wrap' }, donut(d.bands, bandTotal),
              h('div', { class: 'legend' }, BANDS.map((b) => h('div', null, h('i', { class: `c-${b}` }), t('b_' + b), h('b', null, num(d.bands[b] || 0))))))),
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('top_faults') }), h('a', { href: '#/faults', class: 'small', text: t('see_all') })),
            d.topFaults.length ? d.topFaults.slice(0, 6).map((f) => faultRow(f, maxFault)) : h('div', { class: 'empty', text: t('none') })))),
      d.fleets.length ? h('div', null,
        h('div', { class: 'card-head', style: 'margin:4px 2px 12px' }, h('h2', { text: t('fleets') })),
        h('div', { class: 'grid g-3' }, d.fleets.map(fleetCard))) : null);
  }

  function queueRow(r) {
    return h('a', { href: `#/car/${encodeURIComponent(r.vehicleId)}`, class: 'qrow' },
      scoreBox(r),
      h('span', { class: 'qbody' }, h('span', { class: 'qname', text: r.label }), h('span', { class: 'qwhy', text: r.reasonAr })),
      h('span', { class: 'qmeta' }, r.fleetName ? h('span', { class: 'hide-m', text: r.fleetName }) : null, h('span', { text: ago(r.lastSeenAt) })),
      contactButtons(r));
  }

  function chip(label, n, k, onclick) {
    return h('button', { type: 'button', class: 'stat-chip', style: `--k: var(${k})`, onclick }, h('i'), label, ' ', h('b', null, num(n)));
  }
  function faultRow(f, max) {
    return h('div', { class: 'fault-row', role: 'button', tabindex: '0', onclick: () => filterCars({ q: f.code }),
      onkeydown: (e) => { if (e.key === 'Enter') filterCars({ q: f.code }); } },
      h('code', { text: f.code }), h('span', { class: 't', text: f.titleAr }),
      h('span', { class: `bar ${f.critical ? 'crit' : ''}` }, h('span', { style: `width:${(f.vehicles / max) * 100}%` })), num(f.vehicles));
  }
  function fleetCard(f) {
    const rows = state.data.vehicles.filter((r) => r.fleetId === f.fleetId);
    const c = { repair: 0, attention: 0, ok: 0, nodata: 0 };
    rows.forEach((r) => { c[r.priority]++; });
    return h('div', { class: 'card fleet-card', role: 'button', tabindex: '0', onclick: () => filterCars({ fleet: f.fleetId }),
      onkeydown: (e) => { if (e.key === 'Enter') filterCars({ fleet: f.fleetId }); } },
      h('div', { class: 'top' }, h('div', { class: 'name', text: f.name }), h('span', { class: 'muted small' }, num(f.vehicles), ` ${t('cars_n')}`)),
      h('div', { class: 'big' }, num(f.avgScore), h('span', { class: 'muted small', text: ' / 100' })),
      mixbar(c),
      h('div', { class: 'stats' }, h('span', { class: 'r' }, num(f.needsRepair), ` ${t('repairs_n')}`), h('span', null, num(f.stale), ` ${t('silent_n')}`)));
  }

  // ================================================================ company: repair
  function viewRepair(view) {
    const d = state.data;
    setTitle(t('n_repair'), [{ r: 'overview', text: d.org.name }]);
    const rows = d.vehicles.filter((r) => r.priority === 'repair');
    put(view,
      h('p', { class: 'muted', style: 'margin:0', text: t('repair_intro') }),
      rows.length ? h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(320px,1fr))' },
        rows.map((r) => h('div', { class: 'card car-tile', role: 'button', tabindex: '0', onclick: () => openCar(r.vehicleId),
          onkeydown: (e) => { if (e.key === 'Enter') openCar(r.vehicleId); } },
          scoreBox(r),
          h('div', { class: 'body' }, h('div', { class: 'name', text: r.label }), h('div', { class: 'why', text: r.reasonAr }),
            h('div', { class: 'meta' }, h('span', null, ltr(r.vin)), r.fleetName ? h('span', { text: r.fleetName }) : null,
              h('span', { text: ago(r.lastSeenAt) })),
            r.driverPhone ? h('div', { class: 'drv-line' }, h('span', null, r.driverName || ltrText(r.driverPhone)), contactButtons(r)) : null)))) : h('div', { class: 'card empty ok', text: t('no_repair') }));
  }

  // ================================================================ company: cars
  const COLS = [
    { k: 'priority', t: 'c_prio', v: (r) => ({ repair: 0, attention: 1, nodata: 2, ok: 3 })[r.priority] },
    { k: 'label', t: 'c_car', v: (r) => r.label },
    { k: 'vin', t: 'c_vin', v: (r) => r.vin || '', cls: 'hide-m' },
    { k: 'fleet', t: 'c_fleet', v: (r) => r.fleetName || '', cls: 'hide-m' },
    { k: 'score', t: 'c_score', v: (r) => (r.score === null ? 999 : r.score) },
    { k: 'faults', t: 'c_faults', v: (r) => r.criticalFaults * 1000 + r.faultCount, cls: 'hide-m' },
    { k: 'reason', t: 'c_reason', v: (r) => r.reasonAr, cls: 'hide-m' },
    { k: 'seen', t: 'c_seen', v: (r) => (r.lastSeenAt ? -Date.parse(r.lastSeenAt) : 0) },
    { k: 'km', t: 'c_km', v: (r) => r.tripKm, cls: 'hide-m' },
    { k: 'fuel', t: 'c_fuel', v: (r) => (r.avgLPer100 === null ? 999 : r.avgLPer100), cls: 'hide-m' },
  ];

  function filtered() {
    const f = state.filter, q = f.q.trim().toUpperCase();
    let rows = state.data.vehicles.filter((r) =>
      (f.prio === 'all' || r.priority === f.prio) && (!f.fleet || r.fleetId === f.fleet) && (!f.stale || r.stale) &&
      (!q || (r.vin || '').includes(q) || r.label.toUpperCase().includes(q) || r.codes.some((c) => c.includes(q)) || r.reasonAr.includes(f.q.trim())));
    if (state.sort.col) {
      const col = COLS.find((c) => c.k === state.sort.col), dir = state.sort.asc ? 1 : -1;
      rows = [...rows].sort((a, b) => { const x = col.v(a), y = col.v(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir; });
    }
    return rows;
  }

  function viewCars(view) {
    const d = state.data;
    setTitle(t('n_cars'), [{ r: 'overview', text: d.org.name }]);
    $('global-search').value = state.filter.q;
    const counts = { all: d.vehicles.length };
    d.vehicles.forEach((r) => { counts[r.priority] = (counts[r.priority] || 0) + 1; });
    const tbody = h('tbody'), info = h('span', { class: 'muted small' }), head = h('tr');
    const seg = h('div', { class: 'seg', role: 'group' });
    const prev = h('button', { class: 'btn sm ghost', text: lang === 'ar' ? '→' : '←', 'aria-label': 'previous', onclick: () => { state.page--; fill(); } });
    const next = h('button', { class: 'btn sm ghost', text: lang === 'ar' ? '←' : '→', 'aria-label': 'next', onclick: () => { state.page++; fill(); } });

    function fill() {
      const rows = filtered(), pages = Math.max(1, Math.ceil(rows.length / PAGE));
      state.page = Math.max(0, Math.min(state.page, pages - 1));
      const slice = rows.slice(state.page * PAGE, state.page * PAGE + PAGE);
      put(tbody, slice.length ? slice.map((r) => h('tr', { onclick: () => openCar(r.vehicleId) },
        h('td', null, pill(r.priority)),
        h('td', null, h('div', { class: 'car-name', text: r.label }), r.stale ? h('div', { class: 'stale-dot', text: `● ${ago(r.lastSeenAt)}` }) : null),
        h('td', { class: 'hide-m' }, ltr(r.vin)), h('td', { class: 'muted hide-m nowrap', text: r.fleetName || '—' }),
        h('td', null, scoreBox(r)),
        h('td', { class: 'hide-m' }, num(r.faultCount), r.criticalFaults ? h('span', { class: 'err-t', dir: 'ltr', text: ` (${r.criticalFaults}!)` }) : null),
        h('td', { class: `reason hide-m ${r.priority === 'repair' ? 'red' : ''}`, text: r.reasonAr }),
        h('td', { class: 'muted', text: ago(r.lastSeenAt) }), h('td', { class: 'hide-m' }, num(r.tripKm)), h('td', { class: 'hide-m' }, num(r.avgLPer100, 1)),
        h('td', null, contactButtons(r))))
        : h('tr', null, h('td', { colspan: COLS.length + 1, class: 'empty', text: t('none') })));
      info.textContent = `${t('page')} ${fmt(state.page + 1)} ${t('of')} ${fmt(pages)} · ${fmt(rows.length)} ${t('cars_n')}`;
      prev.disabled = state.page === 0; next.disabled = state.page >= pages - 1;
      put(head, COLS.map((c) => {
        const on = state.sort.col === c.k;
        return h('th', { class: `sortable ${c.cls || ''} ${on ? 'sorted' : ''} ${on && state.sort.asc ? 'asc' : ''}`, text: t(c.t),
          onclick: () => { state.sort = { col: c.k, asc: on ? !state.sort.asc : true }; fill(); } });
      }), h('th', { 'aria-label': t('drv_name') }));
      put(seg, ['all', 'repair', 'attention', 'nodata', 'ok'].map((p) => h('button', { type: 'button', class: state.filter.prio === p ? 'on' : '',
        onclick: () => { state.filter.prio = p; state.page = 0; fill(); } }, t('p_' + p), h('b', null, num(counts[p] || 0)))));
    }
    const fleetSel = h('select', { 'aria-label': t('fleet'), onchange: (e) => { state.filter.fleet = e.target.value; state.page = 0; fill(); } },
      h('option', { value: '', text: t('all_fleets') }), d.fleets.map((f) => h('option', { value: f.fleetId, text: f.name, selected: state.filter.fleet === f.fleetId })));
    const staleBox = h('label', { class: 'check', style: 'margin:0' }, h('input', { type: 'checkbox', checked: state.filter.stale,
      onchange: (e) => { state.filter.stale = e.target.checked; state.page = 0; fill(); } }), t('stale_only'));

    put(view, h('div', { class: 'card' },
      h('div', { class: 'filters' }, seg, d.fleets.length > 1 ? fleetSel : null, staleBox,
        h('span', { style: 'flex:1' }), h('button', { class: 'btn sm', text: t('export_csv'), onclick: exportCsv })),
      h('div', { class: 'table-wrap' }, h('table', { class: 't' }, h('thead', null, head), tbody)),
      h('div', { class: 'pager' }, prev, info, next)));
    state._refillCars = fill;
    fill();
  }

  function exportCsv() {
    const esc = (v) => { const x = v === null || v === undefined ? '' : String(v); const safe = /^[=+\-@\t\r]/.test(x) ? `'${x}` : x; return `"${safe.replace(/"/g, '""')}"`; };
    const head = ['status', 'car', 'vin', 'fleet', 'fuel', 'health', 'band', 'faults', 'critical', 'codes', 'reason', 'last_seen', 'last_scan', 'km', 'l_per_100', 'silent_7d'];
    const lines = [head.join(',')].concat(filtered().map((r) => [r.priority, r.label, r.vin, r.fleetName, r.fuelType, r.score, r.band, r.faultCount,
      r.criticalFaults, r.codes.join(' '), r.reasonAr, r.lastSeenAt, r.lastDiagnosticAt, r.tripKm, r.avgLPer100, r.stale].map(esc).join(',')));
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })),
      download: `fleet-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ================================================================ company: faults
  function viewFaults(view) {
    const d = state.data;
    setTitle(t('n_faults'), [{ r: 'overview', text: d.org.name }]);
    const max = Math.max(1, ...d.topFaults.map((f) => f.vehicles));
    put(view, h('p', { class: 'muted', style: 'margin:0', text: t('faults_intro') }),
      h('div', { class: 'card' }, d.topFaults.length ? h('div', { class: 'table-wrap' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, h('th', { text: t('code') }), h('th', { text: t('fault') }), h('th', { text: t('vehicles') }), h('th', { class: 'hide-m' }))),
        h('tbody', null, d.topFaults.map((f) => h('tr', { onclick: () => filterCars({ q: f.code }) },
          h('td', null, h('code', { text: f.code })),
          h('td', null, h('span', { class: f.critical ? 'err-t' : '', text: f.titleAr }), f.critical ? [' ', h('span', { class: 'pill repair', text: t('critical') })] : null),
          h('td', null, h('b', null, num(f.vehicles))),
          h('td', { class: 'hide-m', style: 'width:200px' }, h('span', { class: `bar ${f.critical ? 'crit' : ''}`, style: 'width:180px' },
            h('span', { style: `width:${(f.vehicles / max) * 100}%` }))))))))
        : h('div', { class: 'empty ok', text: t('none') })));
  }

  // ================================================================ company: fleets & models
  function viewFleets(view) {
    const d = state.data;
    setTitle(t('n_fleets'), [{ r: 'overview', text: d.org.name }]);
    put(view,
      h('div', { class: 'grid g-3' }, d.fleets.map(fleetCard)),
      h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('models') })),
        h('div', { class: 'table-wrap' }, h('table', { class: 't' },
          h('thead', null, h('tr', null, h('th', { text: t('c_car') }), h('th', { text: t('cars_n') }), h('th', { text: t('k_avg') }), h('th', { text: t('k_repair') }))),
          h('tbody', null, d.models.map((m) => h('tr', { onclick: () => filterCars({ q: m.label }) },
            h('td', { class: 'car-name', text: m.label }), h('td', null, num(m.vehicles)), h('td', null, num(m.avgScore)),
            h('td', null, h('span', { class: m.needsRepair ? 'err-t' : '' }, num(m.needsRepair))))))))));
  }

  // ================================================================ company: drivers
  async function viewDrivers(view, seq) {
    const d = state.data;
    setTitle(t('n_drivers'), [{ r: 'overview', text: d.org.name }]);
    const list = (await api(orgPath('/drivers'))).drivers;
    if (seq !== renderSeq) return;
    const canWrite = state.session.platform || ['org_admin', 'fleet_manager'].includes(state.session.role);
    const result = h('div', { class: 'result' });
    const last = state._drvResult; state._drvResult = null;
    if (last) {
      const line = (cls, label, xs) => xs.length ? h('div', { class: `r-line ${cls}` }, h('b', null, `${label}: `, num(xs.length)),
        h('span', { class: 'muted small num', text: xs.slice(0, 12).join('  ') + (xs.length > 12 ? ' …' : '') })) : null;
      add(result, [line('ok-t', t('r_joined'), last.joined), line('warn-t', t('r_waiting'), last.waiting),
        line('err-t', t('r_otherorg'), last.otherOrg), line('err-t', t('r_badnum'), last.invalid)]);
    }
    const ta = h('textarea', { rows: '6', placeholder: '01012345678, Ahmed Ali\n01112223333, Mohamed Samir', 'aria-label': t('drv_paste') });
    const fleetSel = h('select', { 'aria-label': t('fleet') }, d.fleets.map((f) => h('option', { value: f.fleetId, text: f.name })));
    const send = h('button', { class: 'btn primary', type: 'submit', text: t('drv_send') });
    const form = h('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault(); send.disabled = true; put(result);
      try {
        state._drvResult = await api(orgPath('/drivers'), { method: 'POST', body: JSON.stringify({ text: ta.value, fleetId: fleetSel.value }) });
        await loadCompany(true); await viewDrivers(view, renderSeq);
      } catch (err) { add(result, [h('div', { class: 'err-t', text: err.message })]); send.disabled = false; }
    } },
      h('div', { class: 'card-head' }, h('h2', { text: t('drv_upload') })),
      h('label', { text: t('drv_paste') }), ta,
      h('div', { class: 'filters', style: 'margin:12px 0 0' }, d.fleets.length > 1 ? fleetSel : null, h('span', { style: 'flex:1' }), send),
      result);

    const joined = list.filter((x) => x.status === 'joined').length;
    const removeBtn = (x) => {
      const b = h('button', { class: 'btn sm danger', type: 'button', text: t('drv_remove') });
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = t('drv_confirm'); return; }
        b.disabled = true;
        try { await api(orgPath(`/drivers/${encodeURIComponent(x.phone)}`), { method: 'DELETE' }); await loadCompany(true); render(); }
        catch (err) { b.textContent = err.message; }
      });
      return b;
    };
    put(view,
      h('p', { class: 'muted', style: 'margin:0', text: t('drv_intro') }),
      h('div', { class: 'chips' },
        h('span', { class: 'stat-chip', style: '--k: var(--accent)' }, h('i'), t('n_drivers'), ' ', h('b', null, num(list.length))),
        h('span', { class: 'stat-chip', style: '--k: var(--green)' }, h('i'), t('drv_joined'), ' ', h('b', null, num(joined))),
        h('span', { class: 'stat-chip', style: '--k: var(--amber)' }, h('i'), t('drv_waiting'), ' ', h('b', null, num(list.length - joined)))),
      canWrite ? form : null,
      h('div', { class: 'card' }, list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 't' },
        h('thead', null, h('tr', null, h('th', { text: t('drv_name') }), h('th', { text: t('drv_phone') }), h('th', { text: t('drv_status') }),
          h('th', { text: t('drv_car'), class: 'hide-m' }), h('th'), canWrite ? h('th') : null)),
        h('tbody', null, list.map((x) => {
          const row = { driverPhone: x.phone, driverName: x.name, label: x.cars[0] ? x.cars[0].label : '', reasonAr: '', priority: 'ok', stale: false, invite: !x.cars[0] };
          return h('tr', { style: x.cars[0] ? null : 'cursor:default', onclick: x.cars[0] ? () => openCar(x.cars[0].vehicleId) : null },
            h('td', { class: 'car-name', text: x.name || '—' }), h('td', null, ltrText(x.phone)),
            h('td', null, h('span', { class: `pill ${x.status === 'joined' ? 'ok' : 'nodata'}`, text: t(x.status === 'joined' ? 'drv_joined' : 'drv_waiting') })),
            h('td', { class: 'muted hide-m', text: x.cars.map((c) => c.label).join('، ') || '—' }),
            h('td', null, contactButtons(row)), canWrite ? h('td', null, removeBtn(x)) : null);
        }))))
        : h('div', { class: 'empty', text: t('drv_none') })));
  }

  // ================================================================ car page
  function viewCar(view, d) {
    const v = d.vehicle, sm = d.summary, tot = d.totals;
    const title = `${v.make} ${v.model} ${v.year}`;
    setTitle(title, [{ r: 'overview', text: state.data.org.name }, { r: 'cars', text: t('n_cars') }]);
    const scans = [...d.scans].reverse().slice(-12);
    const barColor = (sc) => sc >= 70 ? 'var(--green)' : sc >= 50 ? 'var(--amber)' : 'var(--red)';

    put(view,
      h('div', { class: 'car-hero' },
        h('div', null,
          h('div', { class: 'chips', style: 'align-items:center' }, sm ? pill(sm.priority) : null,
            v.fleetName ? h('span', { class: 'muted small', text: v.fleetName }) : null,
            sm && sm.stale ? h('span', { class: 'stale-dot', text: `● ${t('k_stale')}` }) : null),
          h('h2', { text: title }),
          h('div', { class: 'vin' }, ltr(v.vin), v.fuelType ? ` · ${t('fuel_' + v.fuelType)}` : null)),
        h('div', { class: 'hero-side' },
          sm && sm.driverPhone ? h('div', { class: 'card drv-card' }, h('div', { class: 'l', text: t('drv_name') }),
            h('div', { class: 'v', text: sm.driverName || '—' }), h('div', { class: 'muted small' }, ltrText(sm.driverPhone)), contactButtons(sm, true)) : null,
          h('button', { class: 'btn', onclick: () => (history.length > 1 ? history.back() : go('cars')) }, icon('back'), t('back')))),
      h('div', { class: 'facts' },
        h('div', { class: `card fact ${sm && sm.priority === 'repair' ? 'kpi hot' : ''}` }, h('div', { class: 'l', text: t('f_health') }),
          h('div', { class: 'v' }, sm ? scoreBox(sm) : '—')),
        fact(t('f_seen'), sm ? ago(sm.lastSeenAt) : '—'),
        fact(t('f_odo'), tot && tot.lastOdometerKm !== null ? [num(tot.lastOdometerKm), ` ${t('u_km')}`] : '—'),
        fact(t('f_trips'), tot ? [num(tot.trips), ' · ', num(tot.km), ` ${t('u_km')}`] : '—'),
        fact(t('f_l100'), tot ? num(tot.avgLPer100, 1) : '—'),
        fact(t('f_scans'), tot ? num(tot.scans) : '—')),
      h('div', { class: 'grid g-main' },
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('d_current') })),
          d.currentFaults.length ? d.currentFaults.map((f) => h('div', { class: `fault-card ${f.severityKnown ? f.severity : ''}` },
            h('div', { class: 't' }, h('code', { text: f.code }), h('span', { text: f.titleAr }),
              f.severityKnown ? null : h('span', { class: 'muted small', text: t('unknown_sev') })),
            f.descriptionAr ? h('p', { text: f.descriptionAr }) : null,
            f.actionAr ? h('p', { class: 'act' }, h('b', { text: `${t('d_action')}: ` }), f.actionAr) : null))
            : h('div', { class: 'empty ok', text: t('no_faults') })),
        h('div', { class: 'stack' },
          h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('d_trend') })),
            scans.length ? h('div', { class: 'trend', dir: 'ltr' }, scans.map((x) => h('div', { class: 'col', title: `${dateStr(x.recordedAt)} · ${x.score}` },
              h('span', { class: 's', text: fmt(x.score) }),
              h('span', { class: 'b', style: `height:${Math.max(4, x.score)}%;background:${barColor(x.score)}` }),
              h('span', { class: 'd', text: dateStr(x.recordedAt, true) })))) : h('div', { class: 'empty', text: t('none') })),
          d.recurring.length ? h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('d_recurring') })),
            d.recurring.map((r) => h('div', { class: 'fault-row', style: 'cursor:default' }, h('code', { text: r.code }),
              h('span', { class: 't' }, `${t('d_in')} `, num(r.scans), ` ${t('d_scans_w')}`)))) : null)),
      h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(340px,1fr))' },
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('d_scans') })),
          d.scans.length ? h('div', { class: 'table-wrap' }, h('table', { class: 't' },
            h('thead', null, h('tr', null, h('th', { text: t('t_date') }), h('th', { text: t('t_score') }), h('th', { text: t('t_codes') }))),
            h('tbody', null, d.scans.map((x) => h('tr', { style: 'cursor:default' }, h('td', { class: 'muted', text: dateStr(x.recordedAt) }),
              h('td', null, h('span', { class: `score ${x.band}`, text: fmt(x.score) })),
              h('td', null, x.codes.length ? x.codes.map((c) => [h('code', { text: c }), ' ']) : '—'))))))
            : h('div', { class: 'empty', text: t('none') })),
        h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: t('d_trips') })),
          d.trips.length ? h('div', { class: 'table-wrap' }, h('table', { class: 't' },
            h('thead', null, h('tr', null, h('th', { text: t('t_date') }), h('th', { text: t('t_dist') }), h('th', { text: t('t_avg') }),
              h('th', { text: t('t_max') }), h('th', { text: t('f_l100') }))),
            h('tbody', null, d.trips.map((x) => h('tr', { style: 'cursor:default' }, h('td', { class: 'muted', text: dateStr(x.endedAt) }),
              h('td', null, num(x.distanceKm, 1), ` ${t('u_km')}`), h('td', null, num(x.avgSpeedKph), ` ${t('u_kmh')}`),
              h('td', null, num(x.maxSpeedKph), ` ${t('u_kmh')}`), h('td', null, num(x.lPer100, 1)))))))
            : h('div', { class: 'empty', text: t('none') }))));
  }
  const fact = (l, v) => h('div', { class: 'card fact' }, h('div', { class: 'l', text: l }), h('div', { class: 'v' }, v));

  // ================================================================ enroll
  function openEnroll() {
    put($('enroll-fleet'), (state.data ? state.data.fleets : []).map((f) => h('option', { value: f.fleetId, text: f.name })));
    put($('enroll-result'));
    $('enroll').hidden = false;
    $('enroll-vins').focus();
  }
  async function submitEnroll(ev) {
    ev.preventDefault();
    const out = put($('enroll-result')), btn = ev.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const r = await api(orgPath('/enroll'), { method: 'POST', body: JSON.stringify({ vins: $('enroll-vins').value, fleetId: $('enroll-fleet').value }) });
      const line = (cls, label, list) => list.length ? h('div', { class: `r-line ${cls}` }, h('b', null, `${label}: `, num(list.length)),
        h('span', { class: 'muted small num', text: list.slice(0, 20).join('  ') + (list.length > 20 ? ' …' : '') })) : null;
      add(out, [line('ok-t', t('r_enrolled'), r.enrolled), line('warn-t', t('r_pending'), r.pending),
        line('err-t', t('r_other'), r.otherOrg), line('err-t', t('r_invalid'), r.invalid)]);
      if (r.enrolled.length) $('enroll-vins').value = '';
      await loadCompany(true); render();
    } catch (e) { add(out, [h('div', { class: 'err-t', text: e.message })]); }
    finally { btn.disabled = false; }
  }

  // ================================================================ auth & boot
  async function signIn(key, remember) {
    state.key = key;
    state.session = (await api('/v1/dashboard/session')).session;
    keyStore.set(key, remember);
  }
  function signOut() {
    keyStore.del();
    Object.assign(state, { key: null, session: null, data: null, companies: null, orgId: null });
    clearInterval(state.timer);
    $('app').hidden = true; $('login').hidden = false; $('key').value = '';
    history.replaceState(null, '', location.pathname);
  }
  async function enterApp() {
    const saved = pref.get('am_org', null);
    if (state.session.platform) {
      const list = await loadCompanies(true);
      state.orgId = list.some((c) => c.orgId === saved) ? saved : null;
    } else state.orgId = state.session.orgId;
    $('login').hidden = true; $('app').hidden = false;
    applyPrefs();
    await render();
    clearInterval(state.timer);
    state.timer = setInterval(async () => {
      if (document.hidden || !$('enroll').hidden) return;
      if (parse().route === 'car') return;
      try { if (state.orgId) await loadCompany(true); render(); } catch (_) {}
    }, 120000);
  }

  function wire() {
    document.querySelectorAll('.lang-toggle').forEach((b) => b.addEventListener('click', () => {
      lang = lang === 'ar' ? 'en' : 'ar'; pref.set('am_lang', lang); applyPrefs(); if (state.session) render();
    }));
    document.querySelectorAll('.theme-toggle').forEach((b) => b.addEventListener('click', () => {
      theme = theme === 'dark' ? 'light' : 'dark'; pref.set('am_theme', theme); applyPrefs(); if (state.session) render();
    }));
    $('key').addEventListener('invalid', (e) => e.target.setCustomValidity(t('key_required')));
    $('key').addEventListener('input', (e) => e.target.setCustomValidity(''));
    $('login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault(); $('login-error').textContent = '';
      try { await signIn($('key').value.trim(), $('remember').checked); await enterApp(); }
      catch (e) { $('login-error').textContent = e.status === 401 || e.status === 403 ? t('bad_key') : e.message; }
    });
    $('signout').addEventListener('click', signOut);
    $('signout-m').addEventListener('click', signOut);
    $('refresh').addEventListener('click', async () => {
      try { if (state.orgId) await loadCompany(true); render(); } catch (e) { banner(e.message); }
    });
    let st;
    $('global-search').addEventListener('input', (e) => {
      clearTimeout(st);
      const q = e.target.value;
      st = setTimeout(() => {
        if (!state.orgId) return;
        if (parse().route === 'cars' && state._refillCars) { state.filter.q = q; state.page = 0; state._refillCars(); }
        else filterCars({ q });
      }, 250);
    });
    $('enroll-open').addEventListener('click', openEnroll);
    $('enroll-close').addEventListener('click', () => { $('enroll').hidden = true; });
    $('enroll').addEventListener('click', (e) => { if (e.target.id === 'enroll') $('enroll').hidden = true; });
    $('enroll-form').addEventListener('submit', submitEnroll);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('enroll').hidden = true; });
    window.addEventListener('hashchange', () => { if (state.session) render(); });
  }

  async function boot() {
    applyPrefs(); wire();
    if (state.key) {
      try { state.session = (await api('/v1/dashboard/session')).session; await enterApp(); return; }
      catch (e) { if (e.status === 401 || e.status === 403) keyStore.del(); }
    }
    $('login').hidden = false;
  }
  boot();
})();

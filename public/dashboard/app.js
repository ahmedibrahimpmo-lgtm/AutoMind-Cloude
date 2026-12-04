/*
 * AutoMind Fleet — company dashboard (REQ-FLEETDASH-007).
 *
 * Plain JS, no dependencies, no external requests (strict CSP). Every
 * figure comes from the platform API with the company's dashboard key.
 * All text is inserted with textContent, never innerHTML, so nothing a
 * vehicle reports can inject markup.
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ i18n
  const T = {
    ar: {
      signin_title: 'لوحة متابعة الأسطول',
      signin_hint: 'أدخل مفتاح الدخول الخاص بشركتك.',
      key_label: 'مفتاح الدخول', key_required: 'أدخل مفتاح الدخول.',
      remember: 'تذكّرني على هذا الجهاز',
      signin: 'دخول',
      lang_switch: 'English',
      refresh: 'تحديث',
      add_cars: 'إضافة سيارات',
      signout: 'خروج',
      health_mix: 'توزيع صحة الأسطول',
      repair_queue: 'تحتاج إصلاحاً فورياً',
      repair_queue_hint: 'الأخطر أولاً',
      top_faults: 'الأعطال الأكثر انتشاراً',
      top_faults_hint: 'عدد السيارات التي بها العطل الآن',
      fleets: 'الأساطيل',
      companies: 'كل الشركات', companies_hint: 'اضغط على شركة لعرض سياراتها', company: 'الشركة', role_platform_owner: 'مالك المنصة', no_companies: 'لا توجد شركات بعد.',
      models: 'الموديلات',
      all_cars: 'كل السيارات',
      export_csv: 'تصدير CSV',
      search_ph: 'ابحث برقم الشاسيه أو الموديل أو كود العطل…',
      stale_only: 'صامتة أكثر من 7 أيام فقط',
      footnote: 'التقييم من آخر فحص لكل سيارة (الأعطال فقط). الأرقام تُحدَّث كل دقيقة على الأكثر.',
      fleet: 'الأسطول',
      vins: 'أرقام الشاسيه (VIN) — رقم في كل سطر',
      enroll_hint: 'السيارات المسجّلة تنضم فوراً، والباقي ينضم تلقائياً عند أول اتصال بالتطبيق.',
      add: 'إضافة',
      k_total: 'إجمالي السيارات', k_repair: 'تحتاج إصلاح فوري', k_attention: 'تحتاج متابعة',
      k_ok: 'سليمة', k_nodata: 'بدون فحص', k_stale: 'صامتة +7 أيام', k_avg: 'متوسط الصحة',
      k_km: 'كم مسجّلة', k_fuel: 'متوسط الاستهلاك', k_pending: 'بانتظار أول اتصال',
      b_EXCELLENT: 'ممتازة', b_GOOD: 'جيدة', b_NEEDS_ATTENTION: 'تحتاج انتباه', b_CRITICAL: 'حرجة', b_NO_DATA: 'بدون بيانات',
      p_all: 'الكل', p_repair: 'إصلاح فوري', p_attention: 'متابعة', p_nodata: 'بدون فحص', p_ok: 'سليمة',
      all_fleets: 'كل الأساطيل',
      c_prio: 'الأولوية', c_car: 'السيارة', c_vin: 'الشاسيه', c_fleet: 'الأسطول', c_score: 'الصحة',
      c_faults: 'الأعطال', c_reason: 'السبب', c_seen: 'آخر اتصال', c_km: 'كم', c_fuel: 'لتر/100',
      cars_n: 'سيارة', no_repair: 'لا توجد سيارات تحتاج إصلاحاً فورياً.', none: 'لا يوجد.',
      page: 'صفحة', of: 'من', updated: 'آخر تحديث',
      never: 'لم تتصل', just_now: 'الآن', ago_m: 'د', ago_h: 'س', ago_d: 'يوم',
      d_current: 'الأعطال الحالية', d_recurring: 'أعطال متكررة', d_scans: 'آخر الفحوصات',
      d_trips: 'آخر الرحلات', d_action: 'الإجراء', d_in_scans: 'في', d_scans_word: 'فحوصات',
      f_vin: 'الشاسيه', f_fuel: 'الوقود', f_fleet: 'الأسطول', f_scans: 'فحوصات', f_trips: 'رحلات',
      f_km: 'كم', f_l100: 'لتر/100 كم', f_odo: 'العداد', f_seen: 'آخر اتصال', f_reg: 'مسجّلة منذ',
      t_date: 'التاريخ', t_codes: 'الأكواد', t_score: 'الصحة', t_dist: 'المسافة', t_avg: 'متوسط', t_max: 'أقصى',
      r_enrolled: 'أُضيفت الآن', r_pending: 'تنضم عند أول اتصال', r_invalid: 'أرقام غير صحيحة',
      r_other: 'مسجّلة لشركة أخرى (لم تُنقل)',
      bad_key: 'المفتاح غير صحيح أو أُلغي.', net_err: 'تعذّر الوصول للمنصة. حاول مرة أخرى.',
      waking: 'المنصة تستيقظ بعد فترة خمول، قد يستغرق ذلك دقيقة…',
      unknown_sev: 'الخطورة غير مؤكدة',
      role_org_admin: 'مدير الشركة', role_fleet_manager: 'مدير أسطول', role_fleet_viewer: 'مشاهد', role_maintenance_manager: 'صيانة',
      fuel_petrol: 'بنزين', fuel_diesel: 'ديزل', fuel_hybrid: 'هايبرد', fuel_electric: 'كهرباء', fuel_lpg: 'غاز LPG', fuel_cng: 'غاز طبيعي', fuel_bifuel: 'بنزين/غاز',
    },
    en: {
      signin_title: 'Fleet dashboard',
      signin_hint: "Enter your company's dashboard key.",
      key_label: 'Dashboard key', key_required: 'Enter your dashboard key.',
      remember: 'Remember me on this device',
      signin: 'Sign in',
      lang_switch: 'العربية',
      refresh: 'Refresh',
      add_cars: 'Add cars',
      signout: 'Sign out',
      health_mix: 'Fleet health mix',
      repair_queue: 'Needs repair now',
      repair_queue_hint: 'Most urgent first',
      top_faults: 'Most common faults',
      top_faults_hint: 'Cars with the fault right now',
      fleets: 'Fleets',
      companies: 'All companies', companies_hint: 'Click a company to see its cars', company: 'Company', role_platform_owner: 'Platform owner', no_companies: 'No companies yet.',
      models: 'Models',
      all_cars: 'All cars',
      export_csv: 'Export CSV',
      search_ph: 'Search by VIN, model or fault code…',
      stale_only: 'Silent more than 7 days only',
      footnote: "Scores are from each car's latest scan (faults only). Figures refresh at most every minute. Fault titles are shown in Arabic as the platform provides them.",
      fleet: 'Fleet',
      vins: 'VINs — one per line',
      enroll_hint: 'Registered cars join now; the rest join automatically the first time they connect to the app.',
      add: 'Add',
      k_total: 'Total cars', k_repair: 'Needs repair now', k_attention: 'Needs attention',
      k_ok: 'Healthy', k_nodata: 'Never scanned', k_stale: 'Silent 7+ days', k_avg: 'Average health',
      k_km: 'Km recorded', k_fuel: 'Average consumption', k_pending: 'Waiting first connect',
      b_EXCELLENT: 'Excellent', b_GOOD: 'Good', b_NEEDS_ATTENTION: 'Needs attention', b_CRITICAL: 'Critical', b_NO_DATA: 'No data',
      p_all: 'All', p_repair: 'Repair now', p_attention: 'Attention', p_nodata: 'No scan', p_ok: 'Healthy',
      all_fleets: 'All fleets',
      c_prio: 'Priority', c_car: 'Car', c_vin: 'VIN', c_fleet: 'Fleet', c_score: 'Health',
      c_faults: 'Faults', c_reason: 'Reason', c_seen: 'Last seen', c_km: 'Km', c_fuel: 'L/100',
      cars_n: 'cars', no_repair: 'No car needs immediate repair.', none: 'None.',
      page: 'Page', of: 'of', updated: 'Updated',
      never: 'never', just_now: 'just now', ago_m: 'm', ago_h: 'h', ago_d: 'd',
      d_current: 'Current faults', d_recurring: 'Recurring faults', d_scans: 'Recent scans',
      d_trips: 'Recent trips', d_action: 'Action', d_in_scans: 'in', d_scans_word: 'scans',
      f_vin: 'VIN', f_fuel: 'Fuel', f_fleet: 'Fleet', f_scans: 'Scans', f_trips: 'Trips',
      f_km: 'Km', f_l100: 'L/100 km', f_odo: 'Odometer', f_seen: 'Last seen', f_reg: 'Registered',
      t_date: 'Date', t_codes: 'Codes', t_score: 'Health', t_dist: 'Distance', t_avg: 'Avg', t_max: 'Max',
      r_enrolled: 'Added now', r_pending: 'Join on first connect', r_invalid: 'Invalid VINs',
      r_other: "In another company's fleet (not moved)",
      bad_key: 'The key is wrong or was revoked.', net_err: 'Could not reach the platform. Try again.',
      waking: 'The platform is waking up after being idle; this can take a minute…',
      unknown_sev: 'Severity not confirmed',
      role_org_admin: 'Company admin', role_fleet_manager: 'Fleet manager', role_fleet_viewer: 'Viewer', role_maintenance_manager: 'Maintenance',
      fuel_petrol: 'Petrol', fuel_diesel: 'Diesel', fuel_hybrid: 'Hybrid', fuel_electric: 'Electric', fuel_lpg: 'LPG', fuel_cng: 'CNG', fuel_bifuel: 'Petrol/gas',
    },
  };

  const store = {
    get(k) { try { return sessionStorage.getItem(k) || localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v, persist) {
      try { (persist ? localStorage : sessionStorage).setItem(k, v); } catch (_) {}
    },
    del(k) { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (_) {} },
    lang() { try { return localStorage.getItem('am_lang') || 'ar'; } catch (_) { return 'ar'; } },
    setLang(l) { try { localStorage.setItem('am_lang', l); } catch (_) {} },
  };

  let lang = store.lang();
  const t = (k) => (T[lang] && T[lang][k]) || T.ar[k] || k;

  // ------------------------------------------------------------------ DOM
  const $ = (id) => document.getElementById(id);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'style') el.style.cssText = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  const num = (v, digits) =>
    h('span', { class: 'num', text: v === null || v === undefined ? '—' :
      Number(v).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: digits ?? 0 }) });
  const latin = (v) => h('span', { class: 'num', text: v ?? '—' });

  function ago(iso) {
    if (!iso) return t('never');
    const ms = Date.now() - Date.parse(iso);
    if (!(ms >= 0)) return '—';
    const m = Math.round(ms / 60000);
    if (m < 1) return t('just_now');
    if (m < 60) return `${m} ${t('ago_m')}`;
    const hrs = Math.round(m / 60);
    if (hrs < 48) return `${hrs} ${t('ago_h')}`;
    return `${Math.round(hrs / 24)} ${t('ago_d')}`;
  }
  const dateStr = (iso) => iso ? new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB',
    { dateStyle: 'medium', timeStyle: 'short' }) : '—';

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
    document.querySelectorAll('[data-tp]').forEach((el) => { el.placeholder = t(el.dataset.tp); });
  }

  // ------------------------------------------------------------------ API
  const state = {
    key: store.get('am_key'),
    session: null,
    data: null,
    filter: { q: '', prio: 'all', fleet: '', stale: false },
    sort: { col: null, asc: true },
    page: 0,
  };
  const PAGE = 50;

  class ApiError extends Error {
    constructor(status, msg) { super(msg); this.status = status; }
  }

  async function api(path, opts) {
    const slow = setTimeout(() => showBanner(t('waking')), 4000);
    try {
      const res = await fetch(path, {
        ...opts,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${state.key}`,
          ...(opts && opts.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.error || body.message || res.statusText);
      return body;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, t('net_err'));
    } finally {
      clearTimeout(slow);
      hideBanner();
    }
  }

  function showBanner(msg) { const b = $('banner'); if (b) { b.textContent = msg; b.hidden = false; } }
  function hideBanner() { const b = $('banner'); if (b) b.hidden = true; }

  // ------------------------------------------------------------------ auth
  async function signIn(key, remember) {
    state.key = key;
    const { session } = await api('/v1/dashboard/session');
    state.session = session;
    store.set('am_key', key, remember);
    return session;
  }

  function signOut() {
    store.del('am_key');
    state.key = null; state.session = null; state.data = null;
    clearInterval(state.timer);
    state.companies = null;
    $('companies-panel').hidden = true;
    $('company-select').hidden = true;
    $('app').hidden = true;
    $('login').hidden = false;
    $('key').value = '';
  }

  // ------------------------------------------------------------------ render
  async function load() {
    if (state.session.platform) {
      const { companies } = await api('/v1/platform/companies');
      state.companies = companies;
      if (!state.session.orgId && companies[0]) state.session.orgId = companies[0].orgId;
      renderCompanies();
      if (!state.session.orgId) {
        $('org-name').textContent = 'AutoMind';
        $('org-role').textContent = t('role_platform_owner');
        showBanner(t('no_companies'));
        return;
      }
    }
    const { dashboard } = await api(`/v1/orgs/${encodeURIComponent(state.session.orgId)}/dashboard`);
    state.data = dashboard;
    render();
  }

  function switchCompany(orgId) {
    state.session.orgId = orgId;
    state.filter = { q: '', prio: 'all', fleet: '', stale: false };
    state.page = 0;
    load().catch((e) => showBanner(e.message));
  }

  function renderCompanies() {
    const list = state.companies || [];
    $('companies-panel').hidden = false;
    const sel = clear($('company-select'));
    sel.hidden = list.length === 0;
    for (const c of list) {
      sel.append(h('option', { value: c.orgId, text: c.name, selected: c.orgId === state.session.orgId }));
    }
    const el = clear($('companies'));
    if (list.length === 0) { el.append(h('div', { class: 'empty', text: t('no_companies') })); return; }
    el.append(h('table', { class: 'mini' },
      h('tr', null, h('th', { text: t('company') }), h('th', { text: t('cars_n') }), h('th', { text: t('k_repair') }),
        h('th', { text: t('k_attention') }), h('th', { text: t('k_avg') }), h('th', { text: t('k_stale') }),
        h('th', { text: t('k_pending') })),
      ...list.map((c) => h('tr', {
        class: `click ${c.orgId === state.session.orgId ? 'current' : ''}`,
        onclick: () => switchCompany(c.orgId),
      },
        h('td', { text: c.name }), h('td', null, num(c.vehicles)),
        h('td', null, h('span', { class: c.needsRepair ? 'err-t' : '' }, num(c.needsRepair))),
        h('td', null, num(c.attention)), h('td', null, num(c.avgScore)),
        h('td', null, num(c.stale)), h('td', null, num(c.pendingVins))))));
  }

  function render() {
    const d = state.data;
    if (!d) return;
    $('org-name').textContent = d.platform ? 'AutoMind' : d.org.name;
    $('org-role').textContent = d.platform ? t('role_platform_owner') : t(`role_${d.role}`);
    $('updated').textContent = `${t('updated')}: ${dateStr(d.generatedAt)}`;
    $('enroll-open').hidden = !(d.role === 'org_admin' || d.role === 'fleet_manager');
    renderKpis(d);
    renderMix(d);
    renderQueue(d);
    renderFaults(d);
    renderFleets(d);
    renderModels(d);
    renderFilters(d);
    renderTable();
  }

  function kpi(label, value, cls, onclick) {
    return h('div', { class: `kpi ${cls || ''} ${onclick ? 'click' : ''}`, onclick },
      h('div', { class: 'v' }, value), h('div', { class: 'l', text: label }));
  }
  function focusTable(patch) {
    Object.assign(state.filter, { prio: 'all', stale: false }, patch);
    state.page = 0;
    renderFilters(state.data); renderTable();
    document.querySelector('table.cars').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderKpis(d) {
    const k = d.totals;
    clear($('kpis')).append(...[
      kpi(t('k_total'), num(k.vehicles), 'blue', () => focusTable({})),
      kpi(t('k_repair'), num(k.needsRepair), 'red', () => focusTable({ prio: 'repair' })),
      kpi(t('k_attention'), num(k.attention), 'amber', () => focusTable({ prio: 'attention' })),
      kpi(t('k_ok'), num(k.healthy), 'green', () => focusTable({ prio: 'ok' })),
      kpi(t('k_nodata'), num(k.noData), 'grey', () => focusTable({ prio: 'nodata' })),
      kpi(t('k_stale'), num(k.stale), 'amber', () => focusTable({ stale: true })),
      kpi(t('k_avg'), h('span', { dir: 'ltr' }, num(k.avgScore), h('small', { class: 'muted', text: ' /100' }))),
      kpi(t('k_km'), num(k.totalKm)),
      kpi(t('k_fuel'), k.avgLPer100 === null ? num(null)
        : h('span', { dir: 'ltr' }, num(k.avgLPer100, 1), h('small', { class: 'muted', text: ' L/100' }))),
      k.pendingVins > 0 ? kpi(t('k_pending'), num(k.pendingVins), 'grey') : null,
    ].filter(Boolean));
  }

  const BANDS = ['EXCELLENT', 'GOOD', 'NEEDS_ATTENTION', 'CRITICAL', 'NO_DATA'];
  function renderMix(d) {
    const total = BANDS.reduce((a, b) => a + (d.bands[b] || 0), 0);
    const mix = clear($('mix'));
    const legend = clear($('mix-legend'));
    for (const b of BANDS) {
      const n = d.bands[b] || 0;
      if (n > 0) mix.append(h('span', { class: `b-${b}`, style: `flex:${n}`, title: `${t('b_' + b)}: ${n}` }));
      legend.append(h('span', null, h('i', { class: `b-${b}` }), `${t('b_' + b)} `, num(n)));
    }
    const note = clear($('mix-note'));
    if (total) note.append(num(total), ` ${t('cars_n')}`);
  }

  function scoreBox(r) {
    return h('div', { class: `score ${r.band || ''}` }, r.score === null ? '—' : num(r.score));
  }

  function carLine(r) {
    return h('div', { class: 'row', onclick: () => openCar(r.vehicleId) },
      scoreBox(r),
      h('div', { class: 'grow' },
        h('div', { class: 'title', text: r.label || r.vin || r.vehicleId }),
        h('div', { class: 'sub', text: r.reasonAr })),
      h('div', { class: 'muted small', text: ago(r.lastSeenAt) }));
  }

  function renderQueue(d) {
    const q = d.vehicles.filter((r) => r.priority === 'repair').slice(0, 8);
    const el = clear($('queue'));
    if (q.length === 0) el.append(h('div', { class: 'empty', text: t('no_repair') }));
    else el.append(...q.map(carLine));
  }

  function renderFaults(d) {
    const el = clear($('faults'));
    if (d.topFaults.length === 0) { el.append(h('div', { class: 'empty', text: t('none') })); return; }
    const max = Math.max(...d.topFaults.map((f) => f.vehicles));
    for (const f of d.topFaults) {
      el.append(h('div', { class: 'row', onclick: () => focusTable({ q: f.code }) },
        h('code', { text: f.code }),
        h('div', { class: 'grow' }, h('div', { class: 'sub', text: f.titleAr })),
        h('div', { class: `bar ${f.critical ? 'crit' : ''}` }, h('span', { style: `width:${(f.vehicles / max) * 100}%` })),
        num(f.vehicles)));
    }
  }

  function renderFleets(d) {
    const el = clear($('fleets'));
    if (d.fleets.length === 0) { el.append(h('div', { class: 'empty', text: t('none') })); return; }
    el.append(h('table', { class: 'mini' },
      h('tr', null, h('th', { text: t('c_fleet') }), h('th', { text: t('cars_n') }), h('th', { text: t('k_avg') }),
        h('th', { text: t('k_repair') }), h('th', { text: t('k_stale') })),
      ...d.fleets.map((f) => h('tr', { style: 'cursor:pointer', onclick: () => focusTable({ fleet: f.fleetId }) },
        h('td', { text: f.name }), h('td', null, num(f.vehicles)), h('td', null, num(f.avgScore)),
        h('td', null, num(f.needsRepair)), h('td', null, num(f.stale))))));
  }

  function renderModels(d) {
    const el = clear($('models'));
    if (d.models.length === 0) { el.append(h('div', { class: 'empty', text: t('none') })); return; }
    el.append(h('table', { class: 'mini' },
      h('tr', null, h('th', { text: t('c_car') }), h('th', { text: t('cars_n') }), h('th', { text: t('k_avg') }),
        h('th', { text: t('k_repair') })),
      ...d.models.map((m) => h('tr', null,
        h('td', { text: m.label }), h('td', null, num(m.vehicles)), h('td', null, num(m.avgScore)),
        h('td', null, num(m.needsRepair))))));
  }

  // ------------------------------------------------------------------ table
  const COLS = [
    { k: 'priority', t: 'c_prio', v: (r) => ({ repair: 0, attention: 1, nodata: 2, ok: 3 })[r.priority] },
    { k: 'label', t: 'c_car', v: (r) => r.label },
    { k: 'vin', t: 'c_vin', v: (r) => r.vin || '' },
    { k: 'fleet', t: 'c_fleet', v: (r) => r.fleetName || '' },
    { k: 'score', t: 'c_score', v: (r) => (r.score === null ? 999 : r.score) },
    { k: 'faults', t: 'c_faults', v: (r) => r.criticalFaults * 1000 + r.faultCount },
    { k: 'reason', t: 'c_reason', v: (r) => r.reasonAr },
    { k: 'seen', t: 'c_seen', v: (r) => (r.lastSeenAt ? -Date.parse(r.lastSeenAt) : 0) },
    { k: 'km', t: 'c_km', v: (r) => r.tripKm },
    { k: 'fuel', t: 'c_fuel', v: (r) => (r.avgLPer100 === null ? 999 : r.avgLPer100) },
  ];

  function renderFilters(d) {
    $('search').value = state.filter.q;
    $('stale-only').checked = state.filter.stale;
    const counts = { all: d.vehicles.length };
    for (const r of d.vehicles) counts[r.priority] = (counts[r.priority] || 0) + 1;
    clear($('chips')).append(...['all', 'repair', 'attention', 'nodata', 'ok'].map((p) =>
      h('button', {
        type: 'button', class: `chip ${state.filter.prio === p ? 'on' : ''}`,
        onclick: () => { state.filter.prio = p; state.page = 0; renderFilters(d); renderTable(); },
      }, `${t('p_' + p)} `, num(counts[p] || 0))));
    const sel = clear($('fleet-filter'));
    sel.append(h('option', { value: '', text: t('all_fleets') }),
      ...d.fleets.map((f) => h('option', { value: f.fleetId, text: f.name, selected: state.filter.fleet === f.fleetId })));
    sel.hidden = d.fleets.length < 2;
    const head = clear($('cars-head'));
    for (const c of COLS) {
      const sorted = state.sort.col === c.k;
      head.append(h('th', {
        class: `${sorted ? 'sorted' : ''} ${sorted && state.sort.asc ? 'asc' : ''}`,
        text: t(c.t),
        onclick: () => {
          state.sort = { col: c.k, asc: sorted ? !state.sort.asc : true };
          renderFilters(d); renderTable();
        },
      }));
    }
  }

  function filtered() {
    const f = state.filter;
    const q = f.q.trim().toUpperCase();
    let rows = state.data.vehicles.filter((r) =>
      (f.prio === 'all' || r.priority === f.prio) &&
      (!f.fleet || r.fleetId === f.fleet) &&
      (!f.stale || r.stale) &&
      (!q || (r.vin || '').includes(q) || r.label.toUpperCase().includes(q) ||
        r.codes.some((c) => c.includes(q)) || r.reasonAr.includes(f.q.trim())));
    if (state.sort.col) {
      const col = COLS.find((c) => c.k === state.sort.col);
      const dir = state.sort.asc ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const x = col.v(a), y = col.v(b);
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
      });
    }
    return rows;
  }

  function renderTable() {
    const rows = filtered();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    state.page = Math.min(state.page, pages - 1);
    const slice = rows.slice(state.page * PAGE, state.page * PAGE + PAGE);
    clear($('cars-body')).append(...slice.map((r) => h('tr', { onclick: () => openCar(r.vehicleId) },
      h('td', null, h('span', { class: `prio ${r.priority}`, text: t('p_' + r.priority) })),
      h('td', null, r.label, r.stale ? h('span', { class: 'stale', text: '● ' + ago(r.lastSeenAt) }) : null),
      h('td', null, latin(r.vin)),
      h('td', { text: r.fleetName || '—' }),
      h('td', null, scoreBox(r)),
      h('td', null, num(r.faultCount), r.criticalFaults ? h('span', { class: 'err-t', dir: 'ltr', text: ` (${r.criticalFaults}!)` }) : null),
      h('td', { class: 'muted', text: r.reasonAr }),
      h('td', { class: 'muted', text: ago(r.lastSeenAt) }),
      h('td', null, num(r.tripKm)),
      h('td', null, num(r.avgLPer100, 1)))));
    if (slice.length === 0) {
      $('cars-body').append(h('tr', null, h('td', { colspan: COLS.length, class: 'empty', text: t('none') })));
    }
    $('page-info').textContent = `${t('page')} ${state.page + 1} ${t('of')} ${pages} · ${rows.length} ${t('cars_n')}`;
    $('prev').disabled = state.page === 0;
    $('next').disabled = state.page >= pages - 1;
  }

  function exportCsv() {
    const rows = filtered();
    const esc = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      // Neutralise spreadsheet formulas, then quote.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const head = ['priority', 'car', 'vin', 'fleet', 'fuel', 'health', 'band', 'faults', 'critical',
      'codes', 'reason', 'last_seen', 'last_scan', 'km', 'l_per_100', 'silent_7d'];
    const lines = [head.join(',')].concat(rows.map((r) => [
      r.priority, r.label, r.vin, r.fleetName, r.fuelType, r.score, r.band, r.faultCount, r.criticalFaults,
      r.codes.join(' '), r.reasonAr, r.lastSeenAt, r.lastDiagnosticAt, r.tripKm, r.avgLPer100, r.stale,
    ].map(esc).join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `fleet-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ------------------------------------------------------------------ detail
  function fact(label, value) {
    return h('div', { class: 'fact' }, h('div', { class: 'l', text: label }), h('div', { class: 'v' }, value));
  }

  async function openCar(vehicleId) {
    const body = clear($('drawer-body'));
    body.append(h('p', { class: 'muted', text: '…' }));
    $('drawer').hidden = false;
    try {
      const d = await api(`/v1/orgs/${encodeURIComponent(state.session.orgId)}/vehicles/${encodeURIComponent(vehicleId)}`);
      clear(body);
      const v = d.vehicle, s = d.summary, tot = d.totals;
      // Through h(): it drops the null sections; DOM append would print them.
      body.append(h('div', null,
        h('h2', { style: 'font-size:20px;margin-bottom:4px', text: `${v.make} ${v.model} ${v.year}` }),
        s ? h('div', { style: 'display:flex;gap:10px;align-items:center;margin-bottom:12px' },
          h('span', { class: `prio ${s.priority}`, text: t('p_' + s.priority) }),
          scoreBox(s), h('span', { class: 'muted', text: s.reasonAr })) : null,
        h('div', { class: 'facts' },
          fact(t('f_vin'), latin(v.vin)),
          fact(t('f_fuel'), v.fuelType ? t('fuel_' + v.fuelType) : '—'),
          fact(t('f_fleet'), v.fleetName || '—'),
          fact(t('f_seen'), s ? ago(s.lastSeenAt) : '—'),
          fact(t('f_scans'), num(tot && tot.scans)),
          fact(t('f_trips'), num(tot && tot.trips)),
          fact(t('f_km'), num(tot && tot.km)),
          fact(t('f_l100'), num(tot && tot.avgLPer100, 1)),
          fact(t('f_odo'), num(tot && tot.lastOdometerKm)),
          fact(t('f_reg'), dateStr(v.registeredAt))),
        h('h3', { text: t('d_current') }),
        d.currentFaults.length === 0 ? h('div', { class: 'empty', text: t('none') })
          : h('div', null, d.currentFaults.map((f) => h('div', { class: `fault ${f.severityKnown ? f.severity : ''}` },
            h('div', { class: 't' }, h('code', { text: f.code }), ' ', f.titleAr,
              f.severityKnown ? null : h('span', { class: 'muted small', text: ` · ${t('unknown_sev')}` })),
            f.descriptionAr ? h('p', { text: f.descriptionAr }) : null,
            f.actionAr ? h('p', { class: 'act' }, h('b', { text: `${t('d_action')}: ` }), f.actionAr) : null))),
        d.recurring.length ? h('h3', { text: t('d_recurring') }) : null,
        d.recurring.length ? h('div', null, ...d.recurring.map((r) =>
          h('div', { class: 'row', style: 'cursor:default' }, h('code', { text: r.code }),
            h('span', { class: 'muted' }, `${t('d_in_scans')} `, num(r.scans), ` ${t('d_scans_word')}`)))) : null,
        h('h3', { text: t('d_scans') }),
        d.scans.length === 0 ? h('div', { class: 'empty', text: t('none') }) : h('table', { class: 'mini' },
          h('tr', null, h('th', { text: t('t_date') }), h('th', { text: t('t_score') }), h('th', { text: t('t_codes') })),
          ...d.scans.map((x) => h('tr', null, h('td', { text: dateStr(x.recordedAt) }),
            h('td', null, h('span', { class: `score ${x.band}` }, num(x.score))),
            h('td', null, x.codes.length ? x.codes.map((c) => h('code', { text: c, style: 'margin-inline-end:4px' })) : '—')))),
        h('h3', { text: t('d_trips') }),
        d.trips.length === 0 ? h('div', { class: 'empty', text: t('none') }) : h('table', { class: 'mini' },
          h('tr', null, h('th', { text: t('t_date') }), h('th', { text: t('t_dist') }), h('th', { text: t('t_avg') }),
            h('th', { text: t('t_max') }), h('th', { text: t('f_l100') })),
          ...d.trips.map((x) => h('tr', null, h('td', { text: dateStr(x.endedAt) }),
            h('td', { dir: 'ltr' }, num(x.distanceKm, 1), ' km'), h('td', { dir: 'ltr' }, num(x.avgSpeedKph), ' km/h'),
            h('td', { dir: 'ltr' }, num(x.maxSpeedKph), ' km/h'), h('td', null, num(x.lPer100, 1))))),
      ));
    } catch (e) {
      clear(body).append(h('p', { class: 'error', text: e.message }));
    }
  }

  // ------------------------------------------------------------------ enroll
  function openEnroll() {
    const sel = clear($('enroll-fleet'));
    for (const f of state.data.fleets) sel.append(h('option', { value: f.fleetId, text: f.name }));
    clear($('enroll-result'));
    $('enroll').hidden = false;
    $('enroll-vins').focus();
  }

  async function submitEnroll(ev) {
    ev.preventDefault();
    const out = clear($('enroll-result'));
    out.className = 'result';
    const btn = ev.submitter || ev.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const r = await api(`/v1/orgs/${encodeURIComponent(state.session.orgId)}/enroll`, {
        method: 'POST',
        body: JSON.stringify({ vins: $('enroll-vins').value, fleetId: $('enroll-fleet').value }),
      });
      const line = (cls, label, list) => list.length ? h('div', { class: cls },
        h('b', null, `${label}: `), num(list.length),
        h('div', { class: 'muted small num', text: list.slice(0, 20).join('  ') + (list.length > 20 ? ' …' : '') })) : null;
      out.append(...[
        line('ok-t', t('r_enrolled'), r.enrolled),
        line('warn-t', t('r_pending'), r.pending),
        line('err-t', t('r_other'), r.otherOrg),
        line('err-t', t('r_invalid'), r.invalid)].filter(Boolean));
      if (r.enrolled.length) $('enroll-vins').value = '';
      await load();
    } catch (e) {
      out.append(h('div', { class: 'err-t', text: e.message }));
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------------------------ boot
  async function enterApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    await load();
    clearInterval(state.timer);
    state.timer = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 120000);
  }

  function wire() {
    document.querySelectorAll('.lang-toggle').forEach((b) => b.addEventListener('click', () => {
      lang = lang === 'ar' ? 'en' : 'ar';
      store.setLang(lang);
      applyLang();
      if (state.session && state.session.platform) renderCompanies();
      render();
    }));

    $('login-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      $('login-error').textContent = '';
      const key = $('key').value.trim();
      try {
        await signIn(key, $('remember').checked);
        await enterApp();
      } catch (e) {
        $('login-error').textContent = e.status === 401 || e.status === 403 ? t('bad_key') : e.message;
      }
    });

    // The browser's own "fill out this field" is always in its language.
    $('key').addEventListener('invalid', (e) => e.target.setCustomValidity(t('key_required')));
    $('key').addEventListener('input', (e) => e.target.setCustomValidity(''));
    $('signout').addEventListener('click', signOut);
    $('company-select').addEventListener('change', (e) => switchCompany(e.target.value));
    $('refresh').addEventListener('click', () => load().catch((e) => showBanner(e.message)));
    $('search').addEventListener('input', (e) => { state.filter.q = e.target.value; state.page = 0; renderTable(); });
    $('fleet-filter').addEventListener('change', (e) => { state.filter.fleet = e.target.value; state.page = 0; renderTable(); });
    $('stale-only').addEventListener('change', (e) => { state.filter.stale = e.target.checked; state.page = 0; renderTable(); });
    $('prev').addEventListener('click', () => { state.page--; renderTable(); });
    $('next').addEventListener('click', () => { state.page++; renderTable(); });
    $('export').addEventListener('click', exportCsv);
    $('drawer-close').addEventListener('click', () => { $('drawer').hidden = true; });
    $('drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') $('drawer').hidden = true; });
    $('enroll-open').addEventListener('click', openEnroll);
    $('enroll-close').addEventListener('click', () => { $('enroll').hidden = true; });
    $('enroll').addEventListener('click', (e) => { if (e.target.id === 'enroll') $('enroll').hidden = true; });
    $('enroll-form').addEventListener('submit', submitEnroll);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { $('drawer').hidden = true; $('enroll').hidden = true; }
    });
  }

  async function boot() {
    applyLang();
    wire();
    if (state.key) {
      try {
        state.session = (await api('/v1/dashboard/session')).session;
        await enterApp();
        return;
      } catch (e) {
        if (e.status === 401 || e.status === 403) store.del('am_key');
      }
    }
    $('login').hidden = false;
  }

  boot();
})();

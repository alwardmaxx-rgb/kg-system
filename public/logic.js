/* قواعد العمل المشتركة بين الخادم والواجهة: من يرى ماذا ومن يفعل ماذا */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KG = api;
})(this, function () {
  'use strict';

  var ROLES = {
    gm: 'المدير العام',
    manager: 'مدير مباشر / فرع',
    employee: 'موظف / مختص',
    rep: 'مندوب',
    agent: 'وكيل خارجي',
    accountant: 'محاسب'
  };
  var BRANCHES = ['صنعاء', 'موسكو', 'إسطنبول', 'خارجي'];
  var PRIORITIES = ['normal', 'high', 'urgent'];
  var CARD_TYPES = ['account', 'price', 'exec'];
  var CURRENCIES = ['USD', 'EUR', 'SAR', 'YER', 'RUB', 'TRY', 'AED'];

  function activeIds(members) {
    return Object.keys(members).filter(function (k) { return members[k].active !== false; });
  }
  function roleOf(members, uid) {
    var m = members[uid];
    return m && m.active !== false ? m.role : null;
  }
  function teamOf(members, id) {
    return activeIds(members).filter(function (k) { return members[k].managerId === id; });
  }
  function isManagerRole(r) { return r === 'gm' || r === 'manager'; }

  /* لمن يستطيع المستخدم إسناد مهمة */
  function assignable(members, uid) {
    var r = roleOf(members, uid);
    if (!r || r === 'agent') return [];
    if (r === 'gm') return activeIds(members).filter(function (k) { return members[k].role !== 'agent'; });
    if (r === 'manager') return [uid].concat(teamOf(members, uid));
    return [uid];
  }

  /* المعتمد: المدير المباشر للمكلّف، وإلا منشئ المهمة، ولا يعتمد أحد مهمته بنفسه */
  function approverFor(members, assignee, creator) {
    var m = members[assignee];
    var a = m && m.managerId;
    if (a && a !== assignee && members[a] && members[a].active !== false) return a;
    if (creator !== assignee) return creator;
    return null;
  }

  function canSeeTask(members, uid, t) {
    var r = roleOf(members, uid);
    if (!r || r === 'agent') return false;
    if (r === 'gm') return true;
    if (t.assignee === uid || t.creator === uid || t.approver === uid) return true;
    if (r === 'manager' && teamOf(members, uid).indexOf(t.assignee) >= 0) return true;
    return false;
  }

  function cardStatus(c, nowIso) {
    var n = nowIso ? new Date(nowIso) : new Date();
    if (c.status === 'open' && c.deadline && new Date(c.deadline) < n) return 'expired';
    return c.status;
  }

  function specsOf(members, uid) {
    var m = members[uid];
    return (m && m.specialties) || [];
  }

  /* هل يستطيع المستخدم استلام هذا الطلب والرد عليه كمختص */
  function canHandle(members, uid, c) {
    var r = roleOf(members, uid);
    if (!r || c.creator === uid) return false;
    if (isManagerRole(r)) return true;
    if (c.visibility === 'custom' && (c.viewers || []).indexOf(uid) >= 0) return true;
    return specsOf(members, uid).indexOf(c.country) >= 0;
  }

  function canSeeCard(members, uid, c) {
    var r = roleOf(members, uid);
    if (!r) return false;
    if (isManagerRole(r)) return true;
    if (c.creator === uid || c.claimedBy === uid) return true;
    var spec = specsOf(members, uid).indexOf(c.country) >= 0;
    if (spec && !c.claimedBy) return true;
    if (r !== 'agent' && c.visibility === 'public') return true;
    if (c.visibility === 'custom' && (c.viewers || []).indexOf(uid) >= 0) return true;
    return false;
  }

  /* ---------- المال: المبالغ أعداد صحيحة بأصغر وحدة للعملة ---------- */
  var DEC = { USD: 2, EUR: 2, SAR: 2, YER: 0, RUB: 2, TRY: 2, AED: 2 };
  // الأسعار تُضبط مقابل الدولار: لكل عملة كم وحدة منها تساوي 1 دولار (شراء الدولار وبيعه)
  var BASE = 'USD';
  var CUR_NAMES = { USD: 'دولار أمريكي', EUR: 'يورو', SAR: 'ريال سعودي', YER: 'ريال يمني', RUB: 'روبل روسي', TRY: 'ليرة تركية', AED: 'درهم إماراتي' };
  var DEFAULT_CURRENCIES = CURRENCIES.map(function (c) { return { code: c, name: CUR_NAMES[c], dec: DEC[c], active: true }; });

  /* قائمة العملات قابلة للتعديل من الإدارة: تُحدَّث المصفوفات نفسها حتى يراها كل من يستخدمها */
  function setCurrencies(list) {
    if (!list || !list.length) return;
    CURRENCIES.length = 0;
    list.forEach(function (c) {
      DEC[c.code] = c.dec; CUR_NAMES[c.code] = c.name;
      if (c.active !== false) CURRENCIES.push(c.code);
    });
    if (CURRENCIES.indexOf('USD') < 0) CURRENCIES.unshift('USD');
  }

  /* السعر المحفوظ: كم وحدة من العملة مقابل 1 دولار (buy = نشتري الدولار، sell = نبيع الدولار)
     ويُحوَّل هنا إلى قيمة الوحدة الواحدة بالدولار: ما ندفعه حين نشتريها (buy) وما نأخذه حين نبيعها (sell) */
  function rateConv(row, code) {
    if (code === 'USD') return { buy: 1, sell: 1 };
    if (!row || !(row.buy > 0) || !(row.sell > 0)) return null;
    return { buy: 1 / row.sell, sell: 1 / row.buy };
  }
  /* سعر التحويل من عملة إلى أخرى بأسعار الصرف المعتمدة */
  function crossRate(rowFrom, from, rowTo, to) {
    var rf = rateConv(rowFrom, from), rt = rateConv(rowTo, to);
    return rf && rt ? rf.buy / rt.sell : null;
  }
  var CASH_BRANCHES = ['صنعاء', 'موسكو', 'إسطنبول'];
  var BRANCH_COUNTRY = { 'صنعاء': 'اليمن', 'موسكو': 'روسيا', 'إسطنبول': 'تركيا' };

  /* يحوّل نصاً مثل "1,250.5" إلى 125050 سنتاً بدون أي عملية عشرية، أو null إن كان غير صحيح */
  function toMinor(v, cur) {
    var d = DEC[cur]; if (d == null) return null;
    var s = String(v == null ? '' : v).replace(/[,\s٬]/g, '').replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 1632); }).replace('٫', '.');
    var m = /^(\d{1,13})(?:\.(\d+))?$/.exec(s);
    if (!m) return null;
    var frac = m[2] || '';
    if (frac.length > d) { if (/[^0]/.test(frac.slice(d))) return null; frac = frac.slice(0, d); }
    while (frac.length < d) frac += '0';
    return Number(m[1] + frac);
  }
  function fmtMoney(minor, cur, signed) {
    if (minor == null || isNaN(minor)) return '—';
    var d = DEC[cur] == null ? 2 : DEC[cur];
    var neg = minor < 0, a = Math.abs(Math.round(minor));
    var s = String(a); while (s.length <= d) s = '0' + s;
    var ip = d ? s.slice(0, -d) : s, fp = d ? s.slice(-d) : '';
    ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : (signed && minor > 0 ? '+' : '')) + ip + (d ? '.' + fp : '');
  }
  function toMajor(minor, cur) { return minor / Math.pow(10, DEC[cur] == null ? 2 : DEC[cur]); }

  /* الأقسام التي يستطيع المدير العام إخفاءها عن أي مستخدم (فوق ما يسمح به دوره) */
  var SECTIONS = [['tasks', 'المهام'], ['board', 'الطلبات الداخلية'], ['reports', 'التقارير'], ['creqs', 'طلبات العملاء'], ['cchats', 'محادثات العملاء'],
    ['cash', 'الصندوق والشباك'], ['transfers', 'الحوالات'], ['customers', 'العملاء'], ['approvals', 'الاعتمادات'], ['agents', 'الوكلاء'],
    ['ledger', 'الدفتر المحاسبي'], ['rates', 'الأسعار والعمولات'], ['finreports', 'التقارير المالية'], ['audit', 'سجل التدقيق']];
  var CAP_SECTION = { counter: 'cash', customers: 'customers', approve: 'approvals', ledger: 'ledger', settle: 'ledger', finReports: 'finreports' };
  function hidden(members, uid, section) { var m = members[uid]; return !!(m && m.role !== 'gm' && m.hide && m.hide.indexOf(section) >= 0); }

  /* صلاحيات المال */
  function can(members, uid, cap, extra) {
    var r = roleOf(members, uid);
    if (!r) return false;
    if (CAP_SECTION[cap] && hidden(members, uid, CAP_SECTION[cap])) return false;
    switch (cap) {
      case 'counter': return r === 'gm' || r === 'manager' || r === 'employee';        // عمليات الشباك
      case 'customers': return r === 'gm' || r === 'manager' || r === 'employee' || r === 'accountant';
      case 'approve': return r === 'gm' || r === 'manager';                              // اعتماد ما فوق السقف
      case 'ledger': return r === 'gm' || r === 'accountant';                            // الدفتر والميزان
      case 'finReports': return r === 'gm' || r === 'accountant' || r === 'manager';
      case 'settle': return r === 'gm' || r === 'accountant';                            // طلب تسوية أو قيد عكسي
      case 'rates': return r === 'gm' || (extra && extra.indexOf(uid) >= 0);
      case 'admin': return r === 'gm';
      case 'agentPortal': return r === 'agent';
    }
    return false;
  }

  return {
    ROLES: ROLES, BRANCHES: BRANCHES, PRIORITIES: PRIORITIES, CARD_TYPES: CARD_TYPES, CURRENCIES: CURRENCIES,
    activeIds: activeIds, roleOf: roleOf, teamOf: teamOf, isManagerRole: isManagerRole,
    assignable: assignable, approverFor: approverFor, canSeeTask: canSeeTask,
    cardStatus: cardStatus, canHandle: canHandle, canSeeCard: canSeeCard, specsOf: specsOf,
    SECTIONS: SECTIONS, hidden: hidden,
    DEC: DEC, BASE: BASE, CUR_NAMES: CUR_NAMES, CASH_BRANCHES: CASH_BRANCHES, DEFAULT_CURRENCIES: DEFAULT_CURRENCIES,
    setCurrencies: setCurrencies, rateConv: rateConv, crossRate: crossRate, BRANCH_COUNTRY: BRANCH_COUNTRY,
    toMinor: toMinor, fmtMoney: fmtMoney, toMajor: toMajor, can: can
  };
});

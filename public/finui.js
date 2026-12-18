/* خلدون جميل · الواجهة المالية: الصندوق، الحوالات، العملاء، الاعتمادات، الوكلاء، الدفتر، الأسعار، التقارير */
(function () {
'use strict';
var K = window.KGApp, S = K.S, esc = K.esc, A = K.A, EXT = K.EXT, val = K.val;
var CUR = KG.CURRENCIES, CB = KG.CASH_BRANCHES;

var OP_KIND = { deposit: 'إيداع نقدي', withdraw: 'سحب نقدي', exchange: 'مصارفة', transfer: 'حوالة صادرة', payout: 'تسليم حوالة', transfer_cancel: 'إلغاء حوالة', expense: 'مصروف', agent_settle: 'تسوية وكيل', branch_settle: 'تسوية بين الفروع', cash_bank: 'إيداع أو سحب بنكي', reversal: 'قيد عكسي', opening: 'أرصدة افتتاحية' };
var OP_ST = { pending: ['بانتظار الاعتماد', 's-wait'], posted: ['منفّذة', 's-ok'], rejected: ['مرفوضة', 's-bad'], cancelled: ['ملغاة', 's-mute'] };
var TR_ST = { ready: ['جاهزة للتسليم', 's-new'], processing: ['بانتظار التحويل البنكي', 's-work'], on_hold: ['موقوفة · طلب إلغاء', 's-wait'], paid: ['مسلّمة', 's-ok'], cancelled: ['ملغاة', 's-mute'] };
var PAYOUT = { branch: 'نقداً من فرع', agent: 'نقداً عبر وكيل', account: 'إيداع في حساب عميل', bank: 'تحويل إلى حساب بنكي' };
var KYC = { basic: 'تحقق أساسي', full: 'تحقق كامل' };
var CLS = { individual: 'فردي', merchant: 'تاجر', company: 'شركة', vip: 'كبار العملاء' };
var ACC_KIND = { cash: 'الصناديق', bank: 'البنوك', customer: 'حسابات العملاء', transit: 'حوالات قيد التسليم', agent: 'الوكلاء', branch: 'جاري الفروع', comm: 'إيراد العمولات', fx: 'مراكز الصرف', agentcomm: 'عمولات الوكلاء', cashdiff: 'عجز وزيادة الصناديق', expense: 'مصروفات تشغيلية', opening: 'أرصدة افتتاحية' };
var ACC_TYPE = { asset: 'أصول', liability: 'التزامات', income: 'إيرادات', expense: 'مصروفات', equity: 'حقوق ملكية', position: 'مراكز صرف' };

/* ---------- أدوات ---------- */
function F() { return S.fin || {}; }
function can(cap) { return KG.can(S.members, S.uid, cap, (F().settings || {}).rateDelegates || []); }
function role() { return K.role(); }
function myBranch() { var m = K.me(); return m ? m.branch : ''; }
function M(minor, c, signed) { return '<span class="num" dir="ltr">' + esc(KG.fmtMoney(minor, c, signed)) + ' ' + esc(c) + '</span>'; }
function Mtxt(minor, c) { return KG.fmtMoney(minor, c) + ' ' + c; }
function newIdem() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
function stp(map, k) { return K.st(map, k); }
function custById(id) { return (F().customers || []).find(function (c) { return c.id === id; }); }
function custLabel(c) { return c.name + ' · ' + c.phone; }
function avail(c, cur) { var b = c && c.balances && c.balances[cur]; return b ? -b.bal - b.held : 0; }
function agentName(id) { return K.nm(id); }
function opts(list, sel) { return list.map(function (x) { var v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return K.opt(v, l, v === sel); }).join(''); }
function curSel(id, sel, list) { return '<select id="' + id + '">' + opts(list || CUR, sel || 'USD') + '</select>'; }
function fld(id, label, inner, hint) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + inner + (hint ? '<div class="small muted" id="' + id + '-h">' + hint + '</div>' : '') + '</div>'; }
function inp(id, attrs) { return '<input id="' + id + '" ' + (attrs || '') + '>'; }
function amtInp(id, v) { return '<input id="' + id + '" inputmode="decimal" dir="ltr" autocomplete="off" value="' + esc(v || '') + '">'; }
function day(iso) { return iso ? new Date(iso).toLocaleDateString('ar', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'; }
function todayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); }
async function getJson(url) {
  var r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  var d = {}; try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(d.error || 'تعذّر التحميل');
  return d;
}
function csvDownload(name, rows) {
  var csv = rows.map(function (l) { return l.map(function (x) { var s = String(x == null ? '' : x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','); }).join('\n');
  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function tbl(head, rows, empty) {
  return '<div class="tablebox"><table><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="muted">' + (empty || 'لا توجد بيانات') + '</td></tr>') + '</tbody></table></div>';
}
function balChips(b) {
  var ks = Object.keys(b || {}).filter(function (c) { return b[c].bal !== 0 || b[c].held; });
  if (!ks.length) return '<span class="muted small">لا رصيد</span>';
  return ks.map(function (c) { var x = b[c]; return '<span class="chip-bal">' + M(-x.bal, c) + (x.held ? ' <span class="muted small">(محجوز ' + esc(KG.fmtMoney(x.held, c)) + ')</span>' : '') + '</span>'; }).join(' ');
}

/* ---------- بيانات تُحمَّل عند فتح الشاشة ---------- */
var cache = {}, inflight = {};
function lazy(key, url, after) {
  if (cache[key] && !cache[key].stale) return cache[key].data;
  if (!inflight[key]) {
    inflight[key] = getJson(url).then(function (d) { cache[key] = { data: d }; if (after) after(d); }, function (e) { cache[key] = { data: { error: e.message } }; })
      .finally(function () { delete inflight[key]; K.render(); });
  }
  return cache[key] ? cache[key].data : null;
}
function invalidate() { Object.keys(cache).forEach(function (k) { cache[k].stale = true; }); }
EXT.afterLoad.push(invalidate);
var LOADING = '<div class="empty">جارٍ التحميل…</div>';
function errBox(d) { return d && d.error ? '<div class="err">' + esc(d.error) + '</div>' : ''; }

/* ======================================================================
 * القائمة الجانبية ولوحتي
 * ====================================================================== */
function readyHere() {
  var b = myBranch();
  return (F().transfers || []).filter(function (t) { return (t.status === 'ready' && ((t.payoutKind === 'branch' && t.payoutBranch === b && can('counter')) || (t.payoutKind === 'agent' && t.payoutAgent === S.uid))) || (t.status === 'processing' && can('settle')); }).length;
}
function unread() { return (F().alerts || []).filter(function (a) { return !a.read; }).length; }
EXT.nav = function (nav, r) {
  var out = nav.slice();
  if (r === 'agent') { out.splice(1, 0, ['agent', 'حسابي والحوالات', readyHere()]); out.push(['rates', 'الأسعار', 0]); }
  else if (r === 'rep') out.push(['rates', 'الأسعار والعمولات', 0]);
  else {
    out.push(['-', 'المال']);
    if (can('counter')) out.push(['cash', 'الصندوق والشباك', F().mySession ? 0 : 0]);
    out.push(['transfers', 'الحوالات', readyHere()]);
    if (can('customers')) out.push(['customers', 'العملاء', 0]);
    out.push(['approvals', 'الاعتمادات', (F().canApprove || []).length]);
    if (can('ledger')) { out.push(['agents', 'الوكلاء', 0]); out.push(['ledger', 'الدفتر المحاسبي', 0]); }
    out.push(['rates', 'الأسعار والعمولات', 0]);
    if (can('finReports')) out.push(['finreports', 'التقارير المالية', 0]);
    if (can('admin')) out.push(['audit', 'سجل التدقيق', 0]);
  }
  out.push(['alerts', 'التنبيهات', unread()]);
  return out;
};
EXT.homeTop = function () {
  var r = role(), f = F(), h = '';
  if (r === 'rep') return '';
  if (r === 'agent') {
    var ready = (f.transfers || []).filter(function (t) { return t.status === 'ready' && t.payoutAgent === S.uid; }).length;
    return '<div class="kpis">' + K.kpi('حوالات بانتظار تسليمك', ready, 'view', 'agent') + '</div>';
  }
  h += '<div class="kpis">';
  if (can('counter')) h += K.kpi(f.mySession ? 'صندوقك مفتوح منذ' : 'صندوقك اليومي', f.mySession ? new Date(f.mySession.openedAt).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' }) : 'مغلق', 'view', 'cash');
  h += K.kpi('حوالات تنتظر التسليم', readyHere(), 'view', 'transfers');
  h += K.kpi('بانتظار اعتمادك', (f.canApprove || []).length, 'view', 'approvals');
  var mine = (f.ops || []).filter(function (o) { return o.createdBy === S.uid && o.status === 'posted' && o.createdAt >= todayStart(); }).length;
  h += K.kpi('عملياتي اليوم', mine, 'view', 'cash');
  return h + '</div>';
};

/* ======================================================================
 * الصندوق والشباك
 * ====================================================================== */
EXT.views.cash = function () {
  var f = F(), s = f.mySession, r = role();
  var h = '<div class="top"><div class="sp"><h1>الصندوق والشباك</h1><div class="muted small">' + esc(myBranch()) + ' · ' + esc(K.nm(S.uid)) + '</div></div></div>';
  if (!s) {
    h += '<div class="panel"><h2>افتح صندوقك اليومي</h2><p class="muted" style="margin:0 0 10px">لا تُنفَّذ أي عملية نقدية قبل فتح الصندوق. اكتب المبلغ الموجود في درجك الآن لكل عملة (اتركه فارغاً إن لم يوجد).</p>' +
      '<div class="f3">' + CUR.map(function (c) { return fld('so-' + c, c + ' · ' + KG.CUR_NAMES[c], amtInp('so-' + c)); }).join('') + '</div>' +
      '<div class="actions"><button class="btn gold" data-act="cashOpen">فتح الصندوق</button></div></div>';
  } else {
    var exp = s.expected || {};
    h += '<div class="panel"><div class="row"><h2 class="sp">صندوقك مفتوح منذ ' + K.fmt(s.openedAt) + '</h2><button class="btn" data-act="cashCloseM">إغلاق الصندوق</button></div>' +
      '<div class="facts">' + (Object.keys(exp).length ? Object.keys(exp).map(function (c) { return '<div><span>المتوقع في الدرج · ' + c + '</span><b>' + M(exp[c], c) + '</b></div>'; }).join('') : '<div><span>لا حركة نقدية بعد</span><b>—</b></div>') + '</div></div>';
  }
  h += '<h2 style="margin:18px 0 10px">عمليات الشباك</h2><div class="opgrid">' +
    opBtn('deposit', 'إيداع نقدي', 'في حساب عميل') + opBtn('withdraw', 'سحب نقدي', 'من حساب عميل') + opBtn('exchange', 'مصارفة', 'نقداً أو بين الحسابات') +
    opBtn('transfer', 'حوالة صادرة', 'نقداً أو من الرصيد') + '<button class="opb" data-act="payoutFind"><b>تسليم حوالة</b><span>برقم الحوالة ورمز التسليم</span></button>' +
    (r === 'gm' || r === 'manager' ? opBtn('expense', 'مصروف', 'من صندوق الفرع') : '') + '</div>';
  var mine = (f.ops || []).filter(function (o) { return o.createdBy === S.uid && o.createdAt >= todayStart(); });
  h += '<h2 style="margin:18px 0 10px">عملياتي اليوم</h2>' + opsTable(mine);
  if (f.sessions && (r === 'manager' || r === 'gm')) {
    var open = f.sessions.filter(function (x) { return !x.closedAt && x.user !== S.uid; });
    h += '<h2 style="margin:18px 0 10px">صناديق الموظفين المفتوحة</h2>' + tbl(['الموظف', 'الفرع', 'منذ', 'المتوقع', ''], open.map(function (x) {
      return '<tr><td><b>' + esc(K.nm(x.user)) + '</b></td><td>' + esc(x.branch) + '</td><td>' + K.fmt(x.openedAt) + '</td><td>' + Object.keys(x.expected || {}).map(function (c) { return M(x.expected[c], c); }).join('<br>') + '</td><td><button class="btn sm" data-act="cashCloseM" data-id="' + esc(x.id) + '">إغلاق نيابةً عنه</button></td></tr>';
    }), 'لا توجد صناديق مفتوحة');
  }
  return h;
};
function opBtn(kind, t, sub) { return '<button class="opb" data-act="opNew" data-k="' + kind + '"><b>' + t + '</b><span>' + sub + '</span></button>'; }
function opsTable(list) {
  return tbl(['رقم', 'النوع', 'التفاصيل', 'الوقت', 'الحالة', ''], list.map(function (o) {
    return '<tr><td class="num">' + o.no + '</td><td>' + esc(OP_KIND[o.kind] || o.kind) + '</td><td>' + esc(o.summary) + (o.reason ? '<div class="small muted">السبب: ' + esc(o.reason) + '</div>' : '') + '</td><td class="small">' + K.fmt(o.createdAt) + '</td><td>' + stp(OP_ST, o.status) + '</td><td><button class="btn sm" data-act="opReceipt" data-id="' + esc(o.id) + '">إيصال</button></td></tr>';
  }), 'لا عمليات');
}

A.cashOpen = function () {
  var counts = {}; CUR.forEach(function (c) { var v = val('so-' + c); if (v) counts[c] = v; });
  K.act('cashOpen', { counts: counts, idem: newIdem() }, 'فُتح الصندوق').catch(function () {});
};
A.cashCloseM = function (el) {
  var f = F(), id = el.dataset.id, s = id ? (f.sessions || []).find(function (x) { return x.id === id; }) : f.mySession;
  if (!s) return;
  S.modal = { type: 'cashClose', id: s.id, idem: newIdem() };
  var exp = s.expected || {};
  var cs = CUR.filter(function (c) { return exp[c] !== undefined; });
  K.openModal(K.head('إغلاق صندوق ' + esc(K.nm(s.user))) + '<p class="muted" style="margin:0">عدّ النقد الموجود فعلاً لكل عملة واكتبه. يقارنه النظام بالرصيد المحسوب من الحركات، وأي فرق يُسجَّل بقيد ويصل للمدير المباشر.</p>' +
    (cs.length ? '<div class="f3">' + cs.map(function (c) { return fld('sc-' + c, 'الفعلي · ' + c + ' <span class="muted">(المتوقع ' + esc(KG.fmtMoney(exp[c], c)) + ')</span>', amtInp('sc-' + c)); }).join('') + '</div>' : '<div class="empty">لا توجد عملات في هذا الصندوق</div>') +
    fld('sc-note', 'ملاحظة (إلزامية عند وجود فرق)', '<textarea id="sc-note" maxlength="500"></textarea>') +
    '<div class="actions"><button class="btn gold" data-act="cashClose">إغلاق الصندوق</button><button class="btn" data-act="close">رجوع</button></div>');
};
A.cashClose = function () {
  var m = S.modal, counts = {};
  document.querySelectorAll('[id^="sc-"]').forEach(function (i) { var c = i.id.slice(3); if (CUR.indexOf(c) >= 0) counts[c] = i.value.trim(); });
  K.act('cashClose', { sessionId: m.id, counts: counts, note: val('sc-note'), idem: m.idem }).then(function (r) {
    var diffs = Object.keys(r.result || {}).filter(function (c) { return r.result[c].diff; });
    K.toast(diffs.length ? 'أُغلق الصندوق بفرق: ' + diffs.map(function (c) { return Mtxt(r.result[c].diff, c); }).join('، ') : 'أُغلق الصندوق، والرصيد مطابق');
    K.closeModal();
  }, function () {});
};

/* ======================================================================
 * نماذج العمليات
 * ====================================================================== */
function custList() { return '<datalist id="custlist">' + (F().customers || []).filter(function (c) { return c.status === 'active'; }).map(function (c) { return '<option value="' + esc(custLabel(c)) + '">'; }).join('') + '</datalist>'; }
function custField(id, label, preset) { var c = preset && custById(preset); return fld(id, label, '<input id="' + id + '" list="custlist" autocomplete="off" placeholder="اكتب الاسم أو رقم الجوال" value="' + (c ? esc(custLabel(c)) : '') + '">', ' '); }
function custFrom(id) {
  var v = val(id); if (!v) return null;
  var c = (F().customers || []).find(function (x) { return custLabel(x) === v || x.phone === v || x.phone === '+' + v; });
  return c ? c.id : undefined;
}
function agentOpts(sel) { return (F().agents || []).filter(function (a) { return a.id !== S.uid; }).map(function (a) { return K.opt(a.id, a.label + (a.country ? ' · ' + a.country : '') + (a.active ? '' : ' (غير مفعّل مالياً)'), a.id === sel); }).join(''); }
function banksOpts(cur) { return (F().banks || []).filter(function (b) { return !cur || b.currency === cur; }).map(function (b) { return K.opt(b.id, b.name + ' · ' + b.currency, false); }).join(''); }
function countryList() { return '<datalist id="countries2">' + K.COUNTRIES.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>'; }

var FORMS = {
  deposit: function (p) {
    return custField('o-cust', 'العميل', p.customerId) + '<div class="f2">' + fld('o-cur', 'العملة', curSel('o-cur', p.currency)) + fld('o-amt', 'المبلغ', amtInp('o-amt')) + '</div>';
  },
  withdraw: function (p) { return FORMS.deposit(p); },
  exchange: function (p) {
    var mgr = K.isMgr();
    return '<div class="f2">' + fld('o-src', 'يدفع العميل', '<select id="o-src">' + opts([['cash', 'نقداً'], ['account', 'من رصيده']], p.src || 'cash') + '</select>') + fld('o-dst', 'يستلم العميل', '<select id="o-dst">' + opts([['cash', 'نقداً'], ['account', 'في حسابه']], p.dst || 'cash') + '</select>') + '</div>' +
      custField('o-cust', 'العميل (إلزامي عند استخدام الحساب)', p.customerId) + fld('o-walk', 'أو اسم عميل نقدي (اختياري)', inp('o-walk', 'maxlength="80"')) +
      '<div class="f3">' + fld('o-from', 'من عملة', curSel('o-from', p.from || 'SAR')) + fld('o-amt', 'المبلغ', amtInp('o-amt')) + fld('o-to', 'إلى عملة', curSel('o-to', p.to || 'USD')) + '</div>' +
      (mgr ? fld('o-rate', 'سعر خاص (للمدير فقط · وحدات «إلى» لكل وحدة «من»)', '<input id="o-rate" inputmode="decimal" dir="ltr" placeholder="اتركه فارغاً للسعر المعتمد">') : '') +
      '<div class="quote" id="o-quote"></div>';
  },
  transfer: function (p) {
    var isAgent = role() === 'agent', mgr = K.isMgr();
    return (isAgent ? '<div class="notice">تسجّل مبلغاً قبضته من عميل لصالح الشركة. يُقيَّد عليك (المبلغ + العمولة) في حساب التسوية.</div>' :
      fld('o-source', 'مصدر الدفع', '<select id="o-source">' + opts([['cash', 'نقداً في الفرع'], ['account', 'من رصيد العميل']], p.source || 'cash') + '</select>')) +
      '<h3>المرسل</h3>' + (isAgent ? '' : custField('o-cust', 'عميل مسجّل (إلزامي عند الدفع من الرصيد)', p.customerId)) +
      '<div class="f2">' + fld('o-sname', 'أو اسم المرسل', inp('o-sname', 'maxlength="80"')) + fld('o-sphone', 'جوال المرسل', inp('o-sphone', 'dir="ltr" inputmode="tel" placeholder="+967…"')) + '</div>' +
      '<h3>المستفيد</h3><div class="f2">' + fld('o-bname', 'الاسم الكامل كما في الهوية', inp('o-bname', 'maxlength="80"')) + fld('o-bphone', 'جوال المستفيد', inp('o-bphone', 'dir="ltr" inputmode="tel"')) +
      fld('o-fcountry', 'من دولة', '<input id="o-fcountry" list="countries2" value="' + esc(p.fromCountry || myCountry()) + '">') + fld('o-country', 'إلى دولة', '<input id="o-country" list="countries2" value="' + esc(p.country || '') + '">' + countryList()) + fld('o-city', 'المدينة', inp('o-city', 'maxlength="60"')) + '</div>' +
      fld('o-pk', 'طريقة التسليم', '<select id="o-pk">' + opts([['branch', PAYOUT.branch], ['agent', PAYOUT.agent], ['account', PAYOUT.account], ['bank', PAYOUT.bank]], p.payoutKind || 'branch') + '</select>') +
      '<div id="o-pkx"></div>' +
      '<h3>المبلغ</h3><div class="f3">' + fld('o-cur', 'العملة', curSel('o-cur', p.currency)) + fld('o-amt', 'يصل للمستفيد', amtInp('o-amt')) +
      fld('o-comm', 'العمولة', amtInp('o-comm'), mgr ? 'فارغة = حسب جدول العمولات' : 'تُحسب من جدول العمولات') + '</div>' +
      fld('o-purpose', 'الغرض من التحويل', inp('o-purpose', 'maxlength="120" placeholder="مثلاً: مصاريف عائلية"')) +
      '<div class="quote" id="o-quote"></div>';
  },
  expense: function () {
    var r = role();
    return (r === 'manager' ? '' : fld('o-branch', 'من صندوق فرع', '<select id="o-branch">' + opts(CB, myBranch()) + '</select>')) +
      '<div class="f2">' + fld('o-cur', 'العملة', curSel('o-cur')) + fld('o-amt', 'المبلغ', amtInp('o-amt')) + '</div>' +
      fld('o-cat', 'البند', '<input id="o-cat" maxlength="60" list="expcats"><datalist id="expcats"><option value="إيجار"><option value="رواتب"><option value="كهرباء وإنترنت"><option value="رسوم بنكية"><option value="ضيافة"><option value="نقل"></datalist>') +
      fld('o-note', 'ملاحظة', '<textarea id="o-note" maxlength="300"></textarea>');
  },
  agent_settle: function (p) {
    return ((F().agents || []).length ? '' : '<div class="notice">لا يوجد وكلاء بعد. أضف الوكيل من «الفريق» بدور «وكيل خارجي»، ثم أكمل ملفه (العمولة والسقف) من «الوكلاء» ← «الملف».</div>') + fld('o-agent', 'الوكيل', '<select id="o-agent">' + agentOpts(p.agentId) + '</select>') +
      '<div class="f3">' + fld('o-dir', 'الاتجاه', '<select id="o-dir">' + opts([['pay', 'ندفع له'], ['receive', 'نقبض منه']], p.direction || 'pay') + '</select>') + fld('o-cur', 'العملة', curSel('o-cur', p.currency)) + fld('o-amt', 'المبلغ', amtInp('o-amt', p.amount)) + '</div>' +
      '<div class="f2">' + fld('o-via', 'عن طريق', '<select id="o-via">' + opts([['cash', 'صندوق فرع'], ['bank', 'حساب بنكي']], 'cash') + '</select>') + fld('o-branch', 'الصندوق', '<select id="o-branch">' + opts(CB, myBranch()) + '</select>') + fld('o-bank', 'الحساب البنكي', '<select id="o-bank"><option value="">—</option>' + banksOpts() + '</select>') + '</div>' +
      fld('o-note', 'الإثبات / رقم الإيصال (إلزامي)', '<textarea id="o-note" maxlength="300"></textarea>') + '<div class="small muted">تحتاج التسوية اعتماد المدير العام قبل تسجيلها.</div>';
  },
  branch_settle: function (p) {
    return '<div class="f2">' + fld('o-from', 'الفرع الذي يسدّد (عليه)', '<select id="o-from">' + opts(CB, p.from) + '</select>') + fld('o-to', 'الفرع الذي يستلم (له)', '<select id="o-to">' + opts(CB, p.to || CB[1]) + '</select>') +
      fld('o-cur', 'العملة', curSel('o-cur', p.currency)) + fld('o-amt', 'المبلغ', amtInp('o-amt', p.amount)) + '</div>' + fld('o-note', 'المرجع (إلزامي)', '<textarea id="o-note" maxlength="300"></textarea>') +
      '<div class="small muted">ينقل النقد بين صندوقي الفرعين ويخفض المستحق بينهما. يعتمدها المدير العام.</div>';
  },
  cash_bank: function () {
    return fld('o-bank', 'الحساب البنكي', '<select id="o-bank">' + banksOpts() + '</select>') + '<div class="f3">' + fld('o-dir', 'الاتجاه', '<select id="o-dir">' + opts([['toBank', 'إيداع نقد في البنك'], ['fromBank', 'سحب نقد من البنك']], 'toBank') + '</select>') +
      fld('o-branch', 'الصندوق', '<select id="o-branch">' + opts(CB, myBranch()) + '</select>') + fld('o-amt', 'المبلغ', amtInp('o-amt')) + '</div>' + fld('o-note', 'المرجع (إلزامي)', '<textarea id="o-note" maxlength="300"></textarea>');
  }
};
function pkExtra() {
  var el = document.getElementById('o-pkx'); if (!el) return;
  var k = val('o-pk'), p = (S.modal && S.modal.preset) || {};
  var h = '';
  if (k === 'branch') h = fld('o-pbranch', 'فرع التسليم', '<select id="o-pbranch">' + opts(CB, p.payoutBranch || 'إسطنبول') + '</select>');
  if (k === 'agent') h = fld('o-pagent', 'الوكيل المسلِّم', '<select id="o-pagent">' + agentOpts(p.payoutAgent) + '</select>');
  if (k === 'account') h = custField('o-bcust', 'حساب العميل المستفيد');
  if (k === 'bank') h = fld('o-bbank', 'بيانات الحساب البنكي للمستفيد', '<textarea id="o-bbank" maxlength="300" placeholder="اسم البنك، اسم صاحب الحساب، الآيبان"></textarea>');
  if (el.dataset.k !== k) { el.innerHTML = h; el.dataset.k = k; }
}
function collect(kind) {
  var d = {};
  function need(id, msg) { var v = custFrom(id); if (v === undefined) throw new Error(msg || 'اختر العميل من القائمة'); return v; }
  if (kind === 'deposit' || kind === 'withdraw') { d.customerId = need('o-cust'); if (!d.customerId) throw new Error('اختر العميل'); d.currency = val('o-cur'); d.amount = val('o-amt'); }
  if (kind === 'exchange') { d.src = val('o-src'); d.dst = val('o-dst'); d.customerId = need('o-cust'); d.walkIn = val('o-walk'); d.fromCur = val('o-from'); d.toCur = val('o-to'); d.amount = val('o-amt'); if (document.getElementById('o-rate')) d.customRate = val('o-rate'); }
  if (kind === 'transfer') {
    if (document.getElementById('o-source')) d.source = val('o-source');
    if (document.getElementById('o-cust')) d.senderCustomerId = need('o-cust');
    d.senderName = val('o-sname'); d.senderPhone = val('o-sphone'); d.benName = val('o-bname'); d.benPhone = val('o-bphone');
    d.fromCountry = val('o-fcountry'); d.country = val('o-country'); d.city = val('o-city'); d.payoutKind = val('o-pk');
    if (d.payoutKind === 'branch') d.payoutBranch = val('o-pbranch');
    if (d.payoutKind === 'agent') d.payoutAgent = val('o-pagent');
    if (d.payoutKind === 'account') { d.benCustomerId = need('o-bcust', 'اختر حساب المستفيد من القائمة'); }
    if (d.payoutKind === 'bank') d.benBank = val('o-bbank');
    d.currency = val('o-cur'); d.amount = val('o-amt'); d.commission = val('o-comm'); d.purpose = val('o-purpose');
  }
  if (kind === 'expense') { d.branch = val('o-branch'); d.currency = val('o-cur'); d.amount = val('o-amt'); d.category = val('o-cat'); d.note = val('o-note'); }
  if (kind === 'agent_settle') { d.agentId = val('o-agent'); d.direction = val('o-dir'); d.currency = val('o-cur'); d.amount = val('o-amt'); d.via = val('o-via'); d.branch = val('o-branch'); d.bankAccountId = val('o-bank'); d.note = val('o-note'); }
  if (kind === 'branch_settle') { d.from = val('o-from'); d.to = val('o-to'); d.currency = val('o-cur'); d.amount = val('o-amt'); d.note = val('o-note'); }
  if (kind === 'cash_bank') { d.bankAccountId = val('o-bank'); d.direction = val('o-dir'); d.branch = val('o-branch'); d.amount = val('o-amt'); d.note = val('o-note'); }
  return d;
}

/* معاينة فورية: الرصيد المتاح، سعر المصارفة، العمولة والإجمالي */
function rateRow(c, b) { var rs = F().rates || []; return (b && rs.find(function (r) { return r.currency === c && r.branch === b; })) || rs.find(function (r) { return r.currency === c && r.branch === '*'; }) || null; }
function rateFor(c) { return KG.rateConv(c === 'USD' ? null : rateRow(c, myBranch()), c); }
function myCountry() { var ag = (F().agentMe || {}).profile; return (ag && ag.country) || KG.BRANCH_COUNTRY[myBranch()] || ''; }
function quoteFee(fromCountry, country, pk, c, amount) {
  var method = pk === 'bank' ? 'bank' : pk === 'account' ? 'account' : 'cash', fc = fromCountry || '*';
  var rules = (F().commRules || []).filter(function (r) { var rf = r.from_country || '*'; return r.currency === c && (rf === fc || rf === '*') && (r.country === country || r.country === '*') && (r.method === method || r.method === '*') && amount >= r.min_amt && (r.max_amt == null || amount <= r.max_amt); });
  var score = function (r) { return ((r.from_country || '*') !== '*') * 4 + (r.country !== '*') * 2 + (r.method !== '*'); };
  rules.sort(function (a, b) { return (score(b) - score(a)) || b.min_amt - a.min_amt; });
  var r = rules[0]; if (!r) return null;
  return Math.max(r.min_fee, r.fixed + Math.round(amount * r.pct / 100));
}
function updOp() {
  var m = S.modal; if (!m || m.type !== 'op') return;
  var k = m.kind;
  if (k === 'transfer') pkExtra();
  var hint = document.getElementById('o-cust-h');
  if (hint) {
    var cid = custFrom('o-cust'), c = cid && custById(cid), cur = val('o-cur') || val('o-from');
    hint.innerHTML = cid === undefined && val('o-cust') ? '<span style="color:var(--warn)">اختر العميل من القائمة</span>' : c ? 'المتاح ' + (cur ? M(avail(c, cur), cur) : '') + (c.status !== 'active' ? ' · <b style="color:var(--bad)">موقوف</b>' : '') : '';
  }
  var q = document.getElementById('o-quote'); if (!q) return;
  if (k === 'exchange') {
    var from = val('o-from'), to = val('o-to'), amt = KG.toMinor(val('o-amt'), from), custom = val('o-rate');
    var rf = rateFor(from), rt = rateFor(to), rate = custom ? Number(custom) : (rf && rt ? rf.buy / rt.sell : null);
    if (from === to) { q.innerHTML = '<span class="err">اختر عملتين مختلفتين</span>'; return; }
    if (!rate) { q.innerHTML = '<span style="color:var(--warn)">لم يُضبط سعر ' + esc(!rf ? from : to) + ' بعد</span>'; return; }
    var out = amt ? Math.floor(KG.toMajor(amt, from) * rate * Math.pow(10, KG.DEC[to]) + 1e-7) : null;
    q.innerHTML = '<div><span>سعر الصرف</span><b dir="ltr">1 ' + from + ' = ' + (+rate.toPrecision(8)) + ' ' + to + '</b></div><div><span>يستلم العميل</span><b>' + (out != null ? M(out, to) : '—') + '</b></div><div><span>العمولة</span><b>بدون عمولة</b></div>';
  }
  if (k === 'transfer') {
    var c2 = val('o-cur'), a2 = KG.toMinor(val('o-amt'), c2), country = val('o-country'), pk = val('o-pk');
    var auto = a2 ? quoteFee(val('o-fcountry'), country, pk, c2, a2) : null;
    var ci = document.getElementById('o-comm');
    if (ci) { ci.placeholder = auto != null ? KG.fmtMoney(auto, c2) : 'لا شريحة · اكتبها'; if (!K.isMgr() && role() !== 'agent') ci.disabled = auto != null; if (role() === 'agent') ci.disabled = auto != null; }
    var given = ci && ci.value.trim() ? KG.toMinor(ci.value, c2) : null;
    var fee = given != null ? given : auto;
    q.innerHTML = '<div><span>العمولة</span><b>' + (fee != null ? M(fee, c2) : '—') + '</b></div><div><span>يصل للمستفيد</span><b>' + (a2 ? M(a2, c2) : '—') + '</b></div><div><span>الإجمالي المطلوب من المرسل</span><b>' + (a2 && fee != null ? M(a2 + fee, c2) : '—') + '</b></div>';
  }
}
EXT.onInput.push(updOp); EXT.onChange.push(updOp);

function opModal(kind, preset) {
  S.modal = { type: 'op', kind: kind, idem: newIdem(), preset: preset || {} };
  K.openModal(K.head(OP_KIND[kind]) + custList() + FORMS[kind](preset || {}) + '<div id="o-err"></div><div class="actions"><button class="btn gold" data-act="opSave">' + (kind === 'transfer' && role() !== 'agent' ? 'إرسال الحوالة' : 'تنفيذ') + '</button><button class="btn" data-act="close">إلغاء</button></div>');
  updOp();
}
A.opNew = function (el) { opModal(el.dataset.k, el.dataset.c ? { customerId: el.dataset.c } : {}); };
A.opSave = function (el) {
  var m = S.modal, d;
  try { d = collect(m.kind); } catch (e) { document.getElementById('o-err').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; return; }
  el.disabled = true;
  K.act('finOp', { kind: m.kind, data: d, idem: m.idem }).then(function (r) { afterOp(r); }, function (e) { el.disabled = false; var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
};
function afterOp(r) {
  if (r.status === 'pending') { K.closeModal(); K.toast('أُرسل الطلب للاعتماد' + (r.needs === 'gm' ? ' من المدير العام' : ' من المدير') + '. المبلغ محجوز حتى القرار.'); return; }
  if (r.result && r.result.transferId) { showTransfer(r.result.transferId, true); return; }
  K.closeModal(); K.toast('نُفّذت العملية رقم ' + r.opNo);
}

/* ======================================================================
 * الحوالات
 * ====================================================================== */
var trFilter = 'action', trSearch = '';
EXT.views.transfers = function () {
  var f = F(), b = myBranch(), r = role();
  var all = f.transfers || [];
  var list = all.filter(function (t) {
    if (trFilter === 'action') return (t.status === 'ready' && t.payoutKind === 'branch' && (t.payoutBranch === b || r === 'gm') && can('counter')) || (t.status === 'processing' && can('settle'));
    if (trFilter === 'out') return t.sourceBranch === b || t.createdBy === S.uid;
    if (trFilter === 'open') return t.status === 'ready' || t.status === 'processing' || t.status === 'on_hold';
    if (trFilter === 'paid') return t.status === 'paid';
    if (trFilter === 'cancelled') return t.status === 'cancelled';
    return true;
  });
  if (trSearch) { var s = trSearch.toLowerCase(); list = list.filter(function (t) { return (t.no + ' ' + (t.benName || '') + ' ' + (t.senderName || '') + ' ' + (t.benPhone || '') + ' ' + (t.senderPhone || '')).toLowerCase().indexOf(s) >= 0; }); }
  var h = '<div class="top"><h1>الحوالات</h1>' + (can('counter') ? '<button class="btn" data-act="payoutFind">تسليم حوالة</button><button class="btn gold" data-act="opNew" data-k="transfer">+ حوالة صادرة</button>' : '') + '</div>' +
    '<div class="row" style="margin-bottom:12px"><label for="tr-q" class="sr">بحث</label><input id="tr-q" class="search sp" placeholder="بحث برقم الحوالة أو اسم المرسل أو المستفيد أو الجوال" value="' + esc(trSearch) + '"></div>' +
    K.pills([['action', 'تنتظر إجراءً مني'], ['open', 'المفتوحة'], ['out', 'صادرة من فرعي'], ['paid', 'المسلّمة'], ['cancelled', 'الملغاة'], ['all', 'الكل']], trFilter, 'trFilter');
  return h + transfersTable(list);
};
function transfersTable(list) {
  return tbl(['رقم الحوالة', 'المرسل', 'المستفيد', 'الوجهة', 'المبلغ', 'التاريخ', 'الحالة', ''], list.slice(0, 300).map(function (t) {
    var dest = t.payoutKind === 'branch' ? 'فرع ' + t.payoutBranch : t.payoutKind === 'agent' ? 'وكيل ' + agentName(t.payoutAgent) : PAYOUT[t.payoutKind];
    return '<tr><td class="num"><b>' + esc(t.no) + '</b>' + (t.locked ? ' <span class="st s-bad">مقفلة</span>' : '') + '</td><td>' + esc(t.senderName || '—') + '</td><td>' + esc(t.benName) + '</td><td>' + esc(t.country) + '<div class="small muted">' + esc(dest) + '</div></td><td>' + M(t.amount, t.currency) + '</td><td class="small">' + K.fmt(t.createdAt) + '</td><td>' + stp(TR_ST, t.status) + '</td><td><button class="btn sm" data-act="trOpen" data-id="' + esc(t.id) + '">فتح</button></td></tr>';
  }), 'لا توجد حوالات هنا');
}
A.trFilter = function (el) { trFilter = el.dataset.v; K.render(); };
EXT.onInput.push(function (ev) { if (ev.target.id === 'tr-q') { trSearch = ev.target.value; var pos = ev.target.selectionStart; K.render(); var i = document.getElementById('tr-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } });
A.trOpen = function (el) { showTransfer(el.dataset.id, false); };

function trById(id) { return (F().transfers || []).find(function (t) { return t.id === id; }); }
function showTransfer(id, fresh) { S.modal = { type: 'transfer', id: id, fresh: fresh }; K.openModal(transferModal(id)); }
EXT.modals.transfer = function (id) { return transferModal(id); };
function transferModal(id) {
  var t = trById(id); if (!t) return K.head('الحوالة') + '<div class="empty">لم تعد هذه الحوالة متاحة لك</div>';
  var r = role(), b = myBranch(), acts = [];
  if (t.status === 'ready' && ((t.payoutKind === 'branch' && can('counter') && (t.payoutBranch === b || r === 'gm')) || (t.payoutKind === 'agent' && t.payoutAgent === S.uid))) acts.push('<button class="btn gold" data-act="payoutM" data-id="' + esc(t.id) + '">تسليم للمستفيد</button>');
  if (t.status === 'processing' && can('settle')) acts.push('<button class="btn gold" data-act="payoutM" data-id="' + esc(t.id) + '">تسجيل التحويل البنكي</button>');
  var canCancel = (t.status === 'ready' || t.status === 'processing') && ((t.sourceKind === 'agent' && (t.sourceAgent === S.uid || r === 'gm' || r === 'accountant')) || (t.sourceKind !== 'agent' && can('counter') && (r === 'gm' || t.sourceBranch === b || t.sourceKind !== 'branch')));
  if (canCancel) acts.push('<button class="btn danger" data-act="trCancelM" data-id="' + esc(t.id) + '">طلب إلغاء وإرجاع</button>');
  if (t.code) acts.push('<button class="btn" data-act="trPrint" data-id="' + esc(t.id) + '">طباعة الإيصال</button>');
  if (r === 'gm' && t.locked) acts.push('<button class="btn" data-act="trUnlock" data-id="' + esc(t.id) + '">فتح القفل</button>');
  if (r === 'gm' && (t.status === 'ready' || t.status === 'processing')) acts.push('<button class="btn" data-act="trNewCode" data-id="' + esc(t.id) + '">رمز تسليم جديد</button>');
  var dest = t.payoutKind === 'branch' ? 'فرع ' + t.payoutBranch : t.payoutKind === 'agent' ? 'الوكيل ' + agentName(t.payoutAgent) : PAYOUT[t.payoutKind];
  return K.head('حوالة ' + esc(t.no)) +
    (S.modal && S.modal.fresh ? '<div class="notice"><b>أُرسلت الحوالة.</b> سلّم المرسل الإيصال، وفيه رمز التسليم الذي يحتاجه المستفيد للاستلام.</div>' : '') +
    '<div class="row">' + stp(TR_ST, t.status) + '<span class="st s-mute">' + esc(PAYOUT[t.payoutKind]) + '</span></div>' +
    '<div class="facts"><div><span>يصل للمستفيد</span><b>' + M(t.amount, t.currency) + '</b></div>' + (t.commission != null ? '<div><span>العمولة</span><b>' + M(t.commission, t.currency) + '</b></div>' : '') +
    '<div><span>المستفيد</span><b>' + esc(t.benName) + '</b>' + (t.benPhone ? '<div class="small num" dir="ltr">' + esc(t.benPhone) + '</div>' : '') + '</div>' +
    (t.senderName ? '<div><span>المرسل</span><b>' + esc(t.senderName) + '</b>' + (t.senderPhone ? '<div class="small num" dir="ltr">' + esc(t.senderPhone) + '</div>' : '') + '</div>' : '') +
    '<div><span>الوجهة</span><b>' + esc(t.country) + (t.city ? ' · ' + esc(t.city) : '') + '</b><div class="small">' + esc(dest) + '</div></div>' +
    '<div><span>المصدر</span><b>' + esc(t.sourceKind === 'branch' ? 'فرع ' + t.sourceBranch : t.sourceKind === 'agent' ? 'الوكيل ' + agentName(t.sourceAgent) : t.sourceKind === 'account' ? 'رصيد العميل' : 'رصيد افتتاحي') + '</b></div></div>' +
    (t.code ? '<div class="codebox"><span>رمز التسليم</span><b dir="ltr">' + esc(t.code) + '</b><span class="small muted">لا يُعطى إلا للمرسل</span></div>' : '') +
    (t.benBank ? '<div class="msg"><div class="h"><span>الحساب البنكي للمستفيد</span></div><p>' + esc(t.benBank) + '</p></div>' : '') +
    (t.purpose ? '<div class="small muted">الغرض: ' + esc(t.purpose) + '</div>' : '') +
    '<div class="steps">' + step('تم استلام الطلب', t.createdAt, true) + step(t.status === 'cancelled' ? 'أُلغيت' : 'جاهزة للتسليم', t.status === 'cancelled' ? null : t.createdAt, t.status !== 'processing') +
    step(t.status === 'cancelled' ? 'أُرجع المبلغ · ' + (t.cancelReason || '') : 'تم التسليم للمستفيد', t.paidAt, t.status === 'paid' || t.status === 'cancelled') + '</div>' +
    (t.paidBy ? '<div class="small muted">سلّمها: ' + esc(K.nm(t.paidBy)) + (t.paidNote ? ' · ' + esc(t.paidNote) : '') + (t.agentFee ? ' · عمولة الوكيل ' + esc(Mtxt(t.agentFee, t.currency)) : '') + '</div>' : '') +
    (acts.length ? '<div class="actions">' + acts.join('') + '</div>' : '');
}
function step(label, at, done) { return '<div class="step ' + (done ? 'done' : '') + '"><i></i><div><b>' + esc(label) + '</b><div class="small muted">' + (at ? K.fmt(at) : 'بانتظار') + '</div></div></div>'; }

A.payoutFind = function () {
  S.modal = { type: 'find' };
  K.openModal(K.head('تسليم حوالة') + fld('pf-no', 'رقم الحوالة', '<input id="pf-no" dir="ltr" placeholder="KG-2612-10001" autocomplete="off">') + '<div id="pf-res"></div><div class="actions"><button class="btn gold" data-act="payoutSearch">بحث</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.payoutSearch = function () {
  var no = val('pf-no').toUpperCase().replace(/\s/g, '');
  var t = (F().transfers || []).find(function (x) { return x.no === no || x.no.replace('KG-', '') === no; });
  var el = document.getElementById('pf-res');
  if (!t) { el.innerHTML = '<div class="err">لا توجد حوالة بهذا الرقم موجّهة لفرعك. تأكد من الرقم.</div>'; return; }
  showTransfer(t.id, false);
};
A.payoutM = function (el) {
  var t = trById(el.dataset.id); if (!t) return;
  S.modal = { type: 'payout', id: t.id, idem: newIdem() };
  var bank = t.payoutKind === 'bank';
  K.openModal(K.head((bank ? 'تحويل بنكي · ' : 'تسليم حوالة · ') + esc(t.no)) +
    '<div class="facts"><div><span>المبلغ</span><b>' + M(t.amount, t.currency) + '</b></div><div><span>المستفيد</span><b>' + esc(t.benName) + '</b></div></div>' +
    (bank ? fld('po-bank', 'من حساب الشركة البنكي', '<select id="po-bank">' + banksOpts(t.currency) + '</select>') + fld('po-note', 'مرجع التحويل البنكي (إلزامي)', inp('po-note', 'maxlength="300"')) :
      fld('po-code', 'رمز التسليم الذي يقدّمه المستفيد', '<input id="po-code" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="off" class="codein">') +
      '<label class="row"><input type="checkbox" id="po-id" style="width:20px;height:20px"> طابقتُ هوية المستفيد مع الاسم المسجّل</label>' + fld('po-note', 'ملاحظة (نوع الهوية ورقمها مثلاً)', inp('po-note', 'maxlength="300"'))) +
    '<div id="o-err"></div><div class="actions"><button class="btn gold" data-act="payoutSave">' + (bank ? 'تسجيل التحويل' : 'تم التسليم') + '</button><button class="btn" data-act="close">رجوع</button></div>');
};
A.payoutSave = function (el) {
  var m = S.modal, t = trById(m.id);
  var d = { transferId: m.id, note: val('po-note') };
  if (t.payoutKind === 'bank') d.bankAccountId = val('po-bank'); else { d.code = val('po-code'); d.idChecked = document.getElementById('po-id').checked; }
  el.disabled = true;
  K.act('finOp', { kind: 'payout', data: d, idem: m.idem }, 'سُلّمت الحوالة ' + t.no).then(function () { K.closeModal(); }, function (e) { el.disabled = false; m.idem = newIdem(); var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
};
A.trCancelM = function (el) {
  var t = trById(el.dataset.id); S.modal = { type: 'cancelTr', id: t.id, idem: newIdem() };
  K.openModal(K.head('إلغاء الحوالة ' + esc(t.no)) + '<p class="muted" style="margin:0">يُرجَع المبلغ لمصدره (الصندوق أو حساب العميل أو الوكيل) بعد اعتماد المدير. تتوقف الحوالة عن التسليم فوراً.</p>' +
    fld('cn-r', 'سبب الإلغاء', '<textarea id="cn-r" maxlength="500"></textarea>') + '<label class="row"><input type="checkbox" id="cn-c" style="width:20px;height:20px"> إرجاع العمولة أيضاً (' + esc(Mtxt(t.commission || 0, t.currency)) + ')</label>' +
    '<div id="o-err"></div><div class="actions"><button class="btn danger" data-act="trCancel">إرسال طلب الإلغاء</button><button class="btn" data-act="close">رجوع</button></div>');
};
A.trCancel = function () {
  var m = S.modal;
  K.act('finOp', { kind: 'transfer_cancel', data: { transferId: m.id, reason: val('cn-r'), refundCommission: document.getElementById('cn-c').checked }, idem: m.idem }).then(afterOp, function (e) { var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
};
A.trUnlock = function (el) { K.act('transferUnlock', { id: el.dataset.id }, 'فُتح القفل').catch(function () {}); };
A.trNewCode = function (el) { K.act('transferNewCode', { id: el.dataset.id }).then(function (r) { K.toast('الرمز الجديد: ' + r.code); }, function () {}); };

/* ---------- الإيصالات والطباعة ---------- */
function printHtml(inner) {
  var p = document.getElementById('print'); if (!p) { p = document.createElement('div'); p.id = 'print'; document.body.appendChild(p); }
  p.innerHTML = '<div class="receipt"><div class="rc-head"><img src="/logo.png" alt=""><div><b>خلدون جميل للصرافة والتحويلات</b><div>صنعاء · موسكو · إسطنبول</div></div></div>' + inner + '<div class="rc-foot">طُبع ' + new Date().toLocaleString('ar') + ' · ' + esc(K.nm(S.uid)) + '</div></div>';
  window.print();
}
A.trPrint = function (el) {
  var t = trById(el.dataset.id); if (!t) return;
  var dest = t.payoutKind === 'branch' ? 'فرع ' + t.payoutBranch : t.payoutKind === 'agent' ? 'الوكيل ' + agentName(t.payoutAgent) : PAYOUT[t.payoutKind];
  printHtml('<h2>إيصال حوالة</h2><table class="rc"><tr><td>رقم الحوالة</td><td dir="ltr"><b>' + esc(t.no) + '</b></td></tr><tr><td>التاريخ</td><td>' + K.fmt(t.createdAt) + '</td></tr><tr><td>المرسل</td><td>' + esc(t.senderName || '') + ' <span dir="ltr">' + esc(t.senderPhone || '') + '</span></td></tr>' +
    '<tr><td>المستفيد</td><td>' + esc(t.benName) + ' <span dir="ltr">' + esc(t.benPhone || '') + '</span></td></tr><tr><td>الوجهة</td><td>' + esc(t.country) + (t.city ? ' · ' + esc(t.city) : '') + ' · ' + esc(dest) + '</td></tr>' +
    '<tr><td>يصل للمستفيد</td><td><b>' + esc(Mtxt(t.amount, t.currency)) + '</b></td></tr><tr><td>العمولة</td><td>' + esc(Mtxt(t.commission || 0, t.currency)) + '</td></tr><tr><td>الإجمالي المدفوع</td><td><b>' + esc(Mtxt(t.amount + (t.commission || 0), t.currency)) + '</b></td></tr></table>' +
    (t.code ? '<div class="rc-code">رمز التسليم <b dir="ltr">' + esc(t.code) + '</b></div><p>يُعطى الرمز للمستفيد فقط. يُطلب منه عند الاستلام مع هوية سارية بالاسم المسجّل.</p>' : ''));
};
A.opReceipt = function (el) {
  var o = (F().ops || []).find(function (x) { return x.id === el.dataset.id; }); if (!o) return;
  if (o.result && o.result.transferId && trById(o.result.transferId)) { A.trPrint({ dataset: { id: o.result.transferId } }); return; }
  printHtml('<h2>إيصال ' + esc(OP_KIND[o.kind] || '') + '</h2><table class="rc"><tr><td>رقم العملية</td><td dir="ltr"><b>' + o.no + '</b></td></tr><tr><td>التاريخ</td><td>' + K.fmt(o.decidedAt || o.createdAt) + '</td></tr><tr><td>التفاصيل</td><td>' + esc(o.summary) + '</td></tr>' +
    (o.data && o.data.rate ? '<tr><td>السعر</td><td dir="ltr">' + esc(o.data.rate) + '</td></tr>' : '') + '<tr><td>الحالة</td><td>' + esc((OP_ST[o.status] || [''])[0]) + '</td></tr><tr><td>نفّذها</td><td>' + esc(K.nm(o.createdBy)) + (o.approvedBy ? ' · اعتمدها ' + esc(K.nm(o.approvedBy)) : '') + '</td></tr>' +
    (o.result && o.result.journals ? '<tr><td>أرقام القيود</td><td dir="ltr">' + o.result.journals.join('، ') + '</td></tr>' : '') + '</table>');
};

/* ======================================================================
 * العملاء
 * ====================================================================== */
var custSearch = '';
EXT.views.customers = function () {
  var list = (F().customers || []);
  if (custSearch) { var s = custSearch.toLowerCase(); list = list.filter(function (c) { return (c.name + ' ' + c.phone + ' ' + (c.idNo || '')).toLowerCase().indexOf(s) >= 0; }); }
  return '<div class="top"><h1>العملاء</h1><button class="btn gold" data-act="custNew">+ عميل جديد</button></div>' +
    '<div class="row" style="margin-bottom:12px"><label for="cu-q" class="sr">بحث</label><input id="cu-q" class="search sp" placeholder="بحث بالاسم أو الجوال أو رقم الهوية" value="' + esc(custSearch) + '"></div>' +
    tbl(['العميل', 'الجوال', 'الفرع', 'التصنيف', 'الأرصدة (المتاح)', 'الحالة', ''], list.slice(0, 400).map(function (c) {
      return '<tr><td><b>' + esc(c.name) + '</b></td><td class="num" dir="ltr">' + esc(c.phone) + '</td><td>' + esc(c.branch || '') + '</td><td class="small">' + esc(CLS[c.cls] || '') + '<div class="muted">' + esc(KYC[c.kyc] || '') + '</div></td><td>' + balChips(c.balances) + '</td><td>' + (c.status === 'active' ? '<span class="st s-ok">نشط</span>' : '<span class="st s-bad">موقوف</span>') + '</td><td><button class="btn sm" data-act="custOpen" data-id="' + esc(c.id) + '">الملف</button></td></tr>';
    }), 'لا يوجد عملاء بعد');
};
EXT.onInput.push(function (ev) { if (ev.target.id === 'cu-q') { custSearch = ev.target.value; var pos = ev.target.selectionStart; K.render(); var i = document.getElementById('cu-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } });
A.custNew = function () { custEdit(null); };
function custEdit(id) {
  var c = id ? custById(id) : { branch: myBranch(), kyc: 'basic', cls: 'individual', status: 'active' };
  S.modal = { type: 'custEdit', id: id };
  K.openModal(K.head(id ? 'تعديل بيانات ' + esc(c.name) : 'عميل جديد') + '<div class="f2">' + fld('cu-name', 'الاسم الكامل كما في الهوية', '<input id="cu-name" maxlength="80" value="' + esc(c.name || '') + '">') +
    fld('cu-phone', 'رقم الجوال مع مفتاح الدولة', '<input id="cu-phone" dir="ltr" inputmode="tel" placeholder="+967…" value="' + esc(c.phone || '') + '">') +
    fld('cu-idno', 'رقم الهوية أو الجواز', '<input id="cu-idno" maxlength="40" dir="ltr" value="' + esc(c.idNo || '') + '">') +
    fld('cu-branch', 'الفرع', '<select id="cu-branch">' + opts(CB, c.branch) + '</select>') +
    fld('cu-kyc', 'مستوى التحقق', '<select id="cu-kyc">' + opts([['basic', KYC.basic], ['full', KYC.full]], c.kyc) + '</select>') +
    fld('cu-cls', 'التصنيف', '<select id="cu-cls">' + opts(Object.keys(CLS).map(function (k) { return [k, CLS[k]]; }), c.cls) + '</select>') +
    fld('cu-status', 'الحالة', '<select id="cu-status">' + opts([['active', 'نشط'], ['suspended', 'موقوف']], c.status) + '</select>') + '</div>' +
    fld('cu-note', 'ملاحظات داخلية (لا يراها العميل)', '<textarea id="cu-note" maxlength="1000">' + esc(c.note || '') + '</textarea>') +
    '<div class="actions"><button class="btn gold" data-act="custSave">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
}
A.custSave = function () {
  var m = S.modal;
  K.act('customerSave', { id: m.id, name: val('cu-name'), phone: val('cu-phone'), idNo: val('cu-idno'), branch: val('cu-branch'), kyc: val('cu-kyc'), cls: val('cu-cls'), status: val('cu-status'), note: val('cu-note') }, 'حُفظ').then(function (r) { custProfile(r.id); }, function () {});
};
A.custOpen = function (el) { custProfile(el.dataset.id); };
function custProfile(id) { S.modal = { type: 'cust', id: id }; K.openModal(custModal(id)); }
EXT.modals.cust = custModal;
function custModal(id) {
  var c = custById(id); if (!c) return K.head('العميل') + '<div class="empty">غير موجود</div>';
  var curs = Object.keys(c.balances || {});
  var trs = (F().transfers || []).filter(function (t) { return t.senderCustomer === id || t.benCustomer === id; }).slice(0, 8);
  return K.head(esc(c.name)) + '<div class="row"><span class="num" dir="ltr">' + esc(c.phone) + '</span><span class="st s-mute">' + esc(CLS[c.cls]) + '</span><span class="st s-mute">' + esc(KYC[c.kyc]) + '</span>' + (c.status === 'active' ? '' : '<span class="st s-bad">موقوف</span>') + '<span class="sp"></span><button class="btn sm" data-act="custEditB" data-id="' + esc(id) + '">تعديل البيانات</button></div>' +
    '<div class="facts">' + (curs.length ? curs.map(function (k) { var b = c.balances[k]; return '<div><span>' + k + ' · المتاح</span><b>' + M(-b.bal - b.held, k) + '</b>' + (b.held ? '<div class="small muted">محجوز ' + esc(KG.fmtMoney(b.held, k)) + '</div>' : '') + '<button class="link" data-act="stmtCust" data-id="' + esc(id) + '" data-c="' + k + '">كشف الحساب</button></div>'; }).join('') : '<div><span>لا أرصدة بعد</span><b>—</b></div>') + '</div>' +
    (c.status === 'active' && can('counter') ? '<div class="actions">' + ['deposit', 'withdraw', 'exchange', 'transfer'].map(function (k) { return '<button class="btn sm" data-act="opNew" data-k="' + k + '" data-c="' + esc(id) + '">' + OP_KIND[k] + '</button>'; }).join('') + '</div>' : '') +
    (c.note ? '<div class="msg"><div class="h"><span>ملاحظات داخلية</span></div><p>' + esc(c.note) + '</p></div>' : '') +
    (trs.length ? '<h3>آخر الحوالات</h3>' + transfersTable(trs) : '') + '<div class="small muted">أُضيف ' + day(c.createdAt) + (c.createdBy ? ' بواسطة ' + esc(K.nm(c.createdBy)) : '') + '</div>';
}
A.custEditB = function (el) { custEdit(el.dataset.id); };

/* ---------- كشف الحساب ---------- */
A.stmtCust = function (el) { openStmt('customer=' + encodeURIComponent(el.dataset.id) + '&currency=' + el.dataset.c); };
A.stmtAgent = function (el) { openStmt('agent=' + encodeURIComponent(el.dataset.id) + '&currency=' + el.dataset.c); };
A.stmtAcct = function (el) { openStmt('account=' + encodeURIComponent(el.dataset.id)); };
function monthStart() { var d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; }
function isoDay(d) { return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function openStmt(params) {
  S.modal = { type: 'stmt', params: params, from: isoDay(monthStart()), to: isoDay(new Date()), data: null };
  K.openModal(stmtModal()); loadStmt();
}
function loadStmt() {
  var m = S.modal; if (!m || m.type !== 'stmt') return;
  var from = new Date(m.from + 'T00:00:00').toISOString(), to = new Date(new Date(m.to + 'T00:00:00').getTime() + 864e5).toISOString();
  getJson('/api/fin/statement?' + m.params + '&from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to)).then(function (d) { if (S.modal === m) { m.data = d; K.refreshModal(); } }, function (e) { if (S.modal === m) { m.data = { error: e.message }; K.refreshModal(); } });
}
EXT.modals.stmt = function () { return stmtModal(); };
function stmtModal() {
  var m = S.modal, d = m.data;
  var h = K.head('كشف الحساب') + '<div class="row"><div class="field"><label for="st-from">من</label><input type="date" id="st-from" value="' + m.from + '"></div><div class="field"><label for="st-to">إلى</label><input type="date" id="st-to" value="' + m.to + '"></div><button class="btn" data-act="stmtGo" style="align-self:flex-end">عرض</button>' + (d && !d.error ? '<button class="btn" data-act="stmtPrint" style="align-self:flex-end">طباعة / PDF</button><button class="btn" data-act="stmtCsv" style="align-self:flex-end">Excel</button>' : '') + '</div>';
  if (!d) return h + LOADING;
  if (d.error) return h + errBox(d);
  return h + stmtBody(d);
}
function stmtBody(d) {
  var c = d.account.currency, agent = d.account.kind === 'agent';
  var sgn = function (v) { return agent ? (v > 0 ? 'عليه ' : v < 0 ? 'له ' : '') + M(Math.abs(v), c) : M(v, c); };
  return '<div class="facts"><div><span>الحساب</span><b>' + esc(d.account.name) + ' · ' + c + '</b></div><div><span>رصيد أول المدة</span><b>' + sgn(d.opening) + '</b></div><div><span>الوارد</span><b style="color:var(--ok)">' + M(d.totalIn, c, true) + '</b></div><div><span>الصادر</span><b style="color:var(--warn)">' + M(-d.totalOut, c) + '</b></div><div><span>رصيد آخر المدة</span><b>' + sgn(d.closing) + '</b></div>' + (d.held ? '<div><span>محجوز</span><b>' + M(d.held, c) + '</b></div>' : '') + '</div>' +
    tbl(['القيد', 'التاريخ', 'البيان', 'المبلغ', 'الرصيد بعدها'], d.rows.slice().reverse().map(function (x) {
      return '<tr><td class="num">' + x.journal + '</td><td class="small">' + K.fmt(x.at) + '</td><td>' + esc(x.memo) + (x.reversedBy ? ' <span class="st s-mute">عُكس بالقيد ' + x.reversedBy + '</span>' : '') + '</td><td style="color:' + (x.amount > 0 ? 'var(--ok)' : 'var(--warn)') + '">' + M(x.amount, c, true) + '</td><td>' + sgn(x.balance) + '</td></tr>';
    }), 'لا حركات في هذه الفترة') + (agent ? '<div class="small muted">«عليه» = الوكيل مدين للشركة، «له» = الشركة مدينة للوكيل.</div>' : '');
}
A.stmtGo = function () { var m = S.modal; m.from = val('st-from'); m.to = val('st-to'); m.data = null; K.refreshModal(); loadStmt(); };
A.stmtPrint = function () { var m = S.modal; printHtml('<h2>كشف حساب</h2><div class="small">من ' + esc(m.from) + ' إلى ' + esc(m.to) + '</div>' + stmtBody(m.data)); };
A.stmtCsv = function () {
  var d = S.modal.data, c = d.account.currency;
  csvDownload('kshf-hesab.csv', [['القيد', 'التاريخ', 'البيان', 'المبلغ ' + c, 'الرصيد ' + c], ['', '', 'رصيد أول المدة', '', KG.toMajor(d.opening, c)]].concat(d.rows.map(function (x) { return [x.journal, x.at.slice(0, 16).replace('T', ' '), x.memo, KG.toMajor(x.amount, c), KG.toMajor(x.balance, c)]; })));
};

/* ======================================================================
 * الاعتمادات
 * ====================================================================== */
EXT.views.approvals = function () {
  var f = F(), ids = f.canApprove || [];
  var pend = (f.ops || []).filter(function (o) { return o.status === 'pending'; });
  var mineToDo = pend.filter(function (o) { return ids.indexOf(o.id) >= 0; });
  var myReq = pend.filter(function (o) { return o.createdBy === S.uid; });
  var others = pend.filter(function (o) { return ids.indexOf(o.id) < 0 && o.createdBy !== S.uid; });
  var decided = (f.ops || []).filter(function (o) { return o.status !== 'pending' && (o.approvedBy === S.uid || (o.createdBy === S.uid && o.needs)); }).slice(0, 30);
  var h = '<div class="top"><div class="sp"><h1>الاعتمادات</h1><div class="muted small">مبدأ العينين: من ينفّذ العملية لا يعتمدها. حد الموافقة الحالي ' + esc(Number((f.settings || {}).approvalLimitUsd || 0).toLocaleString('en')) + ' USD</div></div></div>';
  h += '<h2 style="margin:0 0 10px">بانتظار قرارك</h2>' + (mineToDo.length ? '<div class="list">' + mineToDo.map(function (o) { return apprItem(o, true); }).join('') + '</div>' : '<div class="empty">لا شيء ينتظر اعتمادك</div>');
  if (myReq.length) h += '<h2 style="margin:18px 0 10px">طلباتي المعلّقة</h2><div class="list">' + myReq.map(function (o) { return apprItem(o, false, true); }).join('') + '</div>';
  if (others.length) h += '<h2 style="margin:18px 0 10px">معلّقة عند غيري</h2><div class="list">' + others.map(function (o) { return apprItem(o, false); }).join('') + '</div>';
  h += '<h2 style="margin:18px 0 10px">قرارات سابقة</h2>' + opsTable(decided);
  return h;
};
function apprItem(o, decide, mine) {
  return '<div class="item"><div class="row"><b class="sp">' + esc(OP_KIND[o.kind] || o.kind) + '</b><span class="st s-wait">' + (o.needs === 'gm' ? 'يعتمدها المدير العام' : 'يعتمدها مدير الفرع') + '</span></div><div>' + esc(o.summary) + '</div>' +
    '<div class="row small muted"><span>طلبها ' + esc(K.nm(o.createdBy)) + ' · ' + esc(o.branch || '') + '</span><span>·</span><span>' + K.fmt(o.createdAt) + '</span>' + (o.data && o.data.reason ? '<span>· السبب: ' + esc(o.data.reason) + '</span>' : '') + '</div>' +
    (decide ? '<div class="actions"><button class="btn gold sm" data-act="apprOk" data-id="' + esc(o.id) + '">اعتماد وتنفيذ</button><button class="btn danger sm" data-act="apprNo" data-id="' + esc(o.id) + '">رفض مع سبب</button></div>' : '') +
    (mine ? '<div class="actions"><button class="btn sm" data-act="apprCancel" data-id="' + esc(o.id) + '">سحب الطلب</button></div>' : '') + '</div>';
}
A.apprOk = function (el) { el.disabled = true; K.act('finApprove', { opId: el.dataset.id, idem: newIdem() }, 'اعتُمدت ونُفّذت').catch(function () { el.disabled = false; }); };
A.apprNo = function (el) { var id = el.dataset.id; K.askText('رفض الطلب', 'سبب الرفض (يصل لصاحب الطلب)', function (v) { K.act('finReject', { opId: id, reason: v }, 'رُفض الطلب').catch(function () {}); }); };
A.apprCancel = function (el) { var id = el.dataset.id; K.askText('سحب الطلب', 'السبب', function (v) { K.act('finReject', { opId: id, reason: v }, 'سُحب الطلب').catch(function () {}); }); };

/* ======================================================================
 * الوكلاء (المدير العام والمحاسب)
 * ====================================================================== */
EXT.views.agents = function () {
  var list = F().agents || [];
  var h = '<div class="top"><div class="sp"><h1>الوكلاء</h1><div class="muted small">حساب تسوية لكل وكيل بكل عملة. «عليه» = مدين للشركة، «له» = الشركة مدينة له.</div></div>' + (can('settle') ? '<button class="btn gold" data-act="opNew" data-k="agent_settle">+ تسوية وكيل</button>' : '') + '</div>';
  if (!list.length) return h + '<div class="empty">لا يوجد وكلاء. أضف مستخدماً بدور «وكيل خارجي» من «الفريق» ثم أكمل ملفه هنا.</div>';
  return h + tbl(['الوكيل', 'الدولة', 'الرصيد', 'سقف الائتمان', 'العمولة', ''], list.map(function (a) {
    var p = a.profile, bal = a.balances || {};
    var bs = Object.keys(bal).filter(function (c) { return bal[c].bal; }).map(function (c) { var v = bal[c].bal; return '<div>' + (v > 0 ? 'عليه ' : 'له ') + M(Math.abs(v), c) + ' <button class="link" data-act="stmtAgent" data-id="' + esc(a.id) + '" data-c="' + c + '">كشف</button></div>'; }).join('') || '<span class="muted small">متوازن</span>';
    var pct = p && p.credit_usd ? Math.min(100, Math.round(Math.abs(a.exposureUsd || 0) / p.credit_usd * 100)) : null;
    var comm = p ? Object.keys(p.comm || {}).map(function (c) { var x = p.comm[c]; return c + ': ' + (x.fixed ? KG.fmtMoney(x.fixed, c) : '') + (x.fixed && x.pct ? ' + ' : '') + (x.pct ? x.pct + '%' : ''); }).join('، ') : '';
    return '<tr><td><b>' + esc(a.label) + '</b>' + (a.active ? '' : ' <span class="st s-bad">غير مفعّل</span>') + '</td><td>' + esc(a.country || '—') + (a.city ? '<div class="small muted">' + esc(a.city) + '</div>' : '') + '</td><td>' + bs + '</td><td>' + (pct == null ? '<span class="muted">بلا سقف</span>' : '<div class="row"><div class="bar sp ' + (pct >= 90 ? 'hot' : '') + '"><i style="width:' + pct + '%"></i></div><span>' + pct + '%</span></div><div class="small muted">' + esc(Math.abs(a.exposureUsd).toLocaleString('en')) + ' من ' + esc(p.credit_usd.toLocaleString('en')) + ' USD</div>') + '</td><td class="small">' + esc(comm || '—') + '</td><td>' + (K.isGM() ? '<button class="btn sm" data-act="agentEdit" data-id="' + esc(a.id) + '">الملف</button>' : '') + '</td></tr>';
  }));
};
A.agentEdit = function (el) {
  var a = (F().agents || []).find(function (x) { return x.id === el.dataset.id; }); var p = a.profile || { comm: {}, credit_usd: 0, active: 1 };
  S.modal = { type: 'agentEdit', id: a.id };
  K.openModal(K.head('ملف الوكيل · ' + esc(a.label)) + '<div class="f2">' + fld('ag-country', 'الدولة', '<input id="ag-country" list="countries2" value="' + esc(p.country || '') + '">' + countryList()) + fld('ag-city', 'المدينة', '<input id="ag-city" value="' + esc(p.city || '') + '">') +
    fld('ag-addr', 'العنوان', '<input id="ag-addr" value="' + esc(p.address || '') + '">') + fld('ag-phone', 'التواصل', '<input id="ag-phone" dir="ltr" value="' + esc(p.phone || '') + '">') + fld('ag-hours', 'الدوام', '<input id="ag-hours" value="' + esc(p.hours || '') + '">') +
    fld('ag-credit', 'سقف الائتمان بالدولار (0 = بلا سقف)', '<input id="ag-credit" inputmode="numeric" dir="ltr" value="' + esc(p.credit_usd || 0) + '">') + '</div>' +
    '<h3>عمولة الوكيل لكل حوالة يسلّمها</h3><div class="tablebox"><table><thead><tr><th>العملة</th><th>مبلغ ثابت</th><th>نسبة %</th></tr></thead><tbody>' + CUR.map(function (c) { var x = (p.comm || {})[c] || {}; return '<tr><td>' + c + '</td><td><input id="agc-f-' + c + '" class="cell" dir="ltr" value="' + (x.fixed ? esc(KG.fmtMoney(x.fixed, c).replace(/,/g, '')) : '') + '"></td><td><input id="agc-p-' + c + '" class="cell" dir="ltr" value="' + (x.pct || '') + '"></td></tr>'; }).join('') + '</tbody></table></div>' +
    '<label class="row"><input type="checkbox" id="ag-active"' + (p.active ? ' checked' : '') + ' style="width:20px;height:20px"> مفعّل مالياً (تُوجَّه له الحوالات)</label>' +
    '<div class="actions"><button class="btn gold" data-act="agentSave">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.agentSave = function () {
  var comm = {}; CUR.forEach(function (c) { var f = val('agc-f-' + c), p = val('agc-p-' + c); if (f || p) comm[c] = { fixed: f, pct: p }; });
  K.act('agentSave', { id: S.modal.id, country: val('ag-country'), city: val('ag-city'), address: val('ag-addr'), phone: val('ag-phone'), hours: val('ag-hours'), creditUsd: val('ag-credit'), comm: comm, active: document.getElementById('ag-active').checked }, 'حُفظ ملف الوكيل').then(K.closeModal, function () {});
};

/* ---------- واجهة الوكيل ---------- */
EXT.views.agent = function () {
  var f = F(), me = f.agentMe || {}, bal = me.balances || {};
  var ready = (f.transfers || []).filter(function (t) { return t.payoutAgent === S.uid && t.status === 'ready'; });
  var paid = (f.transfers || []).filter(function (t) { return t.payoutAgent === S.uid && t.status === 'paid'; }).slice(0, 30);
  var sent = (f.transfers || []).filter(function (t) { return t.sourceAgent === S.uid; }).slice(0, 30);
  var h = '<div class="top"><h1>حسابي والحوالات</h1><button class="btn gold" data-act="opNew" data-k="transfer">+ تسجيل مبلغ قبضته</button></div>';
  if (!me.profile || !me.profile.active) h += '<div class="notice">حسابك المالي غير مفعّل بعد. تواصل مع المدير العام.</div>';
  h += '<div class="kpis">' + (Object.keys(bal).length ? Object.keys(bal).map(function (c) { var v = bal[c].bal; return '<button class="kpi" data-act="stmtAgent" data-id="' + esc(S.uid) + '" data-c="' + c + '"><span>' + (v > 0 ? 'عليك للشركة' : v < 0 ? 'لك عند الشركة' : 'متوازن') + ' · ' + c + '</span><b>' + esc(KG.fmtMoney(Math.abs(v), c)) + '</b></button>'; }).join('') : '<div class="kpi"><span>رصيد التسوية</span><b>0</b></div>') + '</div>';
  h += '<h2 style="margin:0 0 10px">حوالات بانتظار تسليمك</h2>' + tbl(['رقم الحوالة', 'المستفيد', 'المبلغ', 'وصلت', ''], ready.map(function (t) { return '<tr><td class="num"><b>' + esc(t.no) + '</b></td><td>' + esc(t.benName) + '</td><td>' + M(t.amount, t.currency) + '</td><td class="small">' + K.fmt(t.createdAt) + '</td><td><button class="btn gold sm" data-act="payoutM" data-id="' + esc(t.id) + '">تسليم</button></td></tr>'; }), 'لا حوالات تنتظرك');
  h += '<h2 style="margin:18px 0 10px">مبالغ قبضتها لصالح الشركة</h2>' + transfersTable(sent);
  h += '<h2 style="margin:18px 0 10px">حوالات سلّمتها</h2>' + tbl(['رقم الحوالة', 'المستفيد', 'المبلغ', 'عمولتك', 'سُلّمت'], paid.map(function (t) { return '<tr><td class="num">' + esc(t.no) + '</td><td>' + esc(t.benName) + '</td><td>' + M(t.amount, t.currency) + '</td><td>' + (t.agentFee ? M(t.agentFee, t.currency) : '—') + '</td><td class="small">' + K.fmt(t.paidAt) + '</td></tr>'; }), 'لا شيء بعد');
  return h;
};

/* ======================================================================
 * الدفتر المحاسبي
 * ====================================================================== */
var ledTab = 'trial', jOffset = 0, jQuery = '';
EXT.views.ledger = function () {
  var h = '<div class="top"><div class="sp"><h1>الدفتر المحاسبي</h1><div class="muted small">قيد مزدوج لكل حركة. لا تعديل ولا حذف، والتصحيح بقيد عكسي يعتمده المدير العام.</div></div></div>' +
    K.pills([['trial', 'ميزان المراجعة'], ['journal', 'اليومية'], ['accounts', 'الحسابات'], ['treasury', 'الصناديق والبنوك والفروع'], ['opening', 'الأرصدة الافتتاحية']], ledTab, 'ledTab');
  return h + ({ trial: ledTrial, journal: ledJournal, accounts: ledAccounts, treasury: ledTreasury, opening: ledOpening }[ledTab])();
};
A.ledTab = function (el) { ledTab = el.dataset.v; K.render(); };
function ledTrial() {
  var d = lazy('trial', '/api/fin/trial'); if (!d) return LOADING; if (d.error) return errBox(d);
  var h = '<div class="' + (d.balanced ? 'okbox' : 'err') + '">' + (d.balanced ? '✓ الدفتر متوازن: مجموع المدين يساوي مجموع الدائن في كل عملة (' + d.journalCount + ' قيداً).' : 'تنبيه: الدفتر غير متوازن! تواصل مع المبرمج فوراً.') + '</div>';
  Object.keys(d.totals).forEach(function (c) {
    var rows = d.rows.filter(function (x) { return x.currency === c && (x.dr || x.cr); });
    var t = d.totals[c];
    h += '<h2 style="margin:18px 0 10px">' + c + ' · ' + esc(KG.CUR_NAMES[c] || '') + '</h2>' + tbl(['الحساب', 'النوع', 'مجموع المدين', 'مجموع الدائن', 'الرصيد مدين', 'الرصيد دائن'], rows.map(function (x) {
      var b = x.dr - x.cr;
      return '<tr><td><button class="link" data-act="stmtAcct" data-id="' + x.id + '">' + esc(x.name) + '</button></td><td class="small muted">' + esc(ACC_TYPE[x.type] || x.type) + '</td><td>' + M(x.dr, c) + '</td><td>' + M(x.cr, c) + '</td><td>' + (b > 0 ? M(b, c) : '') + '</td><td>' + (b < 0 ? M(-b, c) : '') + '</td></tr>';
    }).concat(['<tr class="tot"><td>المجموع</td><td></td><td>' + M(t.dr, c) + '</td><td>' + M(t.cr, c) + '</td><td>' + M(t.balDr, c) + '</td><td>' + M(t.balCr, c) + '</td></tr>']));
  });
  return h;
}
function ledJournal() {
  var d = lazy('journal:' + jOffset + ':' + jQuery, '/api/fin/journal?offset=' + jOffset + '&limit=50&q=' + encodeURIComponent(jQuery));
  var h = '<div class="row" style="margin-bottom:12px"><label for="jq" class="sr">بحث</label><input id="jq" class="search sp" placeholder="رقم القيد، أو كلمة من البيان، أو رقم حوالة" value="' + esc(jQuery) + '"><button class="btn" data-act="jSearch">بحث</button></div>';
  if (!d) return h + LOADING; if (d.error) return h + errBox(d);
  h += '<div class="list">' + (d.rows.length ? d.rows.map(function (j) {
    return '<div class="item jent"><div class="row"><b class="num">قيد ' + j.id + '</b><span class="sp">' + esc(j.memo) + '</span>' + (j.reversed_by ? '<span class="st s-mute">عُكس بالقيد ' + j.reversed_by + '</span>' : '') + (j.reverses ? '<span class="st s-wait">يعكس القيد ' + j.reverses + '</span>' : '') + '</div>' +
      '<div class="small muted">' + K.fmt(j.at) + ' · ' + esc(K.nm(j.user_id)) + (j.approved_by ? ' · اعتمده ' + esc(K.nm(j.approved_by)) : '') + (j.branch ? ' · ' + esc(j.branch) : '') + (j.rate ? ' · السعر ' + esc(j.rate) : '') + '</div>' +
      '<table class="jl"><tbody>' + j.lines.map(function (l) { return '<tr><td>' + esc(l.name) + '</td><td>' + (l.debit ? M(l.debit, l.currency) : '') + '</td><td>' + (l.credit ? M(l.credit, l.currency) : '') + '</td></tr>'; }).join('') + '</tbody><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead></table>' +
      (can('settle') && !j.reversed_by && !j.reverses && !(j.ref || '').startsWith('transfer:') ? '<div class="actions"><button class="btn sm" data-act="revM" data-id="' + j.id + '">طلب قيد عكسي</button></div>' : '') + '</div>';
  }).join('') : '<div class="empty">لا قيود</div>') + '</div>';
  if (!jQuery) h += '<div class="row" style="margin-top:12px">' + (jOffset > 0 ? '<button class="btn sm" data-act="jPage" data-v="-50">الأحدث</button>' : '') + '<span class="sp"></span>' + (d.rows.length === 50 ? '<button class="btn sm" data-act="jPage" data-v="50">الأقدم</button>' : '') + '</div>';
  return h;
}
A.jSearch = function () { jQuery = val('jq'); jOffset = 0; K.render(); };
A.jPage = function (el) { jOffset = Math.max(0, jOffset + Number(el.dataset.v)); K.render(); };
A.revM = function (el) {
  var id = el.dataset.id; S.modal = { type: 'rev', idem: newIdem() };
  K.openModal(K.head('طلب قيد عكسي للقيد ' + esc(id)) + '<p class="muted" style="margin:0">يُنشأ قيد جديد يلغي أثر القيد الأصلي، ويبقى الأصلي ظاهراً. يعتمده المدير العام قبل تسجيله.</p>' + fld('rv-r', 'السبب (إلزامي)', '<textarea id="rv-r" maxlength="500"></textarea>') +
    '<div id="o-err"></div><div class="actions"><button class="btn gold" data-act="revSave" data-id="' + esc(id) + '">إرسال الطلب</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.revSave = function (el) { K.act('finOp', { kind: 'reversal', data: { journalId: el.dataset.id, reason: val('rv-r') }, idem: S.modal.idem }).then(afterOp, function (e) { var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }); };
function ledAccounts() {
  var d = lazy('accounts', '/api/fin/accounts'); if (!d) return LOADING; if (d.error) return errBox(d);
  var groups = {};
  d.rows.forEach(function (a) { (groups[a.kind] = groups[a.kind] || []).push(a); });
  return Object.keys(ACC_KIND).filter(function (k) { return groups[k]; }).map(function (k) {
    return '<h2 style="margin:18px 0 10px">' + esc(ACC_KIND[k]) + '</h2>' + tbl(['الحساب', 'العملة', 'الرصيد', ''], groups[k].map(function (a) {
      var ns = a.type === 'asset' || a.type === 'expense' ? 1 : -1;
      return '<tr><td>' + esc(a.name) + (a.branch && k !== 'cash' && k !== 'branch' ? ' <span class="muted small">' + esc(a.branch) + '</span>' : '') + '</td><td>' + a.currency + '</td><td>' + M(a.bal * ns, a.currency) + '</td><td><button class="btn sm" data-act="stmtAcct" data-id="' + a.id + '">كشف</button></td></tr>';
    }));
  }).join('') || '<div class="empty">لا حسابات بعد. تُنشأ تلقائياً مع أول عملية.</div>';
}
function ledTreasury() {
  var f = F(), cash = f.cash || {}, r = role();
  var h = '<div class="actions" style="margin-bottom:12px">' + (can('settle') ? '<button class="btn" data-act="opNew" data-k="branch_settle">تسوية بين الفروع</button><button class="btn" data-act="opNew" data-k="cash_bank">إيداع أو سحب بنكي</button>' : '') + '<button class="btn" data-act="opNew" data-k="expense">تسجيل مصروف</button>' + (r === 'gm' ? '<button class="btn" data-act="bankNew">+ حساب بنكي</button>' : '') + '</div>';
  h += '<h2 style="margin:0 0 10px">أرصدة الصناديق</h2>' + tbl(['الفرع'].concat(CUR), CB.map(function (b) { return '<tr><td><b>' + esc(b) + '</b></td>' + CUR.map(function (c) { var x = (cash[b] || {})[c]; return '<td>' + (x && x.bal ? M(x.bal, c) : '<span class="muted">—</span>') + '</td>'; }).join('') + '</tr>'; }));
  h += '<h2 style="margin:18px 0 10px">الحسابات البنكية</h2>' + tbl(['الحساب', 'العملة', 'الرصيد', ''], (f.banks || []).map(function (b) { return '<tr><td>' + esc(b.name) + '</td><td>' + b.currency + '</td><td>' + M(b.bal, b.currency) + '</td><td><button class="btn sm" data-act="stmtAcct" data-id="' + b.id + '">كشف</button></td></tr>'; }), 'لا حسابات بنكية بعد');
  var rep = lazy('report:all', '/api/fin/report');
  if (rep && rep.branches) h += '<h2 style="margin:18px 0 10px">المستحق بين الفروع</h2>' + branchNet(rep.branches);
  var ses = (f.sessions || []).slice(0, 40);
  h += '<h2 style="margin:18px 0 10px">الصناديق اليومية (آخر 30 يوماً)</h2>' + tbl(['الموظف', 'الفرع', 'فُتح', 'أُغلق', 'النتيجة'], ses.map(function (s) {
    var res = s.close ? Object.keys(s.close).map(function (c) { var x = s.close[c]; return x.diff ? '<span style="color:' + (x.diff < 0 ? 'var(--bad)' : 'var(--warn)') + '">' + (x.diff < 0 ? 'عجز ' : 'زيادة ') + M(Math.abs(x.diff), c) + '</span>' : ''; }).filter(Boolean).join('<br>') || '<span class="st s-ok">مطابق</span>' : '<span class="st s-work">مفتوح</span>';
    return '<tr><td>' + esc(K.nm(s.user)) + '</td><td>' + esc(s.branch) + '</td><td class="small">' + K.fmt(s.openedAt) + '</td><td class="small">' + K.fmt(s.closedAt) + '</td><td>' + res + (s.note ? '<div class="small muted">' + esc(s.note) + '</div>' : '') + '</td></tr>';
  }), 'لا صناديق');
  return h;
}
function branchNet(rows) {
  return tbl(['الفرع', 'العملة', 'الصافي'], rows.map(function (x) { var n = Number(x.net); return '<tr><td><b>' + esc(x.branch) + '</b></td><td>' + x.currency + '</td><td>' + (n > 0 ? '<span style="color:var(--warn)">عليه ' + M(n, x.currency) + '</span>' : '<span style="color:var(--ok)">له ' + M(-n, x.currency) + '</span>') + '</td></tr>'; }), 'لا مستحقات بين الفروع') +
    '<div class="small muted">ينشأ المستحق تلقائياً عندما تُستلم حوالة في فرع وتُسلَّم في فرع آخر. «عليه» = قبض المبلغ ويجب أن يسدده.</div>';
}
A.bankNew = function () {
  S.modal = { type: 'bank' };
  K.openModal(K.head('حساب بنكي جديد') + '<div class="f2">' + fld('bk-name', 'اسم البنك والحساب', '<input id="bk-name" maxlength="80" placeholder="مثلاً: كريمي · حساب الشركة">') + fld('bk-cur', 'العملة', curSel('bk-cur')) + fld('bk-branch', 'الفرع', '<select id="bk-branch">' + opts(CB) + '</select>') + '</div><div class="actions"><button class="btn gold" data-act="bankSave">إضافة</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.bankSave = function () { K.act('bankCreate', { name: val('bk-name'), currency: val('bk-cur'), branch: val('bk-branch') }, 'أُضيف الحساب').then(K.closeModal, function () {}); };

function ledOpening() {
  var f = F(), st = f.settings || {};
  if (st.openingLocked) return '<div class="okbox">اعتُمدت الأرصدة الافتتاحية وأُقفلت. أي تصحيح يكون بقيد عكسي من «اليومية».</div>';
  var ds = f.openingDrafts || [];
  var KN = { cash: 'صندوق', customer: 'عميل', agent: 'وكيل', bank: 'بنك', transfer: 'حوالة مفتوحة' };
  var h = '<div class="notice">أدخل أرصدة اليوم الأول: رصيد كل صندوق بكل عملة، ورصيد كل عميل، والمستحق لكل وكيل أو عليه، والحوالات المفتوحة التي لم تُسلَّم. بعد المراجعة يعتمدها المدير العام دفعة واحدة، ثم تُقفل الشاشة.</div>' +
    '<div class="actions" style="margin-bottom:12px"><button class="btn" data-act="opDraftM">+ إضافة بند</button><button class="btn" data-act="opImportM">استيراد العملاء من Excel</button>' + (K.isGM() && ds.length ? '<button class="btn gold" data-act="opApprove">اعتماد كل الأرصدة (' + ds.length + ')</button>' : '') + '</div>';
  var tot = {};
  ds.forEach(function (d) { var c = d.data.currency; tot[c] = tot[c] || 0; });
  h += tbl(['النوع', 'البيان', 'المبلغ', ''], ds.map(function (d) {
    var x = d.data, desc = d.kind === 'cash' ? 'صندوق ' + x.branch : d.kind === 'customer' ? x.name + ' · ' + x.phone : d.kind === 'agent' ? K.nm(x.agentId) + (x.direction === 'owes' ? ' (عليه)' : ' (له)') : d.kind === 'bank' ? 'حساب بنكي' : (x.no || 'حوالة') + ' · ' + x.benName + ' · ' + x.country;
    return '<tr><td>' + esc(KN[d.kind]) + '</td><td>' + esc(desc) + '</td><td>' + M(x.amount, x.currency) + '</td><td><button class="btn sm danger" data-act="opDraftDel" data-id="' + esc(d.id) + '">حذف</button></td></tr>';
  }), 'لم تُضف أرصدة بعد');
  return h;
}
A.opDraftM = function () {
  S.modal = { type: 'draft' };
  K.openModal(K.head('بند رصيد افتتاحي') + fld('od-kind', 'النوع', '<select id="od-kind">' + opts([['cash', 'رصيد صندوق'], ['customer', 'رصيد عميل'], ['agent', 'رصيد وكيل'], ['bank', 'رصيد حساب بنكي'], ['transfer', 'حوالة مفتوحة لم تُسلَّم']], 'cash') + '</select>') + '<div id="od-x"></div>' +
    '<div class="f2">' + fld('od-cur', 'العملة', curSel('od-cur')) + fld('od-amt', 'المبلغ', amtInp('od-amt')) + '</div><div id="o-err"></div><div class="actions"><button class="btn gold" data-act="opDraftSave">إضافة</button><button class="btn" data-act="close">إغلاق</button></div>');
  draftExtra();
};
function draftExtra() {
  var el = document.getElementById('od-x'); if (!el) return; var k = val('od-kind'); if (el.dataset.k === k) return; el.dataset.k = k;
  var h = '';
  if (k === 'cash') h = fld('od-branch', 'الفرع', '<select id="od-branch">' + opts(CB) + '</select>');
  if (k === 'customer') h = '<div class="f3">' + fld('od-name', 'اسم العميل', inp('od-name', 'maxlength="80"')) + fld('od-phone', 'الجوال', inp('od-phone', 'dir="ltr"')) + fld('od-branch', 'الفرع', '<select id="od-branch">' + opts(CB) + '</select>') + '</div>';
  if (k === 'agent') h = '<div class="f2">' + fld('od-agent', 'الوكيل', '<select id="od-agent">' + agentOpts() + '</select>') + fld('od-dir', 'الاتجاه', '<select id="od-dir">' + opts([['owes', 'عليه (مدين للشركة)'], ['owed', 'له (الشركة مدينة له)']]) + '</select>') + '</div>';
  if (k === 'bank') h = fld('od-bank', 'الحساب البنكي', '<select id="od-bank">' + banksOpts() + '</select>');
  if (k === 'transfer') h = '<div class="f2">' + fld('od-no', 'رقم الحوالة القديم (اختياري)', inp('od-no', 'dir="ltr"')) + fld('od-sname', 'المرسل', inp('od-sname')) + fld('od-bname', 'المستفيد', inp('od-bname')) + fld('od-bphone', 'جوال المستفيد', inp('od-bphone', 'dir="ltr"')) + fld('od-country', 'الدولة', '<input id="od-country" list="countries2">' + countryList()) +
    fld('od-pk', 'التسليم', '<select id="od-pk">' + opts([['branch', 'فرع'], ['agent', 'وكيل']]) + '</select>') + fld('od-pb', 'فرع التسليم', '<select id="od-pb">' + opts(CB) + '</select>') + fld('od-pa', 'أو الوكيل', '<select id="od-pa">' + agentOpts() + '</select>') + '</div>';
  el.innerHTML = h;
}
EXT.onChange.push(function (ev) { if (ev.target.id === 'od-kind') draftExtra(); });
A.opDraftSave = function () {
  var k = val('od-kind');
  var p = { kind: k, currency: val('od-cur'), amount: val('od-amt'), branch: val('od-branch'), name: val('od-name'), phone: val('od-phone'), agentId: val('od-agent'), direction: val('od-dir'), bankAccountId: val('od-bank'),
    no: val('od-no'), senderName: val('od-sname'), benName: val('od-bname'), benPhone: val('od-bphone'), country: val('od-country'), payoutKind: val('od-pk'), payoutBranch: val('od-pb'), payoutAgent: val('od-pa') };
  K.act('openingDraft', p, 'أُضيف البند').then(function () { var a = document.getElementById('od-amt'); if (a) { a.value = ''; a.focus(); } }, function (e) { var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
};
A.opDraftDel = function (el) { K.act('openingRemove', { id: el.dataset.id }).catch(function () {}); };
A.opImportM = function () {
  S.modal = { type: 'import' };
  K.openModal(K.head('استيراد أرصدة العملاء') + '<p class="muted" style="margin:0">من Excel: رتّب الأعمدة هكذا ثم انسخ الخلايا والصقها هنا، أو احفظ الملف بصيغة CSV والصق محتواه:<br><b>الاسم · الجوال · الفرع · العملة · الرصيد</b></p>' +
    '<pre class="sample" dir="ltr">أحمد علي	+967777000001	صنعاء	USD	1500\nأحمد علي	+967777000001	صنعاء	SAR	12800</pre>' + fld('im-csv', 'البيانات', '<textarea id="im-csv" style="min-height:180px" dir="auto"></textarea>') + '<div id="o-err"></div><div class="actions"><button class="btn gold" data-act="opImport">استيراد</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.opImport = function () { K.act('openingImport', { csv: document.getElementById('im-csv').value }).then(function (r) { K.toast('استُورد ' + r.count + ' رصيداً، راجعها قبل الاعتماد'); K.closeModal(); }, function (e) { var x = document.getElementById('o-err'); if (x) x.innerHTML = '<div class="err" style="white-space:pre-wrap">' + esc(e.message) + '</div>'; }); };
A.opApprove = function () { K.askText('اعتماد الأرصدة الافتتاحية', 'اكتب «اعتماد» للتأكيد. بعدها لا تُعدَّل إلا بقيد عكسي.', function (v) { if (v.trim() !== 'اعتماد') { K.toast('لم يُعتمد: اكتب كلمة «اعتماد»'); return; } K.act('openingApprove', {}, 'اعتُمدت الأرصدة الافتتاحية وأُقفلت').catch(function () {}); }); };

/* ======================================================================
 * الأسعار والعمولات
 * ====================================================================== */
EXT.views.rates = function () {
  var f = F(), rs = f.rates || [], canRate = can('rates'), gm = K.isGM();
  var last = rs.reduce(function (m, r) { return !m || r.updatedAt > m ? r.updatedAt : m; }, null);
  var h = '<div class="top"><div class="sp"><h1>الأسعار والعمولات</h1><div class="muted small">كل الأسعار مقابل 1 دولار أمريكي' + (last ? ' · آخر تحديث ' + K.fmt(last) : '') + '</div></div>' + (canRate ? '<button class="btn gold" data-act="rateM">تحديث سعر</button>' : '') + '</div>';
  h += crossTable();
  h += '<h2 style="margin:18px 0 10px">سعر الدولار بكل عملة</h2>';
  h += tbl(['العملة', 'الفرع', 'نشتري 1$ بـ', 'نبيع 1$ بـ', 'حدّثه', ''], CUR.filter(function (c) { return c !== 'USD'; }).reduce(function (acc, c) {
    var list = rs.filter(function (r) { return r.currency === c; }).sort(function (a, b) { return a.branch === '*' ? -1 : 1; });
    if (!list.length) acc.push('<tr><td><b>' + c + '</b> <span class="muted small">' + esc(KG.CUR_NAMES[c]) + '</span></td><td>الكل</td><td colspan="2" class="muted">لم يُضبط</td><td></td><td>' + (canRate ? '<button class="btn sm" data-act="rateM" data-c="' + c + '">ضبط</button>' : '') + '</td></tr>');
    list.forEach(function (r) { acc.push('<tr><td><b>' + c + '</b> <span class="muted small">' + esc(KG.CUR_NAMES[c]) + '</span></td><td>' + (r.branch === '*' ? 'كل الفروع' : esc(r.branch)) + '</td><td class="num">' + r.buy + '</td><td class="num">' + r.sell + '</td><td class="small muted">' + esc(K.nm(r.updatedBy)) + ' · ' + K.fmt(r.updatedAt) + '</td><td>' + (canRate ? '<button class="btn sm" data-act="rateM" data-c="' + c + '" data-b="' + esc(r.branch) + '">تعديل</button>' : '') + '</td></tr>'); });
    return acc;
  }, []));
  var rl = lazy('rates30', '/api/fin/rates30');
  if (rl && rl.rows && rl.rows.length) h += '<h2 style="margin:18px 0 10px">حركة الأسعار آخر 30 يوماً</h2>' + rateChart(rl.rows);
  h += '<h2 style="margin:18px 0 10px">حاسبة العمولة</h2><div class="panel"><div class="f3">' + fld('cq-from', 'من دولة', '<input id="cq-from" list="countries2" value="' + esc(myCountry()) + '">') + fld('cq-country', 'إلى دولة', '<input id="cq-country" list="countries2">' + countryList()) + fld('cq-pk', 'التسليم', '<select id="cq-pk">' + opts([['branch', 'نقداً'], ['bank', 'حساب بنكي']]) + '</select>') + fld('cq-cur', 'العملة', curSel('cq-cur')) + fld('cq-amt', 'المبلغ', amtInp('cq-amt')) + '</div><div class="quote" id="cq-out"></div></div>';
  h += '<div class="top" style="margin-top:18px"><h2 class="sp">شرائح العمولات</h2>' + (gm ? '<button class="btn" data-act="ruleM">+ شريحة</button>' : '') + '</div>' +
    tbl(['من دولة', 'إلى دولة', 'التسليم', 'العملة', 'من مبلغ', 'إلى مبلغ', 'ثابت', 'نسبة', 'حد أدنى', ''], (f.commRules || []).map(function (r) {
      var c = r.currency;
      return '<tr><td>' + (!r.from_country || r.from_country === '*' ? 'كل الدول' : esc(r.from_country)) + '</td><td>' + (r.country === '*' ? 'كل الدول' : esc(r.country)) + '</td><td>' + ({ cash: 'نقداً', bank: 'بنكي', account: 'حساب داخلي', '*': 'الكل' }[r.method]) + '</td><td>' + c + '</td><td>' + M(r.min_amt, c) + '</td><td>' + (r.max_amt == null ? 'فأكثر' : M(r.max_amt, c)) + '</td><td>' + M(r.fixed, c) + '</td><td>' + r.pct + '%</td><td>' + M(r.min_fee, c) + '</td><td>' + (gm ? '<button class="btn sm" data-act="ruleM" data-id="' + esc(r.id) + '">تعديل</button> <button class="btn sm danger" data-act="ruleDel" data-id="' + esc(r.id) + '">حذف</button>' : '') + '</td></tr>';
    }), 'لا شرائح. أضفها حتى تُحسب العمولة تلقائياً.') + '<div class="small muted">تُختار الشريحة الأدق: دولة إرسال واستلام محددتان قبل «كل الدول»، وطريقة محددة قبل «الكل». العمولة = الثابت + النسبة، ولا تقل عن الحد الأدنى.</div>';
  if (gm) h += currencyAdmin();
  if (gm) {
    var st = f.settings || {};
    h += '<h2 style="margin:18px 0 10px">الإعدادات</h2><div class="panel"><div class="f2">' + fld('set-lim', 'حد الموافقة بالدولار (ما فوقه يحتاج اعتماد المدير)', '<input id="set-lim" inputmode="numeric" dir="ltr" value="' + esc(st.approvalLimitUsd) + '">') + '</div>' +
      '<div class="field"><label>من يحدّث الأسعار غير المدير العام</label><div class="chips">' + K.activeMembers().filter(function (k) { var m = S.members[k]; return m.role !== 'gm' && m.role !== 'agent'; }).map(function (k) { var on = (st.rateDelegates || []).indexOf(k) >= 0; return '<label class="chip ' + (on ? 'on' : '') + '"><input type="checkbox" class="sr deleg" value="' + esc(k) + '"' + (on ? ' checked' : '') + '>' + esc(K.nmFull(k)) + '</label>'; }).join('') + '</div></div>' +
      '<div class="actions"><button class="btn gold" data-act="setSave">حفظ الإعدادات</button></div></div>';
  }
  return h;
};
/* جدول الصرف بين العملات: مثل ورقة الإكسل، محسوب من سعر كل عملة مقابل الدولار */
function crossTable() {
  var cs = CUR.filter(function (c) { return c === 'USD' || rateRow(c, myBranch()); });
  if (cs.length < 2) return '<div class="panel muted">اضبط سعر الدولار بعملتين على الأقل ليظهر جدول الصرف بين العملات.</div>';
  var from = S.crossFrom && cs.indexOf(S.crossFrom) >= 0 ? S.crossFrom : (cs.indexOf('RUB') >= 0 ? 'RUB' : cs[0]);
  var fmtR = function (x) { return x == null ? '—' : x >= 100 ? x.toFixed(2) : x >= 1 ? (+x.toFixed(4)) : (+x.toPrecision(5)); };
  var rows = cs.filter(function (c) { return c !== from; }).map(function (c) {
    var give = KG.crossRate(rateRow(from, myBranch()), from, rateRow(c, myBranch()), c);   // يدفع العميل «من» ويستلم c
    var take = KG.crossRate(rateRow(c, myBranch()), c, rateRow(from, myBranch()), from);   // يدفع العميل c ويستلم «من»
    return '<tr><td><b>' + c + '</b> <span class="muted small">' + esc(KG.CUR_NAMES[c] || '') + '</span></td><td class="num" dir="ltr">1 ' + from + ' = ' + fmtR(give) + ' ' + c + '</td><td class="num" dir="ltr">1 ' + c + ' = ' + fmtR(take) + ' ' + from + '</td><td class="num" dir="ltr">' + (give ? fmtR(1 / give) : '—') + '</td></tr>';
  });
  return '<div class="top" style="margin-top:6px"><h2 class="sp">جدول الصرف بين العملات</h2><label class="row small">العملة الأساسية للجدول <select id="cross-from" class="sel" style="min-height:36px;width:auto">' + opts(cs, from) + '</select></label></div>' +
    tbl(['العملة', 'العميل يدفع ' + from, 'العميل يدفع العملة', 'كم ' + from + ' للوحدة'], rows) +
    '<div class="small muted">محسوب تلقائياً من سعر الدولار بكل عملة' + (myBranch() ? ' (أسعار فرعك إن وُجدت)' : '') + '. مثال: عميل يحوّل روبل إلى ريال سعودي يرى السعر في السطر SAR.</div>';
}
EXT.onChange.push(function (ev) { if (ev.target.id === 'cross-from') { S.crossFrom = ev.target.value; K.render(); } });
function currencyAdmin() {
  var list = F().currencies || [];
  return '<div class="top" style="margin-top:18px"><h2 class="sp">العملات</h2><button class="btn" data-act="curM">+ عملة</button></div>' +
    tbl(['الرمز', 'الاسم', 'الخانات العشرية', 'الحالة', ''], list.map(function (c) {
      return '<tr><td><b>' + esc(c.code) + '</b></td><td>' + esc(c.name) + '</td><td class="num">' + c.dec + '</td><td>' + (c.active === false ? '<span class="pill s-mute">موقوفة</span>' : '<span class="pill s-ok">مفعّلة</span>') + '</td><td>' +
        (c.code === 'USD' ? '<span class="small muted">عملة الأساس</span>' : '<button class="btn sm" data-act="curM" data-c="' + esc(c.code) + '">' + (c.active === false ? 'إعادة تفعيل' : 'تعديل') + '</button>' + (c.active === false ? '' : ' <button class="btn sm danger" data-act="curDel" data-c="' + esc(c.code) + '">حذف</button>')) + '</td></tr>';
    })) + '<div class="small muted">العملة التي لها عمليات سابقة تُوقف بدل أن تُحذف، حتى يبقى سجلها صحيحاً. ولا تُوقف عملة فيها رصيد.</div>';
}
A.curM = function (el) {
  var c = el.dataset.c ? (F().currencies || []).find(function (x) { return x.code === el.dataset.c; }) : null;
  S.modal = { type: 'cur' };
  K.openModal(K.head(c ? 'تعديل عملة ' + c.code : 'عملة جديدة') + '<div class="f3">' + fld('cu-code', 'الرمز (3 أحرف إنجليزية)', '<input id="cu-code" dir="ltr" maxlength="3" style="text-transform:uppercase" placeholder="OMR" value="' + esc(c ? c.code : '') + '"' + (c ? ' readonly' : '') + '>') +
    fld('cu-name', 'الاسم', '<input id="cu-name" maxlength="30" placeholder="ريال عماني" value="' + esc(c ? c.name : '') + '">') + fld('cu-dec', 'الخانات العشرية', '<select id="cu-dec">' + opts([['0', '0 (مثل الريال اليمني)'], ['2', '2 (الأكثر شيوعاً)'], ['3', '3 (مثل الدينار الكويتي)']], String(c ? c.dec : 2)) + '</select>') + '</div>' +
    '<div class="small muted">بعد الإضافة اضبط سعر الدولار بها من «تحديث سعر»، وأضف شرائح عمولتها إن كانت تُحوَّل بها.</div>' +
    '<div class="actions"><button class="btn gold" data-act="curSave">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.curSave = function () { K.act('currencySave', { code: val('cu-code'), name: val('cu-name'), dec: Number(val('cu-dec')) }, 'حُفظت العملة').then(K.closeModal, function () {}); };
A.curDel = function (el) { var c = el.dataset.c; K.askText('حذف العملة ' + c, 'اكتب «حذف» للتأكيد', function (v) { if (v.trim() === 'حذف') K.act('currencySave', { code: c, remove: true }, 'حُذفت العملة أو أُوقفت').catch(function () {}); }); };
function rateChart(rows) {
  var W = 640, H = 150, pad = 28;
  var byC = {}; rows.filter(function (r) { return r.branch === '*'; }).forEach(function (r) { (byC[r.currency] = byC[r.currency] || []).push(r); });
  var cs = Object.keys(byC).filter(function (c) { return byC[c].length > 0; });
  if (!cs.length) return '';
  var t1 = Date.now();
  return '<div class="charts">' + cs.map(function (c) {
    var pts = byC[c].map(function (r) { return [new Date(r.at).getTime(), (r.buy + r.sell) / 2]; });
    var t0 = Math.max(t1 - 30 * 864e5, Math.min(pts[0][0], t1 - 864e5));
    pts.push([t1, pts[pts.length - 1][1]]);
    var ys = pts.map(function (p) { return p[1]; }), lo0 = Math.min.apply(null, ys), hi0 = Math.max.apply(null, ys);
    var lo = lo0, hi = hi0; if (hi === lo) { hi += Math.abs(hi) * 0.01 || 1; lo -= Math.abs(lo) * 0.01 || 1; }
    var X = function (t) { return pad + (W - 2 * pad) * (t - t0) / (t1 - t0); }, Y = function (v) { return H - pad + -(H - 2 * pad) * (v - lo) / (hi - lo); };
    // خط درجي: يبقى السعر ثابتاً حتى التغيير التالي
    var d = pts.map(function (p, i) { var x = X(Math.max(p[0], t0)).toFixed(1), y = Y(p[1]).toFixed(1); if (!i) return 'M' + X(t0).toFixed(1) + ' ' + y + ' L' + x + ' ' + y; return 'H' + x + ' V' + y; }).join(' ');
    return '<figure class="panel"><figcaption><b>' + c + '</b> <span class="muted small">متوسط الشراء والبيع · ' + (lo0 === hi0 ? 'ثابت عند ' + (+lo0.toFixed(4)) : (+lo0.toFixed(4)) + ' – ' + (+hi0.toFixed(4))) + '</span></figcaption><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="سعر ' + c + ' آخر 30 يوماً"><path d="' + d + '" fill="none" stroke="var(--gold-fill)" stroke-width="2"/><line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + (H - pad) + '" y2="' + (H - pad) + '" stroke="var(--line)"/></svg></figure>';
  }).join('') + '</div>';
}
EXT.onInput.push(cqUpd); EXT.onChange.push(cqUpd);
function cqUpd(ev) {
  if (!ev.target.id || ev.target.id.indexOf('cq-') !== 0) return;
  var c = val('cq-cur'), a = KG.toMinor(val('cq-amt'), c), el = document.getElementById('cq-out');
  var fee = a ? quoteFee(val('cq-from'), val('cq-country'), val('cq-pk'), c, a) : null;
  el.innerHTML = '<div><span>العمولة</span><b>' + (fee != null ? M(fee, c) : a ? 'لا توجد شريحة' : '—') + '</b></div><div><span>يصل للمستفيد</span><b>' + (a ? M(a, c) : '—') + '</b></div><div><span>الإجمالي</span><b>' + (a && fee != null ? M(a + fee, c) : '—') + '</b></div>';
}
A.rateM = function (el) {
  var c = el.dataset.c || 'YER', b = el.dataset.b || '*';
  var r = (F().rates || []).find(function (x) { return x.currency === c && x.branch === b; }) || {};
  S.modal = { type: 'rate' };
  K.openModal(K.head('تحديث سعر الصرف') + '<div class="f2">' + fld('rt-c', 'العملة', curSel('rt-c', c, CUR.filter(function (x) { return x !== 'USD'; }))) + fld('rt-b', 'الفرع', '<select id="rt-b">' + opts([['*', 'كل الفروع (السعر العام)']].concat(CB.map(function (x) { return [x, 'فرع ' + x + ' فقط']; })), b) + '</select>') +
    fld('rt-buy', 'نشتري 1 دولار بـ (كم وحدة من العملة)', '<input id="rt-buy" inputmode="decimal" dir="ltr" value="' + esc(r.buy || '') + '">') + fld('rt-sell', 'نبيع 1 دولار بـ (كم وحدة من العملة)', '<input id="rt-sell" inputmode="decimal" dir="ltr" value="' + esc(r.sell || '') + '">') + '</div>' +
    '<div class="small muted">مثال الريال اليمني: نشتري الدولار بـ 530 ونبيعه بـ 535. الريال السعودي: 3.75 و3.76. ومنها يُحسب سعر كل عملة مقابل الأخرى تلقائياً.</div>' +
    '<div class="small muted">يظهر السعر الجديد فوراً لكل الموظفين، ويُحفظ القديم في سجل الأسعار. كل عملية تحتفظ بالسعر الذي نُفّذت به.</div>' +
    '<div class="actions"><button class="btn gold" data-act="rateSave">حفظ</button>' + (b !== '*' ? '<button class="btn danger" data-act="rateDel">حذف سعر الفرع</button>' : '') + '<button class="btn" data-act="close">إلغاء</button></div>');
};
A.rateSave = function () { K.act('rateSet', { currency: val('rt-c'), branch: val('rt-b'), buy: val('rt-buy'), sell: val('rt-sell') }, 'حُدّث السعر').then(K.closeModal, function () {}); };
A.rateDel = function () { K.act('rateSet', { currency: val('rt-c'), branch: val('rt-b'), remove: true }, 'حُذف سعر الفرع').then(K.closeModal, function () {}); };
A.ruleM = function (el) {
  var r = el.dataset.id ? (F().commRules || []).find(function (x) { return x.id === el.dataset.id; }) : null;
  var c = r ? r.currency : 'USD', mj = function (v) { return v == null ? '' : KG.fmtMoney(v, c).replace(/,/g, ''); };
  S.modal = { type: 'rule', id: r ? r.id : null };
  K.openModal(K.head(r ? 'تعديل شريحة' : 'شريحة عمولة جديدة') + '<div class="f3">' + fld('ru-from', 'من دولة (فارغ = كل الدول)', '<input id="ru-from" list="countries2" value="' + esc(r && r.from_country && r.from_country !== '*' ? r.from_country : '') + '">') + fld('ru-country', 'إلى دولة (فارغ = كل الدول)', '<input id="ru-country" list="countries2" value="' + esc(r && r.country !== '*' ? r.country : '') + '">' + countryList()) +
    fld('ru-method', 'طريقة التسليم', '<select id="ru-method">' + opts([['*', 'الكل'], ['cash', 'نقداً (فرع أو وكيل)'], ['bank', 'حساب بنكي'], ['account', 'حساب داخلي']], r ? r.method : '*') + '</select>') + fld('ru-cur', 'العملة', curSel('ru-cur', c)) +
    fld('ru-min', 'من مبلغ', amtInp('ru-min', r ? mj(r.min_amt) : '0')) + fld('ru-max', 'إلى مبلغ (فارغ = بلا حد)', amtInp('ru-max', r ? mj(r.max_amt) : '')) + fld('ru-fixed', 'مبلغ ثابت', amtInp('ru-fixed', r ? mj(r.fixed) : '0')) +
    fld('ru-pct', 'نسبة %', amtInp('ru-pct', r ? r.pct : '0')) + fld('ru-minfee', 'حد أدنى للعمولة', amtInp('ru-minfee', r ? mj(r.min_fee) : '0')) + '</div>' +
    '<div class="actions"><button class="btn gold" data-act="ruleSave">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
};
A.ruleSave = function () { K.act('commRuleSave', { id: S.modal.id, fromCountry: val('ru-from'), country: val('ru-country'), method: val('ru-method'), currency: val('ru-cur'), minAmt: val('ru-min'), maxAmt: val('ru-max'), fixed: val('ru-fixed'), pct: val('ru-pct'), minFee: val('ru-minfee') }, 'حُفظت الشريحة').then(K.closeModal, function () {}); };
A.ruleDel = function (el) { var id = el.dataset.id; K.askText('حذف الشريحة', 'اكتب «حذف» للتأكيد', function (v) { if (v.trim() === 'حذف') K.act('commRuleDelete', { id: id }, 'حُذفت').catch(function () {}); }); };
A.setSave = function () {
  var del = Array.prototype.map.call(document.querySelectorAll('.deleg:checked'), function (i) { return i.value; });
  K.act('settingsSave', { approvalLimitUsd: val('set-lim'), rateDelegates: del }, 'حُفظت الإعدادات').catch(function () {});
};
EXT.onChange.push(function (ev) { if (ev.target.classList && ev.target.classList.contains('deleg')) ev.target.parentNode.classList.toggle('on', ev.target.checked); });

/* ======================================================================
 * التقارير المالية
 * ====================================================================== */
var repPeriod = 'month', repBranch = '';
function periodRange() {
  var b = K.periodBounds(repPeriod, 'fin');
  return { from: b.from ? b.from.toISOString() : '', to: b.to ? b.to.toISOString() : (b.from ? new Date(Date.now() + 60000).toISOString() : '') };
}
EXT.views.finreports = function () {
  var r = role(), pr = periodRange();
  var key = 'rep:' + repPeriod + ':' + repBranch + ':' + (repPeriod === 'custom' ? JSON.stringify(K.customRange('fin')) : (pr.from || '').slice(0, 13));
  var d = lazy(key, '/api/fin/report?from=' + encodeURIComponent(pr.from) + '&to=' + encodeURIComponent(pr.to) + '&branch=' + encodeURIComponent(repBranch));
  var h = '<div class="top"><h1>التقارير المالية</h1>' + (r !== 'manager' ? '<select id="rep-branch" aria-label="الفرع" class="sel">' + opts([['', 'كل الفروع']].concat(CB.map(function (b) { return [b, 'فرع ' + b]; })), repBranch) + '</select>' : '') + '</div>' +
    K.periodPicker(repPeriod, 'repPeriod', 'fin');
  if (!d) return h + LOADING; if (d.error) return h + errBox(d);
  S._rep = d;
  var inc = {}; d.income.forEach(function (x) { (inc[x.currency] = inc[x.currency] || {})[x.kind] = Number(x.net); });
  h += '<h2 class="rh">الإيرادات والمصروفات <button class="btn sm" data-act="repCsv" data-t="income">Excel</button></h2>' + tbl(['العملة', 'إيراد العمولات', 'عمولات الوكلاء', 'عجز/زيادة الصناديق', 'مصروفات', 'الصافي'], Object.keys(inc).map(function (c) {
    var x = inc[c], net = (x.comm || 0) + (x.agentcomm || 0) + (x.cashdiff || 0) + (x.expense || 0);
    return '<tr><td><b>' + c + '</b></td><td>' + M(x.comm || 0, c) + '</td><td>' + M(x.agentcomm || 0, c) + '</td><td>' + M(x.cashdiff || 0, c) + '</td><td>' + M(x.expense || 0, c) + '</td><td><b>' + M(net, c) + '</b></td></tr>';
  }), 'لا إيرادات في هذه الفترة');
  h += '<div class="kpis" style="margin-top:12px"><div class="kpi"><span>عمليات مصارفة</span><b>' + d.fx.count + '</b></div><div class="kpi"><span>ربح فرق الصرف التقديري</span><b>' + esc(KG.fmtMoney(d.fx.profitBase, 'USD')) + ' <small>USD</small></b></div></div>' +
    '<div class="small muted">ربح فرق الصرف = الفرق بين سعر التنفيذ ومتوسط سعري الشراء والبيع وقت العملية، مقوّماً بالدولار.</div>';
  h += '<h2 class="rh">حجم التحويلات حسب الدولة <button class="btn sm" data-act="repCsv" data-t="volume">Excel</button></h2>' + tbl(['الدولة', 'العملة', 'عدد الحوالات', 'المبلغ', 'العمولات'], d.volume.map(function (x) { return '<tr><td><b>' + esc(x.country) + '</b></td><td>' + x.currency + '</td><td>' + x.n + '</td><td>' + M(Number(x.amount), x.currency) + '</td><td>' + M(Number(x.commission), x.currency) + '</td></tr>'; }));
  h += '<h2 class="rh">أرصدة الصناديق الآن</h2>' + tbl(['الفرع'].concat(CUR), Object.keys(d.cash).map(function (b) { return '<tr><td><b>' + esc(b) + '</b></td>' + CUR.map(function (c) { var x = d.cash[b][c]; return '<td>' + (x && x.bal ? M(x.bal, c) : '<span class="muted">—</span>') + '</td>'; }).join('') + '</tr>'; }));
  h += '<h2 class="rh">فروقات إغلاق الصناديق</h2>' + tbl(['الموظف', 'الفرع', 'أُغلق', 'الفرق', 'الملاحظة'], d.sessions.map(function (s) { return '<tr><td>' + esc(K.nm(s.user)) + '</td><td>' + esc(s.branch) + '</td><td class="small">' + K.fmt(s.closedAt) + '</td><td>' + Object.keys(s.close).filter(function (c) { return s.close[c].diff; }).map(function (c) { return M(s.close[c].diff, c, true); }).join('<br>') + '</td><td class="small">' + esc(s.note || '') + '</td></tr>'; }), 'لا فروقات. كل الصناديق مطابقة.');
  if (d.customerTotals) {
    h += '<h2 class="rh">التزامات الشركة الآن</h2>' + tbl(['العملة', 'إجمالي أرصدة العملاء', 'حوالات لم تُسلَّم'], CUR.map(function (c) { var a = d.customerTotals.find(function (x) { return x.currency === c; }), t = d.transit.find(function (x) { return x.currency === c; }); if (!a && !t) return ''; return '<tr><td><b>' + c + '</b></td><td>' + M(a ? Number(a.total) : 0, c) + '</td><td>' + M(t ? Number(t.total) : 0, c) + '</td></tr>'; }).filter(Boolean));
    h += '<h2 class="rh">الوكلاء</h2>' + tbl(['الوكيل', 'الرصيد', 'حوالات سلّمها في الفترة', 'عمولاته في الفترة', 'من سقف الائتمان'], d.agents.map(function (a) {
      var bs = Object.keys(a.balances).filter(function (c) { return a.balances[c].bal; }).map(function (c) { var v = a.balances[c].bal; return (v > 0 ? 'عليه ' : 'له ') + M(Math.abs(v), c); }).join('<br>') || '—';
      return '<tr><td><b>' + esc(a.label) + '</b><div class="small muted">' + esc(a.country) + '</div></td><td>' + bs + '</td><td>' + a.paid.map(function (p) { return p.n + ' · ' + M(Number(p.amount), p.currency); }).join('<br>') + '</td><td>' + a.paid.map(function (p) { return M(Number(p.fees), p.currency); }).join('<br>') + '</td><td>' + (a.credit ? Math.round(Math.abs(a.exposureUsd) / a.credit * 100) + '%' : '—') + '</td></tr>';
    }), 'لا وكلاء');
    h += '<h2 class="rh">التسوية بين الفروع</h2>' + branchNet(d.branches);
  }
  return h;
};
A.repPeriod = function (el) { repPeriod = el.dataset.v; K.render(); };
EXT.onChange.push(function (ev) { if (ev.target.id === 'rep-branch') { repBranch = ev.target.value; K.render(); } });
A.repCsv = function (el) {
  var d = S._rep; if (!d) return;
  if (el.dataset.t === 'volume') csvDownload('hajm-altahwilat.csv', [['الدولة', 'العملة', 'العدد', 'المبلغ', 'العمولات']].concat(d.volume.map(function (x) { return [x.country, x.currency, x.n, KG.toMajor(Number(x.amount), x.currency), KG.toMajor(Number(x.commission), x.currency)]; })));
  if (el.dataset.t === 'income') csvDownload('aliradat.csv', [['النوع', 'العملة', 'الصافي']].concat(d.income.map(function (x) { return [x.kind, x.currency, KG.toMajor(Number(x.net), x.currency)]; })));
};

/* ======================================================================
 * سجل التدقيق والتنبيهات
 * ====================================================================== */
var auOff = 0, auQ = '';
var AU = { login: 'دخول', login_failed: 'محاولة دخول فاشلة', setup: 'الإعداد الأول', create_member: 'إضافة مستخدم', update_member: 'تعديل مستخدم', change_password: 'تغيير كلمة المرور', create_task: 'إنشاء مهمة', task_done: 'إنجاز مهمة', task_confirm: 'تأكيد مهمة', task_return: 'إرجاع مهمة', create_card: 'طلب داخلي', card_claim: 'استلام طلب', card_accept: 'قبول عرض', card_done: 'تنفيذ طلب', card_cancel: 'إلغاء طلب', card_release: 'إعادة فتح طلب',
  op_posted: 'تنفيذ عملية مالية', op_pending: 'طلب اعتماد', op_approve: 'اعتماد', op_reject: 'رفض', op_cancel: 'سحب طلب', customer_create: 'إضافة عميل', customer_update: 'تعديل عميل', rate_set: 'تغيير سعر', currency_save: 'إضافة أو تعديل عملة', currency_remove: 'حذف أو إيقاف عملة', alert_create: 'تنبيه للفريق', comm_rule_save: 'شريحة عمولة', comm_rule_delete: 'حذف شريحة', settings: 'الإعدادات', bank_create: 'حساب بنكي', agent_save: 'ملف وكيل', agent_credit_block: 'إيقاف لتجاوز سقف', cash_open: 'فتح صندوق', cash_close: 'إغلاق صندوق', opening_approve: 'اعتماد الأرصدة الافتتاحية', payout_bad_code: 'رمز تسليم خاطئ', transfer_unlock: 'فتح قفل حوالة', transfer_new_code: 'رمز تسليم جديد' };
EXT.views.audit = function () {
  var d = lazy('audit:' + auOff + ':' + auQ, '/api/audit?offset=' + auOff + '&q=' + encodeURIComponent(auQ));
  var h = '<div class="top"><div class="sp"><h1>سجل التدقيق</h1><div class="muted small">كل فعل في النظام: من، ماذا، متى. لا يُعدَّل ولا يُحذف.</div></div></div><div class="row" style="margin-bottom:12px"><input id="au-q" class="search sp" placeholder="بحث" value="' + esc(auQ) + '" aria-label="بحث"><button class="btn" data-act="auSearch">بحث</button></div>';
  if (!d) return h + LOADING; if (d.error) return h + errBox(d);
  h += tbl(['#', 'الوقت', 'المستخدم', 'الفعل', 'التفاصيل'], d.rows.map(function (x) { return '<tr><td class="num">' + x.id + '</td><td class="small">' + K.fmt(x.at) + '</td><td>' + esc(x.user_id ? K.nm(x.user_id) : 'النظام') + '</td><td>' + esc(AU[x.action] || x.action) + '</td><td class="small">' + esc(x.detail || '') + '</td></tr>'; }));
  return h + '<div class="row" style="margin-top:12px">' + (auOff ? '<button class="btn sm" data-act="auPage" data-v="-100">الأحدث</button>' : '') + '<span class="sp"></span>' + (d.rows.length === 100 ? '<button class="btn sm" data-act="auPage" data-v="100">الأقدم</button>' : '') + '</div>';
};
A.auSearch = function () { auQ = val('au-q'); auOff = 0; K.render(); };
A.auPage = function (el) { auOff = Math.max(0, auOff + Number(el.dataset.v)); K.render(); };
EXT.views.alerts = function () {
  var list = F().alerts || [], rem = F().reminders || [];
  if (list.some(function (a) { return !a.read; })) setTimeout(function () { K.post('/api/action', { type: 'alertsRead', payload: {} }).then(K.loadState, function () {}); }, 1500);
  var perm = ('Notification' in window) ? Notification.permission : 'unsupported';
  var h = '<div class="top"><div class="sp"><h1>التنبيهات</h1></div>' + (perm === 'default' ? '<button class="btn" data-act="notifyOn">تفعيل إشعارات الجهاز</button> ' : '') + '<button class="btn gold" data-act="remM">+ تنبيه للفريق</button></div>';
  var pending = rem.filter(function (r) { return !r.sentAt; });
  if (pending.length) h += '<h2 style="margin:6px 0 10px">تنبيهات مجدولة ومتكررة</h2><div class="list">' + pending.map(function (r) {
    return '<div class="item"><div class="row"><b class="sp">' + esc(r.text) + '</b>' + (r.repeat ? '<span class="pill s-ok">🔁 ' + esc(repeatLabel(r.repeat)) + '</span>' : '') + '<span class="pill s-wait">' + (r.repeat ? 'التالي: ' : '') + K.fmt(r.due) + '</span></div><div class="row small muted"><span class="sp">إلى: ' + esc(r.recipients.map(K.nm).join('، ')) + (r.createdBy !== S.uid ? ' · من ' + esc(K.nm(r.createdBy)) : '') + '</span><button class="btn sm" data-act="remCancel" data-id="' + esc(r.id) + '">' + (r.repeat ? 'إيقاف التكرار' : 'إلغاء') + '</button></div></div>';
  }).join('') + '</div><h2 style="margin:18px 0 10px">ما وصلك</h2>';
  return h + (list.length ? '<div class="list">' + list.map(function (a) { return '<div class="item' + (a.read ? '' : ' unread') + '"><div>' + esc(a.text) + '</div><div class="small muted">' + K.fmt(a.at) + '</div></div>'; }).join('') + '</div>' : '<div class="empty">لا تنبيهات</div>');
};
A.remM = function () {
  var who = KG.assignable(S.members, S.uid);
  S.modal = { type: 'rem' };
  K.openModal(K.head('تنبيه للفريق') + fld('rm-text', 'نص التنبيه', '<textarea id="rm-text" maxlength="500" placeholder="مثلاً: اجتماع الفرع الساعة 10، أو: حدّثوا أسعار الريال قبل الظهر"></textarea>') +
    '<div class="field"><label>لمن يصل</label>' + (who.length > 2 ? '<div class="row small"><button type="button" class="link" data-act="remAll">اختيار الكل</button></div>' : '') + '<div class="chips">' + who.map(function (k) { return '<label class="chip"><input type="checkbox" class="sr remto" value="' + esc(k) + '">' + esc(K.nmFull(k)) + (k === S.uid ? ' (أنا)' : '') + '</label>'; }).join('') + '</div></div>' +
    '<div class="f2">' + fld('rm-when', 'متى', '<select id="rm-when">' + opts([['now', 'الآن'], ['at', 'مرة واحدة في وقت محدد'], ['daily', 'يتكرر كل يوم'], ['days', 'يتكرر في أيام محددة'], ['monthly', 'يتكرر كل شهر']], 'now') + '</select>') +
      '<div id="rm-at-box" hidden>' + fld('rm-due', 'الوقت', '<input id="rm-due" type="datetime-local" value="' + K.localInput(3600000) + '">') + '</div>' +
      '<div id="rm-time-box" hidden>' + fld('rm-time', 'الساعة', '<input id="rm-time" type="time" value="09:00">') + '</div></div>' +
    '<div class="field" id="rm-days-box" hidden><label>الأيام</label><div class="chips">' + [6, 0, 1, 2, 3, 4, 5].map(function (i) { return '<label class="chip"><input type="checkbox" class="sr rmday" value="' + i + '">' + WEEK[i] + '</label>'; }).join('') + '</div></div>' +
    '<div id="rm-dom-box" hidden>' + fld('rm-dom', 'يوم الشهر', '<select id="rm-dom">' + opts(Array.from({ length: 31 }, function (_, i) { return [String(i + 1), String(i + 1)]; }), String(new Date().getDate())) + '</select>', 'إن كان الشهر أقصر يصل في آخر يوم منه') + '</div>' +
    '<div class="small muted">يظهر التنبيه في «التنبيهات» عند كل شخص في الوقت المحدد، وكإشعار على جهازه إن فعّل إشعارات الجهاز.</div>' +
    '<div id="rm-err"></div><div class="actions"><button class="btn gold" data-act="remSave">إرسال</button><button class="btn" data-act="close">إلغاء</button></div>');
};
var WEEK = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function repeatLabel(rp) {
  var t = ('0' + rp.h).slice(-2) + ':' + ('0' + rp.mi).slice(-2);
  if (rp.kind === 'daily') return 'كل يوم ' + t;
  if (rp.kind === 'days') return rp.days.map(function (d) { return WEEK[d]; }).join('، ') + ' ' + t;
  return 'يوم ' + rp.dom + ' من كل شهر ' + t;
}
A.remAll = function () { Array.prototype.forEach.call(document.querySelectorAll('.remto'), function (i) { i.checked = true; i.parentNode.classList.add('on'); }); };
EXT.onChange.push(function (ev) {
  if (ev.target.classList && ev.target.classList.contains('remto')) ev.target.parentNode.classList.toggle('on', ev.target.checked);
  if (ev.target.classList && ev.target.classList.contains('rmday')) ev.target.parentNode.classList.toggle('on', ev.target.checked);
  if (ev.target.id === 'rm-when') {
    var v = ev.target.value, show = function (id, on) { var e = document.getElementById(id); if (e) e.hidden = !on; };
    show('rm-at-box', v === 'at'); show('rm-time-box', v === 'daily' || v === 'days' || v === 'monthly'); show('rm-days-box', v === 'days'); show('rm-dom-box', v === 'monthly');
  }
});
A.remSave = function () {
  var to = Array.prototype.map.call(document.querySelectorAll('.remto:checked'), function (i) { return i.value; });
  var w = val('rm-when'), due = w === 'at' ? K.localToIso(val('rm-due')) : '', repeat = null;
  if (w === 'daily' || w === 'days' || w === 'monthly') repeat = { kind: w, time: val('rm-time'), days: Array.prototype.map.call(document.querySelectorAll('.rmday:checked'), function (i) { return Number(i.value); }), dom: Number(val('rm-dom')), off: -new Date().getTimezoneOffset() };
  K.act('reminderCreate', { text: val('rm-text'), recipients: to, due: due, repeat: repeat }, repeat ? 'حُفظ التنبيه المتكرر' : due ? 'جُدول التنبيه' : 'أُرسل التنبيه').then(K.closeModal, function () {});
};
A.remCancel = function (el) { K.act('reminderCancel', { id: el.dataset.id }, 'أُلغي التنبيه').catch(function () {}); };
A.notifyOn = function () { try { Notification.requestPermission().then(function () { K.render(); }); } catch (e) {} };

/* إشعار على الجهاز وصوت قصير عند وصول تنبيه جديد */
var lastAlertId = null;
EXT.afterLoad.push(function () {
  var list = F().alerts || [], top = list.length ? list[0].id : 0;
  if (lastAlertId !== null && top > lastAlertId) {
    var fresh = list.filter(function (a) { return a.id > lastAlertId && !a.read; });
    fresh.slice(0, 3).forEach(function (a) {
      try { if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') new Notification('خلدون جميل', { body: a.text, icon: '/logo-mark.png', tag: 'kg-' + a.id }); } catch (e) {}
    });
    if (fresh.length) {
      try { var ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.06; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.18); } catch (e) {}
      if (K.toast) K.toast(fresh[0].text);
    }
  }
  lastAlertId = top;
});

A.view = (function (orig) { return function (el) { invalidate(); orig(el); }; })(A.view);
})();

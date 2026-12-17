/* خلدون جميل · لوحة الموظفين: صندوق طلبات العملاء، مراجعة الهوية، محادثات العملاء، إعدادات التطبيق */
(function () {
'use strict';
var K = window.KGApp, S = K.S, esc = K.esc, A = K.A, EXT = K.EXT, val = K.val;
var KIND = { transfer: 'تحويل', withdraw: 'سحب حوالة', exchange: 'مصارفة', register: 'فتح حساب', profile: 'تعديل بيانات' };
var RST = { new: ['جديد', 's-new'], awaiting_payment: ['بانتظار الدفع', 's-new'], claimed: ['مستلم', 's-work'], in_progress: ['قيد التنفيذ', 's-work'], waiting_customer: ['بانتظار رد العميل', 's-wait'],
  awaiting_approval: ['بانتظار تأكيد المشرف', 's-wait'], ready: ['جاهز للاستلام', 's-ok'], done: ['منفّذ', 's-ok'], rejected: ['مرفوض', 's-bad'], cancelled: ['ألغاه العميل', 's-mute'], expired: ['منتهي', 's-mute'] };
var PK = { branch: 'نقداً من فرع', agent: 'نقداً من وكيل', bank: 'حساب بنكي' };
var CLS = { individual: 'فردي', merchant: 'تاجر', company: 'شركة', vip: 'كبار العملاء' };
var OPEN = ['new', 'awaiting_payment', 'claimed', 'in_progress', 'waiting_customer', 'awaiting_approval', 'ready'];
function C() { return S.capp || { requests: [], chats: [], settings: {} }; }
function role() { return K.role(); }
function canWork() { return ['gm', 'manager', 'employee'].indexOf(role()) >= 0; }
function M(m, c) { return '<span class="num" dir="ltr">' + esc(KG.fmtMoney(m, c)) + ' ' + esc(c) + '</span>'; }
function since(iso) { return K.fmtDur(Date.now() - new Date(iso)); }
function newIdem() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
async function getJson(url) { var r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' }); var d = {}; try { d = await r.json(); } catch (e) {} if (!r.ok) throw new Error(d.error || 'تعذّر التحميل'); return d; }
function fld(id, label, inner) { return '<div class="field"><label for="' + id + '">' + label + '</label>' + inner + '</div>'; }

/* ---------- القائمة الجانبية ---------- */
var prevNav = EXT.nav;
EXT.nav = function (nav, r, c) {
  var out = prevNav ? prevNav(nav, r, c) : nav;
  if (!S.capp || r === 'agent' || r === 'rep') return out;
  var newCount = C().requests.filter(function (x) { return (x.status === 'new' || x.status === 'awaiting_payment') && !x.assigned; }).length;
  var mine = C().requests.filter(function (x) { return x.assigned === S.uid && ['claimed', 'in_progress', 'waiting_customer'].indexOf(x.status) >= 0; }).length;
  var unread = C().chats.filter(function (x) { return x.unread && (x.assigned === S.uid || !x.assigned); }).length;
  var extra = [['-', 'العملاء والتطبيق'], ['creqs', 'طلبات العملاء', newCount + mine], ['cchats', 'محادثات العملاء', unread]];
  if (r === 'gm') extra.push(['capp', 'إعدادات تطبيق العملاء', 0]);
  var i = out.findIndex(function (x) { return x[0] === '-'; });
  if (i < 0) i = out.length - 1;
  out.splice(i, 0, extra[0], extra[1], extra[2]);
  if (extra[3]) out.splice(i + 3, 0, extra[3]);
  return out;
};
/* تنبيه صوتي اختياري عند وصول طلب جديد */
var lastNew = null, sound = false;
try { sound = localStorage.getItem('kg-sound') === '1'; } catch (e) {}
EXT.afterLoad.push(function () {
  if (!S.capp) return;
  var n = C().requests.filter(function (x) { return x.status === 'new' || x.status === 'awaiting_payment'; }).length + C().chats.reduce(function (s, x) { return s + (x.unread || 0); }, 0);
  if (lastNew != null && n > lastNew && sound) beep();
  lastNew = n;
});
function beep() { try { var ac = new (window.AudioContext || window.webkitAudioContext)(); var o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.18); } catch (e) {} }

/* ======================================================================
 * صندوق طلبات العملاء
 * ====================================================================== */
var rf = 'all', rq = '', rtab = 'open';
EXT.views.creqs = function () {
  var all = C().requests;
  var cnt = function (f) { return all.filter(f).length; };
  var h = '<div class="top"><div class="sp"><h1>طلبات العملاء</h1><div class="muted small">' + esc(K.me().branch || '') + ' · ' + esc(K.nm(S.uid)) + '</div></div>' +
    '<div class="row"><label for="cr-q" class="sr">بحث</label><input id="cr-q" class="search" style="min-width:260px" placeholder="رقم الطلب، اسم العميل، الجوال، أو رمز الدفع" value="' + esc(rq) + '">' + (window.BarcodeDetector ? '<button class="btn" data-act="crScan">مسح QR</button>' : '') +
    '<button class="btn sm" data-act="crSound" title="تنبيه صوتي عند وصول طلب جديد">' + (sound ? 'الصوت: يعمل' : 'الصوت: مغلق') + '</button></div></div>';
  h += '<div class="kpis kp4"><div class="kpi c-info"><span>طلبات جديدة</span><b>' + cnt(function (x) { return x.status === 'new' || x.status === 'awaiting_payment'; }) + '</b></div><div class="kpi c-warn"><span>قيد التنفيذ</span><b>' + cnt(function (x) { return ['claimed', 'in_progress', 'waiting_customer', 'ready'].indexOf(x.status) >= 0; }) + '</b></div>' +
    '<div class="kpi c-wait"><span>بانتظار التأكيد</span><b>' + cnt(function (x) { return x.status === 'awaiting_approval'; }) + '</b></div><div class="kpi c-ok"><span>منفّذة اليوم</span><b>' + (C().doneToday || 0) + '</b></div></div>';
  h += K.pills([['open', 'المفتوحة'], ['mine', 'استلمتها'], ['closed', 'المغلقة'], ['report', 'التقرير']], rtab, 'crTab');
  if (rtab === 'report') return h + crReport();
  h += K.pills([['all', 'الكل'], ['transfer', 'تحويل'], ['withdraw', 'سحب حوالة'], ['exchange', 'مصارفة'], ['register', 'فتح حساب'], ['profile', 'تعديل بيانات']], rf, 'crFilter');
  var list = all.filter(function (x) {
    if (rtab === 'open' && OPEN.indexOf(x.status) < 0) return false;
    if (rtab === 'mine' && (x.assigned !== S.uid || OPEN.indexOf(x.status) < 0)) return false;
    if (rtab === 'closed' && OPEN.indexOf(x.status) >= 0) return false;
    if (rf !== 'all' && x.kind !== rf) return false;
    if (rq) { var s = rq.toLowerCase().replace(/^kgp:(\d+):.*/, '$1'); return (String(x.no) + ' ' + (x.customer.name || '') + ' ' + (x.customer.phone || '') + ' ' + (x.transferNo || '')).toLowerCase().indexOf(s) >= 0; }
    return true;
  });
  if (rtab === 'open') list.sort(function (a, b) { return new Date(a.dueAt) - new Date(b.dueAt); });
  h += '<div class="tablebox"><table><thead><tr><th>رقم الطلب</th><th>العميل</th><th>النوع</th><th>المبلغ</th><th>منذ</th><th>الحالة</th><th>الموظف</th><th>إجراء</th></tr></thead><tbody>' +
    (list.length ? list.map(rowHtml).join('') : '<tr><td colspan="8" class="muted">لا توجد طلبات هنا</td></tr>') + '</tbody></table></div>' +
    '<p class="muted small">الطلب الذي يستلمه موظف يُقفل باسمه فلا ينفّذه غيره، والمدير وحده يعيد توزيعه. المبالغ فوق حد الموافقة تحتاج تأكيد المشرف قبل التنفيذ، ويتوقف عداد المهلة أثناء انتظار رد العميل.</p>';
  return h;
};
function typeLabel(x) {
  if (x.kind === 'transfer') return 'تحويل · ' + esc(x.country || '') + (x.data.source === 'balance' ? ' <span class="st s-mute">من الرصيد</span>' : '');
  if (x.kind === 'exchange') return 'مصارفة ' + esc(x.currency) + ' ← ' + esc(x.data.to || '');
  if (x.kind === 'withdraw') return 'سحب حوالة' + (x.data.mode === 'account' ? ' <span class="st s-mute">إلى الحساب</span>' : '');
  return KIND[x.kind] || x.kind;
}
function rowHtml(x) {
  var open = OPEN.indexOf(x.status) >= 0, late = open && new Date(x.dueAt) < new Date() && !x.paused;
  var btn;
  if (x.status === 'awaiting_approval') btn = '<button class="btn ghost sm" data-act="crOpen" data-id="' + x.id + '">تأكيد</button>';
  else if (!open) btn = '<button class="btn ghost sm" data-act="crOpen" data-id="' + x.id + '">عرض</button>';
  else if (!x.assigned) btn = '<button class="btn gold sm" data-act="crClaim" data-id="' + x.id + '">استلام</button>';
  else if (x.assigned === S.uid) btn = '<button class="btn ghost sm" data-act="crOpen" data-id="' + x.id + '">' + (x.kind === 'register' ? 'مراجعة' : 'تم التنفيذ') + '</button>';
  else btn = '<button class="btn ghost sm" data-act="crOpen" data-id="' + x.id + '">عرض</button>';
  return '<tr class="' + (late ? 'late' : '') + '"><td class="num"><b>KG-' + x.no + '</b></td><td>' + esc(x.customer.name) + '<div class="small muted num" dir="ltr" style="text-align:right">' + esc(x.customer.phone) + '</div></td><td>' + typeLabel(x) + '</td><td>' + (x.amount != null ? M(x.amount, x.currency) : '—') + '</td>' +
    '<td class="small' + (late ? ' late-t' : '') + '" title="المهلة حتى ' + esc(K.fmt(x.dueAt)) + '">' + (open ? since(x.createdAt) + (x.paused ? ' ⏸' : '') : K.fmt(x.doneAt)) + '</td><td>' + K.st(RST, x.status) + '</td><td>' + esc(x.assigned ? K.nm(x.assigned) : '—') + '</td><td>' + btn + '</td></tr>';
}
A.crTab = function (el) { rtab = el.dataset.v; K.render(); };
A.crFilter = function (el) { rf = el.dataset.v; K.render(); };
A.crSound = function () { sound = !sound; try { localStorage.setItem('kg-sound', sound ? '1' : '0'); } catch (e) {} if (sound) beep(); K.render(); };
EXT.onInput.push(function (ev) { if (ev.target.id === 'cr-q') { rq = ev.target.value.trim(); var pos = ev.target.selectionStart; K.render(); var i = document.getElementById('cr-q'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } });
A.crClaim = function (el) { el.disabled = true; K.act('crClaim', { id: el.dataset.id }, 'الطلب الآن باسمك').then(function () { openReq(el.dataset.id); }, function () { el.disabled = false; }); };
A.crOpen = function (el) { openReq(el.dataset.id); };

/* ---------- نافذة الطلب ---------- */
function openReq(id, prefillCode) {
  S.modal = { type: 'creq', id: id, data: null, idem: newIdem(), code: prefillCode || '' };
  K.openModal(reqModal()); loadReq();
}
function loadReq() {
  var m = S.modal; if (!m || m.type !== 'creq') return;
  getJson('/api/capp/request?id=' + encodeURIComponent(m.id)).then(function (d) { if (S.modal === m) { m.data = d; K.refreshModal(); } }, function (e) { if (S.modal === m) { m.data = { error: e.message }; K.refreshModal(); } });
}
EXT.modals.creq = function () { return reqModal(); };
EXT.afterLoad.push(function () { if (S.modal && S.modal.type === 'creq') loadReq(); if (S.modal && S.modal.type === 'cchat') loadChat(); });
function reqModal() {
  var m = S.modal, d = m.data;
  var x = C().requests.find(function (r) { return r.id === m.id; });
  if (!d) return K.head('طلب العميل') + '<div class="empty">جارٍ التحميل…</div>';
  if (d.error) return K.head('طلب العميل') + '<div class="err">' + esc(d.error) + '</div>';
  var open = OPEN.indexOf(d.status) >= 0, mine = d.assigned === S.uid, mgr = K.isMgr();
  var h = K.head('KG-' + d.no + ' · ' + esc(KIND[d.kind] || d.kind)) + '<div class="row">' + K.st(RST, d.status) + '<span class="muted small">وصل ' + K.fmt(d.createdAt) + ' · المهلة حتى ' + K.fmt(d.dueAt) + (d.paused ? ' (العداد متوقف)' : '') + '</span>' + (d.assigned ? '<span class="st s-mute">مع ' + esc(K.nm(d.assigned)) + '</span>' : '') + '</div>';
  var cu = d.customer;
  h += '<div class="facts"><div><span>العميل</span><b>' + esc(cu.name) + '</b><div class="small num" dir="ltr">' + esc(cu.phone) + '</div></div><div><span>الفرع</span><b>' + esc(cu.branch || d.branch) + '</b></div><div><span>التصنيف</span><b>' + esc(CLS[cu.cls] || '') + ' · ' + (cu.kyc === 'full' ? 'تحقق كامل' : 'تحقق أساسي') + '</b></div><div><span>الحالة</span><b>' + (cu.status === 'active' ? 'نشط' : cu.status === 'pending' ? 'بانتظار التفعيل' : 'موقوف') + '</b></div></div>';
  var dd = d.data || {};
  if (d.kind === 'register') {
    var k = d.kyc || {};
    h += '<h3>وثائق الهوية · ' + (k.docType === 'passport' ? 'جواز سفر' : 'بطاقة شخصية') + '</h3><div class="kycgrid">' + [['front', k.docType === 'passport' ? 'صفحة الجواز' : 'الوجه الأمامي'], ['back', 'الوجه الخلفي'], ['selfie', 'السيلفي']].filter(function (p) { return k[p[0]]; }).map(function (p) {
      return '<figure><a href="/api/capp/file/' + esc(k[p[0]]) + '" target="_blank" rel="noopener"><img src="/api/capp/file/' + esc(k[p[0]]) + '" alt="' + p[1] + '"></a><figcaption>' + p[1] + '</figcaption></figure>';
    }).join('') + '</div>';
    if (open) h += '<div class="f2">' + fld('kyc-id', 'رقم الهوية أو الجواز (من الصورة)', '<input id="kyc-id" dir="ltr" maxlength="40" value="' + esc(cu.idNo || '') + '">') + '</div><p class="small muted">طابق الاسم المسجّل «' + esc(cu.name) + '» مع الوثيقة، والوجه في السيلفي مع صورة الوثيقة.</p>';
  }
  if (d.kind === 'transfer') {
    h += '<div class="facts"><div><span>يصل للمستفيد</span><b>' + M(d.amount, d.currency) + '</b></div><div><span>العمولة</span><b>' + M(dd.fee, d.currency) + '</b></div><div><span>الإجمالي</span><b style="color:var(--gold)">' + M(d.amount + dd.fee, d.currency) + '</b></div>' +
      '<div><span>المستفيد</span><b>' + esc(dd.benName) + '</b>' + (dd.benPhone ? '<div class="small num" dir="ltr">' + esc(dd.benPhone) + '</div>' : '') + '</div><div><span>الوجهة</span><b>' + esc(dd.country) + (dd.city ? ' · ' + esc(dd.city) : '') + '</b><div class="small">' + esc(PK[dd.payoutKind]) + (dd.payoutBranch ? ' · ' + esc(dd.payoutBranch) : '') + (dd.payoutAgent ? ' · ' + esc(K.nm(dd.payoutAgent)) : '') + '</div></div>' +
      '<div><span>الدفع</span><b>' + (dd.source === 'balance' ? 'من رصيد العميل (محجوز)' : 'نقداً في الفرع') + '</b></div></div>' + (dd.benBank ? '<div class="msg"><div class="h"><span>الحساب البنكي للمستفيد</span></div><p>' + esc(dd.benBank) + '</p></div>' : '') + (dd.purpose ? '<div class="small muted">الغرض: ' + esc(dd.purpose) + '</div>' : '');
    if (dd.source === 'cash' && open && d.status !== 'awaiting_approval') h += fld('cr-pay', 'رمز الدفع الذي يقدّمه العميل' + (d.payExpires ? ' <span class="muted">(صالح حتى ' + K.fmt(d.payExpires) + ')</span>' : ''), '<input id="cr-pay" dir="ltr" inputmode="numeric" maxlength="6" class="codein" value="' + esc(m.code || '') + '" autocomplete="off">');
  }
  if (d.kind === 'withdraw') h += '<div class="facts"><div><span>الحوالة</span><b dir="ltr">' + esc(dd.transferNo || '') + '</b></div><div><span>المبلغ</span><b>' + M(d.amount, d.currency) + '</b></div><div><span>الطريقة</span><b>' + (dd.mode === 'account' ? 'إيداع في حساب العميل' : 'استلام نقدي') + '</b></div>' + (dd.when ? '<div><span>الموعد المقترح</span><b>' + esc(dd.when) + '</b></div>' : '') + '</div>' +
    (dd.mode !== 'account' ? '<p class="small muted">«تجهيز» يُشعر العميل أن المبلغ جاهز. التسليم الفعلي من شاشة «تسليم حوالة» برمز التسليم، ويُغلق الطلب تلقائياً بعده.</p>' : '');
  if (d.kind === 'exchange') h += '<div class="facts"><div><span>من</span><b>' + M(d.amount, d.currency) + '</b></div><div><span>إلى</span><b>' + M(dd.out, dd.to) + '</b></div><div><span>السعر المثبّت</span><b dir="ltr">' + esc(+Number(dd.rate).toPrecision(6)) + '</b></div></div>' +
    (d.status === 'awaiting_approval' ? '<p class="small muted">فوق سقف المصارفة الآلية. المبلغ محجوز من رصيد العميل، ويُعتمد من شاشة «الاعتمادات»، ويُلغى تلقائياً بعد المهلة.</p>' : '');
  if (d.kind === 'profile') h += '<h3>التعديل المطلوب</h3><div class="facts">' + (dd.name ? '<div><span>الاسم</span><b>' + esc(cu.name) + ' ← ' + esc(dd.name) + '</b></div>' : '') + (dd.phone ? '<div><span>الجوال</span><b dir="ltr">' + esc(cu.phone) + ' → ' + esc(dd.phone) + '</b></div>' : '') + (dd.idNo ? '<div><span>رقم الهوية</span><b>' + esc(dd.idNo) + '</b></div>' : '') + '</div>' + (dd.note ? '<div class="small muted">ملاحظة العميل: ' + esc(dd.note) + '</div>' : '');
  if (d.transferNo) h += '<div class="okbox">أُنشئت الحوالة <b dir="ltr">' + esc(d.transferNo) + '</b></div>';
  if (d.reason) h += '<div class="err">السبب: ' + esc(d.reason) + '</div>';
  // الإجراءات
  var acts = [];
  if (open && canWork() && d.status !== 'awaiting_approval') {
    if (!d.assigned) acts.push('<button class="btn gold" data-act="crClaimIn">استلام</button>');
    else if (mine || role() === 'gm') {
      if (d.kind === 'register') { acts.push('<button class="btn gold" data-act="crKycOk">قبول الهوية وتفعيل الحساب</button>'); acts.push('<button class="btn danger" data-act="crKycNo">رفض الهوية مع سبب</button>'); }
      else {
        var lbl = d.kind === 'transfer' ? (dd.source === 'cash' ? 'قبض المبلغ وإرسال الحوالة' : 'تنفيذ الحوالة من الرصيد') : d.kind === 'withdraw' ? (dd.mode === 'account' ? 'إيداع في حساب العميل' : (d.status === 'ready' ? 'جاهز · بانتظار التسليم' : 'تجهيز المبلغ وإشعار العميل')) : d.kind === 'profile' ? 'اعتماد التعديل' : 'تنفيذ';
        if (!(d.kind === 'withdraw' && d.status === 'ready')) acts.push('<button class="btn gold" data-act="crExec">' + lbl + '</button>');
        acts.push('<button class="btn danger" data-act="crRejectB">رفض مع سبب</button>');
      }
    }
  }
  if (d.status === 'awaiting_approval') acts.push('<button class="btn" data-act="view" data-v="approvals">فتح الاعتمادات</button>');
  if (mgr && open) acts.push('<select id="cr-to" class="sel" aria-label="إعادة توزيع"><option value="">إعادة توزيع…</option>' + K.activeMembers().filter(function (k2) { var mm = S.members[k2]; return ['employee', 'manager', 'gm'].indexOf(mm.role) >= 0; }).map(function (k2) { return '<option value="' + k2 + '">' + esc(K.nmFull(k2)) + '</option>'; }).join('') + '</select>');
  h += '<div id="cr-err"></div>' + (acts.length ? '<div class="actions">' + acts.join('') + '</div>' : '');
  // المحادثة داخل الطلب
  var msgs = d.messages || [];
  h += '<h3>المراسلة مع العميل</h3><div class="thread">' + (msgs.length ? msgs.map(msgHtml).join('') : '<span class="muted small">لا رسائل بعد</span>') + '</div>';
  if (open && canWork()) h += '<div class="field"><label for="cr-msg">رسالة للعميل (تظهر له في التطبيق)</label><textarea id="cr-msg" maxlength="2000"></textarea></div><div class="row"><label class="row small"><input type="checkbox" id="cr-ask" style="width:18px;height:18px"> أطلب منه معلومة أو مستنداً (يتوقف عداد المهلة حتى يرد)</label><span class="sp"></span><button class="btn" data-act="crMsg">إرسال</button></div>';
  if (d.history && d.history.length) h += '<details><summary class="small muted" style="cursor:pointer">طلبات العميل السابقة (' + d.history.length + ')</summary><div class="log">' + d.history.map(function (y) { return '<span>KG-' + y.no + ' · ' + esc(KIND[y.kind]) + ' · ' + esc((RST[y.status] || [y.status])[0]) + ' · ' + K.fmt(y.created_at) + '</span>'; }).join('') + '</div></details>';
  h += '<details><summary class="small muted" style="cursor:pointer">سجل الطلب</summary><div class="log">' + (d.log || []).map(function (l) { return '<span>' + K.fmt(l.at) + ' · ' + esc(K.nm(l.by)) + ' · ' + esc(LOG[l.action] || l.action) + (l.note ? ': ' + esc(l.note) : '') + '</span>'; }).join('') + '</div></details>';
  return h;
}
var LOG = { created: 'أنشأه العميل', claimed: 'استلمه', reassigned: 'أعاد توزيعه', message: 'راسل العميل', asked_customer: 'طلب معلومة من العميل', customer_replied: 'رد العميل', executed: 'نفّذه', sent_for_approval: 'أرسله للاعتماد', posted: 'سُجّل في الدفتر', prepared: 'جهّز المبلغ', paid: 'سُلّمت الحوالة', rejected: 'رفضه', cancelled: 'ألغاه العميل', kyc_approved: 'قبل الهوية', kyc_rejected: 'رفض الهوية', overdue: 'تجاوز المهلة', pay_expired: 'انتهى رمز الدفع', approval_timeout: 'انتهت مهلة الاعتماد', op_rejected: 'رُفض في الاعتماد', op_cancelled: 'سُحب من الاعتماد' };
function msgHtml(x) {
  var who = x.sender === 'c' ? 'العميل' : x.sender === 'bot' ? 'رد آلي' : K.nm(x.user_id);
  var text = x.text;
  if (x.sender === 'bot') { try { var o = JSON.parse(x.text); text = 'رد خارج الدوام (من ' + o.open + ':00 حتى ' + o.close + ':00)'; } catch (e) {} }
  var file = x.file_id ? (/^image\//.test(x.fileMime || 'image/') ? '<a href="/api/capp/file/' + esc(x.file_id) + '" target="_blank" rel="noopener"><img class="mimg" src="/api/capp/file/' + esc(x.file_id) + '" alt="مرفق"></a>' : '<a href="/api/capp/file/' + esc(x.file_id) + '" target="_blank" rel="noopener">مرفق PDF</a>') : '';
  return '<div class="msg' + (x.sender === 'c' ? ' fromc' : '') + (x.internal ? ' internal' : '') + '"><div class="h"><b style="color:' + (x.sender === 'c' ? 'var(--info)' : 'var(--gold)') + '">' + esc(who) + (x.internal ? ' · ملاحظة داخلية' : '') + '</b><span>' + K.fmt(x.at) + (x.sender !== 'c' && !x.internal ? (x.read_at ? ' · قرأها' : ' · وصلت') : '') + '</span></div>' + file + (text ? '<p>' + esc(text) + '</p>' : '') + '</div>';
}
function crErr(e) { var x = document.getElementById('cr-err'); if (x) x.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
A.crClaimIn = function () { K.act('crClaim', { id: S.modal.id }, 'الطلب الآن باسمك').catch(crErr); };
A.crExec = function (el) {
  var m = S.modal; el.disabled = true;
  K.act('crExecute', { id: m.id, payCode: val('cr-pay'), idem: m.idem }).then(function (r) {
    m.idem = newIdem();
    if (r.prepared) K.toast('جُهّز المبلغ وأُشعر العميل');
    else if (r.status === 'awaiting_approval') K.toast('المبلغ فوق حد الموافقة: أُرسل لاعتماد المدير');
    else K.toast('نُفّذ الطلب' + (r.result && r.result.no ? ' · الحوالة ' + r.result.no : ''));
    if (r.result && r.result.transferId) { K.closeModal(); setTimeout(function () { K.A.trOpen({ dataset: { id: r.result.transferId } }); }, 300); }
  }, function (e) { el.disabled = false; m.idem = newIdem(); crErr(e); });
};
A.crRejectB = function () { var id = S.modal.id; K.askText('رفض الطلب', 'سبب الرفض (يصل للعميل)', function (v) { K.act('crReject', { id: id, reason: v }, 'رُفض الطلب').catch(function () {}); }); };
A.crKycOk = function () { K.act('crKyc', { id: S.modal.id, approve: true, idNo: val('kyc-id') }, 'فُعّل حساب العميل').catch(crErr); };
A.crKycNo = function () { var id = S.modal.id; K.askText('رفض الهوية', 'السبب (يصل للعميل ليعيد الرفع)، مثلاً: الصورة غير واضحة', function (v) { K.act('crKyc', { id: id, approve: false, reason: v }, 'رُفضت الهوية').catch(function () {}); }); };
A.crMsg = function () { var t = val('cr-msg'); if (!t) return; K.act('crMessage', { id: S.modal.id, text: t, ask: document.getElementById('cr-ask').checked }, 'أُرسلت').then(function () { var i = document.getElementById('cr-msg'); if (i) i.value = ''; }, crErr); };
EXT.onChange.push(function (ev) { if (ev.target.id === 'cr-to' && ev.target.value) K.act('crReassign', { id: S.modal.id, to: ev.target.value }, 'أُعيد توزيع الطلب').catch(function () {}); });

/* مسح رمز QR بالكاميرا (رمز الدفع للطلب، أو رمز تسليم الحوالة) */
A.crScan = function () { scanQR(function (txt) {
  var m = /^KGP:(\d+):(\d{6})$/.exec(txt);
  if (m) { var x = C().requests.find(function (r) { return String(r.no) === m[1]; }); if (x) { K.closeModal(); openReq(x.id, m[2]); return; } K.toast('لا يوجد طلب بهذا الرقم في صندوقك'); return; }
  var t2 = /^KG:([A-Z0-9-]+):(\d{6})$/.exec(txt);
  if (t2) { var tr = ((S.fin || {}).transfers || []).find(function (t) { return t.no === t2[1]; }); K.closeModal(); if (tr) { K.A.payoutM({ dataset: { id: tr.id } }); setTimeout(function () { var i = document.getElementById('po-code'); if (i) i.value = t2[2]; }, 50); } else K.toast('الحوالة ليست في قائمة فرعك'); return; }
  K.toast('رمز غير معروف');
}); };
function scanQR(cb) {
  S.modal = { type: 'scan' };
  K.openModal(K.head('مسح رمز QR') + '<video id="scanv" playsinline muted style="width:100%;border-radius:12px;background:#000"></video><p class="muted small">وجّه الكاميرا إلى الرمز على جوال العميل.</p>');
  var v = document.getElementById('scanv'), stream = null, stop = false;
  var det = new window.BarcodeDetector({ formats: ['qr_code'] });
  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (s) {
    stream = s; v.srcObject = s; v.play();
    (function loop() {
      if (stop || !document.getElementById('scanv')) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      det.detect(v).then(function (codes) { if (codes.length) { stop = true; s.getTracks().forEach(function (t) { t.stop(); }); cb(codes[0].rawValue); } else setTimeout(loop, 250); }, function () { setTimeout(loop, 400); });
    })();
  }, function () { K.toast('تعذّر فتح الكاميرا'); K.closeModal(); });
}
window.KGScan = scanQR;

/* ---------- تقرير الطلبات وخدمة العملاء ---------- */
var repCache = null;
function crReport() {
  if (['gm', 'manager'].indexOf(role()) < 0) return '<div class="empty">التقرير للمدراء</div>';
  if (!repCache || repCache.stale) {
    if (!repCache || !repCache.loading) { repCache = { loading: true }; getJson('/api/capp/report?from=' + encodeURIComponent(new Date(Date.now() - 30 * 864e5).toISOString())).then(function (d) { repCache = { data: d }; K.render(); }, function (e) { repCache = { data: { error: e.message } }; K.render(); }); }
    if (!repCache.data) return '<div class="empty">جارٍ التحميل…</div>';
  }
  var d = repCache.data; if (d.error) return '<div class="err">' + esc(d.error) + '</div>';
  var byKind = {};
  d.requests.forEach(function (r) { var k = byKind[r.kind] = byKind[r.kind] || { n: 0, done: 0, rej: 0, dur: [], reasons: {} }; k.n++; if (r.status === 'done') { k.done++; if (r.done) k.dur.push(new Date(r.done) - new Date(r.created) - (r.paused || 0)); } if (r.status === 'rejected') { k.rej++; if (r.reason) k.reasons[r.reason] = (k.reasons[r.reason] || 0) + 1; } });
  var avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
  var byStaff = {};
  d.requests.forEach(function (r) { if (!r.assigned) return; var s = byStaff[r.assigned] = byStaff[r.assigned] || { done: 0, rej: 0 }; if (r.status === 'done') s.done++; if (r.status === 'rejected') s.rej++; });
  d.chats.forEach(function (c) { if (!c.assigned) return; var s = byStaff[c.assigned] = byStaff[c.assigned] || { done: 0, rej: 0 }; s.chats = (s.chats || 0) + 1; if (c.firstReply) (s.fr = s.fr || []).push(new Date(c.firstReply) - new Date(c.created)); if (c.rating) (s.rt = s.rt || []).push(c.rating); });
  var h = '<h2 style="margin:6px 0 10px">طلبات العملاء آخر 30 يوماً</h2><div class="tablebox"><table><thead><tr><th>النوع</th><th>العدد</th><th>منفّذ</th><th>مرفوض</th><th>متوسط زمن التنفيذ</th><th>أكثر أسباب الرفض</th></tr></thead><tbody>' +
    Object.keys(byKind).map(function (k) { var x = byKind[k]; var top = Object.keys(x.reasons).sort(function (a, b) { return x.reasons[b] - x.reasons[a]; }).slice(0, 2).map(function (r) { return esc(r) + ' (' + x.reasons[r] + ')'; }).join('، '); return '<tr><td><b>' + esc(KIND[k]) + '</b></td><td>' + x.n + '</td><td>' + x.done + '</td><td>' + x.rej + '</td><td>' + K.fmtDur(avg(x.dur)) + '</td><td class="small">' + (top || '—') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
    '<p class="muted small">زمن التنفيذ لا يحتسب مدة انتظار رد العميل.</p><h2 style="margin:18px 0 10px">لكل موظف</h2><div class="tablebox"><table><thead><tr><th>الموظف</th><th>طلبات نفّذها</th><th>رفضها</th><th>محادثات</th><th>متوسط أول رد</th><th>تقييم العملاء</th></tr></thead><tbody>' +
    Object.keys(byStaff).map(function (k) { var s = byStaff[k], rt = avg(s.rt || []); return '<tr><td><b>' + esc(K.nm(k)) + '</b></td><td>' + s.done + '</td><td>' + s.rej + '</td><td>' + (s.chats || 0) + '</td><td>' + K.fmtDur(avg(s.fr || [])) + '</td><td>' + (rt ? rt.toFixed(1) + ' / 5 (' + s.rt.length + ')' : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  return h;
}
EXT.afterLoad.push(function () { if (repCache) repCache.stale = true; });

/* ======================================================================
 * محادثات العملاء
 * ====================================================================== */
var chatSel = null, chatData = null, chatFilter = 'mine';
EXT.views.cchats = function () {
  var list = C().chats.filter(function (c) {
    if (chatFilter === 'mine') return c.status === 'open' && (c.assigned === S.uid || !c.assigned);
    if (chatFilter === 'open') return c.status === 'open';
    return c.status === 'closed';
  });
  if (!chatSel && list.length) chatSel = list[0].id;
  var h = '<div class="top"><h1>محادثات العملاء</h1></div>' + K.pills([['mine', 'لي وغير الموزعة'], ['open', 'كل المفتوحة'], ['closed', 'المغلقة']], chatFilter, 'chFilter') + '<div class="chatwrap"><div class="chatlist">' +
    (list.length ? list.map(function (c) {
      return '<button class="item' + (c.id === chatSel ? ' sel' : '') + '" data-act="chOpen" data-id="' + c.id + '"><div class="row"><b class="sp">' + esc(c.customer.name) + '</b>' + (c.unread ? '<span class="badge">' + c.unread + '</span>' : '') + '</div><div class="small muted trunc">' + esc(c.last ? (c.last.sender === 'c' ? '' : '↩ ') + (c.last.text || (c.last.file ? 'مرفق' : '')) : '') + '</div><div class="row small muted"><span>' + esc(c.assigned ? K.nm(c.assigned) : 'غير موزعة') + '</span><span class="sp"></span><span>' + K.fmt(c.lastAt) + '</span></div></button>';
    }).join('') : '<div class="empty">لا محادثات</div>') + '</div><div class="chatpane" id="chatpane">' + chatPane() + '</div></div>';
  return h;
};
A.chFilter = function (el) { chatFilter = el.dataset.v; chatSel = null; chatData = null; K.render(); };
A.chOpen = function (el) { chatSel = el.dataset.id; chatData = null; K.render(); };
function loadChat() {
  if (!chatSel) return;
  var id = chatSel;
  getJson('/api/capp/chat?id=' + encodeURIComponent(id)).then(function (d) {
    if (chatSel !== id) return; var first = !chatData || chatData.id !== id; chatData = d;
    var p = document.getElementById('chatpane'); if (p) { var keep = val('chx'); p.innerHTML = chatPane(); var i = document.getElementById('chx'); if (i) { i.value = keep; if (first) i.focus(); } var t = document.getElementById('chthread'); if (t) t.scrollTop = t.scrollHeight; }
    if (d.messages.some(function (m) { return m.sender === 'c' && !m.read_at; }) && (d.assigned === S.uid || role() !== 'employee')) K.post('/api/action', { type: 'chatSeen', payload: { chatId: id } }).catch(function () {});
  }, function () {});
}
EXT.afterLoad.push(function () { if (S.view === 'cchats') loadChat(); });
function chatPane() {
  if (!chatSel) return '<div class="empty">اختر محادثة</div>';
  if (!chatData || chatData.id !== chatSel) { setTimeout(loadChat, 0); return '<div class="empty">جارٍ التحميل…</div>'; }
  var d = chatData, cu = d.customer;
  var h = '<div class="row chhead"><div class="sp"><b>' + esc(cu.name) + '</b> <span class="small muted num" dir="ltr">' + esc(cu.phone) + '</span><div class="small muted">' + esc(cu.branch || '') + ' · ' + (d.status === 'open' ? 'مفتوحة' : 'مغلقة' + (d.rating ? ' · التقييم ' + d.rating + '/5' : '')) + ' · مع ' + esc(d.assigned ? K.nm(d.assigned) : '—') + '</div></div>' +
    (d.status === 'open' ? '<select id="ch-to" class="sel" aria-label="تحويل لموظف آخر"><option value="">تحويل لموظف…</option>' + K.activeMembers().filter(function (k) { return ['employee', 'manager', 'gm'].indexOf(S.members[k].role) >= 0 && k !== d.assigned; }).map(function (k) { return '<option value="' + k + '">' + esc(K.nmFull(k)) + '</option>'; }).join('') + '</select><button class="btn sm" data-act="chLink">ربط بطلب</button><button class="btn sm" data-act="chClose">إغلاق المحادثة</button>' : '') + '</div>';
  if (d.request) h += '<button class="linkbar" data-act="crOpen" data-id="' + d.request.id + '">مرتبطة بالطلب KG-' + d.request.no + ' · ' + esc(KIND[d.request.kind]) + ' · ' + esc((RST[d.request.status] || [''])[0]) + '</button>';
  if (d.transfer) h += '<button class="linkbar" data-act="trOpen" data-id="' + d.transfer.id + '">مرتبطة بالحوالة ' + esc(d.transfer.no) + ' · ' + M(d.transfer.amount, d.transfer.currency) + ' · ' + esc(d.transfer.country) + '</button>';
  h += '<div class="thread chthread" id="chthread">' + d.messages.map(msgHtml).join('') + '</div>';
  var qr = (C().settings || {}).quickReplies || [];
  h += '<div class="chips quick">' + qr.map(function (q, i) { return '<button class="chip" data-act="chQuick" data-i="' + i + '">' + esc(q.length > 40 ? q.slice(0, 40) + '…' : q) + '</button>'; }).join('') + '</div>' +
    '<div class="row"><label class="btn sm" style="cursor:pointer">إرفاق<input type="file" id="chfile" accept="image/*,application/pdf" class="sr"></label><input id="chx" class="search sp" placeholder="اكتب رداً للعميل" maxlength="2000"><label class="row small"><input type="checkbox" id="chint" style="width:18px;height:18px"> ملاحظة داخلية</label><button class="btn gold" data-act="chSend">إرسال</button></div>';
  return h;
}
A.chQuick = function (el) { var i = document.getElementById('chx'); if (i) { i.value = (C().settings.quickReplies || [])[Number(el.dataset.i)] || ''; i.focus(); } };
A.chSend = function () { var t = val('chx'); if (!t) return; var internal = document.getElementById('chint').checked; K.act('chatReply', { chatId: chatSel, text: t, internal: internal }).then(function () { var i = document.getElementById('chx'); if (i) i.value = ''; loadChat(); }, function () {}); };
A.chClose = function () { K.act('chatClose', { chatId: chatSel }, 'أُغلقت المحادثة، وطُلب من العميل التقييم').then(loadChat, function () {}); };
A.chLink = function () { K.askText('ربط المحادثة بطلب', 'رقم طلب العميل (مثلاً 10004)', function (v) { K.act('chatLink', { chatId: chatSel, requestNo: v.replace(/\D/g, '') }, 'رُبطت').then(loadChat, function () {}); }); };
EXT.onChange.push(function (ev) {
  if (ev.target.id === 'ch-to' && ev.target.value) K.act('chatAssign', { chatId: chatSel, to: ev.target.value }, 'حُوّلت المحادثة').then(loadChat, function () {});
  if (ev.target.id === 'chfile' && ev.target.files[0]) {
    var f = ev.target.files[0]; if (f.size > 10 * 1024 * 1024) { K.toast('الملف أكبر من 10 ميجابايت'); return; }
    var fr = new FileReader(); fr.onload = function () {
      K.post('/api/capp/upload', { dataUrl: fr.result, name: f.name }).then(function (r) { return K.act('chatReply', { chatId: chatSel, fileId: r.fileId, text: val('chx') }); }).then(function () { loadChat(); }, function (e) { K.toast(e.message); });
    }; fr.readAsDataURL(f);
  }
});
document.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && ev.target.id === 'chx') { ev.preventDefault(); A.chSend(); } });

/* ======================================================================
 * إعدادات تطبيق العملاء (المدير العام)
 * ====================================================================== */
EXT.views.capp = function () {
  var s = C().settings || {};
  if (role() !== 'gm' || !s.slaMin) return '<div class="empty">للمدير العام فقط</div>';
  var n = function (id, label, v, hint) { return fld(id, label + (hint ? ' <span class="muted">(' + hint + ')</span>' : ''), '<input id="' + id + '" inputmode="numeric" dir="ltr" value="' + esc(v) + '">'); };
  var h = '<div class="top"><div class="sp"><h1>إعدادات تطبيق العملاء</h1><div class="muted small">رابط التطبيق للعملاء: <a href="/app/" target="_blank" rel="noopener" dir="ltr">' + esc(location.origin) + '/app/</a></div></div><button class="btn gold" data-act="cappSave">حفظ الإعدادات</button></div>';
  h += '<div class="panel ' + (s.balances ? 'on-warn' : '') + '"><h2>المرحلة الثالثة: أرصدة العملاء وحساباتهم</h2><p class="muted" style="margin:6px 0">عند التفعيل يرى العملاء أرصدتهم وكشف الحساب، ويحوّلون من الرصيد، ويصارفون بين حساباتهم، ويضيفون الحوالات الواردة إلى حساباتهم. الوثيقة تشترط التأكد قانونياً أولاً من أن الترخيص يسمح بحفظ أرصدة للعملاء (القسم 13، النقطة 1).</p>' +
    '<label class="row"><input type="checkbox" id="ca-bal"' + (s.balances ? ' checked' : '') + ' style="width:20px;height:20px"> <b>تفعيل الأرصدة والحسابات في التطبيق</b></label></div>';
  h += '<h2 style="margin:18px 0 10px">المهل الافتراضية (بالدقائق)</h2><div class="panel"><div class="f3">' + n('ca-sla-transfer', 'تحويل', s.slaMin.transfer) + n('ca-sla-withdraw', 'سحب حوالة', s.slaMin.withdraw) + n('ca-sla-exchange', 'مصارفة', s.slaMin.exchange) + n('ca-sla-register', 'فتح حساب', s.slaMin.register) + n('ca-sla-profile', 'تعديل بيانات', s.slaMin.profile) + '</div><p class="small muted">عند تجاوز المهلة يُنبَّه المدير المباشر تلقائياً.</p></div>';
  h += '<h2 style="margin:18px 0 10px">المال والأمان</h2><div class="panel"><div class="f3">' + n('ca-payh', 'صلاحية رمز الدفع النقدي', s.cashPayHours, 'ساعات') + n('ca-cap', 'سقف المصارفة الآلية من التطبيق', s.exchangeCapUsd, 'دولار') + n('ca-apmin', 'مهلة اعتماد المصارفة فوق السقف', s.exchangeApproveMin, 'دقائق') + n('ca-sess', 'انتهاء جلسة العميل بلا استخدام', s.sessionMin, 'دقائق') + '</div>' +
    '<h3>الحدود حسب مستوى التحقق (بالدولار)</h3><div class="f3">' + n('ca-lb-d', 'تحقق أساسي · يومياً', s.limits.basic.day) + n('ca-lb-m', 'تحقق أساسي · شهرياً', s.limits.basic.month) + n('ca-lf-d', 'تحقق كامل · يومياً', s.limits.full.day) + n('ca-lf-m', 'تحقق كامل · شهرياً', s.limits.full.month) + '</div>' +
    '<h3>المدة المتوقعة التي يراها العميل</h3><div class="f2">' + fld('ca-exp-cash', 'التسليم النقدي', '<input id="ca-exp-cash" value="' + esc(s.expected.cash) + '">') + fld('ca-exp-bank', 'التحويل البنكي', '<input id="ca-exp-bank" value="' + esc(s.expected.bank) + '">') + '</div></div>';
  h += '<h2 style="margin:18px 0 10px">الفروع كما تظهر للعملاء</h2><div class="panel">' + KG.CASH_BRANCHES.map(function (b) { var x = s.branches[b] || {}; return '<h3>' + esc(b) + '</h3><div class="f3">' + fld('ca-b-' + b + '-addr', 'العنوان', '<input id="ca-b-' + b + '-addr" value="' + esc(x.address || '') + '">') + fld('ca-b-' + b + '-phone', 'الهاتف', '<input id="ca-b-' + b + '-phone" dir="ltr" value="' + esc(x.phone || '') + '">') + fld('ca-b-' + b + '-days', 'أيام الدوام', '<input id="ca-b-' + b + '-days" value="' + esc(x.days || '') + '">') + n('ca-b-' + b + '-open', 'يفتح الساعة', x.open) + n('ca-b-' + b + '-close', 'يغلق الساعة', x.close) + '</div>'; }).join('') + '<p class="small muted">خارج ساعات الدوام يصل للعميل رد آلي بموعد الرد.</p></div>';
  h += '<h2 style="margin:18px 0 10px">الردود الجاهزة في المحادثة</h2><div class="panel">' + fld('ca-qr', 'رد في كل سطر', '<textarea id="ca-qr" style="min-height:140px">' + esc((s.quickReplies || []).join('\n')) + '</textarea>') + '</div>';
  return h;
};
A.cappSave = function () {
  var s = C().settings, gv = function (id) { return val(id); };
  var p = { balances: document.getElementById('ca-bal').checked, slaMin: {}, limits: { basic: { day: gv('ca-lb-d'), month: gv('ca-lb-m') }, full: { day: gv('ca-lf-d'), month: gv('ca-lf-m') } },
    cashPayHours: gv('ca-payh'), exchangeCapUsd: gv('ca-cap'), exchangeApproveMin: gv('ca-apmin'), sessionMin: gv('ca-sess'), expected: { cash: gv('ca-exp-cash'), bank: gv('ca-exp-bank') },
    quickReplies: document.getElementById('ca-qr').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), branches: {} };
  ['transfer', 'withdraw', 'exchange', 'register', 'profile'].forEach(function (k) { p.slaMin[k] = gv('ca-sla-' + k); });
  KG.CASH_BRANCHES.forEach(function (b) { p.branches[b] = { address: gv('ca-b-' + b + '-addr'), phone: gv('ca-b-' + b + '-phone'), days: gv('ca-b-' + b + '-days'), open: gv('ca-b-' + b + '-open'), close: gv('ca-b-' + b + '-close') }; });
  if (p.balances && !s.balances && !confirm('تفعيل أرصدة العملاء يتيح لهم حفظ أموال لدى الشركة عبر التطبيق. هل تأكدتم قانونياً أن الترخيص يسمح بذلك؟')) return;
  K.act('cappSettings', p, 'حُفظت إعدادات التطبيق').catch(function () {});
};

/* زر مسح QR في نافذة تسليم الحوالة */
var origPayoutM = A.payoutM;
A.payoutM = function (el) {
  origPayoutM(el);
  if (window.BarcodeDetector && document.getElementById('po-code')) {
    var b = document.createElement('button'); b.className = 'btn sm'; b.type = 'button'; b.textContent = 'مسح QR من جوال المستفيد';
    var id = S.modal.id;
    b.onclick = function () { scanQR(function (txt) { var m = /^KG:([A-Z0-9-]+):(\d{6})$/.exec(txt); K.closeModal(); origPayoutM({ dataset: { id: id } }); setTimeout(function () { var i = document.getElementById('po-code'); if (i && m) i.value = m[2]; }, 50); }); };
    document.getElementById('po-code').parentNode.appendChild(b);
  }
};
})();

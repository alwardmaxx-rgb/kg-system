/* خلدون جميل · واجهة النظام الداخلي */
(function () {
'use strict';
var ROLES = KG.ROLES, BRANCHES = KG.BRANCHES, CURRENCIES = KG.CURRENCIES;
var COUNTRIES = ['اليمن', 'روسيا', 'تركيا', 'ألمانيا', 'السعودية', 'الإمارات', 'مصر', 'الأردن', 'أوروبا (أخرى)', 'أمريكا', 'الصين'];
var PRIO = { normal: 'عادية', high: 'مهمة', urgent: 'عاجلة' };
var TASK_ST = { new: ['جديدة', 's-new'], started: ['قيد التنفيذ', 's-work'], done: ['بانتظار التأكيد', 's-wait'], confirmed: ['مؤكدة', 's-ok'] };
var CARD_TYPES = { account: 'أحتاج حساب / جهة تسليم', price: 'أحتاج سعر', exec: 'أحتاج تنفيذ' };
var CARD_ST = { open: ['مفتوح', 's-new'], claimed: ['مستلم', 's-work'], replied: ['تم الرد', 's-wait'], accepted: ['مقبول', 's-ok'], done: ['منفّذ', 's-ok'], cancelled: ['ملغى', 's-mute'], expired: ['منتهي المهلة', 's-bad'] };

var S = { phase: 'loading', uid: null, members: {}, tasks: [], cards: [], fin: {}, view: 'home', taskFilter: 'mine', cardFilter: 'forme', period: 'month', modal: null, theme: 'dark', offline: false };
try { S.theme = localStorage.getItem('kg-theme') || 'dark'; } catch (e) {}
var VIEWS = ['home', 'tasks', 'board', 'reports', 'team'];
/* الواجهة المالية (finui.js) تسجّل شاشاتها وأفعالها هنا */
var EXT = { views: {}, nav: null, homeTop: null, modals: {}, onChange: [], onInput: [], afterLoad: [] };
function knownView(v) { return VIEWS.indexOf(v) >= 0 || !!EXT.views[v]; }

/* ---------- أدوات ---------- */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function fmt(iso) { if (!iso) return '—'; return new Date(iso).toLocaleString('ar', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
function fmtDur(ms) { if (ms == null || isNaN(ms)) return '—'; var m = Math.round(ms / 60000); if (m < 60) return m + ' د'; var h = Math.floor(m / 60), r = m % 60; if (h < 48) return h + ' س' + (r ? ' ' + r + ' د' : ''); return Math.round(h / 24) + ' يوم'; }
/* في القوائم: الاسم مع اسم المستخدم والفرع حتى يُعرف الشخص حتى لو تشابهت الأسماء */
var ICO = (function () {
  var sv = function (d) { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; };
  return {
    menu: sv('<path d="M4 7h16M4 12h16M4 17h16"/>'),
    home: sv('<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/>'),
    tasks: sv('<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
    board: sv('<path d="M5 6.5h14v9H10l-4 3v-3H5z"/>'),
    alerts: sv('<path d="M7 16V11a5 5 0 0 1 10 0v5l1.5 2h-13z"/><path d="M10.5 20.5a1.8 1.8 0 0 0 3 0"/>')
  };
})();
function nmFull(id) { var m = S.members[id]; if (!m) return nm(id); return (m.label || m.username) + ' — ' + (m.username || ROLES[m.role] || '') + (m.branch ? ' · ' + m.branch : ''); }
/* الاسم في كل البرنامج: إن تشابه اسمان يُضاف اسم المستخدم (أو الفرع) حتى يُعرف كل شخص */
function nm(id) {
  if (!id) return '—'; if (String(id).indexOf('c:') === 0) return 'العميل عبر التطبيق'; if (id === 'system') return 'النظام';
  var m = S.members[id]; if (!m) return 'مستخدم';
  var l = m.label || m.username;
  var dup = Object.keys(S.members).some(function (k) { return k !== id && S.members[k].label === m.label; });
  return dup ? l + ' (' + (m.username || m.branch || '') + ')' : l;
}
function me() { return S.members[S.uid] || null; }
function role() { return KG.roleOf(S.members, S.uid); }
function isGM() { return role() === 'gm'; }
function isMgr() { return KG.isManagerRole(role()); }
function vals(o) { return Object.keys(o || {}).map(function (k) { return Object.assign({ _id: k }, o[k]); }); }
function toast(t) { var el = document.getElementById('toast'); el.innerHTML = '<div class="toast" role="status">' + esc(t) + '</div>'; clearTimeout(toast._t); toast._t = setTimeout(function () { el.innerHTML = ''; }, 3500); }
function st(map, key) { var s = map[key] || [key, 's-mute']; return '<span class="st ' + s[1] + '">' + esc(s[0]) + '</span>'; }
function activeMembers() { return KG.activeIds(S.members); }
function teamOf(id) { return KG.teamOf(S.members, id); }
function cardStatus(c) { return KG.cardStatus(c); }
function canHandle(c) { return KG.canHandle(S.members, S.uid, c); }
function isLate(t) { return t.due && (((t.status === 'new' || t.status === 'started') && new Date(t.due) < new Date()) || (t.doneAt && new Date(t.doneAt) > new Date(t.due))); }
function taskById(id) { return S.tasks.find(function (x) { return x.id === id; }); }
function cardById(id) { return S.cards.find(function (x) { return x.id === id; }); }

/* ---------- الاتصال بالخادم ---------- */
async function post(url, body) {
  var r;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-KG': '1' }, body: JSON.stringify(body || {}), credentials: 'same-origin' });
  } catch (e) { throw new Error('تعذّر الاتصال بالخادم. تأكد من الإنترنت.'); }
  var data = {}; try { data = await r.json(); } catch (e) {}
  if (r.status === 401 && url === '/api/action') { S.phase = 'login'; render(); }
  if (!r.ok) throw new Error(data.error || 'حدث خطأ');
  return data;
}
async function act(type, payload, okMsg) {
  try {
    var res = await post('/api/action', { type: type, payload: payload || {} });
    if (okMsg) toast(okMsg);
    await loadState();
    return res;
  } catch (e) { toast(e.message); throw e; }
}
var loading = null;
async function loadState() {
  if (loading) return loading;
  loading = (async function () {
    try {
      var r = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store' });
      var d = await r.json();
      S.offline = false;
      if (d.needsSetup) { S.phase = 'setup'; }
      else if (r.status === 401) { S.phase = 'login'; stopEvents(); }
      else if (r.ok) {
        S.phase = 'app'; S.uid = d.me; S.members = d.members; S.tasks = d.tasks; S.cards = d.cards; S.fin = d.fin || {}; S.capp = d.capp || null;
        if (S.fin.currencies) KG.setCurrencies(S.fin.currencies);
        startEvents();
        EXT.afterLoad.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
      }
    } catch (e) { S.offline = true; }
    render(); refreshModal();
  })();
  try { await loading; } finally { loading = null; }
}
var es = null, debounce = null;
function startEvents() {
  if (es) return;
  es = new EventSource('/api/events');
  es.addEventListener('change', function () { clearTimeout(debounce); debounce = setTimeout(loadState, 250); });
  es.onerror = function () { S.offline = es.readyState !== 1; if (S.phase === 'app') render(); };
  es.onopen = function () { if (S.offline) { S.offline = false; loadState(); } };
}
function stopEvents() { if (es) { es.close(); es = null; } }

/* ---------- العدادات ---------- */
function counts() {
  var vt = S.tasks, vc = S.cards;
  return {
    myOpen: vt.filter(function (t) { return t.assignee === S.uid && (t.status === 'new' || t.status === 'started'); }).length,
    toConfirm: vt.filter(function (t) { return t.approver === S.uid && t.status === 'done'; }).length,
    late: vt.filter(function (t) { return (t.assignee === S.uid || isMgr()) && (t.status === 'new' || t.status === 'started') && t.due && new Date(t.due) < new Date(); }).length,
    forMe: vc.filter(function (c) { var s = cardStatus(c); return canHandle(c) && !c.claimedBy && (s === 'open' || s === 'expired'); }).length,
    myCardsAction: vc.filter(function (c) { return c.creator === S.uid && c.status === 'replied'; }).length
  };
}

/* ---------- الرسم ---------- */
function render() {
  document.documentElement.className = S.theme === 'light' ? 'light' : '';
  var root = document.getElementById('root');
  if (S.phase === 'loading') { root.innerHTML = '<div class="center"><div class="panel"><b>' + (S.offline ? 'تعذّر الاتصال بالخادم' : 'جارٍ التحميل…') + '</b>' + (S.offline ? '<button class="btn" data-act="retry">إعادة المحاولة</button>' : '') + '</div></div>'; return; }
  if (S.phase === 'setup') { root.innerHTML = renderSetup(); return; }
  if (S.phase === 'login') { root.innerHTML = renderLogin(); return; }
  var m = me(); var r = role();
  if (!m || !r) { S.phase = 'login'; root.innerHTML = renderLogin(); return; }
  var c = counts();
  var nav = [['home', 'لوحتي', 0]];
  if (r !== 'agent') nav.push(['tasks', 'المهام', c.myOpen + c.toConfirm]);
  nav.push(['board', 'الطلبات الداخلية', c.forMe + c.myCardsAction]);
  if (r === 'gm' || r === 'manager' || r === 'accountant') nav.push(['reports', 'التقارير', 0]);
  if (r === 'gm') nav.push(['team', 'الفريق', 0]);
  if (EXT.nav) nav = EXT.nav(nav, r, c);
  var hid = (m.role !== 'gm' && m.hide) || [];
  if (hid.length) nav = nav.filter(function (n) { return hid.indexOf(n[0]) < 0; }).filter(function (n, i, a) { return n[0] !== '-' || (a[i + 1] && a[i + 1][0] !== '-'); });
  if (!nav.some(function (n) { return n[0] === S.view; })) S.view = 'home';
  var core = { home: renderHome, tasks: renderTasks, board: renderBoard, reports: renderReports, team: renderTeam };
  var body = (core[S.view] || EXT.views[S.view])();
  var keep = S._lastView === S.view ? snapshot(root) : null; S._lastView = S.view;
  var flat = nav.filter(function (n) { return n[0] !== '-'; });
  var cur = flat.find(function (n) { return n[0] === S.view; });
  var tabs = ['home', 'tasks', 'board', 'alerts'].map(function (k) { return flat.find(function (n) { return n[0] === k; }); }).filter(Boolean).slice(0, 4);
  var moreBadge = flat.filter(function (n) { return tabs.indexOf(n) < 0; }).reduce(function (a, n) { return a + (Number(n[2]) || 0); }, 0);
  root.innerHTML = '<div class="app' + (S.navOpen ? ' navopen' : '') + '">' +
    '<header class="mbar"><button class="mbtn" data-act="menu" aria-label="القائمة" aria-expanded="' + !!S.navOpen + '">' + ICO.menu + (moreBadge ? '<i class="dot"></i>' : '') + '</button><div class="mtitle"><b>' + esc(cur ? cur[1] : '') + '</b><span>خلدون جميل</span></div><div class="mark sm" aria-hidden="true"></div></header>' +
    '<div class="navscrim" data-act="menu" aria-hidden="true"></div>' +
    '<aside><div class="brand"><div class="mark" aria-hidden="true"></div><div><b>خلدون جميل</b><span>النظام الداخلي</span></div><button class="mbtn mclose" data-act="menu" aria-label="إغلاق القائمة">×</button></div><nav aria-label="الأقسام">' +
    nav.map(function (n) { if (n[0] === '-') return '<div class="navsep">' + esc(n[1]) + '</div>'; return '<button data-act="view" data-v="' + n[0] + '" class="' + (S.view === n[0] ? 'on' : '') + '"><span>' + n[1] + '</span>' + (n[2] ? '<span class="badge">' + n[2] + '</span>' : '') + '</button>'; }).join('') +
    '</nav><div class="me"><div><b>' + esc(nm(S.uid)) + '</b><div class="muted small">' + esc(ROLES[r] || '') + (m.branch ? '، فرع ' + esc(m.branch) : '') + '</div></div>' +
    '<button class="btn sm" data-act="theme">' + (S.theme === 'light' ? 'الوضع الليلي' : 'الوضع الفاتح') + '</button><button class="btn sm" data-act="pwd">تغيير كلمة المرور</button><button class="btn sm" data-act="logout">تسجيل الخروج</button></div></aside><main>' +
    (S.offline ? '<div class="notice">انقطع الاتصال بالخادم. البيانات المعروضة قد لا تكون محدّثة، وستُحدَّث تلقائياً عند عودة الاتصال.</div>' : '') + body + '</main>' +
    '<nav class="tabbar" aria-label="أقسام سريعة">' + tabs.map(function (n) { return '<button data-act="view" data-v="' + n[0] + '" class="' + (S.view === n[0] ? 'on' : '') + '">' + (ICO[n[0]] || '') + '<span>' + esc({ home: 'لوحتي', tasks: 'المهام', board: 'الطلبات', alerts: 'التنبيهات' }[n[0]] || n[1]) + '</span>' + (n[2] ? '<i class="badge">' + n[2] + '</i>' : '') + '</button>'; }).join('') +
    '<button data-act="menu" class="' + (cur && tabs.indexOf(cur) < 0 ? 'on' : '') + '">' + ICO.menu + '<span>المزيد</span>' + (moreBadge ? '<i class="badge">' + moreBadge + '</i>' : '') + '</button></nav></div>';
  if (keep) restore(root, keep);
}
/* التحديث التلقائي يعيد رسم الشاشة: نحفظ ما كتبه المستخدم في الحقول ومكان المؤشر والتمرير ثم نعيده */
function snapshot(root) {
  var main = root.querySelector('main'); if (!main) return null;
  var vals = {};
  Array.prototype.forEach.call(main.querySelectorAll('input[id], select[id], textarea[id]'), function (el) { vals[el.id] = el.type === 'checkbox' || el.type === 'radio' ? { c: el.checked } : { v: el.value }; });
  var f = document.activeElement, fid = f && f.id && main.contains(f) ? f.id : null, sel = null;
  try { if (fid && f.selectionStart != null) sel = [f.selectionStart, f.selectionEnd]; } catch (e) {}
  return { vals: vals, fid: fid, sel: sel, y: window.scrollY, my: main.scrollTop };
}
function restore(root, k) {
  var main = root.querySelector('main'); if (!main) return;
  var changed = [];
  Object.keys(k.vals).forEach(function (id) {
    var el = document.getElementById(id); if (!el || !main.contains(el)) return;
    var x = k.vals[id];
    if ('c' in x) { if (el.checked !== x.c) { el.checked = x.c; changed.push(el); } }
    else if (el.value !== x.v && (el.tagName !== 'SELECT' || Array.prototype.some.call(el.options, function (o) { return o.value === x.v; }))) { el.value = x.v; changed.push(el); }
  });
  changed.forEach(function (el) { EXT.onInput.forEach(function (f) { try { f({ target: el }); } catch (e) {} }); });
  if (k.fid) { var f = document.getElementById(k.fid); if (f) { try { f.focus({ preventScroll: true }); if (k.sel) f.setSelectionRange(k.sel[0], k.sel[1]); } catch (e) {} } }
  main.scrollTop = k.my; if (Math.abs(window.scrollY - k.y) > 2) window.scrollTo(0, k.y);
}

/* القمرية: نافذة صنعاء نصف الدائرية بزجاجها الملوّن، نفس رسم تطبيق العملاء */
function archSvg() {
  var cx = 150, cy = 152, C = ['#B8323A', '#E2A23B', '#2F8F64', '#2F6FB5', '#E2A23B', '#2F8F64', '#B8323A', '#2F6FB5', '#E2A23B'];
  function pt(r, a) { var t = a * Math.PI / 180; return (cx + r * Math.cos(t)).toFixed(1) + ' ' + (cy + r * Math.sin(t)).toFixed(1); }
  function ring(r1, r2, n, off) { var out = ''; for (var i = 0; i < n; i++) { var a1 = 180 + i * 180 / n, a2 = 180 + (i + 1) * 180 / n; out += '<path class="pane" d="M' + pt(r1, a1) + ' L' + pt(r2, a1) + ' A' + r2 + ' ' + r2 + ' 0 0 1 ' + pt(r2, a2) + ' L' + pt(r1, a2) + ' A' + r1 + ' ' + r1 + ' 0 0 0 ' + pt(r1, a1) + ' Z" fill="' + C[(i + off) % C.length] + '" opacity=".92"/>'; } return out; }
  return '<svg class="glass" viewBox="0 0 300 152" aria-hidden="true"><g stroke="#F3EEE3" stroke-width="3.2" stroke-linejoin="round">' + ring(96, 140, 9, 0) + ring(50, 96, 5, 3) + '<path d="M' + pt(50, 180) + ' A50 50 0 0 1 ' + pt(50, 360) + ' Z" fill="#F3EEE3"/></g><g stroke="#C9A24A" stroke-width="1.6" fill="none">' +
    [0, 1, 2, 3, 4, 5, 6].map(function (i) { var a = 180 + (i + 0.5) * 180 / 7; return '<path d="M' + pt(10, a) + ' L' + pt(42, a) + '"/>'; }).join('') + '</g><circle cx="150" cy="152" r="9" fill="#C9A24A"/></svg>';
}
function archBlock() { return '<div class="arch">' + archSvg() + '<img src="/logo-mark.png" alt="خلدون جميل"></div><p class="tag">خلدون جميل للصرافة والتحويلات</p>'; }
function brandBlock() { return '<div class="brand"><div class="logo" aria-hidden="true"></div><div><b>خلدون جميل للصرافة والتحويلات</b><span>النظام الداخلي</span></div></div>'; }
function renderLogin() {
  return '<div class="center"><form class="panel login" data-form="login">' + archBlock() + '<h2>النظام الداخلي</h2>' +
    '<div class="field"><label for="lg-u">اسم المستخدم</label><input id="lg-u" autocomplete="username" dir="ltr" required></div>' +
    '<div class="field"><label for="lg-p">كلمة المرور</label><input id="lg-p" type="password" autocomplete="current-password" required></div>' +
    '<div id="lg-err"></div><button class="btn gold" type="submit">دخول</button><p class="muted small" style="margin:0">نسيت كلمة المرور؟ اطلب من المدير العام تعيين كلمة جديدة لك.</p></form></div>';
}
function renderSetup() {
  return '<div class="center"><form class="panel login" data-form="setup">' + archBlock() + '<h2>الإعداد الأول</h2><p class="muted" style="margin:0">أنشئ حساب المدير العام. بعده تضيف الموظفين والوكلاء من قسم «الفريق».</p>' +
    '<div class="field"><label for="su-l">اسمك كما يظهر للفريق</label><input id="su-l" required maxlength="60"></div>' +
    '<div class="field"><label for="su-u">اسم المستخدم (إنجليزي)</label><input id="su-u" dir="ltr" autocomplete="username" required></div>' +
    '<div class="field"><label for="su-p">كلمة المرور (8 أحرف على الأقل)</label><input id="su-p" type="password" autocomplete="new-password" required minlength="8"></div>' +
    '<div id="su-err"></div><button class="btn gold" type="submit">إنشاء الحساب والدخول</button></form></div>';
}

function kpi(label, val, actn, v) { return '<button class="kpi" data-act="' + actn + '" data-v="' + (v || '') + '"><span>' + label + '</span><b>' + val + '</b></button>'; }

function renderHome() {
  var c = counts(); var r = role();
  var h = '<div class="top"><h1>أهلاً، ' + esc(nm(S.uid)) + '</h1>' + (r !== 'agent' ? '<button class="btn" data-act="newTask">+ مهمة</button>' : '') + '<button class="btn gold" data-act="newCard">+ طلب داخلي</button></div>' + (EXT.homeTop ? EXT.homeTop() : '') + '<div class="kpis">';
  if (r !== 'agent') h += kpi('مهامي المفتوحة', c.myOpen, 'goTasks', 'mine') + kpi('بانتظار تأكيدي', c.toConfirm, 'goTasks', 'confirm') + kpi('مهام متأخرة', c.late, 'goTasks', 'late');
  h += kpi('طلبات موجهة لي', c.forMe, 'goBoard', 'forme') + kpi('عروض تنتظر قبولي', c.myCardsAction, 'goBoard', 'mine') + '</div><div class="grid2">';
  if (r !== 'agent') {
    var vt = S.tasks.filter(function (t) { return (t.assignee === S.uid && (t.status === 'new' || t.status === 'started')) || (t.approver === S.uid && t.status === 'done'); }).sort(function (a, b) { return (a.due || '9') < (b.due || '9') ? -1 : 1; }).slice(0, 6);
    h += '<div class="panel"><h2>ما ينتظرك في المهام</h2>' + (vt.length ? '<div class="list">' + vt.map(taskItem).join('') + '</div>' : '<div class="empty">لا شيء ينتظرك الآن</div>') + '</div>';
  }
  var vc = S.cards.filter(function (x) { var s = cardStatus(x); return (canHandle(x) && !x.claimedBy && (s === 'open' || s === 'expired')) || (x.creator === S.uid && x.status === 'replied') || (x.claimedBy === S.uid && (x.status === 'claimed' || x.status === 'accepted')); }).slice(0, 6);
  h += '<div class="panel"><h2>ما ينتظرك في الطلبات الداخلية</h2>' + (vc.length ? '<div class="list">' + vc.map(cardItem).join('') + '</div>' : '<div class="empty">لا شيء ينتظرك الآن</div>') + '</div></div>';
  return h;
}

function taskItem(t) {
  var late = isLate(t) && t.status !== 'confirmed';
  return '<button class="item" data-act="openTask" data-id="' + esc(t.id) + '"><div class="row"><b class="sp">' + esc(t.title) + '</b>' + st(TASK_ST, t.status) + '</div><div class="row small muted"><span>المكلّف: ' + esc(nm(t.assignee)) + '</span><span>·</span><span class="prio-' + esc(t.priority) + '">' + esc(PRIO[t.priority] || '') + '</span><span class="sp"></span><span style="' + (late ? 'color:var(--bad);font-weight:600' : '') + '">' + (t.due ? (late ? 'متأخرة · ' : 'الموعد: ') + fmt(t.due) : 'بلا موعد') + '</span>' + (t.returnCount ? '<span>· أُرجعت ' + t.returnCount + '</span>' : '') + '</div></button>';
}
function cardItem(c) {
  var s = cardStatus(c); var seen = Object.keys(c.seen || {}).length; var replies = Object.keys(c.replies || {}).length;
  return '<button class="item" data-act="openCard" data-id="' + esc(c.id) + '"><div class="row"><span class="small" style="color:var(--gold);font-weight:700">' + esc(c.country) + '</span><span class="sp"></span>' + st(CARD_ST, s) + '</div><b>' + esc(CARD_TYPES[c.type] || '') + (c.amount != null ? ' · ' + esc(Number(c.amount).toLocaleString('en')) + ' ' + esc(c.currency || '') : '') + '</b><div class="row small muted"><span>' + esc(nm(c.creator)) + ' · ' + (c.visibility === 'public' ? 'عام' : 'خاص') + '</span><span class="sp"></span><span>' + (seen ? 'شوهد (' + seen + ')' : 'لم يُشاهد بعد') + (replies ? ' · ' + replies + ' رد' : '') + '</span></div></button>';
}

function pills(list, cur, actn) { return '<div class="pills">' + list.map(function (x) { return '<button class="pill ' + (cur === x[0] ? 'on' : '') + '" data-act="' + actn + '" data-v="' + x[0] + '" aria-pressed="' + (cur === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>'; }

function renderTasks() {
  var f = S.taskFilter;
  var list = S.tasks.filter(function (t) {
    if (f === 'mine') return t.assignee === S.uid && t.status !== 'confirmed';
    if (f === 'confirm') return t.approver === S.uid && t.status === 'done';
    if (f === 'created') return t.creator === S.uid && t.status !== 'confirmed';
    if (f === 'late') return (t.status === 'new' || t.status === 'started') && t.due && new Date(t.due) < new Date();
    if (f === 'closed') return t.status === 'confirmed';
    return t.status !== 'confirmed';
  }).sort(function (a, b) { var o = { urgent: 0, high: 1, normal: 2 }; return (o[a.priority] - o[b.priority]) || ((a.due || '9') < (b.due || '9') ? -1 : 1); });
  return '<div class="top"><h1>المهام</h1><button class="btn gold" data-act="newTask">+ مهمة جديدة</button></div>' +
    pills([['mine', 'مهامي'], ['confirm', 'بانتظار تأكيدي'], ['created', 'أنشأتها'], ['late', 'متأخرة'], ['all', 'كل ما أراه'], ['closed', 'المؤكدة']], f, 'taskFilter') +
    (list.length ? '<div class="list">' + list.map(taskItem).join('') + '</div>' : '<div class="empty">لا توجد مهام هنا</div>');
}

function renderBoard() {
  var f = S.cardFilter;
  var closed = function (c) { return c.status === 'done' || c.status === 'cancelled'; };
  var list = S.cards.filter(function (c) {
    if (f === 'forme') return canHandle(c) && !closed(c) && (!c.claimedBy || c.claimedBy === S.uid);
    if (f === 'claimed') return c.claimedBy === S.uid && !closed(c);
    if (f === 'mine') return c.creator === S.uid && !closed(c);
    if (f === 'closed') return closed(c);
    return !closed(c);
  }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return '<div class="top"><div class="sp"><h1>الطلبات الداخلية</h1><div class="muted small">طلبات المندوبين والوكلاء إلى مختصّي الدول، والرد في نفس البطاقة</div></div><button class="btn gold" data-act="newCard">+ طلب جديد</button></div>' +
    pills([['forme', 'موجهة لي'], ['claimed', 'استلمتها'], ['mine', 'طلباتي'], ['all', 'كل ما أراه'], ['closed', 'المغلقة']], f, 'cardFilter') +
    (list.length ? '<div class="list">' + list.map(cardItem).join('') + '</div>' : '<div class="empty">لا توجد طلبات هنا</div>');
}

/* فترات التقارير: اليوم، أمس، قبل أمس، أسبوع، الشهر، الشهر الماضي، 30 يوماً، الكل، أو فترة يحددها المستخدم */
var PERIODS = [['today', 'اليوم'], ['yesterday', 'أمس'], ['before', 'قبل أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['lastmonth', 'الشهر الماضي'], ['d30', 'آخر 30 يوماً'], ['all', 'الكل'], ['custom', 'فترة محددة']];
function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function customRange(key) { S.pr = S.pr || {}; if (!S.pr[key]) { var a = new Date(); a.setDate(1); S.pr[key] = { from: ymd(a), to: ymd(new Date()) }; } return S.pr[key]; }
function periodBounds(p, key) {
  var day = 864e5, s = new Date(); s.setHours(0, 0, 0, 0);
  var back = function (n) { var x = new Date(s); x.setDate(x.getDate() - n); return x; };
  switch (p) {
    case 'today': return { from: s, to: null };
    case 'yesterday': return { from: back(1), to: s };
    case 'before': return { from: back(2), to: back(1) };
    case 'week': return { from: back(6), to: null };
    case 'month': return { from: new Date(s.getFullYear(), s.getMonth(), 1), to: null };
    case 'lastmonth': return { from: new Date(s.getFullYear(), s.getMonth() - 1, 1), to: new Date(s.getFullYear(), s.getMonth(), 1) };
    case 'd30': case 'month30': return { from: back(29), to: null };
    case 'custom': var c = customRange(key || 'x'), f = new Date(c.from + 'T00:00:00'), t = new Date(c.to + 'T00:00:00'); if (isNaN(f)) f = s; if (isNaN(t)) t = s; if (t < f) { var z = f; f = t; t = z; } return { from: f, to: new Date(t.getTime() + day) };
  }
  return { from: null, to: null };
}
function periodLabel(p, key) { if (p === 'custom') { var c = customRange(key); return 'من ' + c.from + ' إلى ' + c.to; } var x = PERIODS.find(function (y) { return y[0] === p; }); return x ? x[1] : ''; }
function periodPicker(cur, actn, key) {
  return pills(PERIODS, cur, actn) + (cur === 'custom' ? '<div class="row small" style="margin:-4px 0 12px;gap:8px"><label for="' + key + '-from">من</label><input type="date" class="sel" id="' + key + '-from" data-pr="' + key + '" value="' + esc(customRange(key).from) + '"><label for="' + key + '-to">إلى</label><input type="date" class="sel" id="' + key + '-to" data-pr="' + key + '" value="' + esc(customRange(key).to) + '"></div>' : '');
}
function inPeriod(iso) { if (!iso) return false; var b = periodBounds(S.period, 'tasks'), d = new Date(iso); return (!b.from || d >= b.from) && (!b.to || d < b.to); }
function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
function renderReports() {
  var vt = S.tasks;
  var people = activeMembers().filter(function (k) { return S.members[k].role !== 'agent'; });
  if (role() === 'manager') people = [S.uid].concat(teamOf(S.uid));
  var rows = people.map(function (id) {
    var mine = vt.filter(function (t) { return t.assignee === id; });
    var done = mine.filter(function (t) { return inPeriod(t.doneAt); });
    var late = mine.filter(function (t) { return (inPeriod(t.doneAt) && t.due && new Date(t.doneAt) > new Date(t.due)) || ((t.status === 'new' || t.status === 'started') && t.due && new Date(t.due) < new Date()); });
    var ontime = done.filter(function (t) { return !t.due || new Date(t.doneAt) <= new Date(t.due); }).length;
    return {
      id: id, assigned: mine.filter(function (t) { return inPeriod(t.createdAt); }).length, done: done.length,
      confirmed: mine.filter(function (t) { return t.status === 'confirmed' && inPeriod(t.confirmedAt); }).length,
      late: late.length, ret: done.reduce(function (s, t) { return s + (t.returnCount || 0); }, 0),
      dur: avg(done.map(function (t) { return new Date(t.doneAt) - new Date(t.createdAt); })),
      pct: done.length ? Math.round(ontime / done.length * 100) : null
    };
  });
  var appr = people.map(function (id) { var ts = vt.filter(function (t) { return t.approver === id && t.confirmedAt && t.doneAt && inPeriod(t.confirmedAt); }); return { id: id, n: ts.length, dur: avg(ts.map(function (t) { return new Date(t.confirmedAt) - new Date(t.doneAt); })), pend: vt.filter(function (t) { return t.approver === id && t.status === 'done'; }).length }; }).filter(function (a) { return a.n || a.pend; });
  var byC = {};
  S.cards.filter(function (c) { return inPeriod(c.createdAt); }).forEach(function (c) { (byC[c.country] = byC[c.country] || []).push(c); });
  var crow = Object.keys(byC).map(function (k) { var a = byC[k]; return { k: k, n: a.length, fr: avg(a.filter(function (c) { return c.firstReplyAt; }).map(function (c) { return new Date(c.firstReplyAt) - new Date(c.createdAt); })), acc: Math.round(a.filter(function (c) { return c.acceptedAt; }).length / a.length * 100), exp: a.filter(function (c) { return cardStatus(c) === 'expired'; }).length }; }).sort(function (a, b) { return b.n - a.n; });
  var h = '<div class="top"><h1>التقارير</h1><button class="btn" data-act="exportCsv">نسخ تقرير الموظفين (CSV)</button></div>' + periodPicker(S.period, 'period', 'tasks');
  h += '<h2 style="margin:8px 0 10px">أداء المهام لكل موظف</h2><div class="tablebox"><table><thead><tr><th>الموظف</th><th>أُسندت</th><th>أُنجزت</th><th>أُكدت</th><th>متأخرة</th><th>مرات الإرجاع</th><th>متوسط الإنجاز</th><th>في الوقت</th></tr></thead><tbody>' +
    (rows.length ? rows.map(function (r) { return '<tr><td><b>' + esc(nm(r.id)) + '</b></td><td>' + r.assigned + '</td><td style="color:var(--ok);font-weight:600">' + r.done + '</td><td>' + r.confirmed + '</td><td style="color:var(--warn);font-weight:600">' + r.late + '</td><td>' + r.ret + '</td><td>' + fmtDur(r.dur) + '</td><td>' + (r.pct == null ? '—' : '<div class="row"><div class="bar sp"><i style="width:' + r.pct + '%"></i></div><span>' + r.pct + '%</span></div>') + '</td></tr>'; }).join('') : '<tr><td colspan="8" class="muted">لا يوجد موظفون بعد</td></tr>') + '</tbody></table></div>';
  h += '<p class="muted small">زمن الإنجاز = من إنشاء المهمة حتى ضغط «تم»، ولا تُحسب مدة انتظار التأكيد على الموظف.</p>';
  h += '<h2 style="margin:18px 0 10px">أداء المعتمدين</h2><div class="tablebox"><table><thead><tr><th>المعتمد</th><th>أكّد</th><th>متوسط وقت التأكيد</th><th>معلّقة عنده الآن</th></tr></thead><tbody>' + (appr.length ? appr.map(function (a) { return '<tr><td><b>' + esc(nm(a.id)) + '</b></td><td>' + a.n + '</td><td>' + fmtDur(a.dur) + '</td><td>' + a.pend + '</td></tr>'; }).join('') : '<tr><td colspan="4" class="muted">لا بيانات في هذه الفترة</td></tr>') + '</tbody></table></div>';
  h += '<h2 style="margin:18px 0 10px">الطلبات الداخلية حسب الدولة</h2><div class="tablebox"><table><thead><tr><th>الدولة</th><th>عدد الطلبات</th><th>متوسط أول رد</th><th>تحوّلت لعملية</th><th>انتهت مهلتها</th></tr></thead><tbody>' + (crow.length ? crow.map(function (c) { return '<tr><td><b>' + esc(c.k) + '</b></td><td>' + c.n + '</td><td>' + fmtDur(c.fr) + '</td><td>' + c.acc + '%</td><td>' + c.exp + '</td></tr>'; }).join('') : '<tr><td colspan="5" class="muted">لا بيانات في هذه الفترة</td></tr>') + '</tbody></table></div>';
  S._reportRows = rows;
  return h;
}

function renderTeam() {
  var order = ['gm', 'manager', 'accountant', 'employee', 'rep', 'agent'];
  var ids = Object.keys(S.members).sort(function (a, b) { return order.indexOf(S.members[a].role) - order.indexOf(S.members[b].role); });
  return '<div class="top"><h1>الفريق</h1><button class="btn gold" data-act="newMember">+ إضافة مستخدم</button></div>' +
    '<div class="notice">أضف كل موظف أو مندوب أو وكيل باسم مستخدم وكلمة مرور مؤقتة، وأرسلها له. يستطيع تغييرها بعد الدخول من «تغيير كلمة المرور».</div>' +
    '<div class="tablebox"><table><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الدور</th><th>الفرع</th><th>المدير المباشر</th><th>التخصصات</th><th>الحالة</th><th></th></tr></thead><tbody>' +
    ids.map(function (id) { var m = S.members[id]; return '<tr><td><b>' + esc(nm(id)) + '</b>' + (id === S.uid ? ' <span class="muted small">(أنت)</span>' : '') + '</td><td dir="ltr" style="text-align:right">' + esc(m.username || '') + '</td><td>' + esc(ROLES[m.role] || '') + '</td><td>' + esc(m.branch || '') + '</td><td>' + esc(m.managerId ? nm(m.managerId) : '—') + '</td><td class="small">' + esc((m.specialties || []).join('، ') || '—') + '</td><td>' + (m.active === false ? '<span class="st s-mute">موقوف</span>' : '<span class="st s-ok">نشط</span>') + '</td><td><button class="btn sm" data-act="editMember" data-id="' + esc(id) + '">تعديل</button></td></tr>'; }).join('') +
    '</tbody></table></div>';
}

/* ---------- النوافذ ---------- */
function openModal(html) { document.getElementById('modal').innerHTML = '<div class="scrim" data-act="scrim"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>'; var f = document.querySelector('.modal input:not([type=checkbox]),.modal textarea,.modal select'); if (f) f.focus(); }
function closeModal() { S.modal = null; document.getElementById('modal').innerHTML = ''; }
function refreshModal() {
  if (!S.modal) return; var fn = { task: taskModal, card: cardModal }[S.modal.type] || EXT.modals[S.modal.type]; if (!fn) return;
  var el = document.querySelector('#modal .modal'); if (!el) return;
  var sc = document.querySelector('#modal .scrim'); var y = sc.scrollTop; var keep = {};
  el.querySelectorAll('input[id],textarea[id],select[id]').forEach(function (i) { keep[i.id] = i.type === 'checkbox' ? i.checked : i.value; });
  var foc = document.activeElement && document.activeElement.id;
  el.innerHTML = fn(S.modal.id);
  Object.keys(keep).forEach(function (k) { var i = document.getElementById(k); if (!i) return; if (i.type === 'checkbox') i.checked = keep[k]; else i.value = keep[k]; });
  if (foc) { var f = document.getElementById(foc); if (f) f.focus(); }
  sc.scrollTop = y;
}
function head(t) { return '<header><h2>' + t + '</h2><button class="x" data-act="close" aria-label="إغلاق">×</button></header>'; }
function opt(v, l, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(l) + '</option>'; }
function localInput(ms) { var d = new Date(Date.now() + ms); d.setSeconds(0, 0); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

function newTaskModal() {
  var a = KG.assignable(S.members, S.uid);
  openModal(head('مهمة جديدة') + '<div class="field"><label for="t-title">العنوان</label><input id="t-title" maxlength="140"></div><div class="field"><label for="t-desc">الوصف</label><textarea id="t-desc" maxlength="2000"></textarea></div><div class="f2"><div class="field"><label for="t-as">الموظف المكلّف</label><select id="t-as">' + a.map(function (id) { return opt(id, nmFull(id) + (id === S.uid ? ' (أنا)' : ''), a.length === 1); }).join('') + '</select></div><div class="field"><label for="t-pr">الأولوية</label><select id="t-pr">' + opt('normal', 'عادية') + opt('high', 'مهمة') + opt('urgent', 'عاجلة') + '</select></div><div class="field"><label for="t-due">الموعد النهائي</label><input id="t-due" type="datetime-local" value="' + localInput(86400000) + '"></div></div><div class="small muted" id="t-appr"></div><div class="actions"><button class="btn gold" data-act="saveTask">إنشاء المهمة</button><button class="btn" data-act="close">إلغاء</button></div>');
  updApprHint();
}
function updApprHint() { var s = document.getElementById('t-as'), h = document.getElementById('t-appr'); if (!s || !h) return; var ap = KG.approverFor(S.members, s.value, S.uid); h.textContent = ap ? 'يؤكدها عند الإنجاز: ' + nm(ap) : 'لا يوجد معتمد لهذه المهمة، فتُغلق عند ضغط «تم».'; }

function taskModal(id) {
  var t = taskById(id); if (!t) return head('المهمة') + '<div class="empty">لم تعد هذه المهمة متاحة لك</div>';
  var acts = []; var isA = t.assignee === S.uid, isAp = t.approver === S.uid;
  if (isA && t.status === 'new') acts.push('<button class="btn gold" data-act="tStart">بدأت</button>');
  if (isA && (t.status === 'new' || t.status === 'started')) acts.push('<button class="btn gold" data-act="tDone">تم</button>');
  if (isAp && t.status === 'done' && !isA) { acts.push('<button class="btn gold" data-act="tConfirm">تأكيد</button>'); acts.push('<button class="btn danger" data-act="tReturn">إرجاع مع سبب</button>'); }
  var logs = vals(t.log).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  var cm = vals(t.comments).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  return head(esc(t.title)) +
    '<div class="row">' + st(TASK_ST, t.status) + '<span class="prio-' + esc(t.priority) + '">' + esc(PRIO[t.priority]) + '</span>' + (isLate(t) ? '<span class="st s-bad">متأخرة</span>' : '') + (t.returnCount ? '<span class="st s-mute">أُرجعت ' + t.returnCount + '</span>' : '') + '</div>' +
    (t.desc ? '<p style="margin:0;white-space:pre-wrap">' + esc(t.desc) + '</p>' : '') +
    '<div class="facts"><div><span>المكلّف</span><b>' + esc(nm(t.assignee)) + '</b></div><div><span>المعتمد</span><b>' + esc(t.approver ? nm(t.approver) : 'بدون') + '</b></div><div><span>أنشأها</span><b>' + esc(nm(t.creator)) + '</b></div><div><span>الموعد</span><b>' + fmt(t.due) + '</b></div></div>' +
    (t.proof ? '<div class="msg"><div class="h"><span>إثبات الإنجاز</span><span>' + fmt(t.doneAt) + '</span></div><p>' + esc(t.proof) + '</p></div>' : '') +
    (acts.length ? '<div class="actions">' + acts.join('') + '</div>' : '') +
    '<h2 style="font-size:15px">التعليقات</h2><div class="thread">' + (cm.length ? cm.map(function (c) { return '<div class="msg"><div class="h"><b>' + esc(nm(c.by)) + '</b><span>' + fmt(c.at) + '</span></div><p>' + esc(c.text) + '</p></div>'; }).join('') : '<span class="muted small">لا تعليقات بعد</span>') + '</div>' +
    '<div class="row"><label for="t-cm" class="sr">تعليق</label><input id="t-cm" class="sp" maxlength="1000" placeholder="اكتب تعليقاً…" style="min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--bg);padding:0 12px"><button class="btn" data-act="tComment">إرسال</button></div>' +
    '<details><summary class="small muted" style="cursor:pointer">سجل المهمة</summary><div class="log" style="margin-top:6px">' + logs.map(function (l) { return '<span>' + fmt(l.at) + ' · ' + esc(nm(l.by)) + ' · ' + esc(l.action) + (l.note ? ': ' + esc(l.note) : '') + '</span>'; }).join('') + '</div></details>';
}

function newCardModal() {
  openModal(head('طلب داخلي جديد') + '<div class="f2"><div class="field"><label for="c-type">النوع</label><select id="c-type">' + Object.keys(CARD_TYPES).map(function (k) { return opt(k, CARD_TYPES[k]); }).join('') + '</select></div><div class="field"><label for="c-country">الدولة</label><input id="c-country" list="countries" placeholder="مثلاً ألمانيا"><datalist id="countries">' + COUNTRIES.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div><div class="field"><label for="c-amt">المبلغ</label><input id="c-amt" inputmode="decimal" dir="ltr"></div><div class="field"><label for="c-cur">العملة</label><select id="c-cur">' + CURRENCIES.map(function (c) { return opt(c, c, c === 'USD'); }).join('') + '</select></div><div class="field"><label for="c-dl">المهلة حتى</label><input id="c-dl" type="datetime-local" value="' + localInput(2 * 3600000) + '"></div><div class="field"><label for="c-vis">من يرى الطلب</label><select id="c-vis">' + opt('private', 'خاص: أنا والمختص والمدراء', true) + opt('public', 'عام: كل الموظفين') + opt('custom', 'أشخاص أحددهم') + '</select></div></div><div class="field" id="c-viewers-box" hidden><label>اختر من يرى الطلب ويستطيع استلامه والرد عليه</label><div class="chips">' + activeMembers().filter(function (k) { return k !== S.uid; }).map(function (k) { return '<label class="chip"><input type="checkbox" class="sr cview" value="' + esc(k) + '">' + esc(nmFull(k)) + '</label>'; }).join('') + '</div></div><div class="field"><label for="c-note">التفاصيل</label><textarea id="c-note" maxlength="2000" placeholder="مثلاً: عميل يريد إرسال المبلغ خلال ساعتين"></textarea></div><div class="small muted" id="c-route"></div><div class="actions"><button class="btn gold" data-act="saveCard">إرسال الطلب</button><button class="btn" data-act="close">إلغاء</button></div>');
}
function updRoute() { var el = document.getElementById('c-route'), c = document.getElementById('c-country'); if (!el || !c) return; var v = c.value.trim(); if (!v) { el.textContent = ''; return; } var who = activeMembers().filter(function (k) { return k !== S.uid && (S.members[k].specialties || []).indexOf(v) >= 0; }); el.textContent = who.length ? 'يصل إلى: ' + who.map(nm).join('، ') + ' (والمدراء)' : 'لا يوجد مختص مسجّل لهذه الدولة بعد، سيراه المدراء فقط.'; }

function cardModal(id) {
  var c = cardById(id); if (!c) return head('الطلب') + '<div class="empty">لم يعد هذا الطلب متاحاً لك</div>';
  var s = cardStatus(c), isC = c.creator === S.uid, isH = c.claimedBy === S.uid, acts = [];
  if (!c.claimedBy && canHandle(c) && c.status === 'open') acts.push('<button class="btn gold" data-act="cClaim">استلام</button>');
  if (isC && c.status === 'replied') acts.push('<button class="btn gold" data-act="cAccept">قبول العرض</button>');
  if ((isH || isC) && c.status === 'accepted') acts.push('<button class="btn gold" data-act="cDone">تم التنفيذ</button>');
  if (isC && (c.status === 'open' || c.status === 'claimed' || c.status === 'replied')) acts.push('<button class="btn danger" data-act="cCancel">إلغاء الطلب</button>');
  if (isMgr() && c.claimedBy && !isH && (c.status === 'claimed' || c.status === 'replied')) acts.push('<button class="btn" data-act="cRelease">إعادة فتح للاستلام</button>');
  var canReply = (isC || isH || isMgr()) && c.status !== 'done' && c.status !== 'cancelled';
  var reps = vals(c.replies).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  var seen = Object.keys(c.seen || {});
  return head(esc(CARD_TYPES[c.type] || 'طلب') + ' · ' + esc(c.country)) +
    '<div class="row">' + st(CARD_ST, s) + '<span class="st s-mute">' + (c.visibility === 'public' ? 'عام' : c.visibility === 'custom' ? 'يراه: ' + esc((c.viewers || []).map(nm).join('، ')) : 'خاص') + '</span></div>' +
    '<div class="facts"><div><span>المبلغ</span><b dir="ltr">' + (c.amount != null ? esc(Number(c.amount).toLocaleString('en')) + ' ' + esc(c.currency) : '—') + '</b></div><div><span>المرسل</span><b>' + esc(nm(c.creator)) + '</b></div><div><span>المختص</span><b>' + esc(c.claimedBy ? nm(c.claimedBy) : 'لم يُستلم') + '</b></div><div><span>المهلة</span><b>' + fmt(c.deadline) + '</b></div><div><span>أول رد بعد</span><b>' + (c.firstReplyAt ? fmtDur(new Date(c.firstReplyAt) - new Date(c.createdAt)) : '—') + '</b></div></div>' +
    (c.note ? '<div class="msg"><div class="h"><b>' + esc(nm(c.creator)) + '</b><span>' + fmt(c.createdAt) + '</span></div><p>' + esc(c.note) + '</p></div>' : '') +
    '<div class="thread">' + reps.map(function (r) { return '<div class="msg"><div class="h"><b style="color:' + (r.by === c.creator ? 'var(--info)' : 'var(--gold)') + '">' + esc(nm(r.by)) + '</b><span>' + fmt(r.at) + '</span></div>' + (r.text ? '<p>' + esc(r.text) + '</p>' : '') + replyFiles(c.id, r.files) + '</p></div>'; }).join('') + '</div>' +
    (c.cancelReason ? '<div class="err">سبب الإلغاء: ' + esc(c.cancelReason) + '</div>' : '') + (c.proof ? '<div class="msg"><div class="h"><span>إثبات التنفيذ</span><span>' + fmt(c.doneAt) + '</span></div><p>' + esc(c.proof) + '</p></div>' : '') +
    '<div class="small muted">' + (seen.length ? 'شاهده: ' + seen.map(function (i) { return esc(nm(i)) + ' (' + fmt(c.seen[i]) + ')'; }).join('، ') : 'لم يشاهده أي مختص بعد') + '</div>' +
    (canReply ? '<div class="field"><label for="c-rep">رد في نفس الطلب</label><textarea id="c-rep" maxlength="2000" placeholder="' + (isH ? 'بيانات الحساب، السعر، العمولة، المدة' : 'اكتب ردك') + '"></textarea>' +
      '<div class="row small" style="margin-top:6px"><label class="btn sm" for="c-file" style="cursor:pointer">📎 إرفاق صورة أو ملف PDF</label><input id="c-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden>' +
      ((S.modal.files || []).map(function (f, i) { return '<span class="chip on">' + esc(f.name) + ' <button type="button" class="link" data-act="cFileDel" data-i="' + i + '" aria-label="إزالة">×</button></span>'; }).join('')) + (S.modal.uploading ? '<span class="muted">جارٍ الرفع…</span>' : '') + '</div></div>' : '') +
    '<div class="actions">' + (canReply ? '<button class="btn ghost" data-act="cReply">إرسال الرد</button>' : '') + acts.join('') + '</div>';
}
function replyFiles(cid, files) {
  if (!files || !files.length) return '';
  return '<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:6px">' + files.map(function (f) {
    var u = '/api/card-file/' + encodeURIComponent(cid) + '/' + encodeURIComponent(f.id);
    return f.mime.indexOf('image/') === 0 ? '<a href="' + u + '" target="_blank" rel="noopener"><img src="' + u + '" alt="' + esc(f.name) + '" style="max-width:160px;max-height:120px;border-radius:8px;border:1px solid var(--line)"></a>' : '<a class="btn sm" href="' + u + '" target="_blank" rel="noopener">📄 ' + esc(f.name) + '</a>';
  }).join('') + '</div>';
}

function memberModal(id) {
  var m = id ? S.members[id] : { role: 'employee', branch: 'صنعاء', specialties: [], active: true };
  var mgrs = activeMembers().filter(function (k) { return k !== id && KG.isManagerRole(S.members[k].role); });
  S.modal = { type: 'member', id: id, specs: (m.specialties || []).slice() };
  openModal(head(id ? 'تعديل: ' + esc(nm(id)) : 'إضافة مستخدم') +
    '<div class="f2"><div class="field"><label for="m-label">الاسم الكامل (مثل: أحمد علي، وليس المسمى الوظيفي)</label><input id="m-label" maxlength="60" value="' + esc(m.label || '') + '"></div><div class="field"><label for="m-user">اسم المستخدم (إنجليزي)</label><input id="m-user" dir="ltr" maxlength="40" value="' + esc(m.username || '') + '" autocomplete="off"></div><div class="field"><label for="m-pass">' + (id ? 'كلمة مرور جديدة (اتركها فارغة لعدم التغيير)' : 'كلمة مرور مؤقتة (8 أحرف على الأقل)') + '</label><input id="m-pass" type="text" dir="ltr" autocomplete="new-password"></div>' +
    '<div class="field"><label for="m-role">الدور</label><select id="m-role">' + Object.keys(ROLES).map(function (k) { return opt(k, ROLES[k], m.role === k); }).join('') + '</select></div><div class="field"><label for="m-branch">الفرع</label><select id="m-branch">' + BRANCHES.map(function (b) { return opt(b, b, m.branch === b); }).join('') + '</select></div><div class="field"><label for="m-mgr">المدير المباشر (يؤكد مهامه)</label><select id="m-mgr">' + opt('', 'بدون', !m.managerId) + mgrs.map(function (k) { return opt(k, nmFull(k), m.managerId === k); }).join('') + '</select></div></div>' +
    '<div class="field"><label>التخصصات (الدول التي تصله طلباتها)</label><div class="chips" id="m-specs">' + specChips() + '</div><div class="row"><label for="m-newspec" class="sr">دولة أخرى</label><input id="m-newspec" placeholder="دولة أخرى" class="sp" style="min-height:40px;border-radius:10px;border:1px solid var(--line);background:var(--bg);padding:0 12px"><button class="btn sm" data-act="addSpec">إضافة</button></div></div>' +
    '<div class="field" id="m-hide-box"' + (m.role === 'gm' ? ' hidden' : '') + '><label>الأقسام التي لا تظهر له</label><div class="small muted" style="margin-bottom:6px">يرى كل مستخدم ما يسمح به دوره. اختر هنا ما تريد إخفاءه عنه فوق ذلك، مثلاً «سجل التدقيق» أو «العملاء».</div><div class="chips">' + KG.SECTIONS.map(function (x) { var on = (m.hide || []).indexOf(x[0]) >= 0; return '<label class="chip ' + (on ? 'on' : '') + '"><input type="checkbox" class="sr mhide" value="' + x[0] + '"' + (on ? ' checked' : '') + '>' + esc(x[1]) + '</label>'; }).join('') + '</div></div>' +
    '<label class="row"><input type="checkbox" id="m-active"' + (m.active !== false ? ' checked' : '') + ' style="width:20px;height:20px"> حساب نشط (الإيقاف يُخرجه فوراً من كل الأجهزة)</label>' +
    '<div class="actions"><button class="btn gold" data-act="saveMember">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
}
function specChips() { var sp = S.modal.specs; var all = COUNTRIES.concat(sp.filter(function (s) { return COUNTRIES.indexOf(s) < 0; })); return all.map(function (c) { var on = sp.indexOf(c) >= 0; return '<button type="button" class="chip ' + (on ? 'on' : '') + '" data-act="toggleSpec" data-v="' + esc(c) + '" aria-pressed="' + on + '">' + esc(c) + '</button>'; }).join(''); }

function pwdModal() {
  S.modal = { type: 'pwd' };
  openModal(head('تغيير كلمة المرور') + '<div class="field"><label for="pw-old">كلمة المرور الحالية</label><input id="pw-old" type="password" autocomplete="current-password"></div><div class="field"><label for="pw-new">كلمة المرور الجديدة (8 أحرف على الأقل)</label><input id="pw-new" type="password" autocomplete="new-password"></div><div class="actions"><button class="btn gold" data-act="savePwd">حفظ</button><button class="btn" data-act="close">إلغاء</button></div>');
}

function askText(title, label, cb) {
  var holder = document.createElement('div'); holder.id = 'ask';
  holder.innerHTML = '<div class="scrim"><div class="modal" role="dialog" aria-modal="true"><header><h2>' + esc(title) + '</h2><button class="x" id="ask-x" aria-label="إغلاق">×</button></header><div class="field"><label for="ask-in">' + esc(label) + '</label><textarea id="ask-in" maxlength="1000"></textarea></div><div id="ask-err"></div><div class="actions"><button class="btn gold" id="ask-ok">تأكيد</button><button class="btn" id="ask-no">رجوع</button></div></div></div>';
  document.body.appendChild(holder);
  var inp = holder.querySelector('#ask-in'); inp.focus();
  function done() { holder.remove(); }
  holder.querySelector('#ask-no').onclick = done; holder.querySelector('#ask-x').onclick = done;
  holder.querySelector('#ask-ok').onclick = function () { var v = inp.value.trim(); if (!v) { holder.querySelector('#ask-err').innerHTML = '<div class="err">هذا الحقل مطلوب</div>'; return; } done(); cb(v); };
}
function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
function localToIso(v) { return v ? new Date(v).toISOString() : null; }

/* ---------- الأفعال ---------- */
var A = {
  retry: function () { S.offline = false; loadState(); },
  menu: function () { S.navOpen = !S.navOpen; render(); },
  view: function (el) { S.view = el.dataset.v; S.navOpen = false; window.scrollTo(0, 0); try { history.replaceState(null, '', '#' + S.view); } catch (e) {} render(); },
  theme: function () { S.theme = S.theme === 'light' ? 'dark' : 'light'; try { localStorage.setItem('kg-theme', S.theme); } catch (e) {} render(); },
  logout: async function () { try { await post('/api/logout', {}); } catch (e) {} stopEvents(); S.phase = 'login'; S.members = {}; S.tasks = []; S.cards = []; S.fin = {}; render(); },
  pwd: pwdModal,
  savePwd: function () { act('changePassword', { oldPassword: document.getElementById('pw-old').value, newPassword: document.getElementById('pw-new').value }, 'تم تغيير كلمة المرور').then(closeModal, function () {}); },
  goTasks: function (el) { S.view = 'tasks'; S.taskFilter = el.dataset.v; render(); },
  goBoard: function (el) { S.view = 'board'; S.cardFilter = el.dataset.v; render(); },
  taskFilter: function (el) { S.taskFilter = el.dataset.v; render(); },
  cardFilter: function (el) { S.cardFilter = el.dataset.v; render(); },
  period: function (el) { S.period = el.dataset.v; render(); },
  close: closeModal,
  scrim: function (el, ev) { if (ev.target === el) closeModal(); },
  exportCsv: async function () {
    var rows = S._reportRows || [];
    var lines = [['الموظف', 'أسندت', 'أنجزت', 'أكدت', 'متأخرة', 'مرات الإرجاع', 'متوسط الإنجاز بالساعات', 'في الوقت %']].concat(rows.map(function (r) { return [nm(r.id), r.assigned, r.done, r.confirmed, r.late, r.ret, r.dur == null ? '' : (r.dur / 3600000).toFixed(1), r.pct == null ? '' : r.pct]; }));
    var csv = lines.map(function (l) { return l.map(function (x) { var s = String(x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(','); }).join('\n');
    try { var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'tqrir-almwzfin.csv'; document.body.appendChild(a); a.click(); a.remove(); }
    catch (e) { try { await navigator.clipboard.writeText(csv); toast('نُسخ التقرير، الصقه في Excel'); } catch (e2) { toast('تعذّر التصدير'); } }
  },
  newTask: function () { if (!KG.assignable(S.members, S.uid).length) { toast('لا تملك صلاحية إنشاء مهام'); return; } S.modal = { type: 'newTask' }; newTaskModal(); },
  saveTask: function () { act('createTask', { title: val('t-title'), desc: val('t-desc'), assignee: val('t-as'), priority: val('t-pr'), due: localToIso(val('t-due')) }, 'أُنشئت المهمة').then(closeModal, function () {}); },
  openTask: function (el) { S.modal = { type: 'task', id: el.dataset.id }; openModal(taskModal(el.dataset.id)); },
  tStart: function () { act('taskStart', { id: S.modal.id }); },
  tDone: function () { var id = S.modal.id; askText('تم إنجاز المهمة', 'اكتب ما أنجزته أو رقم الإيصال (إثبات للمعتمد)', function (v) { act('taskDone', { id: id, proof: v }, 'سُجّل الإنجاز'); }); },
  tConfirm: function () { act('taskConfirm', { id: S.modal.id }, 'تم تأكيد المهمة'); },
  tReturn: function () { var id = S.modal.id; askText('إرجاع المهمة', 'سبب الإرجاع (يصل للموظف)', function (v) { act('taskReturn', { id: id, reason: v }, 'أُرجعت المهمة'); }); },
  tComment: function () { var v = val('t-cm'); if (!v) return; act('taskComment', { id: S.modal.id, text: v }).then(function () { var i = document.getElementById('t-cm'); if (i) i.value = ''; }, function () {}); },
  newCard: function () { S.modal = { type: 'newCard' }; newCardModal(); },
  saveCard: function () { var amt = val('c-amt').replace(/[,\s]/g, ''); act('createCard', { type: val('c-type'), country: val('c-country'), amount: amt === '' ? null : amt, currency: val('c-cur'), deadline: localToIso(val('c-dl')), note: val('c-note'), visibility: val('c-vis'), viewers: Array.prototype.map.call(document.querySelectorAll('.cview:checked'), function (i) { return i.value; }) }, 'أُرسل الطلب').then(closeModal, function () {}); },
  openCard: function (el) { var id = el.dataset.id; S.modal = { type: 'card', id: id }; openModal(cardModal(id)); var c = cardById(id); if (c && c.creator !== S.uid && !(c.seen || {})[S.uid]) post('/api/action', { type: 'cardSeen', payload: { id: id } }).catch(function () {}); },
  cClaim: function () { act('cardClaim', { id: S.modal.id }, 'الطلب الآن باسمك'); },
  cReply: function () { var v = val('c-rep'), fs = S.modal.files || []; if (!v && !fs.length) return; if (S.modal.uploading) { toast('انتظر انتهاء رفع المرفق'); return; } act('cardReply', { id: S.modal.id, text: v, files: fs }).then(function () { S.modal.files = []; var i = document.getElementById('c-rep'); if (i) i.value = ''; refreshModal(); }, function () {}); },
  cFileDel: function (el) { S.modal.files.splice(Number(el.dataset.i), 1); refreshModal(); },
  cAccept: function () { act('cardAccept', { id: S.modal.id }, 'قُبل العرض'); },
  cDone: function () { var id = S.modal.id; askText('تم التنفيذ', 'إثبات التنفيذ (رقم الحوالة أو الإيصال)', function (v) { act('cardDone', { id: id, proof: v }, 'أُغلق الطلب'); }); },
  cCancel: function () { var id = S.modal.id; askText('إلغاء الطلب', 'سبب الإلغاء', function (v) { act('cardCancel', { id: id, reason: v }, 'أُلغي الطلب'); }); },
  cRelease: function () { act('cardRelease', { id: S.modal.id }, 'أُعيد فتح الطلب'); },
  newMember: function () { memberModal(null); },
  editMember: function (el) { memberModal(el.dataset.id); },
  toggleSpec: function (el) { var v = el.dataset.v, sp = S.modal.specs, i = sp.indexOf(v); if (i >= 0) sp.splice(i, 1); else sp.push(v); document.getElementById('m-specs').innerHTML = specChips(); },
  addSpec: function () { var i = document.getElementById('m-newspec'); var v = i.value.trim(); if (v && S.modal.specs.indexOf(v) < 0) { S.modal.specs.push(v); document.getElementById('m-specs').innerHTML = specChips(); } i.value = ''; },
  saveMember: function () { act('saveMember', { id: S.modal.id, label: val('m-label'), username: val('m-user'), password: document.getElementById('m-pass').value, role: val('m-role'), branch: val('m-branch'), managerId: val('m-mgr') || null, specialties: S.modal.specs.slice(), active: document.getElementById('m-active').checked, hide: Array.prototype.map.call(document.querySelectorAll('.mhide:checked'), function (i) { return i.value; }) }, 'حُفظ').then(closeModal, function () {}); }
};

document.addEventListener('click', function (ev) { var el = ev.target.closest('[data-act]'); if (!el) return; var f = A[el.dataset.act]; if (f) { if (el.dataset.act !== 'scrim') ev.preventDefault(); f(el, ev); } });
function upErr(m) { return { bad_file_type: 'نوع الملف غير مدعوم: صور (JPG أو PNG) أو PDF فقط', file_too_big: 'الملف أكبر من 10 ميجا', bad_file: 'تعذّرت قراءة الملف' }[m] || m; }
function uploadCardFiles(input) {
  var list = Array.prototype.slice.call(input.files || [], 0, 5); input.value = '';
  if (!list.length || !S.modal) return;
  S.modal.files = S.modal.files || []; S.modal.uploading = (S.modal.uploading || 0) + list.length; refreshModal();
  list.forEach(function (file) {
    var rd = new FileReader();
    rd.onload = function () {
      post('/api/upload', { dataUrl: rd.result, name: file.name }).then(function (r) { if (S.modal) S.modal.files.push({ id: r.fileId, name: file.name }); }, function (e) { toast(upErr(e.message)); })
        .then(function () { if (S.modal) { S.modal.uploading--; refreshModal(); } });
    };
    rd.onerror = function () { toast('تعذّرت قراءة الملف'); if (S.modal) { S.modal.uploading--; refreshModal(); } };
    rd.readAsDataURL(file);
  });
}
document.addEventListener('change', function (ev) { if (ev.target.dataset && ev.target.dataset.pr && ev.target.type === 'date') { var c = customRange(ev.target.dataset.pr); c[/-from$/.test(ev.target.id) ? 'from' : 'to'] = ev.target.value; render(); return; } if (ev.target.id === 'c-file') return uploadCardFiles(ev.target); if (ev.target.classList && ev.target.classList.contains('mhide')) ev.target.parentNode.classList.toggle('on', ev.target.checked); if (ev.target.id === 'm-role') { var hb = document.getElementById('m-hide-box'); if (hb) hb.hidden = ev.target.value === 'gm'; } if (ev.target.id === 'c-vis') { var bx = document.getElementById('c-viewers-box'); if (bx) bx.hidden = ev.target.value !== 'custom'; } if (ev.target.classList && ev.target.classList.contains('cview')) ev.target.parentNode.classList.toggle('on', ev.target.checked); if (ev.target.id === 't-as') updApprHint(); EXT.onChange.forEach(function (f) { f(ev); }); });
document.addEventListener('input', function (ev) { if (ev.target.id === 'c-country') updRoute(); EXT.onInput.forEach(function (f) { f(ev); }); });
document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !document.getElementById('ask')) closeModal(); if (ev.key === 'Enter' && ev.target.id === 't-cm') { ev.preventDefault(); A.tComment(); } });
document.addEventListener('submit', async function (ev) {
  var form = ev.target.closest('[data-form]'); if (!form) return; ev.preventDefault();
  var kind = form.dataset.form; if (kind !== 'login' && kind !== 'setup') return; var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
  var errEl = document.getElementById(kind === 'login' ? 'lg-err' : 'su-err');
  try {
    if (kind === 'login') await post('/api/login', { username: val('lg-u'), password: document.getElementById('lg-p').value });
    else await post('/api/setup', { label: val('su-l'), username: val('su-u'), password: document.getElementById('su-p').value });
    await loadState();
  } catch (e) { errEl.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; btn.disabled = false; }
});
window.addEventListener('hashchange', function () { var v = location.hash.slice(1); if (knownView(v) && v !== S.view) { S.view = v; render(); } });
setInterval(function () { if (S.phase === 'app' && !S.modal) render(); }, 60000);

window.KGApp = { S: S, EXT: EXT, A: A, esc: esc, fmt: fmt, fmtDur: fmtDur, nm: nm, me: me, role: role, isGM: isGM, isMgr: isMgr, toast: toast, st: st,
  pills: pills, act: act, post: post, loadState: loadState, render: render, openModal: openModal, closeModal: closeModal, refreshModal: refreshModal,
  head: head, opt: opt, nmFull: nmFull, periodBounds: periodBounds, periodPicker: periodPicker, periodLabel: periodLabel, customRange: customRange, val: val, askText: askText, localInput: localInput, localToIso: localToIso, kpi: kpi, vals: vals, activeMembers: activeMembers, COUNTRIES: COUNTRIES };
document.addEventListener('DOMContentLoaded', function () {
  if (knownView(location.hash.slice(1))) S.view = location.hash.slice(1);
  loadState();
});
})();

/* خلدون جميل · تطبيق العملاء */
(function () {
'use strict';
var CUR = KG.CURRENCIES, BR = KG.CASH_BRANCHES;
var BR_COUNTRY = { 'صنعاء': 'اليمن', 'موسكو': 'روسيا', 'إسطنبول': 'تركيا' };
var CODES = [['+967', 'YE'], ['+7', 'RU'], ['+90', 'TR'], ['+966', 'SA'], ['+971', 'AE'], ['+49', 'DE'], ['+20', 'EG'], ['+962', 'JO'], ['+1', 'US'], ['+86', 'CN']];
var S = { pub: null, st: null, view: 'welcome', lang: 'ar', theme: 'dark', offline: false, modal: null, form: {}, reg: { step: 1 }, quote: null, stmt: null, inq: null, device: null, savedAt: null };
try { S.lang = localStorage.getItem('kg-c-lang') || (navigator.language || 'ar').slice(0, 2); if (!I18N[S.lang]) S.lang = 'ar'; S.theme = localStorage.getItem('kg-c-theme') || 'dark'; } catch (e) {}

/* ---------- أدوات ---------- */
function t(k, p) {
  var s = (I18N[S.lang] && I18N[S.lang][k]) || I18N.ar[k] || k;
  if (p) s = s.replace(/\{(\w+)\}/g, function (m, x) { return p[x] == null ? '' : p[x]; });
  return s;
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function loc() { return S.lang === 'ar' ? 'ar' : S.lang === 'ru' ? 'ru' : 'en'; }
function fmtDate(iso, withTime) { if (!iso) return '—'; var o = { day: 'numeric', month: 'short' }; if (withTime !== false) { o.hour = '2-digit'; o.minute = '2-digit'; } return new Date(iso).toLocaleString(loc(), o); }
function money(m, c, signed) { return '<span class="num" dir="ltr">' + esc(KG.fmtMoney(m, c, signed)) + ' ' + c + '</span>'; }
function br(name) { return t('br.' + name) !== 'br.' + name ? t('br.' + name) : name; }
function ctry(name) { if (!name || name === '*') return t('all_countries'); var k = 'c.' + name; return t(k) !== k ? t(k) : name; }
function curName(c) { var k = 'cur.' + c, v = t(k); return v !== k ? v : (KG.CUR_NAMES[c] || c); }
function newIdem() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
function errText(e) {
  var m = (e && e.message) || String(e);
  var k = 'err.' + m; if (t(k) !== k) return t(k);
  var r = /^الحقل مطلوب: (\w+)/.exec(m); if (r) return t('err.required') + (t('f.' + r[1]) !== 'f.' + r[1] ? ': ' + t('f.' + r[1]) : '');
  if (/^النص طويل/.test(m)) return t('err.too_long');
  if (/^رقم الجوال غير صحيح/.test(m)) return t('err.bad_phone');
  return m;
}
function me() { return S.st && S.st.me; }
function approved() { return !!(me() && me().approved); }
function pub() { var p = (S.st && S.st.public) || S.pub; if (p && p !== S._curSynced) { S._curSynced = p; syncCur(p); } return p || { rates: [], commRules: [], branches: [], agents: [], history: [], features: {} }; }
function toast(msg, bad) { var el = document.getElementById('toast'); el.innerHTML = '<div class="toast' + (bad ? ' bad' : '') + '" role="status">' + esc(msg) + '</div>'; clearTimeout(toast.t); toast.t = setTimeout(function () { el.innerHTML = ''; }, 3800); }
function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
function phoneOf(prefix) { var c = val(prefix + '-cc'), n = val(prefix + '-n').replace(/[^\d٠-٩]/g, '').replace(/^0+/, ''); return n ? c + n : ''; }
/* القمرية: نافذة صنعاء نصف الدائرية بزجاجها الملوّن وإطارها الجصّي */
var ARCH = null;
function archSvg() {
  if (ARCH) return ARCH;
  var cx = 150, cy = 152, C = ['#B8323A', '#E2A23B', '#2F8F64', '#2F6FB5', '#E2A23B', '#2F8F64', '#B8323A', '#2F6FB5', '#E2A23B'];
  function pt(r, a) { var t = a * Math.PI / 180; return (cx + r * Math.cos(t)).toFixed(1) + ' ' + (cy + r * Math.sin(t)).toFixed(1); }
  function ring(r1, r2, n, off) {
    var out = '';
    for (var i = 0; i < n; i++) {
      var a1 = 180 + i * 180 / n, a2 = 180 + (i + 1) * 180 / n;
      out += '<path class="pane" d="M' + pt(r1, a1) + ' L' + pt(r2, a1) + ' A' + r2 + ' ' + r2 + ' 0 0 1 ' + pt(r2, a2) + ' L' + pt(r1, a2) + ' A' + r1 + ' ' + r1 + ' 0 0 0 ' + pt(r1, a1) + ' Z" fill="' + C[(i + off) % C.length] + '" opacity=".92"/>';
    }
    return out;
  }
  ARCH = '<svg class="glass" viewBox="0 0 300 152" aria-hidden="true"><g stroke="#F3EEE3" stroke-width="3.2" stroke-linejoin="round">' + ring(96, 140, 9, 0) + ring(50, 96, 5, 3) +
    '<path d="M' + pt(50, 180) + ' A50 50 0 0 1 ' + pt(50, 360) + ' Z" fill="#F3EEE3"/></g>' +
    '<g stroke="#C9A24A" stroke-width="1.6" fill="none">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) { var a = 180 + (i + 0.5) * 180 / 7; return '<path d="M' + pt(10, a) + ' L' + pt(42, a) + '"/>'; }).join('') + '</g>' +
    '<circle cx="150" cy="152" r="9" fill="#C9A24A"/></svg>';
  return ARCH;
}
function archBlock(small) { return '<div class="arch' + (small ? ' small' : '') + '">' + archSvg() + '<img src="/app/logo-mark.png" alt="' + esc(t('brand')) + '"></div>'; }
function icon(n) { return '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><use href="#i-' + n + '"/></svg>'; }

/* ---------- الخادم ---------- */
async function api(url, body) {
  var r;
  try { r = await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json', 'X-KG': '1' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store' }); }
  catch (e) { throw new Error('offline'); }
  var d = {}; try { d = await r.json(); } catch (e) {}
  if (r.status === 401 && S.view !== 'login' && url.indexOf('/app/api/state') < 0 && url.indexOf('/app/api/login') < 0 && url.indexOf('/app/api/pin') < 0 && url.indexOf('register') < 0) { sessionEnded(); }
  if (!r.ok) throw Object.assign(new Error(d.error || 'error'), { status: r.status, data: d });
  return d;
}
async function act(type, payload, idem) {
  var r = await api('/app/api/action', { type: type, payload: payload || {}, idem: idem });
  if (!r.quiet) haptic();
  await loadState(true);
  return r;
}
function syncCur(p) { if (p && p.currencies) KG.setCurrencies(p.currencies); }
async function loadPublic() { try { S.pub = await api('/app/api/public'); syncCur(S.pub); try { localStorage.setItem('kg-c-pub', JSON.stringify(S.pub)); } catch (e) {} } catch (e) { try { S.pub = JSON.parse(localStorage.getItem('kg-c-pub')); S.offline = true; } catch (e2) {} } }
var loading = null;
async function loadState(silent) {
  if (loading) return loading;
  loading = (async function () {
    try {
      var r = await fetch('/app/api/state', { credentials: 'same-origin', cache: 'no-store' });
      if (r.status === 401) { S.st = null; stopEvents(); return false; }
      S.st = await r.json(); S.offline = false; S.savedAt = new Date().toISOString();
      if (S.st.me.lang && S.st.me.lang !== S.lang && !S._langSynced) { S._langSynced = true; }
      try { localStorage.setItem('kg-c-state', JSON.stringify({ st: S.st, at: S.savedAt })); } catch (e) {}
      startEvents();
      return true;
    } catch (e) {
      try { var c = JSON.parse(localStorage.getItem('kg-c-state')); if (c && c.st) { S.st = c.st; S.savedAt = c.at; S.offline = true; return true; } } catch (e2) {}
      S.offline = true; return false;
    } finally { if (!silent) render(); else { render(); refreshModal(); } }
  })();
  try { return await loading; } finally { loading = null; }
}
var es = null;
function startEvents() {
  if (es) return;
  es = new EventSource('/app/api/events');
  es.addEventListener('change', function () { clearTimeout(startEvents.d); startEvents.d = setTimeout(function () { loadState(true); }, 200); });
  es.onerror = function () { if (es && es.readyState === 2) { es = null; } };
}
function stopEvents() { if (es) { es.close(); es = null; } }
async function sessionEnded() {
  stopEvents(); S.st = null;
  try { S.device = await api('/app/api/device', {}); } catch (e) { S.device = null; }
  go(S.device && S.device.pin ? 'pin' : 'login');
}

/* ---------- التنقل ---------- */
var PUBLIC_VIEWS = ['welcome', 'login', 'register', 'pin', 'forgot', 'rates', 'inquiry', 'branches'];
function go(v, keep) {
  if (!keep) S.form = {};
  S.view = v; closeModal();
  try { history.replaceState(null, '', '#' + v); } catch (e) {}
  render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', function () { var v = location.hash.slice(1); if (v && v !== S.view && VIEWS[v]) { S.view = v; render(); } });

/* ======================================================================
 * الرسم
 * ====================================================================== */
function render() {
  document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.className = S.theme === 'light' ? 'light' : '';
  var v = S.view;
  if (!S.st && PUBLIC_VIEWS.indexOf(v) < 0) v = S.view = 'welcome';
  if (S.st && (v === 'welcome' || v === 'login' || v === 'register' && S.reg.step < 3 || v === 'pin' || v === 'forgot')) v = S.view = 'home';
  var body = (VIEWS[v] || VIEWS.welcome)();
  var nav = S.st && NAV_VIEWS.indexOf(v) >= 0;
  var entering = S._lastView !== v; S._lastView = v;
  document.getElementById('root').innerHTML = (S.offline ? '<div class="offline">' + esc(t('offline_banner', { at: S.savedAt ? fmtDate(S.savedAt) : '—' })) + '</div>' : '') +
    '<main class="screen' + (nav ? ' withnav' : '') + (entering ? ' enter' : '') + '">' + body + '</main>' + (nav ? bottomNav(v) : '');
  afterRender(v);
}
var NAV_VIEWS = ['home', 'account', 'transfer', 'rates', 'chat', 'withdraw', 'exchange', 'inquiry', 'profile', 'notes', 'branches', 'requests', 'kyc'];
function bottomNav(v) {
  var unreadChat = ((S.st && S.st.chats) || []).some(function (c) { return c.messages.some(function (m) { return m.sender !== 'c' && !m.readAt; }); });
  var items = [['home', 'home', t('nav.home')], ['account', 'doc', t('nav.account')], ['transfer', 'swap', t('nav.transfer')], ['rates', 'chart', t('nav.rates')], ['chat', 'chat', t('nav.chat')]];
  return '<nav class="bnav" aria-label="' + esc(t('nav.label')) + '">' + items.map(function (x) {
    var fab = x[0] === 'transfer';
    return '<button data-go="' + x[0] + '" class="' + (fab ? 'fab ' : '') + (v === x[0] ? 'on' : '') + '"' + (v === x[0] ? ' aria-current="page"' : '') + '>' + (fab ? '<i class="fabc">' + icon(x[1]) + '</i>' : icon(x[1])) + '<span>' + esc(x[2]) + '</span>' + (x[0] === 'chat' && unreadChat ? '<i class="dot"></i>' : '') + '</button>';
  }).join('') + '</nav>';
}
function back(to) { return '<button class="back" data-go="' + (to || (S.st ? 'home' : 'welcome')) + '" aria-label="' + esc(t('back')) + '">' + icon('back') + '</button>'; }
function header(title, to, extra) { return '<header class="hd">' + back(to) + '<h1>' + esc(title) + '</h1>' + (extra || '') + '</header>'; }

var VIEWS = {};

/* ---------- الترحيب ---------- */
VIEWS.welcome = function () {
  return '<div class="welcome">' + topSwitches() +
    archBlock() +
    '<h1 class="big">' + esc(t('w.title')) + '</h1><p class="muted">' + esc(t('w.sub')) + '</p>' +
    '<ul class="feat"><li>' + icon('doc') + esc(t('w.f1')) + '</li><li>' + icon('swap') + esc(t('w.f2')) + '</li><li>' + icon('search') + esc(t('w.f3')) + '</li></ul>' +
    '<div class="publinks"><button class="chipbtn" data-go="rates">' + icon('chart') + esc(t('nav.rates')) + '</button><button class="chipbtn" data-go="inquiry">' + icon('search') + esc(t('inq.title')) + '</button><button class="chipbtn" data-go="branches">' + icon('pin') + esc(t('branches')) + '</button></div>' +
    '<div class="stack"><button class="btn gold block" data-go="register">' + esc(t('create_account')) + '</button><button class="btn ghost block" data-act="toLogin">' + esc(t('login')) + '</button></div></div>';
};
function topSwitches() {
  return '<div class="switches"><div class="langs" role="group" aria-label="Language">' + [['ar', 'العربية'], ['en', 'English'], ['ru', 'Русский']].map(function (l) { return '<button data-lang="' + l[0] + '" class="' + (S.lang === l[0] ? 'on' : '') + '" aria-pressed="' + (S.lang === l[0]) + '">' + l[1] + '</button>'; }).join('') + '</div>' +
    '<button class="chipbtn" data-act="theme">' + icon(S.theme === 'light' ? 'moon' : 'sun') + esc(S.theme === 'light' ? t('dark_mode') : t('light_mode')) + '</button></div>';
}

/* ---------- الدخول ---------- */
function phoneField(prefix, label, value) {
  var cc = '+967', n = '';
  if (value) { var m = CODES.find(function (c) { return value.indexOf(c[0]) === 0; }); if (m) { cc = m[0]; n = value.slice(m[0].length); } }
  return '<div class="field"><label for="' + prefix + '-n">' + esc(label) + '</label><div class="phone" dir="ltr"><select id="' + prefix + '-cc" aria-label="' + esc(t('country_code')) + '">' + CODES.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === cc ? ' selected' : '') + '>' + c[0] + '</option>'; }).join('') + '</select><input id="' + prefix + '-n" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="7XX XXX XXX" value="' + esc(n) + '"></div></div>';
}
VIEWS.login = function () {
  return header(t('login'), 'welcome') + archBlock(true) + '<p class="muted center">' + esc(t('login.sub')) + '</p><form data-form="login" class="stack">' + phoneField('lg', t('phone'), S.form.phone) +
    '<div class="field"><label for="lg-p">' + esc(t('password')) + '</label><input id="lg-p" type="password" autocomplete="current-password"></div>' +
    '<button type="button" class="link" data-go="forgot">' + esc(t('forgot')) + '</button><div id="err"></div><button class="btn gold block" type="submit">' + esc(t('enter')) + '</button>' +
    (S.device && S.device.pin ? '<button type="button" class="btn ghost block" data-go="pin">' + icon('lock') + esc(t('pin_login')) + '</button>' : '') + '</form>' +
    '<p class="center muted">' + esc(t('no_account')) + ' <button class="link" data-go="register">' + esc(t('create_account')) + '</button></p>';
};
VIEWS.pin = function () {
  var v = S.form.pin || '';
  return '<div class="pinscreen">' + archBlock(true) + '<h1>' + esc(t('pin_hello', { name: (S.device && S.device.name) || '' })) + '</h1><p class="muted">' + esc(t('pin_enter')) + '</p>' +
    '<div class="pindots" aria-label="' + esc(t('pin')) + '">' + [0, 1, 2, 3].map(function (i) { return '<i class="' + (i < v.length ? 'on' : '') + '"></i>'; }).join('') + '</div><div id="err"></div>' +
    '<div class="keypad" dir="ltr">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(function (k) { return k ? '<button data-key="' + k + '" aria-label="' + (k === '⌫' ? esc(t('delete')) : k) + '">' + k + '</button>' : '<span></span>'; }).join('') + '</div>' +
    '<button class="link" data-act="pinToPassword">' + esc(t('use_password')) + '</button></div>';
};
VIEWS.forgot = function () {
  var f = S.form;
  if (!f.sent) return header(t('forgot'), 'login') + '<form data-form="forgot1" class="stack">' + phoneField('fg', t('phone')) + '<div id="err"></div><button class="btn gold block" type="submit">' + esc(t('send_code')) + '</button></form>';
  return header(t('forgot'), 'login') + '<p class="muted">' + esc(t(f.channel === 'sms' ? 'code_sent_sms' : 'code_sent_to', { phone: f.phone })) + '</p>' + (f.devCode ? devCodeNote(f.devCode) : '') + '<form data-form="forgot2" class="stack">' +
    '<div class="field"><label for="fg-c">' + esc(t('otp')) + '</label><input id="fg-c" inputmode="numeric" maxlength="6" autocomplete="one-time-code" class="otp" dir="ltr"></div>' +
    '<div class="field"><label for="fg-p">' + esc(t('new_password')) + '</label><input id="fg-p" type="password" autocomplete="new-password"><div class="hint">' + esc(t('pass_rule')) + '</div></div><div id="err"></div><button class="btn gold block" type="submit">' + esc(t('save')) + '</button>' + smsLink(f, 'forgotSms') + '</form>';
};
function smsLink(o, act) { return o.channel === 'sms' ? '' : '<button type="button" class="link" style="text-align:start" data-act="' + act + '">' + esc(t('no_whatsapp')) + '</button>'; }
async function regSend(el, channel) {
  el.disabled = true;
  try { var r = await api('/app/api/register/start', { name: S.reg.name, phone: S.reg.phone, password: S.reg.password, branch: S.reg.branch, terms: true, channel: channel }); S.reg.devCode = r.devCode; S.reg.channel = r.channel; toast(t(r.channel === 'sms' ? 'code_sent_sms_short' : 'code_resent')); render(); }
  catch (e) { showErr(e); el.disabled = false; }
}
function devCodeNote(c) { return '<div class="note">' + esc(t('dev_code')) + ' <b dir="ltr">' + esc(c) + '</b></div>'; }

/* ---------- إنشاء الحساب ---------- */
VIEWS.register = function () {
  var r = S.reg, st = r.step;
  var steps = '<ol class="steps3">' + [t('reg.s1'), t('reg.s2'), t('reg.s3')].map(function (x, i) { return '<li class="' + (i + 1 <= st ? 'on' : '') + '">' + (i + 1) + ' · ' + esc(x) + '</li>'; }).join('') + '</ol>';
  if (st === 1) return header(t('create_account'), 'welcome') + steps + '<form data-form="reg1" class="stack">' +
    '<div class="field"><label for="rg-name">' + esc(t('full_name')) + '</label><input id="rg-name" autocomplete="name" maxlength="80" value="' + esc(r.name || '') + '"></div>' + phoneField('rg', t('phone'), r.phone) +
    '<div class="field"><label for="rg-p">' + esc(t('password')) + '</label><input id="rg-p" type="password" autocomplete="new-password"><div class="hint">' + esc(t('pass_rule')) + '</div></div>' +
    '<div class="field"><label for="rg-b">' + esc(t('nearest_branch')) + '</label><select id="rg-b">' + BR.map(function (b) { return '<option value="' + b + '"' + (r.branch === b ? ' selected' : '') + '>' + esc(br(b)) + '</option>'; }).join('') + '</select></div>' +
    '<label class="check"><input type="checkbox" id="rg-t"' + (r.terms ? ' checked' : '') + '> <span>' + esc(t('agree')) + ' <button type="button" class="link" data-act="terms">' + esc(t('terms')) + '</button></span></label>' +
    '<div id="err"></div><button class="btn gold block" type="submit">' + esc(t('reg.next')) + '</button></form><p class="center muted">' + esc(t('have_account')) + ' <button class="link" data-act="toLogin">' + esc(t('login')) + '</button></p>';
  if (st === 2) return header(t('create_account'), 'welcome') + steps + '<p class="muted">' + esc(t(r.channel === 'sms' ? 'code_sent_sms' : 'code_sent_to', { phone: r.phone })) + '</p>' + (r.devCode ? devCodeNote(r.devCode) : '') +
    '<form data-form="reg2" class="stack"><div class="field"><label for="rg-c">' + esc(t('otp')) + '</label><input id="rg-c" inputmode="numeric" maxlength="6" autocomplete="one-time-code" class="otp" dir="ltr"></div><div id="err"></div>' +
    '<button class="btn gold block" type="submit">' + esc(t('verify')) + '</button><button type="button" class="link" data-act="regResend" id="resend">' + esc(t('resend')) + '</button>' + smsLink(r, 'regSms') + '<button type="button" class="link" data-act="regBack">' + esc(t('change_number')) + '</button></form>';
  return VIEWS.kyc(true);
};
VIEWS.kyc = function (inReg) {
  var k = (S.st && S.st.kyc) || {};
  var steps = inReg ? '<ol class="steps3">' + [t('reg.s1'), t('reg.s2'), t('reg.s3')].map(function (x, i) { return '<li class="on">' + (i + 1) + ' · ' + esc(x) + '</li>'; }).join('') + '</ol>' : '';
  if (k.status === 'submitted') return header(t('kyc.title'), 'home') + steps + '<div class="state-card">' + icon('clock') + '<h2>' + esc(t('kyc.waiting')) + '</h2><p class="muted">' + esc(t('kyc.waiting_sub')) + '</p></div><button class="btn gold block" data-go="home">' + esc(t('continue')) + '</button>';
  if (k.status === 'approved') return header(t('kyc.title'), 'home') + '<div class="state-card ok">' + icon('check') + '<h2>' + esc(t('kyc.approved')) + '</h2></div><button class="btn gold block" data-go="home">' + esc(t('continue')) + '</button>';
  var dt = S.form.docType || k.docType || 'id';
  function slot(f, title, sub, cap) {
    var done = k[f];
    return '<label class="upload' + (done ? ' done' : '') + '"><input type="file" accept="image/*" capture="' + cap + '" data-kyc="' + f + '" class="sr">' + icon(done ? 'check' : 'camera') + '<span><b>' + esc(title) + '</b><small>' + esc(done ? t('kyc.uploaded') : sub) + '</small></span></label>';
  }
  return header(t('kyc.title'), 'home') + steps + (k.status === 'rejected' ? '<div class="err">' + esc(t('kyc.rejected', { reason: k.reason || '' })) + '</div>' : '') +
    '<p class="muted">' + esc(t('kyc.sub')) + '</p><div class="seg" role="group">' + [['id', t('kyc.id')], ['passport', t('kyc.passport')]].map(function (x) { return '<button data-doctype="' + x[0] + '" class="' + (dt === x[0] ? 'on' : '') + '" aria-pressed="' + (dt === x[0]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>' +
    '<div class="stack">' + slot('front', dt === 'passport' ? t('kyc.passport_page') : t('kyc.front'), t('kyc.take_or_pick'), 'environment') + (dt === 'passport' ? '' : slot('back', t('kyc.back'), t('kyc.take_or_pick'), 'environment')) + slot('selfie', t('kyc.selfie'), t('kyc.selfie_sub'), 'user') + '</div>' +
    '<div id="err"></div><button class="btn gold block" data-act="kycSubmit">' + esc(t('kyc.submit')) + '</button>' + (inReg ? '<button class="link center" data-go="home">' + esc(t('later')) + '</button>' : '');
};

/* ---------- الرئيسية ---------- */
VIEWS.home = function () {
  var st = S.st, m = me(), unread = st.notes.filter(function (n) { return !n.read; }).length;
  var h = '<header class="homehd"><span class="mini"><img src="/app/logo-mark.png" alt=""></span><div class="grow"><span class="muted small">' + esc(new Date().getHours() < 12 ? t('good_morning') : t('good_evening')) + '</span><b>' + esc(m.name.split(' ').slice(0, 2).join(' ')) + '</b></div>' +
    '<button class="iconbtn" data-go="notes" aria-label="' + esc(t('notes')) + '">' + icon('bell') + (unread ? '<i class="badge">' + unread + '</i>' : '') + '</button><button class="iconbtn" data-go="profile" aria-label="' + esc(t('profile')) + '">' + icon('user') + '</button></header>';
  if (!m.approved) {
    var k = st.kyc.status;
    h += '<div class="banner"><b>' + esc(k === 'submitted' ? t('kyc.waiting') : t('pending_title')) + '</b><span>' + esc(k === 'submitted' ? t('kyc.waiting_sub') : k === 'rejected' ? t('kyc.rejected', { reason: st.kyc.reason || '' }) : t('pending_sub')) + '</span>' +
      (k !== 'submitted' ? '<button class="btn gold sm" data-go="kyc">' + esc(t('kyc.complete')) + '</button>' : '') + '</div>';
  }
  if (st.balances && Object.keys(st.balances).length) {
    var cs = Object.keys(st.balances);
    h += '<div class="notes" id="notes" aria-label="' + esc(t('my_balances')) + '">' + cs.map(function (c) {
      var b = st.balances[c];
      return '<button class="note-card' + (cs.length === 1 ? ' single' : '') + '" data-stmt="' + c + '" data-cur="' + c + '"><span class="lbl2">' + esc(t('available_in', { cur: curName(c) })) + '</span>' +
        '<span class="amt num" dir="ltr">' + esc(KG.fmtMoney(b.avail, c)) + '<small>' + c + '</small></span><span class="sub">' + (b.held ? '<span>' + esc(t('held')) + ' <span class="num" dir="ltr">' + esc(KG.fmtMoney(b.held, c)) + '</span></span>' : '<span>' + esc(t('statement')) + '</span>') + '</span><span class="seal" aria-hidden="true">KG</span></button>';
    }).join('') + '</div>' + (cs.length > 1 ? '<div class="dots" aria-hidden="true">' + cs.map(function (c, i) { return '<i class="' + (i ? '' : 'on') + '"></i>'; }).join('') + '</div>' : '');
  } else {
    var ru = pub().rates.find(function (r) { return r.currency === 'YER' && r.branch === '*'; });
    if (ru) h += '<button class="note-card single ratecard" data-go="rates" data-cur="YER"><span class="lbl2">' + esc(t('today_rate', { cur: curName('USD') })) + '</span><div class="two"><div><span class="lbl2">' + esc(t('buy')) + '</span><div class="r num">' + ru.buy + '</div></div><div><span class="lbl2">' + esc(t('sell')) + '</span><div class="r num">' + ru.sell + '</div></div></div><span class="sub">' + esc(t('rates.updated', { at: fmtDate(ru.updatedAt) })) + '</span><span class="seal" aria-hidden="true">YER</span></button>';
  }
  var acts = [['transfer', 'swap', t('nav.transfer')], ['withdraw', 'download', t('withdraw')]];
  if (st.balances) acts.push(['exchange', 'exchange', t('exchange')]);
  acts.push(['inquiry', 'search', t('inquiry')]);
  h += '<div class="quick">' + acts.map(function (a) { return '<button data-go="' + a[0] + '"><i>' + icon(a[1]) + '</i><span>' + esc(a[2]) + '</span></button>'; }).join('') + '</div>';
  var incoming = st.transfers.filter(function (x) { return x.direction === 'in' && x.status === 'ready'; });
  if (incoming.length && m.approved) h += '<div class="banner ok"><b>' + esc(t('incoming_ready', { n: incoming.length })) + '</b><button class="btn gold sm" data-go="withdraw">' + esc(t('withdraw')) + '</button></div>';
  var waitPay = st.requests.filter(function (r) { return r.status === 'awaiting_payment'; });
  waitPay.forEach(function (r) { h += '<button class="banner gold" data-req="' + r.id + '"><b>' + esc(t('pay_waiting', { no: r.no })) + '</b><span>' + esc(t('pay_waiting_sub')) + '</span></button>'; });
  h += '<div class="row sec"><h2>' + esc(t('last_ops')) + '</h2><button class="link" data-go="account">' + esc(st.balances ? t('statement') : t('see_all')) + '</button></div>' + activityList(6);
  return h;
};
function activityList(n) {
  var st = S.st, items = [];
  st.requests.forEach(function (r) { items.push({ at: r.createdAt, html: reqRow(r) }); });
  st.transfers.filter(function (x) { return x.direction === 'in'; }).forEach(function (x) { items.push({ at: x.createdAt, html: trRow(x) }); });
  if (st.movements) st.movements.filter(function (mv) { return !/حوالة صادرة|مصارفة/.test(mv.memo); }).forEach(function (mv) { items.push({ at: mv.at, html: '<div class="op">' + glyph(mv.amount > 0 ? 'download' : 'swap', mv.amount > 0 ? 'in' : 'out') + '<div class="grow"><b>' + esc(mv.amount > 0 ? t('mv.in') : t('mv.out')) + '</b><small><span>' + fmtDate(mv.at) + '</span></small></div><div class="end"><b class="' + (mv.amount > 0 ? 'pos' : '') + '">' + money(mv.amount, mv.currency, true) + '</b></div></div>' }); });
  items.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  items = items.slice(0, n || 100);
  if (!items.length) return '<div class="empty">' + esc(t('no_ops')) + '</div>';
  var groups = [], cur = null;
  items.forEach(function (i) { var k = dayLabel(i.at); if (!cur || cur.k !== k) { cur = { k: k, list: [] }; groups.push(cur); } cur.list.push(i.html); });
  return groups.map(function (g) { return '<div class="dayhead">' + esc(g.k) + '</div><div class="ops">' + g.list.join('') + '</div>'; }).join('');
}
var RS = { new: 'blue', awaiting_payment: 'gold', claimed: 'warn', in_progress: 'warn', waiting_customer: 'gold', awaiting_approval: 'purple', ready: 'blue', done: 'ok', rejected: 'bad', cancelled: 'mute', expired: 'mute' };
var TS = { ready: 'blue', processing: 'warn', on_hold: 'purple', paid: 'ok', cancelled: 'mute' };
function dayLabel(iso) {
  var d = new Date(iso), t0 = new Date(); t0.setHours(0, 0, 0, 0);
  var diff = Math.round((t0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (diff <= 0) return t('today'); if (diff === 1) return t('yesterday');
  return d.toLocaleDateString(loc(), { weekday: 'long', day: 'numeric', month: 'long' });
}
function haptic() { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} }
function glyph(n, cls) { return '<span class="glyph ' + (cls || '') + '">' + icon(n) + '</span>'; }
function pill(cls, txt) { return '<span class="pill ' + cls + '">' + esc(txt) + '</span>'; }
function reqTitle(r) {
  if (r.kind === 'transfer') return t('kind.transfer') + ' · ' + ctry(r.country) + (r.benName ? ' · ' + r.benName : '');
  if (r.kind === 'exchange') return t('kind.exchange') + ' ' + r.currency + ' → ' + r.to;
  if (r.kind === 'withdraw') return t('kind.withdraw') + ' · ' + ctry(r.country);
  return t('kind.' + r.kind);
}
function reqRow(r) {
  var amt = r.amount != null ? (r.kind === 'withdraw' ? money(r.amount, r.currency, true) : money(-(r.amount + (r.fee || 0)), r.currency)) : '';
  if (r.kind === 'exchange' && r.out != null) amt = money(r.out, r.to, true);
  var gl = { transfer: ['swap', 'out'], withdraw: ['download', 'in'], exchange: ['exchange', ''], register: ['user', ''], profile: ['user', ''] }[r.kind] || ['doc', ''];
  return '<button class="op" data-req="' + r.id + '">' + glyph(gl[0], gl[1]) + '<div class="grow"><b>' + esc(reqTitle(r)) + '</b><small><span>' + fmtDate(r.createdAt) + '</span><span>#' + r.no + '</span></small></div><div class="end">' + (amt ? '<b>' + amt + '</b>' : '') + pill(RS[r.status] || 'mute', t('rs.' + r.status)) + '</div></button>';
}
function trRow(x) {
  return '<button class="op" data-tr="' + x.id + '">' + glyph(x.direction === 'in' ? 'download' : 'swap', x.direction === 'in' ? 'in' : 'out') + '<div class="grow"><b>' + esc(x.direction === 'in' ? (x.senderName || t('tr.in')) : ctry(x.country)) + '</b><small><span>' + esc(x.direction === 'in' ? t('tr.in') : t('tr.out')) + '</span><span>' + fmtDate(x.createdAt) + '</span><span dir="ltr">' + esc(x.no) + '</span></small></div><div class="end"><b class="' + (x.direction === 'in' ? 'pos' : '') + '">' + money(x.direction === 'in' ? x.amount : -x.amount, x.currency, x.direction === 'in') + '</b>' + pill(TS[x.status] || 'mute', t('ts.' + x.status)) + '</div></button>';
}

/* ---------- الحساب: كشف الحساب أو الطلبات ---------- */
VIEWS.account = function () {
  var st = S.st;
  if (!st.balances) return '<header class="hd"><h1>' + esc(t('my_requests')) + '</h1></header>' + activityList(200);
  var cs = Object.keys(st.balances);
  if (!cs.length) return '<header class="hd"><h1>' + esc(t('statement')) + '</h1></header><div class="empty">' + esc(t('no_balances')) + '</div><h2 class="sec">' + esc(t('my_requests')) + '</h2>' + activityList(50);
  var c = S.stmtCur && cs.indexOf(S.stmtCur) >= 0 ? S.stmtCur : cs[0]; S.stmtCur = c;
  var d = S.stmt && S.stmt.cur === c ? S.stmt.data : null;
  if (!d && !(S.stmt && S.stmt.loading === c)) loadStmt(c);
  var h = '<header class="hd"><h1>' + esc(t('statement')) + '</h1></header><div class="tabs" role="tablist">' + cs.map(function (x) { return '<button role="tab" data-cur="' + x + '" class="' + (x === c ? 'on' : '') + '" aria-selected="' + (x === c) + '">' + x + '</button>'; }).join('') + '</div>';
  var b = st.balances[c];
  h += '<div class="card"><span class="muted small">' + esc(t('current_balance')) + '</span><div class="huge num" dir="ltr">' + esc(KG.fmtMoney(b.avail, c)) + ' <small>' + c + '</small></div>' + (b.held ? '<div class="muted small">' + esc(t('held')) + ' ' + money(b.held, c) + '</div>' : '') +
    (d ? '<div class="two"><div><span class="muted small">' + esc(t('in_month')) + '</span><b class="pos">' + money(d.totalIn, c, true) + '</b></div><div><span class="muted small">' + esc(t('out_month')) + '</span><b>' + money(-d.totalOut, c) + '</b></div></div>' : '') + '</div>';
  h += '<div class="row sec"><span class="muted small">' + esc(t('this_month')) + '</span><button class="link" data-act="stmtPdf">' + icon('doc') + esc(t('export_pdf')) + '</button></div>';
  if (!d) return h + '<div class="empty">' + esc(t('loading')) + '</div>';
  h += d.rows.length ? '<div class="ops">' + d.rows.slice().reverse().map(function (x) { return '<div class="op"><div class="grow"><b>' + esc(x.memo) + '</b><small>' + fmtDate(x.at) + ' · ' + esc(t('ref')) + ' ' + x.journal + '</small></div><div class="end"><b class="' + (x.amount > 0 ? 'pos' : '') + '">' + money(x.amount, c, true) + '</b><small class="num" dir="ltr">' + esc(KG.fmtMoney(x.balance, c)) + '</small></div></div>'; }).join('') + '</div>' : '<div class="empty">' + esc(t('no_ops')) + '</div>';
  return h + '<h2 class="sec">' + esc(t('my_requests')) + '</h2>' + activityList(20);
};
function loadStmt(c) {
  S.stmt = { cur: c, loading: c };
  var from = new Date(); from.setDate(1); from.setHours(0, 0, 0, 0);
  api('/app/api/statement?currency=' + c + '&from=' + encodeURIComponent(from.toISOString())).then(function (d) { S.stmt = { cur: c, data: d }; render(); }, function () { S.stmt = { cur: c, data: { rows: [], totalIn: 0, totalOut: 0 } }; render(); });
}
VIEWS.requests = function () { return header(t('my_requests')) + activityList(200); };

/* ---------- طلب تحويل ---------- */
function countries() {
  var set = {}, p = pub();
  p.commRules.forEach(function (r) { if (r.country !== '*') set[r.country] = 1; });
  p.agents.forEach(function (a) { if (a.country) set[a.country] = 1; });
  BR.forEach(function (b) { set[BR_COUNTRY[b]] = 1; });
  if (p.commRules.some(function (r) { return r.country === '*'; })) ['اليمن', 'روسيا', 'تركيا', 'ألمانيا', 'السعودية', 'الإمارات', 'مصر', 'الأردن', 'الصين', 'أمريكا'].forEach(function (c) { set[c] = 1; });
  return Object.keys(set);
}
function fromCountry() { var m = me(); return (m && BR_COUNTRY[m.branch]) || S.form.cfrom || BR_COUNTRY[BR[0]]; }
function feeFor(country, pk, c, amount, from) {
  var method = pk === 'bank' ? 'bank' : 'cash', fc = from || fromCountry();
  var rules = pub().commRules.filter(function (r) { var rf = r.from_country || '*'; return r.currency === c && (rf === fc || rf === '*') && (r.country === country || r.country === '*') && (r.method === method || r.method === '*') && amount >= r.min_amt && (r.max_amt == null || amount <= r.max_amt); });
  var score = function (r) { return ((r.from_country || '*') !== '*') * 4 + (r.country !== '*') * 2 + (r.method !== '*'); };
  rules.sort(function (a, b) { return (score(b) - score(a)) || b.min_amt - a.min_amt; });
  var r = rules[0]; return r ? Math.max(r.min_fee, r.fixed + Math.round(amount * r.pct / 100)) : null;
}
VIEWS.transfer = function () {
  var st = S.st, f = S.form;
  if (!approved()) return '<header class="hd"><h1>' + esc(t('transfer.title')) + '</h1></header>' + needApproval();
  if (f.done) return transferDone(f.done);
  var cs = countries(), country = f.country || cs[0] || '', bens = st.beneficiaries;
  var pk = f.pk || 'branch', cur = f.cur || 'USD', src = f.src || 'cash';
  var brs = BR.filter(function (b) { return BR_COUNTRY[b] === country; });
  var ags = pub().agents.filter(function (a) { return a.country === country; });
  if (pk === 'branch' && !brs.length) pk = ags.length ? 'agent' : 'bank';
  var h = '<header class="hd"><h1>' + esc(t('transfer.title')) + '</h1></header><div class="stack">' +
    '<div class="field"><label for="tf-country">' + esc(t('country')) + '</label><select id="tf-country" data-f="country">' + cs.map(function (c) { return '<option value="' + esc(c) + '"' + (c === country ? ' selected' : '') + '>' + esc(ctry(c)) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><div class="row"><label for="tf-ben">' + esc(t('beneficiary')) + '</label><button class="link" data-act="newBen">+ ' + esc(t('new_ben')) + '</button></div>' +
    (bens.length && !f.newBen ? '<select id="tf-ben" data-f="ben">' + bens.map(function (b) { return '<option value="' + b.id + '"' + (f.ben === b.id ? ' selected' : '') + '>' + esc(b.name + (b.country ? ' · ' + ctry(b.country) : '')) + ' · ' + esc(t('saved')) + '</option>'; }).join('') + '</select>' :
      '<input id="tf-bname" placeholder="' + esc(t('ben_full_name')) + '" maxlength="80" value="' + esc(f.bname || '') + '" data-f="bname"><input id="tf-bphone" type="tel" dir="ltr" placeholder="+90…" value="' + esc(f.bphone || '') + '" data-f="bphone" style="margin-top:8px"><label class="check"><input type="checkbox" id="tf-save"' + (f.save !== false ? ' checked' : '') + '> ' + esc(t('save_ben')) + '</label>') + '</div>' +
    '<div class="field"><label for="tf-amt">' + esc(t('amount')) + '</label><div class="amount" dir="ltr"><input id="tf-amt" inputmode="decimal" value="' + esc(f.amt || '') + '" data-f="amt" placeholder="0.00"><select id="tf-cur" data-f="cur" aria-label="' + esc(t('currency')) + '">' + CUR.filter(function (c) { return pub().commRules.some(function (r) { return r.currency === c; }); }).map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' +
    (st.balances ? '<div class="hint">' + esc(t('from_balance_hint', { cur: curName(cur), bal: KG.fmtMoney(st.balances[cur] ? st.balances[cur].avail : 0, cur) })) + '</div>' : '') + '</div>' +
    '<div class="field"><span class="lbl">' + esc(t('delivery')) + '</span><div class="seg">' + [['branch', t('pk.branch'), brs.length], ['agent', t('pk.agent'), ags.length], ['bank', t('pk.bank'), 1]].filter(function (x) { return x[2]; }).map(function (x) { return '<button data-pk="' + x[0] + '" class="' + (pk === x[0] ? 'on' : '') + '" aria-pressed="' + (pk === x[0]) + '">' + esc(x[1]) + '</button>'; }).join('') + '</div></div>';
  if (pk === 'branch') h += '<div class="field"><label for="tf-pb">' + esc(t('pickup_branch')) + '</label><select id="tf-pb" data-f="pb">' + brs.map(function (b) { return '<option value="' + b + '"' + (f.pb === b ? ' selected' : '') + '>' + esc(br(b)) + '</option>'; }).join('') + '</select></div>';
  if (pk === 'agent') h += '<div class="field"><label for="tf-pa">' + esc(t('pickup_agent')) + '</label><select id="tf-pa" data-f="pa">' + ags.map(function (a) { return '<option value="' + a.id + '"' + (f.pa === a.id ? ' selected' : '') + '>' + esc(a.name + (a.city ? ' · ' + a.city : '')) + '</option>'; }).join('') + '</select></div>';
  if (pk === 'bank') h += '<div class="field"><label for="tf-bank">' + esc(t('ben_bank')) + '</label><textarea id="tf-bank" data-f="bank" placeholder="' + esc(t('ben_bank_ph')) + '">' + esc(f.bank || '') + '</textarea></div>';
  if (st.balances) h += '<div class="field"><span class="lbl">' + esc(t('pay_source')) + '</span><div class="seg"><button data-src="cash" class="' + (src === 'cash' ? 'on' : '') + '">' + esc(t('src.cash')) + '</button><button data-src="balance" class="' + (src === 'balance' ? 'on' : '') + '">' + esc(t('src.balance')) + '</button></div></div>';
  h += '<div class="field"><label for="tf-purpose">' + esc(t('purpose')) + '</label><input id="tf-purpose" maxlength="120" data-f="purpose" value="' + esc(f.purpose || '') + '" placeholder="' + esc(t('purpose_ph')) + '"></div>';
  var amt = KG.toMinor(f.amt, cur), fee = amt ? feeFor(country, pk, cur, amt) : null;
  h += '<div class="summary"><div><span>' + esc(t('fee')) + '</span><b>' + (fee != null ? money(fee, cur) : amt ? esc(t('no_fee_rule')) : '—') + '</b></div><div><span>' + esc(t('receives')) + '</span><b class="pos">' + (amt ? money(amt, cur) : '—') + '</b></div>' +
    '<div><span>' + esc(t('expected_time')) + '</span><b>' + esc(pk === 'bank' ? pub().expected.bank : pub().expected.cash) + '</b></div><hr><div class="tot"><span>' + esc(src === 'balance' ? t('total_debited') : t('total_pay')) + '</span><b>' + (amt && fee != null ? money(amt + fee, cur) : '—') + '</b></div></div>' +
    (src === 'cash' ? '<p class="hint">' + esc(t('cash_flow_hint', { h: pub().cashPayHours })) + '</p>' : '') +
    '<div id="err"></div><button class="btn gold block" data-act="sendTransfer">' + esc(t('send_request')) + '</button></div>';
  S.form.country = country; S.form.pk = pk; S.form.cur = cur; S.form.src = src;
  return h;
};
function needApproval() { return '<div class="state-card">' + icon('lock') + '<h2>' + esc(t('pending_title')) + '</h2><p class="muted">' + esc(t('pending_sub')) + '</p>' + (S.st.kyc.status !== 'submitted' ? '<button class="btn gold" data-go="kyc">' + esc(t('kyc.complete')) + '</button>' : '') + '</div>'; }
function transferDone(d) {
  var r = S.st.requests.find(function (x) { return x.id === d.id; }) || {};
  if (d.payCode) return '<header class="hd"><h1>' + esc(t('req_sent')) + '</h1></header><div class="state-card ok">' + icon('check') + '<h2>' + esc(t('pay_at_branch')) + '</h2><p class="muted">' + esc(t('pay_at_branch_sub')) + '</p>' +
    '<div class="qr">' + KGQR.svg('KGP:' + d.no + ':' + d.payCode, 200) + '</div><div class="code" dir="ltr">' + esc(d.payCode) + '</div><p class="muted small">' + esc(t('req_no')) + ' #' + d.no + (r.payExpires ? ' · ' + esc(t('valid_until', { at: fmtDate(r.payExpires) })) : '') + '</p></div>' +
    '<button class="btn gold block" data-go="home">' + esc(t('done')) + '</button>';
  return '<header class="hd"><h1>' + esc(t('req_sent')) + '</h1></header><div class="state-card ok">' + icon('check') + '<h2>' + esc(t('req_sent_sub', { no: d.no })) + '</h2><p class="muted">' + esc(t('notify_hint')) + '</p></div><button class="btn gold block" data-go="home">' + esc(t('done')) + '</button>';
}

/* ---------- سحب حوالة ---------- */
VIEWS.withdraw = function () {
  if (!approved()) return header(t('withdraw')) + needApproval();
  var st = S.st, f = S.form;
  var list = st.transfers.filter(function (x) { return x.direction === 'in' && x.status === 'ready'; });
  var sel = list.find(function (x) { return x.id === f.tr; }) || (f.no ? list.find(function (x) { return x.no === f.no.toUpperCase(); }) : null) || (list.length === 1 ? list[0] : null);
  var h = header(t('withdraw')) + '<div class="field"><label for="wd-no">' + esc(t('transfer_no')) + '</label><div class="amount" dir="ltr"><input id="wd-no" value="' + esc(f.no || '') + '" placeholder="KG-…"><button class="btn sm" data-act="wdFind">' + esc(t('search')) + '</button></div></div>';
  if (!sel && list.length > 1) h += '<div class="ops">' + list.map(function (x) { return '<button class="op" data-wd="' + x.id + '"><div class="grow"><b>' + esc(x.senderName || '') + '</b><small dir="ltr">' + esc(x.no) + '</small></div><div class="end"><b class="pos">' + money(x.amount, x.currency) + '</b></div></button>'; }).join('') + '</div>';
  if (!sel && !list.length) h += '<div class="empty">' + esc(t('no_incoming')) + '</div>';
  if (!sel) return h;
  var pending = st.requests.find(function (r) { return r.kind === 'withdraw' && r.transferNo === sel.no && ['new', 'claimed', 'in_progress', 'ready', 'waiting_customer'].indexOf(r.status) >= 0; });
  var place = sel.payoutKind === 'branch' ? t('pk.branch_at', { b: br(sel.payoutBranch) }) : sel.payoutKind === 'agent' ? t('pk.agent_at', { a: sel.payoutAgent || '' }) : t('pk.bank');
  var branchInfo = sel.payoutKind === 'branch' ? (pub().branches.find(function (b) { return b.name === sel.payoutBranch; }) || {}) : {};
  h += '<div class="card"><span class="muted small">' + esc(t('incoming_ready_one')) + '</span><div class="huge num" dir="ltr">' + esc(KG.fmtMoney(sel.amount, sel.currency)) + ' <small>' + sel.currency + '</small></div>' +
    '<dl class="kv"><dt>' + esc(t('sender')) + '</dt><dd>' + esc(sel.senderName || '—') + '</dd><dt>' + esc(t('sent_on')) + '</dt><dd>' + fmtDate(sel.createdAt, false) + '</dd><dt>' + esc(t('pickup_at')) + '</dt><dd>' + esc(place) + (branchInfo.address ? '<small>' + esc(branchInfo.address) + '</small>' : '') + '</dd></dl></div>';
  var mode = f.mode || 'cash';
  if (sel.code) h += '<div class="card center"><b>' + esc(t('show_at_pickup')) + '</b><div class="qr">' + KGQR.svg('KG:' + sel.no + ':' + sel.code, 190) + '</div><div class="code" dir="ltr">' + esc(sel.code) + '</div><p class="muted small">' + esc(t('id_required')) + '</p></div>';
  if (pending) return h + '<div class="banner">' + pill(RS[pending.status], t('rs.' + pending.status)) + ' <span>' + esc(pending.status === 'ready' ? t('withdraw_ready_sub') : t('withdraw_sent_sub')) + '</span></div>';
  h += '<div class="field"><span class="lbl">' + esc(t('receive_how')) + '</span><div class="seg"><button data-mode="cash" class="' + (mode === 'cash' ? 'on' : '') + '">' + esc(t('mode.cash')) + '</button>' + (st.balances ? '<button data-mode="account" class="' + (mode === 'account' ? 'on' : '') + '">' + esc(t('mode.account')) + '</button>' : '') + '</div>' +
    '<div class="hint">' + esc(mode === 'account' ? t('mode.account_hint', { cur: curName(sel.currency) }) : t('mode.cash_hint')) + '</div></div>' +
    (mode === 'cash' ? '<div class="field"><label for="wd-when">' + esc(t('suggested_time')) + '</label><input id="wd-when" maxlength="40" placeholder="' + esc(t('suggested_time_ph')) + '"></div>' : '') +
    '<div id="err"></div><button class="btn gold block" data-act="sendWithdraw" data-id="' + sel.id + '">' + esc(t('send_withdraw')) + '</button>';
  S.form.tr = sel.id;
  return h;
};

/* ---------- المصارفة ---------- */
VIEWS.exchange = function () {
  var st = S.st, f = S.form;
  if (!st.balances) return header(t('exchange')) + '<div class="empty">' + esc(t('balances_off')) + '</div>';
  var cs = Object.keys(st.balances); var from = f.from || cs[0] || 'SAR', to = f.to || (from === 'USD' ? 'SAR' : 'USD');
  var q = S.quote;
  var h = header(t('exchange.title')) + '<div class="stack"><div class="field"><label for="ex-from">' + esc(t('from_account')) + '</label><div class="amount" dir="ltr"><select id="ex-from" data-f="from">' + CUR.map(function (c) { return '<option' + (c === from ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select><span class="bal-inline">' + esc(t('balance')) + ' ' + esc(KG.fmtMoney(st.balances[from] ? st.balances[from].avail : 0, from)) + '</span></div></div>' +
    '<div class="field"><label for="ex-amt">' + esc(t('amount')) + '</label><input id="ex-amt" inputmode="decimal" dir="ltr" data-f="amt" value="' + esc(f.amt || '') + '"></div>' +
    '<div class="field"><label for="ex-to">' + esc(t('to_account')) + '</label><div class="amount" dir="ltr"><select id="ex-to" data-f="to">' + CUR.filter(function (c) { return c !== from; }).map(function (c) { return '<option' + (c === to ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select><span class="bal-inline">' + esc(t('balance')) + ' ' + esc(KG.fmtMoney(st.balances[to] ? st.balances[to].avail : 0, to)) + '</span></div></div>';
  if (q && q.from === from && q.to === to) {
    var left = Math.max(0, Math.round((new Date(q.expiresAt) - Date.now()) / 1000));
    h += '<div class="summary"><div><span>' + esc(t('rate')) + '</span><b dir="ltr">1 ' + from + ' = ' + (+Number(q.rate).toPrecision(6)) + ' ' + to + '</b></div><div><span>' + esc(t('you_get')) + '</span><b class="pos">' + money(q.out, to) + '</b></div><div><span>' + esc(t('fee')) + '</span><b>' + esc(t('no_fee')) + '</b></div>' +
      '<div class="timer' + (left < 10 ? ' hot' : '') + '"><span>' + esc(t('rate_locked')) + '</span><b dir="ltr" id="ex-left">00:' + ('0' + left).slice(-2) + '</b></div></div><p class="hint">' + esc(q.overCap ? t('over_cap_hint') : t('rate_refresh_hint')) + '</p>' +
      '<div id="err"></div><button class="btn gold block" data-act="exConfirm"' + (left ? '' : ' disabled') + '>' + esc(t('confirm_exchange')) + '</button>';
  } else h += '<div id="err"></div><button class="btn gold block" data-act="exQuote">' + esc(t('get_rate')) + '</button>';
  S.form.from = from; S.form.to = to;
  return h + '</div>';
};

/* ---------- الاستعلام ---------- */
VIEWS.inquiry = function () {
  var f = S.form, st = S.st;
  var h = header(t('inq.title'), st ? 'home' : 'welcome') + '<form data-form="inq" class="stack"><div class="field"><label for="iq-no">' + esc(t('transfer_no')) + '</label><input id="iq-no" dir="ltr" placeholder="KG-2612-10007" value="' + esc(f.no || '') + '"></div>' +
    (st ? '' : phoneField('iq', t('inq.phone'))) + '<div id="err"></div><button class="btn gold block" type="submit">' + esc(t('inq.go')) + '</button></form>';
  if (st && f.found) {
    var x = st.transfers.find(function (y) { return y.no === f.found; });
    if (x) h += transferDetail(x);
  } else if (st && !f.no && st.transfers.length) h += '<h2 class="sec">' + esc(t('my_transfers')) + '</h2><div class="ops">' + st.transfers.slice(0, 20).map(trRow).join('') + '</div>';
  if (S.inq) h += '<div class="card"><div class="row"><b dir="ltr">' + esc(S.inq.no) + '</b>' + pill(TS[S.inq.status] || 'mute', t('ts.' + S.inq.status)) + '</div><p class="muted">' + esc(t('destination')) + ': ' + esc(ctry(S.inq.country)) + '</p><p class="hint">' + esc(t('inq.public_note')) + '</p></div>';
  return h;
};
function transferDetail(x) {
  var stages = [[t('st.received'), x.createdAt, true], [x.status === 'processing' ? t('st.processing') : t('st.ready'), x.status !== 'cancelled' ? x.createdAt : null, x.status !== 'cancelled'], [x.status === 'cancelled' ? t('ts.cancelled') : t('st.delivered'), x.paidAt, x.status === 'paid' || x.status === 'cancelled']];
  var dest = x.payoutKind === 'branch' ? t('pk.branch_at', { b: br(x.payoutBranch) }) : x.payoutKind === 'agent' ? t('pk.agent_at', { a: x.payoutAgent || '' }) : t('pk.bank');
  return '<div class="card"><div class="row"><b class="num">' + money(x.amount, x.currency) + '</b>' + pill(TS[x.status] || 'mute', t('ts.' + x.status)) + '</div><dl class="kv"><dt>' + esc(x.direction === 'in' ? t('sender') : t('beneficiary')) + '</dt><dd>' + esc(x.direction === 'in' ? x.senderName : x.benName) + '</dd><dt>' + esc(t('destination')) + '</dt><dd>' + esc(ctry(x.country) + ' · ' + dest) + '</dd>' +
    (x.commission != null ? '<dt>' + esc(t('fee')) + '</dt><dd>' + money(x.commission, x.currency) + '</dd>' : '') + '</dl>' +
    '<h3>' + esc(t('stages')) + '</h3><ol class="timeline">' + stages.map(function (s) { return '<li class="' + (s[2] ? 'on' : '') + '"><b>' + esc(s[0]) + '</b><small>' + (s[1] ? fmtDate(s[1]) : esc(x.status === 'ready' ? t('st.waiting_ben') : t('st.pending'))) + '</small></li>'; }).join('') + '</ol>' +
    (x.code && x.direction === 'out' ? '<div class="codebox"><span>' + esc(t('pickup_code')) + '</span><b dir="ltr">' + esc(x.code) + '</b><small>' + esc(t('pickup_code_hint')) + '</small></div>' : '') +
    '<div class="row gap"><button class="btn ghost sm" data-act="shareReceipt" data-id="' + x.id + '">' + icon('share') + esc(t('share_receipt')) + '</button><button class="btn ghost sm" data-act="askAbout" data-id="' + x.id + '">' + icon('chat') + esc(t('ask_about')) + '</button></div></div>';
}

/* ---------- الأسعار ---------- */
VIEWS.rates = function () {
  var p = pub(), st = S.st;
  var rs = CUR.filter(function (c) { return c !== 'USD'; }).map(function (c) { return p.rates.find(function (r) { return r.currency === c && r.branch === '*'; }); }).filter(Boolean);
  var last = rs.reduce(function (m, r) { return !m || r.updatedAt > m ? r.updatedAt : m; }, null);
  var h = header(t('rates.title'), st ? 'home' : 'welcome') + '<p class="muted small">' + esc(t('rates.updated', { at: last ? fmtDate(last) : '—' })) + '</p>' +
    '<div class="rtable" role="table"><div class="rrow head" role="row"><span role="columnheader">' + esc(t('rates.vs_usd')) + '</span><span role="columnheader">' + esc(t('buy')) + '</span><span role="columnheader">' + esc(t('sell')) + '</span></div>' +
    (rs.length ? rs.map(function (r) { return '<div class="rrow" role="row"><span role="cell"><b>' + r.currency + '</b><small>' + esc(curName(r.currency)) + '</small></span><span role="cell" class="num">' + r.buy + '</span><span role="cell" class="num">' + r.sell + '</span></div>'; }).join('') : '<div class="empty">' + esc(t('no_rates')) + '</div>') + '</div>';
  h += chart30(p.history);
  if (st && approved()) h += '<button class="btn ghost block" data-act="alertM">' + icon('bell') + esc(t('alert_me')) + '</button>' + (st.alerts.filter(function (a) { return a.active; }).length ? '<div class="ops">' + st.alerts.filter(function (a) { return a.active; }).map(function (a) { return '<div class="op"><div class="grow"><b>' + a.currency + ' · ' + esc(t(a.side)) + ' ' + esc(a.direction === 'above' ? '≥' : '≤') + ' ' + a.target + '</b></div><button class="link" data-delalert="' + a.id + '">' + esc(t('delete')) + '</button></div>'; }).join('') + '</div>' : '');
  var f = S.form, cur = f.ccur || 'USD', cs = countries();
  var amt = KG.toMinor(f.camt, cur), fee = amt ? feeFor(f.cctry || cs[0], f.cpk || 'cash', cur, amt) : null;
  h += '<h2 class="sec">' + esc(t('calc')) + '</h2><div class="card">' + (me() ? '' : '<div class="field"><label for="cc-f">' + esc(t('from_country')) + '</label><select id="cc-f" data-f="cfrom">' + BR.map(function (b) { var c = BR_COUNTRY[b]; return '<option value="' + esc(c) + '"' + (c === fromCountry() ? ' selected' : '') + '>' + esc(ctry(c)) + '</option>'; }).join('') + '</select></div>') + '<div class="two"><div class="field"><label for="cc-c">' + esc(t('to_country')) + '</label><select id="cc-c" data-f="cctry">' + cs.map(function (c) { return '<option value="' + esc(c) + '"' + (c === f.cctry ? ' selected' : '') + '>' + esc(ctry(c)) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="cc-pk">' + esc(t('delivery')) + '</label><select id="cc-pk" data-f="cpk"><option value="cash"' + (f.cpk !== 'bank' ? ' selected' : '') + '>' + esc(t('pk.cash')) + '</option><option value="bank"' + (f.cpk === 'bank' ? ' selected' : '') + '>' + esc(t('pk.bank')) + '</option></select></div></div>' +
    '<div class="field"><label for="cc-a">' + esc(t('amount')) + '</label><div class="amount" dir="ltr"><input id="cc-a" inputmode="decimal" data-f="camt" value="' + esc(f.camt || '') + '"><select id="cc-cur" data-f="ccur">' + CUR.filter(function (c) { return p.commRules.some(function (r) { return r.currency === c; }); }).map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div></div>' +
    '<div class="summary flat"><div><span>' + esc(t('fee')) + '</span><b>' + (fee != null ? money(fee, cur) : amt ? esc(t('no_fee_rule')) : '—') + '</b></div><div><span>' + esc(t('receives')) + '</span><b class="pos">' + (amt ? money(amt, cur) : '—') + '</b></div></div>' +
    '<button class="btn gold block" data-act="calcToTransfer">' + esc(t('transfer_now')) + '</button></div>';
  return h;
};
function chart30(hist) {
  var by = {}; (hist || []).forEach(function (r) { (by[r.currency] = by[r.currency] || []).push(r); });
  var cs = Object.keys(by); if (!cs.length) return '';
  var c = S.chartCur && by[S.chartCur] ? S.chartCur : (by.YER ? 'YER' : cs[0]); S.chartCur = c;
  var pts = by[c].map(function (r) { return [new Date(r.at).getTime(), (r.buy + r.sell) / 2]; }), t1 = Date.now();
  var t0 = Math.max(t1 - 30 * 864e5, Math.min(pts[0][0], t1 - 864e5)); pts.push([t1, pts[pts.length - 1][1]]);
  var ys = pts.map(function (p) { return p[1]; }), lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), lo0 = lo, hi0 = hi; if (hi === lo) { hi += hi * 0.01 || 1; lo -= lo * 0.01 || 1; }
  var W = 340, H = 120, P = 8, X = function (x) { return P + (W - 2 * P) * (x - t0) / (t1 - t0); }, Y = function (v) { return H - P - (H - 2 * P) * (v - lo) / (hi - lo); };
  var d = pts.map(function (p, i) { var x = X(Math.max(p[0], t0)).toFixed(1), y = Y(p[1]).toFixed(1); return i ? 'H' + x + ' V' + y : 'M' + X(t0).toFixed(1) + ' ' + y + ' L' + x + ' ' + y; }).join(' ');
  return '<div class="card chart"><div class="row"><b>' + esc(t('last30')) + '</b><div class="tabs sm">' + cs.map(function (x) { return '<button data-chart="' + x + '" class="' + (x === c ? 'on' : '') + '">' + x + '</button>'; }).join('') + '</div></div>' +
    '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(t('last30') + ' ' + c) + '"><path d="' + d + '" fill="none" stroke="var(--gold-fill)" stroke-width="2.5" stroke-linejoin="round"/></svg><div class="row muted small"><span dir="ltr">' + (+lo0.toFixed(4)) + '</span><span dir="ltr">' + (+hi0.toFixed(4)) + '</span></div></div>';
}

/* ---------- المحادثة ---------- */
VIEWS.chat = function () {
  var st = S.st, ch = st.chats[0], p = pub();
  var b = p.branches.find(function (x) { return x.name === me().branch; }) || {};
  var h = '<header class="hd chathd"><div class="grow"><h1>' + esc(t('support')) + '</h1><span class="small ' + (b.openNow ? 'pos' : 'muted') + '">' + esc(b.openNow ? t('online_now') : t('offline_now', { open: b.open, close: b.close })) + '</span></div></header>';
  if (ch && (ch.transferId || ch.requestId)) {
    var tr = ch.transferId && st.transfers.find(function (x) { return x.id === ch.transferId; });
    var rq = ch.requestId && st.requests.find(function (x) { return x.id === ch.requestId; });
    h += '<div class="linkchip">' + esc(t('chat_linked')) + ' ' + (tr ? '<b dir="ltr">' + esc(tr.no) + '</b>' : rq ? '<b>#' + rq.no + '</b>' : '') + '</div>';
  }
  var msgs = ch ? ch.messages : [];
  h += '<div class="msgs" id="msgs">' + (msgs.length ? '' : '<div class="empty">' + esc(t('chat_empty')) + '</div>');
  var lastDay = '';
  msgs.forEach(function (m) {
    var d = new Date(m.at).toDateString();
    if (d !== lastDay) { lastDay = d; h += '<div class="daysep">' + esc(new Date(m.at).toDateString() === new Date().toDateString() ? t('today') : fmtDate(m.at, false)) + '</div>'; }
    var text = m.text;
    if (m.sender === 'bot') { try { var o = JSON.parse(m.text); text = t(o.key, o); } catch (e) {} }
    h += '<div class="msg ' + (m.sender === 'c' ? 'mine' : 'theirs') + '">' + (m.fileId ? (/^image\//.test(m.fileMime || '') ? '<a href="/app/api/file/' + m.fileId + '" target="_blank" rel="noopener"><img src="/app/api/file/' + m.fileId + '" alt="' + esc(t('attachment')) + '" loading="lazy"></a>' : '<a class="filelink" href="/app/api/file/' + m.fileId + '" target="_blank" rel="noopener">' + icon('doc') + esc(t('attachment')) + '</a>') : '') +
      (text ? '<p>' + esc(text) + '</p>' : '') + '<small>' + new Date(m.at).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) + (m.sender === 'c' ? ' · ' + (m.readAt ? t('read') : t('delivered')) : m.by ? ' · ' + esc(m.by) : '') + '</small></div>';
  });
  h += '</div>';
  if (ch && ch.status === 'closed') h += '<div class="card center"><b>' + esc(ch.rating ? t('thanks_rating') : t('rate_chat')) + '</b><div class="stars" dir="ltr">' + [1, 2, 3, 4, 5].map(function (n) { return '<button data-rate="' + n + '" data-chat="' + ch.id + '" class="' + (ch.rating >= n ? 'on' : '') + '" aria-label="' + n + '">★</button>'; }).join('') + '</div></div>';
  h += '<form data-form="chat" class="composer"><label class="iconbtn" aria-label="' + esc(t('attach')) + '"><input type="file" accept="image/*,application/pdf" class="sr" id="ch-file">' + icon('clip') + '</label><input id="ch-text" placeholder="' + esc(t('type_message')) + '" autocomplete="off" maxlength="2000"><button class="iconbtn gold" type="submit" aria-label="' + esc(t('send')) + '">' + icon('send') + '</button></form>';
  return h;
};

/* ---------- الملف الشخصي ---------- */
VIEWS.profile = function () {
  var st = S.st, m = me();
  var h = header(t('profile')) + '<div class="card"><dl class="kv"><dt>' + esc(t('full_name')) + '</dt><dd>' + esc(m.name) + '</dd><dt>' + esc(t('phone')) + '</dt><dd dir="ltr">' + esc(m.phone) + '</dd><dt>' + esc(t('branch')) + '</dt><dd>' + esc(br(m.branch)) + '</dd><dt>' + esc(t('verification')) + '</dt><dd>' + esc(t('kyc_level.' + m.kyc)) + '</dd>' +
    '<dt>' + esc(t('limits')) + '</dt><dd>' + esc(t('limits_val', { d: st.limits.dayUsd.toLocaleString('en'), m: st.limits.monthUsd.toLocaleString('en') })) + '</dd></dl>' + (m.approved ? '<button class="link" data-act="profileReq">' + esc(t('request_change')) + '</button>' : '') + '</div>';
  h += '<h2 class="sec">' + esc(t('beneficiaries')) + '</h2>' + (st.beneficiaries.length ? '<div class="ops">' + st.beneficiaries.map(function (b) { return '<div class="op"><div class="grow"><b>' + esc(b.name) + '</b><small>' + esc([ctry(b.country), b.phone].filter(Boolean).join(' · ')) + '</small></div><button class="link" data-delben="' + b.id + '">' + esc(t('delete')) + '</button></div>'; }).join('') + '</div>' : '<div class="empty">' + esc(t('no_bens')) + '</div>');
  h += '<h2 class="sec">' + esc(t('security')) + '</h2><div class="list"><button data-act="pinM">' + icon('lock') + esc(t('set_pin')) + '</button><button data-act="passM">' + icon('key') + esc(t('change_password')) + '</button></div>';
  h += '<h2 class="sec">' + esc(t('devices')) + '</h2><div class="ops">' + st.devices.map(function (d) { return '<div class="op"><div class="grow"><b>' + esc(d.label || '') + '</b><small>' + esc(t('last_used', { at: fmtDate(d.last_at) })) + (d.hasPin ? ' · PIN' : '') + '</small></div><button class="link" data-deldev="' + d.id + '">' + esc(t('remove')) + '</button></div>'; }).join('') + '</div>';
  h += '<h2 class="sec">' + esc(t('settings')) + '</h2>' + topSwitches() + '<div class="list"><button data-go="branches">' + icon('pin') + esc(t('branches')) + '</button><button data-go="requests">' + icon('doc') + esc(t('my_requests')) + '</button><button data-act="install" id="installBtn" hidden>' + icon('download') + esc(t('install')) + '</button><button data-act="logout" class="bad">' + icon('out') + esc(t('logout')) + '</button></div>';
  return h;
};
VIEWS.branches = function () {
  var p = pub();
  return header(t('branches'), S.st ? 'profile' : 'welcome') + '<div class="ops">' + p.branches.map(function (b) {
    return '<div class="op"><div class="grow"><b>' + esc(br(b.name)) + ' ' + pill(b.openNow ? 'ok' : 'mute', b.openNow ? t('open_now') : t('closed_now')) + '</b><small>' + esc([b.address, b.days, b.open != null ? b.open + ':00 – ' + b.close + ':00' : ''].filter(Boolean).join(' · ')) + '</small>' + (b.phone ? '<a href="tel:' + esc(b.phone) + '" dir="ltr">' + esc(b.phone) + '</a>' : '') + '</div></div>';
  }).join('') + '</div><h2 class="sec">' + esc(t('agents')) + '</h2>' + (p.agents.length ? '<div class="ops">' + p.agents.map(function (a) { return '<div class="op"><div class="grow"><b>' + esc(a.name) + '</b><small>' + esc([ctry(a.country), a.city, a.address, a.hours].filter(Boolean).join(' · ')) + '</small>' + (a.phone ? '<a href="tel:' + esc(a.phone) + '" dir="ltr">' + esc(a.phone) + '</a>' : '') + '</div></div>'; }).join('') + '</div>' : '<div class="empty">—</div>');
};
VIEWS.notes = function () {
  var ns = S.st.notes;
  if (ns.some(function (n) { return !n.read; })) setTimeout(function () { act('notesRead', {}).catch(function () {}); }, 1200);
  return header(t('notes')) + (ns.length ? '<div class="ops">' + ns.map(function (n) { return '<button class="op' + (n.read ? '' : ' unread') + '" data-note="' + esc(n.ref || '') + '"><div class="grow"><b>' + esc(noteText(n)) + '</b><small>' + fmtDate(n.at) + '</small></div></button>'; }).join('') + '</div>' : '<div class="empty">' + esc(t('no_notes')) + '</div>');
};
function noteText(n) {
  var p = Object.assign({}, n.params || {});
  if (p.kind) p.kind = t('kind.' + p.kind);
  if (p.status) p.status = t('rs.' + p.status);
  if (p.branch) p.branch = br(p.branch);
  if (p.side) p.side = t(p.side);
  return t('n.' + n.key, p);
}

/* ---------- النوافذ ---------- */
function openModal(html, type) { S.modal = type || 'x'; document.getElementById('modal').innerHTML = '<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>'; var f = document.querySelector('.sheet input,.sheet textarea,.sheet select'); if (f) f.focus(); }
function closeModal() { S.modal = null; var m = document.getElementById('modal'); if (m) m.innerHTML = ''; }
function refreshModal() { if (S.modal === 'req' && S._reqId) { var el = document.querySelector('.sheet'); if (el) el.innerHTML = reqSheet(S._reqId); } }
function sheetHead(title) { return '<header class="shd"><h2>' + esc(title) + '</h2><button class="iconbtn" data-act="close" aria-label="' + esc(t('close')) + '">×</button></header>'; }
function reqSheet(id) {
  var r = S.st.requests.find(function (x) { return x.id === id; }); if (!r) return sheetHead('') + '<div class="empty">—</div>';
  var h = sheetHead(reqTitle(r)) + '<div class="row">' + pill(RS[r.status] || 'mute', t('rs.' + r.status)) + '<span class="muted small">#' + r.no + ' · ' + fmtDate(r.createdAt) + '</span></div>';
  if (r.amount != null) h += '<dl class="kv"><dt>' + esc(t('amount')) + '</dt><dd>' + money(r.amount, r.currency) + '</dd>' + (r.fee != null ? '<dt>' + esc(t('fee')) + '</dt><dd>' + money(r.fee, r.currency) + '</dd>' : '') + (r.out != null ? '<dt>' + esc(t('you_get')) + '</dt><dd>' + money(r.out, r.to) + '</dd>' : '') + (r.transferNo ? '<dt>' + esc(t('transfer_no')) + '</dt><dd dir="ltr">' + esc(r.transferNo) + '</dd>' : '') + '</dl>';
  if (r.status === 'awaiting_payment') h += '<div class="center"><p>' + esc(t('pay_at_branch_sub')) + '</p><div class="qr">' + KGQR.svg('KGP:' + r.no + ':' + r.payCode, 190) + '</div><div class="code" dir="ltr">' + esc(r.payCode) + '</div><p class="muted small">' + esc(t('valid_until', { at: fmtDate(r.payExpires) })) + '</p></div>';
  if (r.reason) h += '<div class="err">' + esc(t('reason')) + ': ' + esc(r.reason) + '</div>';
  if (r.status === 'waiting_customer') h += '<div class="banner gold">' + esc(t('need_info')) + '</div><form data-form="reqReply" class="composer"><input id="rr-text" placeholder="' + esc(t('type_message')) + '"><button class="iconbtn gold" type="submit" aria-label="' + esc(t('send')) + '">' + icon('send') + '</button></form>';
  var acts = [];
  if (['new', 'awaiting_payment'].indexOf(r.status) >= 0) acts.push('<button class="btn ghost danger" data-act="cancelReq" data-id="' + r.id + '">' + esc(t('cancel_request')) + '</button>');
  var tr = r.transferNo && S.st.transfers.find(function (x) { return x.no === r.transferNo; });
  if (tr) acts.push('<button class="btn ghost" data-tr="' + tr.id + '">' + esc(t('track')) + '</button>');
  acts.push('<button class="btn ghost" data-act="askReq" data-id="' + r.id + '">' + icon('chat') + esc(t('ask_about')) + '</button>');
  return h + '<div class="row gap">' + acts.join('') + '</div>';
}
function pinSheet(purpose) {
  S.form.pinBuf = '';
  return sheetHead(purpose === 'set' ? t('set_pin') : t('confirm_with_pin')) + '<p class="muted center">' + esc(purpose === 'set' ? t('set_pin_sub') : t('pin_enter')) + '</p><div class="pindots" id="sheetdots">' + [0, 1, 2, 3].map(function () { return '<i></i>'; }).join('') + '</div><div id="err"></div>' +
    '<div class="keypad" dir="ltr" data-pinpurpose="' + purpose + '">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(function (k) { return k ? '<button data-skey="' + k + '">' + k + '</button>' : '<span></span>'; }).join('') + '</div>' +
    (purpose !== 'set' ? '<button class="link center" data-act="exWithPassword">' + esc(t('use_password')) + '</button>' : '');
}

/* ======================================================================
 * الأحداث
 * ====================================================================== */
function showErr(e) { var el = document.getElementById('err'); var msg = errText(e); if (el) el.innerHTML = '<div class="err" role="alert">' + esc(msg) + '</div>'; else toast(msg, true); }
async function compress(file, maxSide) {
  if (!/^image\//.test(file.type)) return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(file); });
  var bmp = await createImageBitmap(file);
  var s = Math.min(1, (maxSide || 1600) / Math.max(bmp.width, bmp.height));
  var c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}
var A = {
  theme: function () { S.theme = S.theme === 'light' ? 'dark' : 'light'; try { localStorage.setItem('kg-c-theme', S.theme); } catch (e) {} render(); },
  toLogin: async function () { try { S.device = await api('/app/api/device', {}); } catch (e) {} go('login'); },
  pinToPassword: function () { go('login'); },
  terms: function () { openModal(sheetHead(t('terms')) + '<div class="prose">' + esc(t('terms_text')) + '</div>'); },
  close: closeModal,
  scrim: function (el, ev) { if (ev.target === el) closeModal(); },
  regBack: function () { S.reg.step = 1; render(); },
  regResend: function (el) { return regSend(el, S.reg.channel === 'sms' ? 'sms' : ''); },
  regSms: function (el) { return regSend(el, 'sms'); },
  forgotSms: async function (el) {
    el.disabled = true;
    try { var y = await api('/app/api/forgot/start', { phone: S.form.phone, channel: 'sms' }); S.form.devCode = y.devCode; S.form.channel = 'sms'; toast(t('code_sent_sms_short')); render(); }
    catch (e) { showErr(e); el.disabled = false; }
  },
  kycSubmit: async function () { try { await act('kycSubmit', {}); S.reg.step = 1; go('kyc'); } catch (e) { showErr(e); } },
  newBen: function () { S.form.newBen = true; render(); },
  sendTransfer: async function (el) {
    var f = S.form, p = { country: f.country, currency: f.cur, amount: f.amt, payoutKind: f.pk, source: f.src, purpose: val('tf-purpose') };
    var benSel = document.getElementById('tf-ben');
    if (benSel) p.benId = benSel.value; else { p.benName = val('tf-bname'); p.benPhone = val('tf-bphone'); p.saveBen = document.getElementById('tf-save').checked; }
    if (f.pk === 'branch') p.payoutBranch = val('tf-pb');
    if (f.pk === 'agent') p.payoutAgent = val('tf-pa');
    if (f.pk === 'bank') p.benBank = val('tf-bank');
    f.idem = f.idem || newIdem();
    el.disabled = true;
    try { var r = await act('transferRequest', p, f.idem); S.form = { done: r }; render(); window.scrollTo(0, 0); }
    catch (e) { el.disabled = false; showErr(e); }
  },
  wdFind: function () { S.form.no = val('wd-no'); S.form.tr = null; render(); var st = S.st; if (S.form.no && !st.transfers.some(function (x) { return x.direction === 'in' && x.status === 'ready' && x.no === S.form.no.toUpperCase(); })) showErr(new Error('transfer_not_found')); },
  sendWithdraw: async function (el) {
    el.disabled = true; S.form.idem = S.form.idem || newIdem();
    try { await act('withdrawRequest', { transferId: el.dataset.id, mode: S.form.mode || 'cash', when: val('wd-when') }, S.form.idem); S.form.idem = null; toast(t('withdraw_sent')); render(); }
    catch (e) { el.disabled = false; showErr(e); }
  },
  exQuote: async function () {
    S.form.amt = val('ex-amt');
    try { var r = await api('/app/api/action', { type: 'exchangeQuote', payload: { from: S.form.from, to: S.form.to, amount: S.form.amt } }); S.quote = r.quote; render(); tickQuote(); }
    catch (e) { showErr(e); }
  },
  exConfirm: function () { if (!S.quote) return; openModal(pinSheet('confirm'), 'pin'); },
  exWithPassword: function () {
    openModal(sheetHead(t('confirm_exchange')) + '<div class="field"><label for="ex-pw">' + esc(t('password')) + '</label><input id="ex-pw" type="password" autocomplete="current-password"></div><div id="err"></div><button class="btn gold block" data-act="exPw">' + esc(t('confirm')) + '</button>', 'pw');
  },
  exPw: function () { doExchange({ password: document.getElementById('ex-pw').value }); },
  alertM: function () {
    openModal(sheetHead(t('alert_me')) + '<div class="two"><div class="field"><label for="al-c">' + esc(t('currency')) + '</label><select id="al-c">' + CUR.filter(function (c) { return c !== 'USD'; }).map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select></div><div class="field"><label for="al-s">' + esc(t('rate_type')) + '</label><select id="al-s"><option value="sell">' + esc(t('sell')) + '</option><option value="buy">' + esc(t('buy')) + '</option></select></div></div>' +
      '<div class="field"><label for="al-t">' + esc(t('target_rate')) + '</label><input id="al-t" inputmode="decimal" dir="ltr"></div><div id="err"></div><button class="btn gold block" data-act="alertSave">' + esc(t('save')) + '</button>');
  },
  alertSave: async function () { try { await act('alertSet', { currency: val('al-c'), side: val('al-s'), target: val('al-t') }); closeModal(); toast(t('alert_saved')); } catch (e) { showErr(e); } },
  calcToTransfer: function () { var f = S.form; var keep = { country: f.cctry, amt: f.camt, cur: f.ccur, pk: f.cpk === 'bank' ? 'bank' : undefined }; if (!S.st) { go('register'); return; } S.form = keep; go('transfer', true); },
  stmtPdf: function () {
    var d = S.stmt && S.stmt.data, c = S.stmtCur; if (!d) return;
    var p = document.getElementById('print');
    p.innerHTML = '<div class="receipt"><div class="rc-head"><img src="/app/logo.png" alt=""><div><b>' + esc(t('brand')) + '</b><div>' + esc(t('statement')) + ' · ' + c + '</div><div>' + esc(me().name) + ' · <span dir="ltr">' + esc(me().phone) + '</span></div></div></div>' +
      '<table class="rc"><thead><tr><th>' + esc(t('date')) + '</th><th>' + esc(t('description')) + '</th><th>' + esc(t('amount')) + '</th><th>' + esc(t('balance')) + '</th></tr></thead><tbody><tr><td></td><td>' + esc(t('opening_balance')) + '</td><td></td><td dir="ltr">' + esc(KG.fmtMoney(d.opening, c)) + '</td></tr>' +
      d.rows.map(function (x) { return '<tr><td>' + fmtDate(x.at) + '</td><td>' + esc(x.memo) + '</td><td dir="ltr">' + esc(KG.fmtMoney(x.amount, c, true)) + '</td><td dir="ltr">' + esc(KG.fmtMoney(x.balance, c)) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<div class="qrsmall">' + KGQR.svg('KGSTMT:' + me().phone + ':' + c + ':' + d.closing + ':' + new Date().toISOString().slice(0, 10), 90) + '</div><div class="rc-foot">' + esc(new Date().toLocaleString(loc())) + '</div></div>';
    window.print();
  },
  shareReceipt: async function (el) {
    var x = S.st.transfers.find(function (y) { return y.id === el.dataset.id; }); if (!x) return;
    var txt = t('brand') + '\n' + t('transfer_no') + ': ' + x.no + '\n' + t('amount') + ': ' + KG.fmtMoney(x.amount, x.currency) + ' ' + x.currency + '\n' + t('beneficiary') + ': ' + x.benName + '\n' + t('destination') + ': ' + ctry(x.country) + '\n' + t('status') + ': ' + t('ts.' + x.status);
    try { if (navigator.share) await navigator.share({ title: t('brand'), text: txt }); else { await navigator.clipboard.writeText(txt); toast(t('copied')); } } catch (e) {}
  },
  askAbout: function (el) { S.chatLink = { transferId: el.dataset.id }; go('chat'); },
  askReq: function (el) { S.chatLink = { requestId: el.dataset.id }; go('chat'); },
  cancelReq: async function (el) { if (!confirm(t('confirm_cancel'))) return; try { await act('cancelRequest', { id: el.dataset.id }); toast(t('cancelled')); } catch (e) { showErr(e); } },
  profileReq: function () {
    openModal(sheetHead(t('request_change')) + '<p class="muted">' + esc(t('change_review')) + '</p><div class="field"><label for="pr-n">' + esc(t('full_name')) + '</label><input id="pr-n" value="' + esc(me().name) + '"></div>' + phoneField('pr', t('phone'), me().phone) +
      '<div class="field"><label for="pr-note">' + esc(t('note')) + '</label><textarea id="pr-note"></textarea></div><div id="err"></div><button class="btn gold block" data-act="profileSave">' + esc(t('send_request')) + '</button>');
  },
  profileSave: async function () {
    var name = val('pr-n'), phone = phoneOf('pr');
    try { await act('profileRequest', { name: name !== me().name ? name : '', phone: phone !== me().phone ? phone : '', note: val('pr-note') }); closeModal(); toast(t('req_sent')); } catch (e) { showErr(e); }
  },
  pinM: function () { openModal(pinSheet('set'), 'pin'); },
  passM: function () {
    openModal(sheetHead(t('change_password')) + '<div class="field"><label for="pw-o">' + esc(t('current_password')) + '</label><input id="pw-o" type="password" autocomplete="current-password"></div><div class="field"><label for="pw-n">' + esc(t('new_password')) + '</label><input id="pw-n" type="password" autocomplete="new-password"><div class="hint">' + esc(t('pass_rule')) + '</div></div><div id="err"></div><button class="btn gold block" data-act="passSave">' + esc(t('save')) + '</button>');
  },
  passSave: async function () { try { await act('changePassword', { old: document.getElementById('pw-o').value, new: document.getElementById('pw-n').value }); closeModal(); toast(t('saved_ok')); } catch (e) { showErr(e); } },
  logout: async function () { try { await api('/app/api/logout', {}); } catch (e) {} stopEvents(); S.st = null; try { localStorage.removeItem('kg-c-state'); } catch (e) {} go('welcome'); },
  install: function () { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; } }
};
function tickQuote() {
  clearInterval(tickQuote.i);
  tickQuote.i = setInterval(function () {
    var q = S.quote, el = document.getElementById('ex-left');
    if (!q || S.view !== 'exchange') { clearInterval(tickQuote.i); return; }
    var left = Math.max(0, Math.round((new Date(q.expiresAt) - Date.now()) / 1000));
    if (el) el.textContent = '00:' + ('0' + left).slice(-2);
    if (!left) { clearInterval(tickQuote.i); if (S.modal !== 'pin') A.exQuote(); else render(); }
  }, 500);
}
async function doExchange(cred) {
  try {
    var r = await act('exchangeConfirm', Object.assign({ quoteId: S.quote.id }, cred), newIdem());
    closeModal(); S.quote = null; S.form = {};
    toast(r.status === 'done' ? t('exchange_done') : t('exchange_pending'));
    go('home');
  } catch (e) {
    if (e.message === 'quote_expired') { closeModal(); S.quote = null; toast(t('err.quote_expired'), true); A.exQuote(); return; }
    if (S.modal === 'pin') { S.form.pinBuf = ''; var dd = document.getElementById('sheetdots'); if (dd) dd.innerHTML = '<i></i><i></i><i></i><i></i>'; }
    showErr(e);
  }
}

document.addEventListener('click', async function (ev) {
  var el = ev.target.closest('[data-act],[data-go],[data-lang],[data-req],[data-tr],[data-pk],[data-src],[data-mode],[data-wd],[data-doctype],[data-cur],[data-chart],[data-stmt],[data-key],[data-skey],[data-rate],[data-delben],[data-deldev],[data-delalert],[data-note]');
  if (!el) return;
  var d = el.dataset;
  if (d.act) { if (d.act !== 'scrim') ev.preventDefault(); if (A[d.act]) A[d.act](el, ev); return; }
  ev.preventDefault();
  if (d.go) { if (d.go === 'chat' && !S.chatLink) S.chatLink = null; go(d.go); return; }
  if (d.lang) { S.lang = d.lang; try { localStorage.setItem('kg-c-lang', S.lang); } catch (e) {} if (S.st) act('setLang', { lang: S.lang }).catch(function () {}); render(); return; }
  if (d.req) { S._reqId = d.req; openModal(reqSheet(d.req), 'req'); return; }
  if (d.tr) { closeModal(); var x = S.st.transfers.find(function (y) { return y.id === d.tr; }); if (x && x.direction === 'in' && x.status === 'ready') { S.form = { tr: x.id }; go('withdraw', true); } else if (x) { S.form = { no: x.no, found: x.no }; go('inquiry', true); } return; }
  if (d.pk) { S.form.pk = d.pk; render(); return; }
  if (d.src) { S.form.src = d.src; render(); return; }
  if (d.mode) { S.form.mode = d.mode; render(); return; }
  if (d.wd) { S.form.tr = d.wd; render(); return; }
  if (d.doctype) { S.form.docType = d.doctype; render(); return; }
  if (d.cur) { S.stmtCur = d.cur; render(); return; }
  if (d.chart) { S.chartCur = d.chart; render(); return; }
  if (d.stmt) { S.stmtCur = d.stmt; go('account'); return; }
  if (d.delben) { if (confirm(t('confirm_delete'))) act('benDelete', { id: d.delben }).catch(showErr); return; }
  if (d.deldev) { if (confirm(t('confirm_remove_device'))) act('deviceRemove', { id: d.deldev }).catch(showErr); return; }
  if (d.delalert) { act('alertDelete', { id: d.delalert }).catch(showErr); return; }
  if (d.rate) { act('chatRate', { chatId: d.chat, rating: Number(d.rate) }).then(function () { toast(t('thanks_rating')); }, showErr); return; }
  if (d.note) { var ref = d.note; if (/^req:/.test(ref)) { S._reqId = ref.slice(4); go('home'); openModal(reqSheet(S._reqId), 'req'); } else if (/^transfer:/.test(ref)) { var tr = S.st.transfers.find(function (y) { return y.id === ref.slice(9); }); if (tr) { S.form = { no: tr.no, found: tr.no }; go('inquiry', true); } } else if (/^chat:/.test(ref)) go('chat'); else if (/^kyc/.test(ref)) go('kyc'); else if (/^rate:/.test(ref)) go('rates'); return; }
  if (d.key) {
    haptic();
    var v = S.form.pin || '';
    if (d.key === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += d.key;
    S.form.pin = v; render();
    if (v.length === 4) {
      try { await api('/app/api/pin', { pin: v }); S.form = {}; await loadState(); go('home'); }
      catch (e) { S.form.pin = ''; render(); showErr(e); if (e.message === 'pin_locked' || e.message === 'pin_not_set') setTimeout(function () { go('login'); }, 1500); }
    }
    return;
  }
  if (d.skey) {
    var b = S.form.pinBuf || '';
    if (d.skey === '⌫') b = b.slice(0, -1); else if (b.length < 4) b += d.skey;
    S.form.pinBuf = b;
    var dots = document.getElementById('sheetdots'); if (dots) dots.innerHTML = [0, 1, 2, 3].map(function (i) { return '<i class="' + (i < b.length ? 'on' : '') + '"></i>'; }).join('');
    if (b.length === 4) {
      var purpose = el.closest('[data-pinpurpose]').dataset.pinpurpose;
      if (purpose === 'set') { try { await act('setPin', { pin: b }); closeModal(); toast(t('pin_saved')); } catch (e) { showErr(e); } }
      else doExchange({ pin: b });
    }
  }
});
document.addEventListener('input', function (ev) {
  var f = ev.target.dataset && ev.target.dataset.f; if (!f) return;
  S.form[f] = ev.target.value;
  if (['amt', 'camt'].indexOf(f) >= 0) { var pos = ev.target.selectionStart, id = ev.target.id; if (S.view === 'exchange') { S.quote = null; } render(); var i = document.getElementById(id); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (e) {} } }
});
document.addEventListener('change', async function (ev) {
  var el = ev.target;
  if (el.dataset && el.dataset.f) { S.form[el.dataset.f] = el.value; if (el.dataset.f === 'country') { S.form.pb = S.form.pa = null; } if (S.view === 'exchange') S.quote = null; render(); return; }
  if (el.dataset && el.dataset.kyc && el.files[0]) {
    var lbl = el.closest('.upload'); lbl.classList.add('busy');
    try {
      var data = await compress(el.files[0], 1800);
      var up = await api('/app/api/upload', { kind: 'kyc', dataUrl: data, name: el.files[0].name });
      await act('kycSet', { field: el.dataset.kyc, fileId: up.fileId, docType: S.form.docType || (S.st.kyc && S.st.kyc.docType) || 'id' });
    } catch (e) { lbl.classList.remove('busy'); showErr(e); }
    return;
  }
  if (el.id === 'ch-file' && el.files[0]) {
    var file = el.files[0];
    if (file.size > 10 * 1024 * 1024) { toast(t('err.file_too_big'), true); return; }
    try { var dataUrl = await compress(file, 1600); var u = await api('/app/api/upload', { kind: 'chat', dataUrl: dataUrl, name: file.name }); await act('chatSend', Object.assign({ fileId: u.fileId }, S.chatLink || {})); S.chatLink = null; }
    catch (e) { toast(errText(e), true); }
  }
});
document.addEventListener('submit', async function (ev) {
  var form = ev.target.closest('[data-form]'); if (!form) return; ev.preventDefault();
  var k = form.dataset.form, btn = form.querySelector('[type=submit]'); if (btn) btn.disabled = true;
  try {
    if (k === 'login') {
      S.form.phone = phoneOf('lg');
      await api('/app/api/login', { phone: S.form.phone, password: document.getElementById('lg-p').value });
      await loadState(); go('home');
    } else if (k === 'reg1') {
      var r = S.reg; r.name = val('rg-name'); r.phone = phoneOf('rg'); r.password = document.getElementById('rg-p').value; r.branch = val('rg-b'); r.terms = document.getElementById('rg-t').checked;
      if (!r.terms) throw new Error('terms');
      var x = await api('/app/api/register/start', { name: r.name, phone: r.phone, password: r.password, branch: r.branch, terms: true });
      r.devCode = x.devCode; r.channel = x.channel; r.step = 2; render();
    } else if (k === 'reg2') {
      await api('/app/api/register/verify', { phone: S.reg.phone, code: val('rg-c') });
      S.reg.password = null; S.reg.step = 3; await loadState(); S.view = 'register'; render();
    } else if (k === 'forgot1') {
      S.form.phone = phoneOf('fg'); var y = await api('/app/api/forgot/start', { phone: S.form.phone }); S.form.sent = true; S.form.devCode = y.devCode; S.form.channel = y.channel; render();
    } else if (k === 'forgot2') {
      await api('/app/api/forgot/reset', { phone: S.form.phone, code: val('fg-c'), password: document.getElementById('fg-p').value });
      toast(t('password_reset')); go('login');
    } else if (k === 'inq') {
      var no = val('iq-no').toUpperCase(); S.form.no = no; S.inq = null;
      if (S.st) { if (S.st.transfers.some(function (z) { return z.no === no; })) { S.form.found = no; render(); } else throw new Error('transfer_not_found'); }
      else { var res = await api('/app/api/inquiry', { no: no, phone: phoneOf('iq') }); S.inq = Object.assign({ no: no }, res); render(); }
    } else if (k === 'chat') {
      var txt = val('ch-text'); if (!txt) { if (btn) btn.disabled = false; return; }
      await act('chatSend', Object.assign({ text: txt }, S.chatLink || {})); S.chatLink = null;
    } else if (k === 'reqReply') {
      await act('requestReply', { id: S._reqId, text: val('rr-text') });
    }
  } catch (e) { showErr(e); }
  if (btn && document.body.contains(btn)) btn.disabled = false;
});
function afterRender(v) {
  if (v === 'chat') {
    var m = document.getElementById('msgs'); if (m) m.scrollTop = m.scrollHeight; window.scrollTo(0, document.body.scrollHeight);
    var ch = S.st.chats[0];
    if (ch && ch.messages.some(function (x) { return x.sender !== 'c' && !x.readAt; }) && !afterRender.reading) { afterRender.reading = true; api('/app/api/action', { type: 'chatRead', payload: { chatId: ch.id } }).finally(function () { afterRender.reading = false; }); }
  }
  var ib = document.getElementById('installBtn'); if (ib && deferredInstall) ib.hidden = false;
  if (v === 'home' && !S._counted) {
    S._counted = true;
    if (!window.matchMedia || !matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelectorAll('.note-card .amt').forEach(function (el) {
      var txt = el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild : null; if (!txt) return;
      var final = txt.nodeValue, m = /^([\d,]+)(\.\d+)?$/.exec(final); if (!m) return;
      var target = Number(final.replace(/,/g, '')), dec = m[2] ? m[2].length - 1 : 0, t0 = performance.now();
      (function step(now) { var k = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - k, 3); txt.nodeValue = (target * e).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }); if (k < 1) requestAnimationFrame(step); else txt.nodeValue = final; })(t0);
    });
  }
  var nt = document.getElementById('notes');
  if (nt) nt.addEventListener('scroll', function () {
    var cards = nt.children, w = cards[0] ? cards[0].offsetWidth + 12 : 1, i = Math.round(Math.abs(nt.scrollLeft) / w);
    var ds = document.querySelectorAll('.dots i'); ds.forEach(function (d, k) { d.classList.toggle('on', k === i); });
  }, { passive: true });
}

/* ---------- التثبيت على الشاشة الرئيسية ---------- */
var deferredInstall = null;
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(function () {});
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S.st) loadState(true); });

/* ---------- البدء ---------- */
(async function () {
  var v = location.hash.slice(1);
  await loadPublic();
  var okState = await loadState(true);
  if (okState) S.view = VIEWS[v] && PUBLIC_VIEWS.indexOf(v) < 0 ? v : (v === 'rates' || v === 'inquiry' || v === 'branches' ? v : 'home');
  else {
    try { S.device = await api('/app/api/device', {}); } catch (e) {}
    S.view = VIEWS[v] && PUBLIC_VIEWS.indexOf(v) >= 0 ? v : (S.device && S.device.pin ? 'pin' : 'welcome');
  }
  render();
})();
})();

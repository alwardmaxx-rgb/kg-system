'use strict';
/*
 * تطبيق العملاء (المرحلة الثانية): الحسابات ورمز التحقق والهوية، وطلبات العملاء وصندوقها لدى الموظفين،
 * والمحادثة، والإشعارات، والاستعلام العام، والأسعار. ما يخص الأرصدة (المرحلة الثالثة) مبني لكنه مقفل
 * بإعداد «أرصدة العملاء» حتى يتأكد الوضع القانوني.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

module.exports = function createCustomerApp(ctx) {
  const { db, members, KG, audit, fail, str, now, rid, fin, broadcast, DATA_DIR, isOnline } = ctx;
  const F = fin.internal;
  const { CURRENCIES, CASH_BRANCHES, toMinor, fmtMoney } = KG;

  db.exec(`
    CREATE TABLE IF NOT EXISTS cust_auth (customer_id TEXT PRIMARY KEY, pass TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, lang TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cust_sessions (token TEXT PRIMARY KEY, customer_id TEXT NOT NULL, device_id TEXT, created INTEGER NOT NULL, last_seen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cust_devices (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, label TEXT, first_at TEXT NOT NULL, last_at TEXT NOT NULL,
      pin TEXT, pin_failed INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS otps (id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, purpose TEXT NOT NULL, code TEXT NOT NULL, data TEXT,
      expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, ip TEXT);
    CREATE INDEX IF NOT EXISTS otps_phone ON otps(phone, purpose);
    CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, customer_id TEXT, kind TEXT NOT NULL, mime TEXT NOT NULL, name TEXT, size INTEGER NOT NULL,
      iv TEXT NOT NULL, tag TEXT NOT NULL, created_at TEXT NOT NULL, uploaded_by TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kyc (customer_id TEXT PRIMARY KEY, status TEXT NOT NULL, doc_type TEXT, front TEXT, back TEXT, selfie TEXT, reason TEXT,
      reviewed_by TEXT, reviewed_at TEXT, submitted_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, no INTEGER UNIQUE NOT NULL, customer_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
      branch TEXT, country TEXT, assigned TEXT, data TEXT NOT NULL, amount INTEGER, currency TEXT, sla_min INTEGER NOT NULL, paused_ms INTEGER NOT NULL DEFAULT 0,
      paused_at TEXT, overdue_notified INTEGER NOT NULL DEFAULT 0, pay_code TEXT, pay_expires TEXT, transfer_id TEXT, op_id TEXT, reason TEXT,
      created_at TEXT NOT NULL, claimed_at TEXT, done_at TEXT, updated_at TEXT NOT NULL, log TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS requests_status ON requests(status);
    CREATE INDEX IF NOT EXISTS requests_customer ON requests(customer_id);
    CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, request_id TEXT, transfer_id TEXT, assigned TEXT, status TEXT NOT NULL,
      rating INTEGER, created_at TEXT NOT NULL, closed_at TEXT, last_at TEXT NOT NULL, first_reply_at TEXT);
    CREATE INDEX IF NOT EXISTS chats_customer ON chats(customer_id);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, sender TEXT NOT NULL, user_id TEXT, text TEXT,
      file_id TEXT, at TEXT NOT NULL, read_at TEXT, internal INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id);
    CREATE TABLE IF NOT EXISTS beneficiaries (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT, country TEXT, city TEXT, bank TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS price_alerts (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, currency TEXT NOT NULL, side TEXT NOT NULL, target REAL NOT NULL,
      direction TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT, fired_at TEXT);
    CREATE TABLE IF NOT EXISTS cnotes (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id TEXT NOT NULL, at TEXT NOT NULL, key TEXT NOT NULL, params TEXT, ref TEXT, read INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS cnotes_customer ON cnotes(customer_id);
  `);

  const J = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const P = (sql) => db.prepare(sql);
  const q = {
    auth: P('SELECT * FROM cust_auth WHERE customer_id = ?'),
    customer: P('SELECT * FROM customers WHERE id = ?'),
    customerByPhone: P('SELECT * FROM customers WHERE phone = ?'),
    request: P('SELECT * FROM requests WHERE id = ?'),
    chat: P('SELECT * FROM chats WHERE id = ?'),
    note: P('INSERT INTO cnotes (customer_id, at, key, params, ref) VALUES (?, ?, ?, ?, ?)'),
    file: P('SELECT * FROM files WHERE id = ?'),
    kyc: P('SELECT * FROM kyc WHERE customer_id = ?'),
    device: P('SELECT * FROM cust_devices WHERE id = ?')
  };
  const label = (uid) => (members[uid] && members[uid].label) || 'موظف';
  const role = (uid) => KG.roleOf(members, uid);
  const branchOf = (uid) => (members[uid] && members[uid].branch) || null;
  const M = (m, c) => fmtMoney(m, c) + ' ' + c;
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
  const KINDS = { register: 'فتح حساب', transfer: 'تحويل', withdraw: 'سحب حوالة', exchange: 'مصارفة', profile: 'تعديل بيانات' };

  /* ---------- الإعدادات ---------- */
  const DEFAULTS = {
    balances: false,                 // المرحلة الثالثة: الأرصدة والحسابات (تُفعَّل بعد التأكد القانوني)
    slaMin: { transfer: 60, withdraw: 60, exchange: 30, register: 1440, profile: 1440 },
    cashPayHours: 48,                // صلاحية رمز الدفع النقدي في الفرع
    exchangeCapUsd: 3000,            // سقف المصارفة الآلية من التطبيق، وما فوقه يعتمده المدير
    exchangeApproveMin: 60,          // مهلة اعتماد المصارفة فوق السقف قبل الإلغاء التلقائي
    limits: { basic: { day: 0, month: 0 }, full: { day: 10000, month: 50000 } }, // بالدولار، 0 = لا يُسمح
    sessionMin: 10,
    expected: { cash: 'خلال ساعات', bank: '1 – 3 أيام عمل' },
    quickReplies: ['وعليكم السلام، كيف أخدمك؟', 'الحوالة جاهزة للتسليم الآن في الفرع.', 'يحتاج المستفيد الهوية ورقم الحوالة فقط.', 'نراجع طلبك الآن وسنرد عليك خلال دقائق.'],
    branches: {
      'صنعاء': { address: 'الفرع الرئيسي، شارع القصر', phone: '', open: 9, close: 21, tz: 'Asia/Aden', days: 'السبت – الخميس' },
      'موسكو': { address: '', phone: '', open: 10, close: 19, tz: 'Europe/Moscow', days: 'الاثنين – السبت' },
      'إسطنبول': { address: 'أكساراي', phone: '', open: 10, close: 20, tz: 'Europe/Istanbul', days: 'الاثنين – السبت' }
    }
  };
  function cfg() {
    const s = F.setting('capp', {});
    const out = Object.assign({}, DEFAULTS, s);
    out.slaMin = Object.assign({}, DEFAULTS.slaMin, s.slaMin || {});
    out.limits = { basic: Object.assign({}, DEFAULTS.limits.basic, (s.limits || {}).basic), full: Object.assign({}, DEFAULTS.limits.full, (s.limits || {}).full) };
    out.branches = Object.assign({}, DEFAULTS.branches, s.branches || {});
    out.expected = Object.assign({}, DEFAULTS.expected, s.expected || {});
    return out;
  }
  function branchOpen(b, at) {
    const x = cfg().branches[b]; if (!x) return true;
    const h = Number(new Date(at || Date.now()).toLocaleString('en-US', { timeZone: x.tz || 'UTC', hour: 'numeric', hour12: false })) % 24;
    return h >= x.open && h < x.close;
  }

  /* ---------- تشفير الملفات المخزنة (وثائق الهوية ومرفقات المحادثة) ---------- */
  const FILE_DIR = path.join(DATA_DIR, 'files');
  fs.mkdirSync(FILE_DIR, { recursive: true });
  let KEY;
  if (process.env.FILE_KEY) KEY = Buffer.from(process.env.FILE_KEY, 'base64');
  else {
    const kf = path.join(DATA_DIR, 'file.key');
    if (!fs.existsSync(kf)) fs.writeFileSync(kf, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    KEY = Buffer.from(fs.readFileSync(kf, 'utf8').trim(), 'base64');
  }
  if (KEY.length !== 32) throw new Error('FILE_KEY must be 32 bytes base64');
  const MAGIC = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46], 'application/pdf': [0x25, 0x50, 0x44, 0x46] };
  function saveFile(dataUrl, { customerId, kind, name, by, maxBytes }) {
    const m = /^data:([a-z/]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) fail('bad_file');
    const mime = m[1], buf = Buffer.from(m[2], 'base64');
    const sig = MAGIC[mime];
    if (!sig || !sig.every((b, i) => buf[i] === b)) fail('bad_file_type');
    if (buf.length > (maxBytes || 10 * 1024 * 1024)) fail('file_too_big');
    const id = rid(), iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
    const enc = Buffer.concat([c.update(buf), c.final()]);
    fs.writeFileSync(path.join(FILE_DIR, id), enc);
    P('INSERT INTO files (id, customer_id, kind, mime, name, size, iv, tag, created_at, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, customerId || null, kind, mime, name ? String(name).slice(0, 120) : null, buf.length, iv.toString('base64'), c.getAuthTag().toString('base64'), now(), by);
    return id;
  }
  function readFile(id) {
    const f = q.file.get(String(id || ''));
    if (!f) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(f.iv, 'base64'));
    d.setAuthTag(Buffer.from(f.tag, 'base64'));
    return { meta: f, data: Buffer.concat([d.update(fs.readFileSync(path.join(FILE_DIR, f.id))), d.final()]) };
  }

  /* ---------- رمز التحقق عبر واتساب (WhatsApp Cloud API من Meta) ---------- */
  // WA_TOKEN: رمز وصول دائم (System User) — WA_PHONE_ID: معرّف رقم الهاتف في Meta
  // WA_TEMPLATE: اسم نموذج المصادقة المعتمد (افتراضياً otp_code) — WA_LANG: لغته (افتراضياً ar)
  // WA_BUTTON=0 إن كان النموذج بلا زر «نسخ الرمز» — WA_API_VERSION: إصدار Graph API
  const WA = {
    token: process.env.WA_TOKEN, phoneId: process.env.WA_PHONE_ID,
    template: process.env.WA_TEMPLATE || 'otp_code', lang: process.env.WA_LANG || 'ar',
    button: process.env.WA_BUTTON !== '0', ver: process.env.WA_API_VERSION || 'v23.0'
  };
  const waReady = () => !!(WA.token && WA.phoneId);
  async function sendWhatsAppOtp(to, code) {
    if (!waReady()) { console.log('[WhatsApp غير مضبوط] رمز', to, code); return true; }
    const components = [{ type: 'body', parameters: [{ type: 'text', text: code }] }];
    if (WA.button) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] });
    try {
      const r = await fetch('https://graph.facebook.com/' + WA.ver + '/' + encodeURIComponent(WA.phoneId) + '/messages', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + WA.token },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''),
          type: 'template', template: { name: WA.template, language: { code: WA.lang }, components } })
      });
      if (r.ok) return true;
      const e = await r.json().catch(() => ({}));
      console.error('WhatsApp OTP failed', r.status, e.error ? (e.error.code + ' ' + e.error.message) : '');
      return false;
    } catch (e) { console.error('WhatsApp OTP failed', e.message); return false; }
  }
  /* ---------- الرسالة النصية: احتياط لمن ليس على رقمه واتساب ---------- */
  // SMS_WEBHOOK_URL يستقبل POST بصيغة {"to": "+967…", "text": "…"} — SMS_WEBHOOK_TOKEN اختياري (Bearer)
  const smsReady = () => !!process.env.SMS_WEBHOOK_URL;
  async function sendSms(to, text) {
    if (!smsReady()) { console.log('[SMS غير مضبوط]', to, text); return false; }
    try {
      const r = await fetch(process.env.SMS_WEBHOOK_URL, { method: 'POST', signal: AbortSignal.timeout(15000),
        headers: Object.assign({ 'Content-Type': 'application/json' }, process.env.SMS_WEBHOOK_TOKEN ? { Authorization: 'Bearer ' + process.env.SMS_WEBHOOK_TOKEN } : {}),
        body: JSON.stringify({ to, text }) });
      if (!r.ok) console.error('SMS failed', r.status);
      return r.ok;
    } catch (e) { console.error('SMS failed', e.message); return false; }
  }
  // واتساب أولاً؛ وإن فشل أو طلب العميل الرسالة النصية صراحةً، نرسل SMS
  async function deliverOtp(phone, code, want) {
    if (want !== 'sms') {
      if (await sendWhatsAppOtp(phone, code)) return 'whatsapp';
      if (!smsReady()) return null;
    }
    if (await sendSms(phone, 'KG: ' + code + ' رمز التحقق، صالح 5 دقائق. لا تشاركه مع أحد.')) return 'sms';
    return want === 'sms' && !smsReady() ? 'none' : null;
  }
  const OTP_DEV = process.env.OTP_DEV === '1';
  async function issueOtp(phone, purpose, data, ip, want) {
    const since = Date.now() - 15 * 60000;
    const recent = Number(P('SELECT COUNT(*) AS n FROM otps WHERE phone = ? AND created > ?').get(phone, since).n);
    const ipRecent = Number(P('SELECT COUNT(*) AS n FROM otps WHERE ip = ? AND created > ?').get(ip || '', Date.now() - 3600000).n);
    if (recent >= 3 || ipRecent >= 10) fail('otp_too_many', 429);
    const code = String(crypto.randomInt(100000, 1000000));
    P('UPDATE otps SET used = 1 WHERE phone = ? AND purpose = ? AND used = 0').run(phone, purpose);
    const id = P('INSERT INTO otps (phone, purpose, code, data, expires, created, ip) VALUES (?, ?, ?, ?, ?, ?, ?)').run(phone, purpose, sha(code + phone), data ? JSON.stringify(data) : null, Date.now() + 5 * 60000, Date.now(), ip || '').lastInsertRowid;
    if (OTP_DEV) return { devCode: code, channel: want === 'sms' ? 'sms' : 'whatsapp' };
    const channel = await deliverOtp(phone, code, want === 'sms' ? 'sms' : 'whatsapp');
    if (!channel || channel === 'none') { P('UPDATE otps SET used = 1 WHERE id = ?').run(id); fail(channel === 'none' ? 'sms_unavailable' : 'otp_send_failed', 502); }
    return { channel };
  }
  function checkOtp(phone, purpose, code) {
    const o = P('SELECT * FROM otps WHERE phone = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(phone, purpose);
    if (!o || o.expires < Date.now()) fail('otp_expired');
    if (o.attempts >= 5) fail('otp_too_many_attempts');
    if (sha(String(code || '').trim() + phone) !== o.code) {
      P('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(o.id);
      fail('otp_wrong');
    }
    P('UPDATE otps SET used = 1 WHERE id = ?').run(o.id);
    return J(o.data, {});
  }

  /* ---------- كلمات المرور والجلسات ---------- */
  function hashPass(pw) { const s = crypto.randomBytes(16); return 'scrypt$' + s.toString('base64') + '$' + crypto.scryptSync(pw, s, 64, { N: 16384, r: 8, p: 1 }).toString('base64'); }
  function checkPass(pw, stored) {
    const [a, s, h] = String(stored).split('$'); if (a !== 'scrypt') return false;
    const got = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 }), want = Buffer.from(h, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  }
  function passOk(pw) { const s = String(pw || ''); if (s.length < 8 || !/\d/.test(s)) fail('weak_password'); return s; }
  function cookies(req) { const o = {}; String(req.headers.cookie || '').split(';').forEach((p) => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
  function sessionOf(req) {
    const t = cookies(req).kg_c; if (!t) return null;
    const s = P('SELECT * FROM cust_sessions WHERE token = ?').get(sha(t));
    if (!s) return null;
    if (Date.now() - s.last_seen > cfg().sessionMin * 60000) { P('DELETE FROM cust_sessions WHERE token = ?').run(s.token); return null; }
    const a = q.auth.get(s.customer_id), c = q.customer.get(s.customer_id);
    if (!a || !c || c.status === 'suspended') return null;
    P('UPDATE cust_sessions SET last_seen = ? WHERE token = ?').run(Date.now(), s.token);
    return { cid: s.customer_id, device: s.device_id };
  }
  function deviceOf(req) { const t = cookies(req).kg_dev; return t ? sha(t) : null; }
  function newSession(res, req, cid, deviceId, secure) {
    const t = crypto.randomBytes(32).toString('base64url');
    P('INSERT INTO cust_sessions (token, customer_id, device_id, created, last_seen) VALUES (?, ?, ?, ?, ?)').run(sha(t), cid, deviceId, Date.now(), Date.now());
    return 'kg_c=' + t + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400' + (secure ? '; Secure' : '');
  }
  function ensureDevice(req, cid, ua) {
    let token = cookies(req).kg_dev, set = null;
    if (!token || !/^[A-Za-z0-9_-]{20,}$/.test(token)) { token = crypto.randomBytes(24).toString('base64url'); set = token; }
    const id = sha(token);
    const d = q.device.get(id);
    let isNew = false;
    if (!d || d.customer_id !== cid || d.removed) {
      if (d && d.customer_id !== cid) { token = crypto.randomBytes(24).toString('base64url'); set = token; return ensureDeviceFresh(token, cid, ua); }
      P('INSERT INTO cust_devices (id, customer_id, label, first_at, last_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET removed = 0, last_at = excluded.last_at, pin = NULL').run(id, cid, uaLabel(ua), now(), now());
      isNew = true;
    } else P('UPDATE cust_devices SET last_at = ? WHERE id = ?').run(now(), id);
    return { id, set, isNew };
  }
  function ensureDeviceFresh(token, cid, ua) {
    const id = sha(token);
    P('INSERT INTO cust_devices (id, customer_id, label, first_at, last_at) VALUES (?, ?, ?, ?, ?)').run(id, cid, uaLabel(ua), now(), now());
    return { id, set: token, isNew: true };
  }
  function uaLabel(ua) {
    const s = String(ua || '');
    const os = /iPhone|iPad/.test(s) ? 'iPhone' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'جهاز';
    const br = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /Firefox\//.test(s) ? 'Firefox' : '';
    return os + (br ? ' · ' + br : '');
  }

  /* ---------- البث اللحظي للعملاء ---------- */
  const streams = new Map(); // cid -> Set(res)
  let pending = new Set(), flushT = null;
  function push(cid) {
    if (!cid) return;
    pending.add(cid);
    if (!flushT) flushT = setTimeout(() => {
      flushT = null;
      for (const c of pending) for (const res of streams.get(c) || []) { try { res.write('event: change\ndata: 1\n\n'); } catch (e) { /* */ } }
      pending = new Set();
    }, 30);
  }
  setInterval(() => { for (const set of streams.values()) for (const r of set) { try { r.write(': ping\n\n'); } catch (e) { /* */ } } }, 25000);
  function notify(cid, key, params, ref) { q.note.run(cid, now(), key, params ? JSON.stringify(params) : null, ref || null); push(cid); }

  /* ---------- الطلبات ---------- */
  function logReq(r, by, action, note) { const l = J(r.log, []); l.push({ at: now(), by, action, note: note || '' }); return JSON.stringify(l); }
  function saveReq(r, by, action, note) {
    r.updated_at = now(); r.log = logReq(r, by, action, note);
    P(`UPDATE requests SET status = ?, assigned = ?, data = ?, paused_ms = ?, paused_at = ?, overdue_notified = ?, pay_code = ?, pay_expires = ?, transfer_id = ?,
      op_id = ?, reason = ?, claimed_at = ?, done_at = ?, updated_at = ?, log = ? WHERE id = ?`).run(r.status, r.assigned, typeof r.data === 'string' ? r.data : JSON.stringify(r.data),
      r.paused_ms, r.paused_at, r.overdue_notified, r.pay_code, r.pay_expires, r.transfer_id, r.op_id, r.reason, r.claimed_at, r.done_at, r.updated_at, r.log, r.id);
  }
  function newRequest(cid, kind, data, extra) {
    const c = q.customer.get(cid);
    const id = rid(), no = F.nextSeq('request', 10001), at = now();
    const r = Object.assign({ id, no, customer_id: cid, kind, status: 'new', branch: c.branch || CASH_BRANCHES[0], country: null, assigned: null, data, amount: null, currency: null,
      sla_min: cfg().slaMin[kind] || 60, paused_ms: 0, paused_at: null, overdue_notified: 0, pay_code: null, pay_expires: null, transfer_id: null, op_id: null, reason: null,
      created_at: at, claimed_at: null, done_at: null, updated_at: at, log: '[]' }, extra || {});
    r.log = logReq(r, 'c:' + cid, 'created');
    P(`INSERT INTO requests (id, no, customer_id, kind, status, branch, country, assigned, data, amount, currency, sla_min, paused_ms, pay_code, pay_expires, created_at, updated_at, log, op_id, transfer_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`).run(r.id, r.no, cid, kind, r.status, r.branch, r.country, r.assigned, JSON.stringify(data), r.amount, r.currency,
      r.sla_min, r.pay_code, r.pay_expires, at, at, r.log, r.op_id, r.transfer_id);
    audit('c:' + cid, 'creq_create', r.id, kind + ' #' + no);
    return r;
  }
  const OPEN = ['new', 'awaiting_payment', 'claimed', 'in_progress', 'waiting_customer', 'awaiting_approval', 'ready'];
  function releaseHolds(rq) { F.q.closeHolds.run('released', now(), 'req:' + rq.id); }
  function usdOf(minor, c) { return F.usdOf(minor, c); }
  function checkLimits(cid, usd) {
    const c = q.customer.get(cid), lim = cfg().limits[c.kyc === 'full' ? 'full' : 'basic'];
    if (usd == null) return;
    const used = (since) => P("SELECT amount, currency FROM requests WHERE customer_id = ? AND kind IN ('transfer', 'exchange') AND status NOT IN ('rejected', 'cancelled', 'expired') AND created_at >= ?")
      .all(cid, since).reduce((s, r) => s + (usdOf(r.amount, r.currency) || 0), 0);
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const m0 = new Date(d0); m0.setDate(1);
    if (used(d0.toISOString()) + usd > lim.day) fail('limit_day');
    if (used(m0.toISOString()) + usd > lim.month) fail('limit_month');
  }
  function approvedCustomer(cid) {
    const a = q.auth.get(cid), c = q.customer.get(cid);
    if (!a || !a.approved || !c || c.status !== 'active') fail('account_not_active', 403);
    return c;
  }
  function balancesOn() { return cfg().balances === true; }

  /* ---------- رابط العمليات المالية بالطلبات ---------- */
  fin.hooks.opDecided.push((opId, status, result, reason) => {
    const r = P('SELECT * FROM requests WHERE op_id = ?').get(opId);
    if (!r) return;
    if (status === 'posted') {
      r.status = 'done'; r.done_at = now();
      if (result && result.transferId) r.transfer_id = result.transferId;
      saveReq(r, 'system', 'posted');
      notify(r.customer_id, 'req_done', { no: r.no, kind: r.kind, transferNo: result && result.no }, 'req:' + r.id);
    } else {
      releaseHolds(r);
      r.status = 'rejected'; r.reason = reason || ''; r.done_at = now();
      saveReq(r, 'system', 'op_' + status, reason);
      notify(r.customer_id, 'req_rejected', { no: r.no, kind: r.kind, reason: reason || '' }, 'req:' + r.id);
    }
  });
  fin.hooks.transferPaid.push((t) => {
    for (const r of P("SELECT * FROM requests WHERE kind = 'withdraw' AND transfer_id = ? AND status IN ('new', 'claimed', 'in_progress', 'ready', 'waiting_customer')").all(t.id)) {
      r.status = 'done'; r.done_at = now(); saveReq(r, 'system', 'paid'); notify(r.customer_id, 'req_done', { no: r.no, kind: r.kind }, 'req:' + r.id);
    }
    const ids = new Set([t.sender_customer, t.ben_customer].filter(Boolean));
    const bc = t.ben_phone && q.customerByPhone.get(t.ben_phone); if (bc) ids.add(bc.id);
    for (const cid of ids) notify(cid, 'transfer_paid', { no: t.no }, 'transfer:' + t.id);
  });
  fin.hooks.rateChanged.push((c, branch, buy, sell) => {
    if (branch !== '*') return;
    for (const a of P('SELECT * FROM price_alerts WHERE currency = ? AND active = 1').all(c)) {
      const v = a.side === 'buy' ? buy : sell;
      if ((a.direction === 'above' && v >= a.target) || (a.direction === 'below' && v <= a.target)) {
        P('UPDATE price_alerts SET active = 0, fired_at = ? WHERE id = ?').run(now(), a.id);
        notify(a.customer_id, 'price_alert', { currency: c, side: a.side, rate: v, target: a.target }, 'rate:' + c);
      }
    }
  });

  /* ---------- المحادثة ---------- */
  function pickAgent(branch) {
    const cands = KG.activeIds(members).filter((k) => ['employee', 'manager'].includes(members[k].role) && members[k].branch === branch);
    if (!cands.length) return null;
    const load = (k) => Number(P("SELECT COUNT(*) AS n FROM chats WHERE assigned = ? AND status = 'open'").get(k).n);
    cands.sort((a, b) => ((members[a].role === 'employee' ? 0 : 1) - (members[b].role === 'employee' ? 0 : 1)) || (isOnline(b) - isOnline(a)) || (load(a) - load(b)));
    return cands[0];
  }
  function openChat(cid, link) {
    let ch = P("SELECT * FROM chats WHERE customer_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 1").get(cid);
    if (!ch) {
      const c = q.customer.get(cid);
      const id = rid();
      P("INSERT INTO chats (id, customer_id, request_id, transfer_id, assigned, status, created_at, last_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)")
        .run(id, cid, link.requestId || null, link.transferId || null, pickAgent(c.branch), now(), now());
      ch = q.chat.get(id);
    } else if (link.requestId || link.transferId) {
      P('UPDATE chats SET request_id = COALESCE(?, request_id), transfer_id = COALESCE(?, transfer_id) WHERE id = ?').run(link.requestId || null, link.transferId || null, ch.id);
    }
    return q.chat.get(ch.id);
  }
  function addMsg(chatId, sender, userId, text, fileId, internal) {
    const at = now();
    P('INSERT INTO messages (chat_id, sender, user_id, text, file_id, at, internal) VALUES (?, ?, ?, ?, ?, ?, ?)').run(chatId, sender, userId || null, text || null, fileId || null, at, internal ? 1 : 0);
    P('UPDATE chats SET last_at = ? WHERE id = ?').run(at, chatId);
    if (sender === 's') P('UPDATE chats SET first_reply_at = COALESCE(first_reply_at, ?) WHERE id = ?').run(at, chatId);
  }

  /* ======================================================================
   * واجهة العميل
   * ====================================================================== */
  const quotes = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, v] of quotes) if (v.expires < t - 60000) quotes.delete(k); }, 60000);
  const inqHits = new Map();

  function publicData() {
    const c = cfg();
    const rates = P('SELECT currency, branch, buy, sell, updated_at AS updatedAt FROM rates').all();
    return {
      rates, base: KG.BASE, currencies: F.setting('currencies', KG.DEFAULT_CURRENCIES),
      history: P('SELECT currency, buy, sell, at FROM rate_log WHERE branch = ? AND buy IS NOT NULL AND at >= ? ORDER BY id').all('*', [new Date(Date.now() - 30 * 864e5).toISOString(), F.setting('rate_basis_since', '')].sort().pop()),
      commRules: P('SELECT from_country, country, method, currency, min_amt, max_amt, fixed, pct, min_fee FROM comm_rules').all(),
      branchCountry: KG.BRANCH_COUNTRY,
      branches: CASH_BRANCHES.map((b) => Object.assign({ name: b, openNow: branchOpen(b) }, c.branches[b] || {})),
      agents: P('SELECT a.id, a.country, a.city, a.address, a.phone, a.hours FROM agents a WHERE a.active = 1').all().filter((a) => members[a.id] && members[a.id].active !== false)
        .map((a) => Object.assign({}, a, { name: members[a.id].label })),
      features: { balances: balancesOn() }, expected: c.expected, cashPayHours: c.cashPayHours, exchangeCapUsd: c.exchangeCapUsd
    };
  }

  function transferForCustomer(t, cid, phone, approved) {
    const sent = t.sender_customer === cid;
    const v = { id: t.id, no: t.no, status: t.status, country: t.country, city: t.city, payoutKind: t.payout_kind, payoutBranch: t.payout_branch,
      payoutAgent: t.payout_agent ? (members[t.payout_agent] || {}).label : null, amount: t.amount, currency: t.currency, createdAt: t.created_at, paidAt: t.paid_at,
      direction: sent ? 'out' : 'in', benName: t.ben_name, senderName: t.sender_name };
    if (sent) { v.commission = t.commission; v.benPhone = t.ben_phone; v.purpose = t.purpose; }
    if ((sent || approved) && ['ready', 'processing'].includes(t.status)) v.code = t.code;
    return v;
  }

  function customerState(cid) {
    const c = q.customer.get(cid), a = q.auth.get(cid), k = q.kyc.get(cid);
    const approved = !!(a && a.approved && c.status === 'active');
    const out = {
      me: { id: c.id, name: c.name, phone: c.phone, branch: c.branch, kyc: c.kyc, cls: c.cls, status: c.status, approved, lang: a.lang || 'ar', idNo: c.id_no },
      kyc: k ? { status: k.status, docType: k.doc_type, reason: k.reason, front: !!k.front, back: !!k.back, selfie: !!k.selfie } : { status: 'none' },
      public: publicData(),
      requests: P('SELECT * FROM requests WHERE customer_id = ? ORDER BY created_at DESC LIMIT 60').all(cid).map((r) => {
        const d = J(r.data, {});
        const v = { id: r.id, no: r.no, kind: r.kind, status: r.status, amount: r.amount, currency: r.currency, country: r.country, createdAt: r.created_at, doneAt: r.done_at, reason: r.reason,
          payCode: r.status === 'awaiting_payment' ? r.pay_code : null, payExpires: r.pay_expires, benName: d.benName, fee: d.fee, mode: d.mode, from: d.from, to: d.to, out: d.out };
        if (r.transfer_id) { const t = F.q.transfer.get(r.transfer_id); if (t) v.transferNo = t.no; }
        return v;
      }),
      notes: P('SELECT id, at, key, params, ref, read FROM cnotes WHERE customer_id = ? ORDER BY id DESC LIMIT 50').all(cid).map((n) => Object.assign({}, n, { params: J(n.params, {}) })),
      beneficiaries: P('SELECT * FROM beneficiaries WHERE customer_id = ? ORDER BY name').all(cid),
      alerts: P('SELECT * FROM price_alerts WHERE customer_id = ? ORDER BY created_at DESC').all(cid),
      devices: P('SELECT id, label, first_at, last_at, pin IS NOT NULL AS hasPin FROM cust_devices WHERE customer_id = ? AND removed = 0 ORDER BY last_at DESC').all(cid)
    };
    const chats = P('SELECT * FROM chats WHERE customer_id = ? ORDER BY last_at DESC LIMIT 5').all(cid);
    out.chats = chats.map((ch) => ({ id: ch.id, status: ch.status, rating: ch.rating, requestId: ch.request_id, transferId: ch.transfer_id, agent: ch.assigned ? label(ch.assigned) : null,
      createdAt: ch.created_at, closedAt: ch.closed_at,
      messages: P('SELECT id, sender, text, file_id AS fileId, at, read_at AS readAt, user_id FROM messages WHERE chat_id = ? AND internal = 0 ORDER BY id DESC LIMIT 150').all(ch.id).reverse()
        .map((m) => ({ id: m.id, sender: m.sender, text: m.text, fileId: m.fileId, fileMime: m.fileId ? (q.file.get(m.fileId) || {}).mime : null, at: m.at, readAt: m.readAt, by: m.sender === 's' ? label(m.user_id) : null })) }));
    const ts = P('SELECT * FROM transfers WHERE sender_customer = ? OR ben_customer = ? OR (ben_phone = ? AND ben_phone IS NOT NULL) ORDER BY created_at DESC LIMIT 60').all(cid, cid, c.phone);
    out.transfers = ts.map((t) => transferForCustomer(t, cid, c.phone, approved));
    const lim = cfg().limits[c.kyc === 'full' ? 'full' : 'basic'];
    out.limits = { dayUsd: lim.day, monthUsd: lim.month };
    if (approved && balancesOn()) {
      out.balances = {};
      for (const r of P("SELECT id, currency FROM accounts WHERE kind = 'customer' AND owner = ?").all(cid)) {
        const bal = -F.balance(r.id), h = F.held(r.id);
        if (bal || h) out.balances[r.currency] = { avail: bal - h, held: h, total: bal };
      }
      out.movements = P(`SELECT l.debit, l.credit, a.currency, j.id, j.at, j.memo FROM lines l JOIN accounts a ON a.id = l.account_id JOIN journal j ON j.id = l.journal_id
        WHERE a.kind = 'customer' AND a.owner = ? ORDER BY j.id DESC LIMIT 10`).all(cid).map((x) => ({ id: x.id, at: x.at, memo: x.memo, currency: x.currency, amount: Number(x.credit) - Number(x.debit) }));
    }
    return out;
  }

  function benFrom(cid, p) {
    if (p.benId) {
      const b = P('SELECT * FROM beneficiaries WHERE id = ? AND customer_id = ?').get(String(p.benId), cid);
      if (!b) fail('not_found', 404);
      return { name: b.name, phone: b.phone, bank: b.bank, country: b.country, city: b.city };
    }
    return { name: str(p.benName, 80, 'name', true), phone: p.benPhone ? F.phoneNorm(p.benPhone) : '', bank: str(p.benBank, 300, 'bank'), country: str(p.country, 40, 'country'), city: str(p.city, 60, 'city') };
  }

  const cActions = {
    kycSet(cid, p) {
      const k = q.kyc.get(cid);
      if (k && ['submitted', 'approved'].includes(k.status)) fail('kyc_locked');
      const field = ['front', 'back', 'selfie'].includes(p.field) ? p.field : fail('bad_field');
      const f = q.file.get(String(p.fileId || ''));
      if (!f || f.customer_id !== cid || !f.kind.startsWith('kyc')) fail('bad_file');
      P(`INSERT INTO kyc (customer_id, status, ${field}, doc_type, updated_at) VALUES (?, 'draft', ?, ?, ?)
        ON CONFLICT(customer_id) DO UPDATE SET ${field} = excluded.${field}, status = 'draft', doc_type = COALESCE(excluded.doc_type, kyc.doc_type), updated_at = excluded.updated_at`)
        .run(cid, f.id, ['passport', 'id'].includes(p.docType) ? p.docType : null, now());
      return {};
    },
    kycSubmit(cid) {
      const k = q.kyc.get(cid);
      if (!k || !k.front || !k.selfie) fail('kyc_incomplete');
      if (k.doc_type !== 'passport' && !k.back) fail('kyc_need_back');
      if (k.status === 'submitted') fail('kyc_locked');
      P("UPDATE kyc SET status = 'submitted', submitted_at = ?, reason = NULL WHERE customer_id = ?").run(now(), cid);
      if (!P("SELECT id FROM requests WHERE customer_id = ? AND kind = 'register' AND status IN ('new', 'claimed', 'in_progress', 'waiting_customer')").get(cid)) newRequest(cid, 'register', {});
      return {};
    },
    transferRequest(cid, p) {
      const c = approvedCustomer(cid);
      const ben = benFrom(cid, p);
      const country = str(p.country || ben.country, 40, 'country', true);
      const cur = CURRENCIES.includes(p.currency) ? p.currency : fail('bad_currency');
      const amount = toMinor(p.amount, cur); if (!amount || amount <= 0) fail('bad_amount');
      const payoutKind = ['branch', 'agent', 'bank'].includes(p.payoutKind) ? p.payoutKind : fail('bad_payout');
      const d = { benName: ben.name, benPhone: ben.phone, country, city: str(p.city || ben.city, 60, 'city'), payoutKind, purpose: str(p.purpose, 120, 'purpose') };
      if (payoutKind === 'branch') { if (!CASH_BRANCHES.includes(p.payoutBranch)) fail('bad_branch'); d.payoutBranch = p.payoutBranch; }
      if (payoutKind === 'agent') { const ag = P('SELECT * FROM agents WHERE id = ? AND active = 1').get(String(p.payoutAgent || '')); if (!ag) fail('bad_agent'); d.payoutAgent = ag.id; }
      if (payoutKind === 'bank') { d.benBank = str(p.benBank || ben.bank, 300, 'bank', true); }
      const rule = F.findRule(KG.BRANCH_COUNTRY[c.branch] || '*', country, F.methodOf(payoutKind), cur, amount);
      if (!rule) fail('no_fee_rule');
      d.fee = F.feeByRule(rule, amount);
      const source = p.source === 'balance' ? 'balance' : 'cash';
      if (source === 'balance' && !balancesOn()) fail('balances_off');
      checkLimits(cid, usdOf(amount, cur));
      d.source = source;
      const extra = { amount, currency: cur, country };
      if (source === 'cash') {
        extra.status = 'awaiting_payment';
        extra.pay_code = String(crypto.randomInt(100000, 1000000));
        extra.pay_expires = new Date(Date.now() + cfg().cashPayHours * 3600000).toISOString();
      }
      const r = newRequest(cid, 'transfer', d, extra);
      if (source === 'balance') {
        const acc = F.A.cust(cid, cur);
        F.q.insHold.run(acc, amount + d.fee, 'req:' + r.id, now());
        if (F.custAvail(acc) < 0) fail('insufficient');
      }
      if (p.saveBen && !p.benId) P('INSERT INTO beneficiaries (id, customer_id, name, phone, country, city, bank, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(rid(), cid, ben.name, ben.phone || null, country, d.city || null, d.benBank || null, now());
      return { id: r.id, no: r.no, payCode: r.pay_code };
    },
    withdrawRequest(cid, p) {
      const c = approvedCustomer(cid);
      const t = F.q.transfer.get(String(p.transferId || ''));
      if (!t || !(t.ben_customer === cid || t.ben_phone === c.phone)) fail('not_found', 404);
      if (t.status !== 'ready') fail('transfer_not_ready');
      const mode = p.mode === 'account' ? 'account' : 'cash';
      if (mode === 'account' && !balancesOn()) fail('balances_off');
      if (P("SELECT id FROM requests WHERE kind = 'withdraw' AND transfer_id = ? AND status IN ('new', 'claimed', 'in_progress', 'ready')").get(t.id)) fail('already_requested');
      const r = newRequest(cid, 'withdraw', { mode, when: str(p.when, 40, 'when'), transferNo: t.no, benName: t.ben_name },
        { amount: t.amount, currency: t.currency, country: t.country, transfer_id: t.id, branch: t.payout_kind === 'branch' ? t.payout_branch : c.branch });
      return { id: r.id, no: r.no };
    },
    exchangeQuote(cid, p) {
      const c = approvedCustomer(cid);
      if (!balancesOn()) fail('balances_off');
      const from = CURRENCIES.includes(p.from) ? p.from : fail('bad_currency'), to = CURRENCIES.includes(p.to) ? p.to : fail('bad_currency');
      if (from === to) fail('same_currency');
      const amount = toMinor(p.amount, from); if (!amount || amount <= 0) fail('bad_amount');
      const rf = F.rateOf(from, c.branch), rt = F.rateOf(to, c.branch);
      if (!rf || !rt) fail('no_rate');
      const rate = rf.buy / rt.sell;
      const out = Math.floor(KG.toMajor(amount, from) * rate * Math.pow(10, KG.DEC[to]) + 1e-7);
      const id = crypto.randomBytes(9).toString('base64url');
      const qd = { id, cid, from, to, amount, out, rate: Number(rate.toPrecision(10)), expires: Date.now() + 60000 };
      quotes.set(id, qd);
      return { quiet: true, quote: { id, from, to, amount, out, rate: qd.rate, expiresAt: new Date(qd.expires).toISOString(), overCap: (usdOf(amount, from) || Infinity) > cfg().exchangeCapUsd } };
    },
    exchangeConfirm(cid, p, ctxReq) {
      const c = approvedCustomer(cid);
      if (!balancesOn()) fail('balances_off');
      const qd = quotes.get(String(p.quoteId || ''));
      if (!qd || qd.cid !== cid) fail('quote_expired');
      if (qd.expires < Date.now()) { quotes.delete(qd.id); fail('quote_expired'); }
      verifyPinOrPass(cid, ctxReq, p);
      quotes.delete(qd.id);
      const usd = usdOf(qd.amount, qd.from);
      checkLimits(cid, usd);
      const acc = F.A.cust(cid, qd.from);
      if (F.custAvail(acc) < qd.amount) fail('insufficient');
      const over = (usd == null ? Infinity : usd) > cfg().exchangeCapUsd;
      const mf = F.mid(qd.from, c.branch), mt = F.mid(qd.to, c.branch);
      const data = { customerId: cid, walkIn: '', from: qd.from, to: qd.to, amount: qd.amount, out: qd.out, rate: qd.rate, custom: false, src: 'account', dst: 'account',
        profitBase: mf && mt ? Math.round(KG.toMajor(qd.amount, qd.from) * mf - KG.toMajor(qd.out, qd.to) * mt) : null, viaApp: true };
      const r = newRequest(cid, 'exchange', { from: qd.from, to: qd.to, out: qd.out, rate: qd.rate }, { amount: qd.amount, currency: qd.from, status: over ? 'awaiting_approval' : 'done' });
      const res = F.submitPlan('c:' + cid, 'exchange', { branch: c.branch, cash: false, needs: over ? 'manager' : null, holds: over ? [{ a: acc, amount: qd.amount }] : [], data,
        summary: 'مصارفة من التطبيق ' + M(qd.amount, qd.from) + ' إلى ' + M(qd.out, qd.to) + ' · ' + c.name });
      const row = q.request.get(r.id); row.op_id = res.opId; if (!over) row.done_at = now();
      saveReq(row, 'c:' + cid, over ? 'sent_for_approval' : 'posted');
      return { id: r.id, no: r.no, status: over ? 'awaiting_approval' : 'done' };
    },
    cancelRequest(cid, p) {
      const r = q.request.get(String(p.id || ''));
      if (!r || r.customer_id !== cid) fail('not_found', 404);
      if (!['new', 'awaiting_payment'].includes(r.status)) fail('cannot_cancel');
      releaseHolds(r);
      r.status = 'cancelled'; r.done_at = now(); saveReq(r, 'c:' + cid, 'cancelled');
      return {};
    },
    requestReply(cid, p) {
      const r = q.request.get(String(p.id || ''));
      if (!r || r.customer_id !== cid) fail('not_found', 404);
      const ch = openChat(cid, { requestId: r.id });
      addMsg(ch.id, 'c', null, str(p.text, 2000, 'text', true));
      if (r.status === 'waiting_customer') { r.paused_ms += Date.now() - new Date(r.paused_at).getTime(); r.paused_at = null; r.status = 'in_progress'; saveReq(r, 'c:' + cid, 'customer_replied'); }
      return {};
    },
    chatSend(cid, p) {
      const c = q.customer.get(cid);
      const text = str(p.text, 2000, 'text');
      let fileId = null;
      if (p.fileId) { const f = q.file.get(String(p.fileId)); if (!f || f.customer_id !== cid || f.kind !== 'chat') fail('bad_file'); fileId = f.id; }
      if (!text && !fileId) fail('empty');
      const link = {};
      if (p.transferId) { const t = F.q.transfer.get(String(p.transferId)); if (t && (t.sender_customer === cid || t.ben_customer === cid || t.ben_phone === c.phone)) link.transferId = t.id; }
      if (p.requestId) { const r = q.request.get(String(p.requestId)); if (r && r.customer_id === cid) link.requestId = r.id; }
      const ch = openChat(cid, link);
      const firstToday = !P("SELECT id FROM messages WHERE chat_id = ? AND sender = 'c' AND at >= ?").get(ch.id, new Date(Date.now() - 6 * 3600000).toISOString());
      addMsg(ch.id, 'c', null, text, fileId);
      if (firstToday && !branchOpen(c.branch)) {
        const b = cfg().branches[c.branch] || {};
        addMsg(ch.id, 'bot', null, JSON.stringify({ key: 'auto_offhours', open: b.open, close: b.close, days: b.days }));
      }
      if (ch.assigned) ctx.alertStaff(ch.assigned, 'رسالة جديدة من العميل ' + c.name, 'chat:' + ch.id, true);
      return { chatId: ch.id };
    },
    chatRead(cid, p) {
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch || ch.customer_id !== cid) fail('not_found', 404);
      P("UPDATE messages SET read_at = ? WHERE chat_id = ? AND sender != 'c' AND read_at IS NULL").run(now(), ch.id);
      return { quietStaff: true };
    },
    chatRate(cid, p) {
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch || ch.customer_id !== cid || ch.status !== 'closed') fail('not_found', 404);
      const n = Math.round(Number(p.rating));
      if (!(n >= 1 && n <= 5)) fail('bad_rating');
      P('UPDATE chats SET rating = ? WHERE id = ?').run(n, ch.id);
      return {};
    },
    benSave(cid, p) {
      const id = p.id ? String(p.id) : rid();
      if (p.id && !P('SELECT id FROM beneficiaries WHERE id = ? AND customer_id = ?').get(id, cid)) fail('not_found', 404);
      P('INSERT INTO beneficiaries (id, customer_id, name, phone, country, city, bank, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, phone = excluded.phone, country = excluded.country, city = excluded.city, bank = excluded.bank')
        .run(id, cid, str(p.name, 80, 'name', true), p.phone ? F.phoneNorm(p.phone) : null, str(p.country, 40, 'country'), str(p.city, 60, 'city'), str(p.bank, 300, 'bank'), now());
      return { id };
    },
    benDelete(cid, p) { P('DELETE FROM beneficiaries WHERE id = ? AND customer_id = ?').run(String(p.id || ''), cid); return {}; },
    alertSet(cid, p) {
      const c = CURRENCIES.includes(p.currency) && p.currency !== KG.BASE ? p.currency : fail('bad_currency');
      const target = Number(p.target); if (!(target > 0)) fail('bad_amount');
      const side = p.side === 'buy' ? 'buy' : 'sell';
      const r = P("SELECT buy, sell FROM rates WHERE currency = ? AND branch = '*'").get(c); const cur0 = r ? r[side] : null;
      const direction = cur0 != null && target < cur0 ? 'below' : 'above';
      if (Number(P('SELECT COUNT(*) AS n FROM price_alerts WHERE customer_id = ? AND active = 1').get(cid).n) >= 10) fail('too_many');
      P('INSERT INTO price_alerts (id, customer_id, currency, side, target, direction, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(rid(), cid, c, side, target, direction, now());
      return {};
    },
    alertDelete(cid, p) { P('DELETE FROM price_alerts WHERE id = ? AND customer_id = ?').run(String(p.id || ''), cid); return {}; },
    profileRequest(cid, p) {
      approvedCustomer(cid);
      const d = { name: str(p.name, 80, 'name'), phone: p.phone ? F.phoneNorm(p.phone) : '', idNo: str(p.idNo, 40, 'idNo'), note: str(p.note, 500, 'note') };
      if (!d.name && !d.phone && !d.idNo) fail('empty');
      const r = newRequest(cid, 'profile', d);
      return { id: r.id, no: r.no };
    },
    setPin(cid, p, ctxReq) {
      const pin = String(p.pin || '');
      if (!/^\d{4}$/.test(pin)) fail('bad_pin');
      if (!ctxReq.device) fail('no_device');
      P('UPDATE cust_devices SET pin = ?, pin_failed = 0 WHERE id = ? AND customer_id = ?').run(hashPass(pin), ctxReq.device, cid);
      return {};
    },
    changePassword(cid, p) {
      const a = q.auth.get(cid);
      if (!checkPass(p.old, a.pass)) fail('wrong_password');
      P('UPDATE cust_auth SET pass = ? WHERE customer_id = ?').run(hashPass(passOk(p.new)), cid);
      audit('c:' + cid, 'cust_password', cid);
      return {};
    },
    setLang(cid, p) { P('UPDATE cust_auth SET lang = ? WHERE customer_id = ?').run(['ar', 'en', 'ru'].includes(p.lang) ? p.lang : 'ar', cid); return { quietStaff: true }; },
    notesRead(cid) { P('UPDATE cnotes SET read = 1 WHERE customer_id = ? AND read = 0').run(cid); return { quietStaff: true }; },
    deviceRemove(cid, p, ctxReq) {
      const id = String(p.id || '');
      if (id === ctxReq.device) fail('current_device');
      P('UPDATE cust_devices SET removed = 1, pin = NULL WHERE id = ? AND customer_id = ?').run(id, cid);
      P('DELETE FROM cust_sessions WHERE device_id = ? AND customer_id = ?').run(id, cid);
      return {};
    }
  };
  function verifyPinOrPass(cid, ctxReq, p) {
    if (p.password) { if (!checkPass(p.password, q.auth.get(cid).pass)) fail('wrong_password'); return; }
    const d = ctxReq.device && q.device.get(ctxReq.device);
    if (!d || !d.pin) fail('pin_required');
    if (d.pin_failed >= 5) fail('pin_locked');
    if (!checkPass(String(p.pin || ''), d.pin)) {
      ctxReq.afterFail(() => P('UPDATE cust_devices SET pin_failed = pin_failed + 1 WHERE id = ?').run(d.id));
      fail('wrong_pin');
    }
    P('UPDATE cust_devices SET pin_failed = 0 WHERE id = ?').run(d.id);
  }

  /* ---------- طرق HTTP للعميل ---------- */
  async function handle(req, res, url, h) {
    const p = url.pathname;
    const ip = h.clientIp(req);
    const secure = h.isSecure(req);
    if (req.method === 'GET' && p === '/app/api/public') return h.send(res, 200, publicData());
    if (req.method === 'GET' && p === '/app/api/state') {
      const s = sessionOf(req);
      if (!s) return h.send(res, 401, { error: 'login' });
      return h.send(res, 200, customerState(s.cid));
    }
    if (req.method === 'GET' && p === '/app/api/events') {
      const s = sessionOf(req);
      if (!s) return h.send(res, 401, { error: 'login' });
      res.writeHead(200, Object.assign({}, h.SEC_HEADERS, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }));
      res.write('retry: 4000\n\n');
      if (!streams.has(s.cid)) streams.set(s.cid, new Set());
      streams.get(s.cid).add(res);
      req.on('close', () => { const set = streams.get(s.cid); if (set) { set.delete(res); if (!set.size) streams.delete(s.cid); } });
      return;
    }
    if (req.method === 'GET' && p.startsWith('/app/api/file/')) {
      const s = sessionOf(req);
      if (!s) return h.send(res, 401, { error: 'login' });
      const f = readFile(p.slice('/app/api/file/'.length));
      if (!f || f.meta.customer_id !== s.cid) return h.send(res, 404, { error: 'not_found' });
      return h.send(res, 200, f.data, { 'Content-Type': f.meta.mime, 'Cache-Control': 'private, max-age=3600' });
    }
    if (req.method === 'GET' && p === '/app/api/statement') {
      const s = sessionOf(req);
      if (!s) return h.send(res, 401, { error: 'login' });
      approvedCustomer(s.cid);
      if (!balancesOn()) fail('balances_off');
      const c = url.searchParams.get('currency');
      if (!CURRENCIES.includes(c)) fail('bad_currency');
      const st = F.statement(F.account(F.A.cust(s.cid, c)), url.searchParams.get('from'), url.searchParams.get('to'));
      st.rows = st.rows.map((x) => ({ journal: x.journal, at: x.at, memo: x.memo, amount: x.amount, balance: x.balance }));
      delete st.account.owner;
      return h.send(res, 200, st);
    }
    if (req.method !== 'POST') return h.send(res, 404, { error: 'not_found' });
    if (req.headers['x-kg'] !== '1' || !String(req.headers['content-type'] || '').startsWith('application/json')) return h.send(res, 403, { error: 'forbidden' });
    const body = await h.readJson(req, p === '/app/api/upload' ? 15 * 1024 * 1024 : 64 * 1024);

    if (p === '/app/api/inquiry') {
      const key = ip + '|' + (cookies(req).kg_dev || '');
      const list = (inqHits.get(key) || []).filter((t) => t > Date.now() - 3600000);
      if (list.length >= 10) return h.send(res, 429, { error: 'too_many' });
      list.push(Date.now()); inqHits.set(key, list);
      let phone; try { phone = F.phoneNorm(body.phone); } catch (e) { return h.send(res, 400, { error: 'bad_phone' }); }
      const t = F.q.transferByNo.get(String(body.no || '').trim().toUpperCase());
      if (!t || (t.sender_phone !== phone && t.ben_phone !== phone)) return h.send(res, 404, { error: 'not_found' });
      return h.send(res, 200, { status: t.status, country: t.country });
    }
    if (p === '/app/api/register/start') {
      const name = str(body.name, 80, 'name', true);
      const phone = F.phoneNorm(body.phone);
      const pass = passOk(body.password);
      if (!body.terms) fail('terms');
      const ex = q.customerByPhone.get(phone);
      if (ex && q.auth.get(ex.id)) fail('phone_registered');
      const branch = CASH_BRANCHES.includes(body.branch) ? body.branch : CASH_BRANCHES[0];
      const r = await issueOtp(phone, 'register', { name, pass: hashPass(pass), branch }, ip, body.channel);
      return h.send(res, 200, Object.assign({ ok: true }, r));
    }
    if (p === '/app/api/register/verify') {
      const phone = F.phoneNorm(body.phone);
      const d = F.tx(() => checkOtpSafe(phone, 'register', body.code));
      let cid;
      F.tx(() => {
        const ex = q.customerByPhone.get(phone);
        if (ex && q.auth.get(ex.id)) fail('phone_registered');
        if (ex) cid = ex.id;
        else { cid = rid(); P('INSERT INTO customers (id, name, phone, branch, id_no, kyc, cls, status, note, created_by, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)').run(cid, d.name, phone, d.branch, 'basic', 'individual', 'pending', 'سجّل من التطبيق', 'app', now()); }
        P('INSERT INTO cust_auth (customer_id, pass, approved, created_at) VALUES (?, ?, 0, ?)').run(cid, d.pass, now());
        P("INSERT INTO kyc (customer_id, status, updated_at) VALUES (?, 'draft', ?) ON CONFLICT(customer_id) DO NOTHING").run(cid, now());
        audit('c:' + cid, 'cust_register', cid, phone);
      });
      const dev = ensureDevice(req, cid, req.headers['user-agent']);
      const ck = [newSession(res, req, cid, dev.id, secure)];
      if (dev.set) ck.push('kg_dev=' + dev.set + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000' + (secure ? '; Secure' : ''));
      broadcast();
      return h.send(res, 200, { ok: true }, { 'Set-Cookie': ck });
    }
    if (p === '/app/api/login') {
      const phone = F.phoneNorm(body.phone);
      const c = q.customerByPhone.get(phone), a = c && q.auth.get(c.id);
      if (a && a.locked_until > Date.now()) return h.send(res, 429, { error: 'locked', until: a.locked_until });
      if (!a || !checkPass(body.password, a.pass)) {
        if (a) { const n = a.failed + 1; P('UPDATE cust_auth SET failed = ?, locked_until = ? WHERE customer_id = ?').run(n >= 5 ? 0 : n, n >= 5 ? Date.now() + 15 * 60000 : 0, c.id); audit('c:' + c.id, 'cust_login_failed', c.id, ip); }
        return h.send(res, 401, { error: 'bad_login' });
      }
      if (c.status === 'suspended') return h.send(res, 403, { error: 'suspended' });
      P('UPDATE cust_auth SET failed = 0, locked_until = 0 WHERE customer_id = ?').run(c.id);
      const dev = ensureDevice(req, c.id, req.headers['user-agent']);
      if (dev.isNew) {
        const others = P('SELECT COUNT(*) AS n FROM cust_devices WHERE customer_id = ? AND removed = 0 AND id != ?').get(c.id, dev.id);
        if (Number(others.n) > 0) notify(c.id, 'new_device', { label: uaLabel(req.headers['user-agent']) }, 'device:' + dev.id);
      }
      audit('c:' + c.id, 'cust_login', c.id, ip);
      const ck = [newSession(res, req, c.id, dev.id, secure)];
      if (dev.set) ck.push('kg_dev=' + dev.set + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000' + (secure ? '; Secure' : ''));
      return h.send(res, 200, { ok: true }, { 'Set-Cookie': ck });
    }
    if (p === '/app/api/pin') {
      const did = deviceOf(req), d = did && q.device.get(did);
      if (!d || d.removed || !d.pin) return h.send(res, 400, { error: 'pin_not_set' });
      if (d.pin_failed >= 5) return h.send(res, 429, { error: 'pin_locked' });
      if (!checkPass(String(body.pin || ''), d.pin)) {
        P('UPDATE cust_devices SET pin_failed = pin_failed + 1 WHERE id = ?').run(d.id);
        if (d.pin_failed + 1 >= 5) P('UPDATE cust_devices SET pin = NULL WHERE id = ?').run(d.id);
        return h.send(res, 401, { error: d.pin_failed + 1 >= 5 ? 'pin_locked' : 'wrong_pin' });
      }
      const c = q.customer.get(d.customer_id);
      if (!c || c.status === 'suspended') return h.send(res, 403, { error: 'suspended' });
      P('UPDATE cust_devices SET pin_failed = 0, last_at = ? WHERE id = ?').run(now(), d.id);
      return h.send(res, 200, { ok: true }, { 'Set-Cookie': [newSession(res, req, d.customer_id, d.id, secure)] });
    }
    if (p === '/app/api/device') {
      const did = deviceOf(req), d = did && q.device.get(did);
      const c = d && !d.removed ? q.customer.get(d.customer_id) : null;
      return h.send(res, 200, { pin: !!(d && !d.removed && d.pin && d.pin_failed < 5), name: c ? c.name.split(' ')[0] : null });
    }
    if (p === '/app/api/forgot/start') {
      const phone = F.phoneNorm(body.phone);
      const c = q.customerByPhone.get(phone);
      if (!c || !q.auth.get(c.id)) return h.send(res, 200, { ok: true, channel: body.channel === 'sms' ? 'sms' : 'whatsapp' }); // لا نكشف هل الرقم مسجّل
      return h.send(res, 200, Object.assign({ ok: true }, await issueOtp(phone, 'reset', null, ip, body.channel)));
    }
    if (p === '/app/api/forgot/reset') {
      const phone = F.phoneNorm(body.phone);
      const pass = passOk(body.password);
      F.tx(() => checkOtpSafe(phone, 'reset', body.code));
      const c = q.customerByPhone.get(phone);
      if (!c) fail('otp_wrong');
      P('UPDATE cust_auth SET pass = ?, failed = 0, locked_until = 0 WHERE customer_id = ?').run(hashPass(pass), c.id);
      P('DELETE FROM cust_sessions WHERE customer_id = ?').run(c.id);
      P('UPDATE cust_devices SET pin = NULL WHERE customer_id = ?').run(c.id);
      audit('c:' + c.id, 'cust_password_reset', c.id, ip);
      return h.send(res, 200, { ok: true });
    }
    if (p === '/app/api/logout') {
      const t = cookies(req).kg_c; if (t) P('DELETE FROM cust_sessions WHERE token = ?').run(sha(t));
      return h.send(res, 200, { ok: true }, { 'Set-Cookie': 'kg_c=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }

    const s = sessionOf(req);
    if (!s) return h.send(res, 401, { error: 'login' });
    if (p === '/app/api/upload') {
      const kind = ['kyc', 'chat'].includes(body.kind) ? body.kind : fail('bad_file');
      const id = saveFile(body.dataUrl, { customerId: s.cid, kind, name: body.name, by: 'c:' + s.cid, maxBytes: kind === 'kyc' ? 6 * 1024 * 1024 : 10 * 1024 * 1024 });
      return h.send(res, 200, { ok: true, fileId: id });
    }
    if (p === '/app/api/action') {
      const fn = Object.prototype.hasOwnProperty.call(cActions, body.type) ? cActions[body.type] : null;
      if (!fn) return h.send(res, 400, { error: 'unknown' });
      const key = typeof body.idem === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.idem) ? 'c:' + s.cid + ':' + body.idem : null;
      if (key) { const prev = P('SELECT result FROM idem WHERE key = ?').get(key); if (prev) return h.send(res, 200, Object.assign(J(prev.result, {}), { ok: true, duplicate: true })); }
      const ctxReq = { device: s.device, afterFail: F.afterFail };
      const result = F.tx(() => {
        const r = fn(s.cid, body.payload || {}, ctxReq) || {};
        if (key) P('INSERT INTO idem (key, user_id, result, at) VALUES (?, ?, ?, ?)').run(key, 'c:' + s.cid, JSON.stringify(r), now());
        return r;
      });
      if (!result.quiet) { push(s.cid); if (!result.quietStaff) broadcast(); }
      return h.send(res, 200, Object.assign({ ok: true }, result));
    }
    return h.send(res, 404, { error: 'not_found' });
  }
  // رمز التحقق: المحاولة الخاطئة تُحسب حتى لو فشل الطلب
  function checkOtpSafe(phone, purpose, code) {
    try { return checkOtp(phone, purpose, code); }
    catch (e) {
      if (e.message === 'otp_wrong') { const o = P('SELECT id FROM otps WHERE phone = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(phone, purpose); if (o) F.afterFail(() => P('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(o.id)); }
      throw e;
    }
  }

  /* ======================================================================
   * جهة الموظفين: صندوق طلبات العملاء، مراجعة الهوية، المحادثات
   * ====================================================================== */
  function canSeeReq(uid, r) {
    const ro = role(uid);
    if (ro === 'gm') return true;
    if (ro === 'manager') return r.branch === branchOf(uid);
    if (ro === 'employee') return r.branch === branchOf(uid) || r.assigned === uid || (r.country && (members[uid].specialties || []).includes(r.country));
    return false;
  }
  function canWork(uid) { return ['gm', 'manager', 'employee'].includes(role(uid)); }
  function getReq(uid, id) {
    const r = q.request.get(String(id || ''));
    if (!r || !canSeeReq(uid, r)) fail('الطلب غير موجود', 404);
    return r;
  }
  function dueAt(r) { return new Date(r.created_at).getTime() + r.sla_min * 60000 + r.paused_ms + (r.paused_at ? Date.now() - new Date(r.paused_at).getTime() : 0); }
  function reqView(r, full) {
    const c = q.customer.get(r.customer_id) || {};
    const d = J(r.data, {});
    const v = { id: r.id, no: r.no, kind: r.kind, status: r.status, branch: r.branch, country: r.country, assigned: r.assigned, amount: r.amount, currency: r.currency,
      customer: { id: c.id, name: c.name, phone: c.phone, kyc: c.kyc, cls: c.cls, status: c.status }, data: d, createdAt: r.created_at, claimedAt: r.claimed_at, doneAt: r.done_at,
      dueAt: new Date(dueAt(r)).toISOString(), paused: !!r.paused_at, reason: r.reason, payExpires: r.pay_expires, transferId: r.transfer_id, opId: r.op_id };
    if (r.transfer_id) { const t = F.q.transfer.get(r.transfer_id); if (t) v.transferNo = t.no; }
    if (full) {
      v.log = J(r.log, []);
      v.payCodeSet = !!r.pay_code;
      if (r.kind === 'register') {
        const k = q.kyc.get(r.customer_id) || {};
        v.kyc = { status: k.status, docType: k.doc_type, front: k.front, back: k.back, selfie: k.selfie, reason: k.reason };
      }
      const ch = P('SELECT id FROM chats WHERE customer_id = ? AND (request_id = ? OR status = ?) ORDER BY last_at DESC LIMIT 1').get(r.customer_id, r.id, 'open');
      v.chatId = ch ? ch.id : null;
    }
    return v;
  }
  function staffState(uid) {
    if (!canWork(uid) && role(uid) !== 'accountant') return null;
    const open = P(`SELECT * FROM requests WHERE status IN (${OPEN.map(() => '?').join(',')}) ORDER BY created_at`).all(...OPEN).filter((r) => canSeeReq(uid, r));
    const closed = P("SELECT * FROM requests WHERE status NOT IN ('" + OPEN.join("','") + "') AND updated_at >= ? ORDER BY updated_at DESC LIMIT 300").all(new Date(Date.now() - 7 * 864e5).toISOString()).filter((r) => canSeeReq(uid, r));
    const ro = role(uid);
    const chats = P("SELECT * FROM chats WHERE status = 'open' OR last_at >= ? ORDER BY last_at DESC LIMIT 200").all(new Date(Date.now() - 3 * 864e5).toISOString()).filter((ch) => {
      if (ro === 'gm') return true;
      const c = q.customer.get(ch.customer_id) || {};
      if (ro === 'manager') return c.branch === branchOf(uid) || ch.assigned === uid;
      return ch.assigned === uid || (!ch.assigned && c.branch === branchOf(uid));
    }).map((ch) => {
      const c = q.customer.get(ch.customer_id) || {};
      const last = P('SELECT sender, text, file_id, at FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 1').get(ch.id);
      const unread = Number(P("SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND sender = 'c' AND id > IFNULL((SELECT MAX(id) FROM messages WHERE chat_id = ? AND sender = 's'), 0)").get(ch.id, ch.id).n);
      return { id: ch.id, status: ch.status, assigned: ch.assigned, customer: { id: c.id, name: c.name, phone: c.phone, branch: c.branch }, requestId: ch.request_id, transferId: ch.transfer_id,
        rating: ch.rating, lastAt: ch.last_at, last: last ? { sender: last.sender, text: last.sender === 'bot' ? '' : last.text, file: !!last.file_id } : null, unread, createdAt: ch.created_at, firstReplyAt: ch.first_reply_at };
    });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return { requests: open.concat(closed).map((r) => reqView(r)), chats, settings: ro === 'gm' ? cfg() : { quickReplies: cfg().quickReplies, balances: balancesOn() },
      doneToday: closed.filter((r) => r.status === 'done' && r.done_at >= today.toISOString()).length };
  }

  function needWork(uid) { if (!canWork(uid)) fail('لا تملك صلاحية تنفيذ طلبات العملاء', 403); }
  function claimFor(uid, r) {
    if (r.assigned && r.assigned !== uid) fail('استلمه ' + label(r.assigned) + ' قبلك');
    if (!r.assigned) { r.assigned = uid; r.claimed_at = now(); if (['new'].includes(r.status)) r.status = 'claimed'; }
  }
  const sActions = {
    crClaim(uid, p) {
      needWork(uid);
      const r = getReq(uid, p.id);
      if (!OPEN.includes(r.status)) fail('الطلب مغلق');
      if (r.assigned === uid) return {};
      claimFor(uid, r);
      saveReq(r, uid, 'claimed');
      notify(r.customer_id, 'req_status', { no: r.no, kind: r.kind, status: 'in_progress' }, 'req:' + r.id);
      return {};
    },
    crReassign(uid, p) {
      const ro = role(uid); if (ro !== 'gm' && ro !== 'manager') fail('إعادة التوزيع للمدير المباشر فقط', 403);
      const r = getReq(uid, p.id);
      const to = p.to ? String(p.to) : null;
      if (to && (!members[to] || !['employee', 'manager', 'gm'].includes(members[to].role))) fail('اختر موظفاً');
      r.assigned = to; r.claimed_at = to ? now() : null; if (!to && r.status === 'claimed') r.status = 'new';
      saveReq(r, uid, 'reassigned', to ? label(to) : 'بلا موظف');
      if (to) ctx.alertStaff(to, 'أُسند إليك طلب العميل رقم ' + r.no, 'creq:' + r.id);
      return {};
    },
    crMessage(uid, p) {
      needWork(uid);
      const r = getReq(uid, p.id);
      claimFor(uid, r);
      const ch = openChat(r.customer_id, { requestId: r.id });
      if (!ch.assigned) P('UPDATE chats SET assigned = ? WHERE id = ?').run(uid, ch.id);
      addMsg(ch.id, 's', uid, str(p.text, 2000, 'الرسالة', true));
      if (p.ask && !r.paused_at) { r.paused_at = now(); r.status = 'waiting_customer'; }
      else if (['claimed', 'new'].includes(r.status)) r.status = 'in_progress';
      saveReq(r, uid, p.ask ? 'asked_customer' : 'message');
      notify(r.customer_id, p.ask ? 'req_need_info' : 'chat_reply', { no: r.no }, 'req:' + r.id);
      return {};
    },
    crExecute(uid, p) {
      needWork(uid);
      const r = getReq(uid, p.id);
      if (!OPEN.includes(r.status) || r.status === 'awaiting_approval') fail('لا يمكن تنفيذ الطلب في حالته الحالية');
      claimFor(uid, r);
      const d = J(r.data, {});
      const c = q.customer.get(r.customer_id);
      let res;
      if (r.kind === 'transfer') {
        if (d.source === 'cash') {
          if (r.status !== 'awaiting_payment' && r.status !== 'claimed' && r.status !== 'in_progress') fail('الطلب ليس بانتظار الدفع');
          if (new Date(r.pay_expires) < new Date()) fail('انتهت صلاحية رمز الدفع. اطلب من العميل إرسال طلب جديد.');
          const a = Buffer.from(String(p.payCode || '').trim()), b = Buffer.from(String(r.pay_code || ''));
          if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail('رمز الدفع غير صحيح');
          if (c.status !== 'active') fail('حساب العميل غير مفعّل');
        } else releaseHolds(r);
        res = F.submit(uid, 'transfer', { source: d.source === 'cash' ? 'cash' : 'account', senderCustomerId: c.id, benName: d.benName, benPhone: d.benPhone, fromCountry: KG.BRANCH_COUNTRY[c.branch] || '', country: d.country, city: d.city,
          payoutKind: d.payoutKind, payoutBranch: d.payoutBranch, payoutAgent: d.payoutAgent, benBank: d.benBank, currency: r.currency, amount: KG.fmtMoney(r.amount, r.currency).replace(/,/g, ''),
          commission: KG.fmtMoney(d.fee, r.currency).replace(/,/g, ''), purpose: d.purpose });
      } else if (r.kind === 'withdraw') {
        if (d.mode === 'account') res = F.submit(uid, 'payout', { transferId: r.transfer_id, _toAccount: c.id, note: 'بطلب العميل رقم ' + r.no });
        else {
          // التجهيز فقط: التسليم الفعلي من شاشة تسليم الحوالة برمز التسليم، ويُغلق الطلب تلقائياً
          r.status = 'ready'; saveReq(r, uid, 'prepared', str(p.note, 300, 'ملاحظة'));
          notify(r.customer_id, 'withdraw_ready', { no: r.no, transferNo: d.transferNo, branch: r.branch }, 'req:' + r.id);
          return { prepared: true };
        }
      } else if (r.kind === 'profile') {
        const name = d.name || c.name, phone = d.phone || c.phone, idNo = d.idNo || c.id_no;
        const other = q.customerByPhone.get(phone); if (other && other.id !== c.id) fail('رقم الجوال مسجّل لعميل آخر');
        P('UPDATE customers SET name = ?, phone = ?, id_no = ?, updated_at = ? WHERE id = ?').run(name, phone, idNo, now(), c.id);
        audit(uid, 'customer_update', c.id, 'بطلب من التطبيق #' + r.no);
        res = { status: 'posted', result: {} };
      } else if (r.kind === 'register') fail('راجع الهوية بزر القبول أو الرفض');
      else if (r.kind === 'exchange') fail('المصارفة فوق السقف تُعتمد من شاشة «الاعتمادات»');
      r.op_id = res.opId || null;
      if (res.status === 'pending') { r.status = 'awaiting_approval'; saveReq(r, uid, 'sent_for_approval'); }
      else {
        r.status = 'done'; r.done_at = now();
        if (res.result && res.result.transferId) r.transfer_id = res.result.transferId;
        saveReq(r, uid, 'executed');
        notify(r.customer_id, 'req_done', { no: r.no, kind: r.kind, transferNo: res.result && res.result.no }, 'req:' + r.id);
      }
      return { status: r.status, result: res.result || null };
    },
    crKyc(uid, p) {
      needWork(uid);
      const ro = role(uid);
      const r = getReq(uid, p.id);
      if (r.kind !== 'register' || !OPEN.includes(r.status)) fail('الطلب ليس مراجعة هوية مفتوحة');
      claimFor(uid, r);
      const c = q.customer.get(r.customer_id);
      if (p.approve) {
        if (ro === 'employee' && !(c.status === 'pending' || c.status === 'active')) fail('غير مسموح');
        P("UPDATE kyc SET status = 'approved', reviewed_by = ?, reviewed_at = ?, reason = NULL WHERE customer_id = ?").run(uid, now(), c.id);
        P("UPDATE customers SET status = 'active', kyc = 'full', id_no = COALESCE(?, id_no), updated_at = ? WHERE id = ?").run(str(p.idNo, 40, 'رقم الهوية') || null, now(), c.id);
        P('UPDATE cust_auth SET approved = 1 WHERE customer_id = ?').run(c.id);
        r.status = 'done'; r.done_at = now(); saveReq(r, uid, 'kyc_approved');
        notify(c.id, 'kyc_approved', {}, 'kyc');
        audit(uid, 'kyc_approve', c.id, c.name);
      } else {
        const reason = str(p.reason, 500, 'سبب الرفض', true);
        P("UPDATE kyc SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, reason = ? WHERE customer_id = ?").run(uid, now(), reason, c.id);
        r.status = 'rejected'; r.reason = reason; r.done_at = now(); saveReq(r, uid, 'kyc_rejected', reason);
        notify(c.id, 'kyc_rejected', { reason }, 'kyc');
        audit(uid, 'kyc_reject', c.id, reason);
      }
      return {};
    },
    crReject(uid, p) {
      needWork(uid);
      const r = getReq(uid, p.id);
      if (!OPEN.includes(r.status) || r.status === 'awaiting_approval') fail('لا يمكن رفض الطلب في حالته الحالية');
      if (r.kind === 'register') fail('ارفض الهوية من زر «رفض الهوية»');
      const reason = str(p.reason, 500, 'سبب الرفض', true);
      releaseHolds(r);
      r.status = 'rejected'; r.reason = reason; r.done_at = now(); if (!r.assigned) r.assigned = uid;
      saveReq(r, uid, 'rejected', reason);
      notify(r.customer_id, 'req_rejected', { no: r.no, kind: r.kind, reason }, 'req:' + r.id);
      return {};
    },
    chatReply(uid, p) {
      needWork(uid);
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch) fail('المحادثة غير موجودة', 404);
      if (ch.assigned && ch.assigned !== uid && role(uid) === 'employee') fail('المحادثة مع ' + label(ch.assigned));
      if (!ch.assigned) P('UPDATE chats SET assigned = ? WHERE id = ?').run(uid, ch.id);
      let fileId = null;
      if (p.fileId) { const f = q.file.get(String(p.fileId)); if (!f || f.uploaded_by !== uid) fail('ملف غير صحيح'); P('UPDATE files SET customer_id = ? WHERE id = ?').run(ch.customer_id, f.id); fileId = f.id; }
      const text = str(p.text, 2000, 'الرسالة');
      if (!text && !fileId) fail('اكتب رسالة');
      if (ch.status === 'closed') P("UPDATE chats SET status = 'open', closed_at = NULL WHERE id = ?").run(ch.id);
      addMsg(ch.id, 's', uid, text, fileId, !!p.internal);
      P("UPDATE messages SET read_at = ? WHERE chat_id = ? AND sender = 'c' AND read_at IS NULL").run(now(), ch.id);
      if (!p.internal) notify(ch.customer_id, 'chat_reply', {}, 'chat:' + ch.id);
      return {};
    },
    chatSeen(uid, p) {
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch || !(ch.assigned === uid || role(uid) !== 'employee')) return { quiet: true };
      P("UPDATE messages SET read_at = ? WHERE chat_id = ? AND sender = 'c' AND read_at IS NULL").run(now(), ch.id);
      push(ch.customer_id);
      return { quiet: true };
    },
    chatAssign(uid, p) {
      needWork(uid);
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch) fail('المحادثة غير موجودة', 404);
      const to = String(p.to || '');
      if (!members[to] || !['employee', 'manager', 'gm'].includes(members[to].role)) fail('اختر موظفاً');
      if (role(uid) === 'employee' && ch.assigned && ch.assigned !== uid) fail('غير مسموح');
      P('UPDATE chats SET assigned = ? WHERE id = ?').run(to, ch.id);
      addMsg(ch.id, 's', uid, 'حُوّلت المحادثة إلى ' + label(to), null, true);
      ctx.alertStaff(to, 'حُوّلت إليك محادثة عميل', 'chat:' + ch.id);
      return {};
    },
    chatClose(uid, p) {
      needWork(uid);
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch || ch.status !== 'open') fail('المحادثة غير مفتوحة');
      P("UPDATE chats SET status = 'closed', closed_at = ? WHERE id = ?").run(now(), ch.id);
      notify(ch.customer_id, 'chat_closed', {}, 'chat:' + ch.id);
      return {};
    },
    chatLink(uid, p) {
      needWork(uid);
      const ch = q.chat.get(String(p.chatId || ''));
      if (!ch) fail('المحادثة غير موجودة', 404);
      const r = p.requestNo ? P('SELECT * FROM requests WHERE no = ? AND customer_id = ?').get(Number(p.requestNo), ch.customer_id) : null;
      if (p.requestNo && !r) fail('لا يوجد طلب بهذا الرقم لهذا العميل');
      P('UPDATE chats SET request_id = ? WHERE id = ?').run(r ? r.id : null, ch.id);
      return {};
    },
    cappSettings(uid, p) {
      if (role(uid) !== 'gm') fail('للمدير العام فقط', 403);
      const cur = cfg();
      const n = (v, min, max, def) => { const x = Number(v); return isFinite(x) && x >= min && x <= max ? Math.round(x) : def; };
      const out = {
        balances: !!p.balances,
        slaMin: {}, limits: { basic: {}, full: {} }, branches: {},
        cashPayHours: n(p.cashPayHours, 1, 720, cur.cashPayHours), exchangeCapUsd: n(p.exchangeCapUsd, 0, 1e9, cur.exchangeCapUsd), exchangeApproveMin: n(p.exchangeApproveMin, 5, 1440, cur.exchangeApproveMin),
        sessionMin: n(p.sessionMin, 2, 120, cur.sessionMin),
        quickReplies: Array.isArray(p.quickReplies) ? p.quickReplies.map((s) => str(s, 300, 'رد جاهز')).filter(Boolean).slice(0, 30) : cur.quickReplies,
        expected: { cash: str((p.expected || {}).cash, 60, 'المدة') || cur.expected.cash, bank: str((p.expected || {}).bank, 60, 'المدة') || cur.expected.bank }
      };
      for (const k of Object.keys(DEFAULTS.slaMin)) out.slaMin[k] = n((p.slaMin || {})[k], 1, 100000, cur.slaMin[k]);
      for (const l of ['basic', 'full']) for (const k of ['day', 'month']) out.limits[l][k] = n(((p.limits || {})[l] || {})[k], 0, 1e9, cur.limits[l][k]);
      for (const b of CASH_BRANCHES) {
        const x = (p.branches || {})[b] || {}, c0 = cur.branches[b] || {};
        out.branches[b] = { address: str(x.address, 200, 'العنوان'), phone: str(x.phone, 40, 'الهاتف'), days: str(x.days, 60, 'أيام الدوام'), open: n(x.open, 0, 23, c0.open), close: n(x.close, 1, 24, c0.close), tz: c0.tz || DEFAULTS.branches[b].tz };
      }
      if (out.balances !== cur.balances) audit(uid, 'capp_balances', null, out.balances ? 'تفعيل أرصدة العملاء' : 'إيقاف أرصدة العملاء');
      F.setSetting('capp', out);
      audit(uid, 'capp_settings', null, '');
      for (const cid of streams.keys()) push(cid);
      return {};
    }
  };
  const staffActions = {};
  for (const name of Object.keys(sActions)) {
    staffActions[name] = (uid, p) => {
      const key = typeof p.idem === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(p.idem) ? uid + ':' + p.idem : null;
      if (key) { const prev = P('SELECT result FROM idem WHERE key = ?').get(key); if (prev) return Object.assign(J(prev.result, {}), { duplicate: true }); }
      return F.tx(() => {
        const r = sActions[name](uid, p) || {};
        if (key) P('INSERT INTO idem (key, user_id, result, at) VALUES (?, ?, ?, ?)').run(key, uid, JSON.stringify(r), now());
        return r;
      });
    };
  }
  /* ما يُرسل للعميل بعد أي إجراء من الموظفين يمسّه */
  function afterStaffAction() { for (const cid of streams.keys()) push(cid); }

  function staffGet(path, uid, query) {
    if (path === '/api/capp/request') {
      const r = getReq(uid, query.get('id'));
      const v = reqView(r, true);
      if (v.chatId) v.messages = P('SELECT id, sender, user_id, text, file_id, at, read_at, internal FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 100').all(v.chatId).reverse();
      const c = q.customer.get(r.customer_id);
      v.history = P('SELECT no, kind, status, created_at FROM requests WHERE customer_id = ? AND id != ? ORDER BY created_at DESC LIMIT 10').all(r.customer_id, r.id);
      v.customer.idNo = c.id_no; v.customer.branch = c.branch; v.customer.createdAt = c.created_at;
      return v;
    }
    if (path === '/api/capp/chat') {
      const ch = q.chat.get(String(query.get('id') || ''));
      if (!ch) fail('غير موجود', 404);
      const ro = role(uid), c = q.customer.get(ch.customer_id) || {};
      if (!(ro === 'gm' || (ro === 'manager' && c.branch === branchOf(uid)) || ch.assigned === uid || (!ch.assigned && c.branch === branchOf(uid) && ro === 'employee'))) fail('غير مسموح', 403);
      return { id: ch.id, status: ch.status, assigned: ch.assigned, rating: ch.rating, requestId: ch.request_id, transferId: ch.transfer_id,
        customer: { id: c.id, name: c.name, phone: c.phone, branch: c.branch, status: c.status },
        request: ch.request_id ? reqView(q.request.get(ch.request_id)) : null,
        transfer: ch.transfer_id ? (() => { const t = F.q.transfer.get(ch.transfer_id); return t ? { id: t.id, no: t.no, status: t.status, amount: t.amount, currency: t.currency, country: t.country } : null; })() : null,
        messages: P('SELECT id, sender, user_id, text, file_id, at, read_at, internal FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 200').all(ch.id).reverse()
          .map((m) => Object.assign({}, m, { fileMime: m.file_id ? (q.file.get(m.file_id) || {}).mime : null })) };
    }
    if (path === '/api/capp/report') {
      if (!['gm', 'manager'].includes(role(uid))) fail('غير مسموح', 403);
      const from = query.get('from') || '0000';
      const reqs = P('SELECT * FROM requests WHERE created_at >= ?').all(from).filter((r) => canSeeReq(uid, r));
      const chats = P('SELECT * FROM chats WHERE created_at >= ?').all(from);
      return { requests: reqs.map((r) => ({ kind: r.kind, status: r.status, assigned: r.assigned, created: r.created_at, done: r.done_at, paused: r.paused_ms, reason: r.reason })),
        chats: chats.map((c) => ({ assigned: c.assigned, created: c.created_at, firstReply: c.first_reply_at, rating: c.rating })) };
    }
    return undefined;
  }
  function staffFile(uid, id) {
    if (!KG.can(members, uid, 'customers')) return null;
    return readFile(id);
  }
  function staffUpload(uid, body) {
    if (!canWork(uid)) fail('غير مسموح', 403);
    return saveFile(body.dataUrl, { customerId: null, kind: 'chat', name: body.name, by: uid, maxBytes: 10 * 1024 * 1024 });
  }

  /* ---------- مهام دورية: تجاوز المهلة، انتهاء رمز الدفع، المصارفة المعلّقة ---------- */
  function tick() {
    try {
      F.tx(() => {
        const t = Date.now();
        for (const r of P(`SELECT * FROM requests WHERE status IN ('new', 'claimed', 'in_progress') AND overdue_notified = 0`).all()) {
          if (dueAt(r) < t) {
            r.overdue_notified = 1; saveReq(r, 'system', 'overdue');
            const managers = KG.activeIds(members).filter((k) => members[k].role === 'manager' && members[k].branch === r.branch);
            const who = r.assigned && members[r.assigned] && members[r.assigned].managerId ? [members[r.assigned].managerId] : managers.length ? managers : KG.activeIds(members).filter((k) => members[k].role === 'gm');
            for (const m of who) ctx.alertStaff(m, 'تجاوز طلب العميل رقم ' + r.no + ' (' + KINDS[r.kind] + ') مهلته' + (r.assigned ? ' · عند ' + label(r.assigned) : ' · لم يستلمه أحد'), 'creq:' + r.id);
          }
        }
        for (const r of P("SELECT * FROM requests WHERE status = 'awaiting_payment' AND pay_expires < ?").all(new Date(t).toISOString())) {
          r.status = 'expired'; r.done_at = now(); saveReq(r, 'system', 'pay_expired');
          notify(r.customer_id, 'req_expired', { no: r.no }, 'req:' + r.id);
        }
        const lim = cfg().exchangeApproveMin * 60000;
        for (const r of P("SELECT * FROM requests WHERE kind = 'exchange' AND status = 'awaiting_approval'").all()) {
          if (new Date(r.created_at).getTime() + lim < t && r.op_id) {
            const op = F.q.op.get(r.op_id);
            if (op && op.status === 'pending') {
              F.q.closeHolds.run('released', now(), op.id);
              F.q.decideOp.run('cancelled', null, now(), 'انتهت مهلة الاعتماد', null, op.id);
              r.status = 'expired'; r.done_at = now(); saveReq(r, 'system', 'approval_timeout');
              notify(r.customer_id, 'req_expired', { no: r.no }, 'req:' + r.id);
            }
          }
        }
      });
      broadcast();
    } catch (e) { console.error('capp tick', e); }
  }
  setInterval(tick, 60000);

  return { handle, staffActions, staffState, staffGet, staffFile, staffUpload, afterStaffAction, tick, internal: { cfg, issueOtp, saveFile, readFile, fileMeta: (id) => q.file.get(String(id || '')) } };
};

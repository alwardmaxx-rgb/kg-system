'use strict';
/*
 * خلدون جميل للصرافة والتحويلات — خادم النظام الداخلي
 * يعمل بـ Node.js 22.13 أو أحدث، بدون أي مكتبات خارجية.
 * البيانات في ملف SQLite داخل مجلد DATA_DIR.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const KG = require('./public/logic.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 7;
const BACKUP_KEEP = Number(process.env.BACKUP_KEEP) || 30;
const PUBLIC_DIR = path.join(__dirname, 'public');

fs.mkdirSync(path.join(DATA_DIR, 'backups'), { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'kg.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT);
`);

/* ---------- ذاكرة مؤقتة تُكتب مباشرة إلى القاعدة ---------- */
const members = {};   // id -> بيانات العضو (بدون كلمة المرور)
const creds = {};     // id -> { username, pass }
for (const r of db.prepare('SELECT * FROM users').all()) {
  members[r.id] = JSON.parse(r.data);
  creds[r.id] = { username: r.username, pass: r.pass };
}
const tasks = new Map(db.prepare('SELECT * FROM tasks').all().map(r => [r.id, JSON.parse(r.data)]));
const cards = new Map(db.prepare('SELECT * FROM cards').all().map(r => [r.id, JSON.parse(r.data)]));

const q = {
  insUser: db.prepare('INSERT INTO users (id, username, pass, data) VALUES (?, ?, ?, ?)'),
  updUser: db.prepare('UPDATE users SET username = ?, pass = ?, data = ? WHERE id = ?'),
  putTask: db.prepare('INSERT INTO tasks (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'),
  putCard: db.prepare('INSERT INTO cards (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'),
  insSession: db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)'),
  getSession: db.prepare('SELECT * FROM sessions WHERE token = ?'),
  delSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  delUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  pruneSessions: db.prepare('DELETE FROM sessions WHERE expires < ?'),
  audit: db.prepare('INSERT INTO audit (at, user_id, action, ref, detail) VALUES (?, ?, ?, ?, ?)')
};

function now() { return new Date().toISOString(); }
function rid() { return crypto.randomBytes(9).toString('base64url'); }
function audit(uid, action, ref, detail) { q.audit.run(now(), uid || null, action, ref || null, detail ? String(detail).slice(0, 500) : null); }
function saveMember(id) { const c = creds[id]; q.updUser.run(c.username, c.pass, JSON.stringify(members[id]), id); }
function saveTask(t) { tasks.set(t.id, t); q.putTask.run(t.id, JSON.stringify(t)); }
function saveCard(c) { cards.set(c.id, c); q.putCard.run(c.id, JSON.stringify(c)); }

/* ---------- كلمات المرور والجلسات ---------- */
function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('base64') + '$' + h.toString('base64');
}
function checkPass(pw, stored) {
  const [alg, s, h] = String(stored).split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const got = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function tokenHash(t) { return crypto.createHash('sha256').update(t).digest('hex'); }
function newSession(uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  q.insSession.run(tokenHash(token), uid, Date.now() + SESSION_DAYS * 864e5);
  return token;
}
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function sessionUser(req) {
  const t = parseCookies(req).kg_session;
  if (!t) return null;
  const s = q.getSession.get(tokenHash(t));
  if (!s || s.expires < Date.now()) return null;
  const m = members[s.user_id];
  if (!m || m.active === false) return null;
  return s.user_id;
}
function isSecure(req) { return COOKIE_SECURE || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https'); }
function setCookie(req, res, token, maxAgeSec) {
  res.setHeader('Set-Cookie', 'kg_session=' + (token || '') + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAgeSec + (isSecure(req) ? '; Secure' : ''));
}
function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || '';
}

/* محاولات الدخول: 5 أخطاء تقفل الدخول 15 دقيقة لنفس الاسم والعنوان */
const fails = new Map();
function loginBlocked(key) { const f = fails.get(key); return f && f.until > Date.now(); }
function loginFailed(key) {
  const f = fails.get(key) || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) { f.until = Date.now() + 15 * 60000; f.n = 0; }
  fails.set(key, f);
}

/* ---------- البث اللحظي (Server-Sent Events) ---------- */
const streams = new Set();
let version = 0;
function broadcast() {
  version += 1;
  for (const s of streams) {
    try { s.res.write('event: change\ndata: ' + version + '\n\n'); } catch (e) { /* يُحذف عند الإغلاق */ }
  }
}
setInterval(() => { for (const s of streams) { try { s.res.write(': ping\n\n'); } catch (e) { /* */ } } }, 25000);

/* ---------- أدوات التحقق ---------- */
class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status || 400; } }
function fail(msg, status) { throw new ApiError(msg, status); }
function str(v, max, label, required) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) fail('الحقل مطلوب: ' + label);
  if (s.length > max) fail('النص طويل جداً: ' + label);
  return s;
}
function isoOrNull(v) {
  if (!v) return null;
  const d = new Date(v);
  if (isNaN(d)) fail('تاريخ غير صحيح');
  return d.toISOString();
}
function logEntry(obj, uid, action, note) { obj[rid()] = { at: now(), by: uid, action, note: note || '' }; }

/* ---------- الحالة التي يراها كل مستخدم ---------- */
function stateFor(uid) {
  const r = KG.roleOf(members, uid);
  const mem = {};
  for (const id of Object.keys(members)) {
    const m = members[id];
    mem[id] = { label: m.label, role: m.role, branch: m.branch, managerId: m.managerId || null, specialties: m.specialties || [], active: m.active !== false, hide: m.hide || [] };
    if (r && r !== 'agent') mem[id].username = creds[id].username; // لتمييز الأسماء المتشابهة
    if (r === 'gm') mem[id].createdAt = m.createdAt;
  }
  return {
    me: uid,
    members: mem,
    tasks: [...tasks.values()].filter(t => KG.canSeeTask(members, uid, t)),
    cards: [...cards.values()].filter(c => KG.canSeeCard(members, uid, c)),
    fin: fin.stateFor(uid),
    capp: capp.staffState(uid),
    serverTime: now(),
    version
  };
}

/* ---------- العمليات ---------- */
function getTask(uid, id) {
  const t = tasks.get(String(id || ''));
  if (!t || !KG.canSeeTask(members, uid, t)) fail('المهمة غير موجودة', 404);
  return t;
}
function getCard(uid, id) {
  const c = cards.get(String(id || ''));
  if (!c || !KG.canSeeCard(members, uid, c)) fail('الطلب غير موجود', 404);
  return c;
}
function activeGMs(exceptId) { return KG.activeIds(members).filter(k => members[k].role === 'gm' && k !== exceptId); }

const actions = {
  changePassword(uid, p) {
    const oldPw = String(p.oldPassword || ''), newPw = String(p.newPassword || '');
    if (!checkPass(oldPw, creds[uid].pass)) fail('كلمة المرور الحالية غير صحيحة');
    if (newPw.length < 8) fail('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
    creds[uid].pass = hashPass(newPw);
    saveMember(uid);
    audit(uid, 'change_password', uid);
  },

  saveMember(uid, p) {
    if (KG.roleOf(members, uid) !== 'gm') fail('هذه العملية للمدير العام فقط', 403);
    const id = p.id ? String(p.id) : null;
    if (id && !members[id]) fail('المستخدم غير موجود', 404);
    const username = str(p.username, 40, 'اسم المستخدم', true).toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) fail('اسم المستخدم: أحرف إنجليزية صغيرة وأرقام فقط، 3 أحرف على الأقل');
    const taken = Object.keys(creds).find(k => creds[k].username === username && k !== id);
    if (taken) fail('اسم المستخدم مستخدم من قبل');
    const label = str(p.label, 60, 'الاسم', true);
    const role = String(p.role || '');
    if (!KG.ROLES[role]) fail('دور غير صحيح');
    const branch = KG.BRANCHES.includes(p.branch) ? p.branch : KG.BRANCHES[0];
    let managerId = p.managerId ? String(p.managerId) : null;
    if (managerId) {
      const mm = members[managerId];
      if (!mm || mm.active === false || !KG.isManagerRole(mm.role) || managerId === id) fail('المدير المباشر غير صحيح');
    }
    const specialties = Array.isArray(p.specialties)
      ? [...new Set(p.specialties.map(s => str(s, 40, 'التخصص')).filter(Boolean))].slice(0, 40) : [];
    const active = p.active !== false;
    const password = String(p.password || '');
    if (!id && password.length < 8) fail('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
    if (id && password && password.length < 8) fail('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
    if (id && members[id].role === 'gm' && (role !== 'gm' || !active) && activeGMs(id).length === 0) fail('يجب أن يبقى مدير عام نشط واحد على الأقل');

    const keys = KG.SECTIONS.map((x) => x[0]);
    const hide = role === 'gm' ? [] : [...new Set((Array.isArray(p.hide) ? p.hide : []).map(String))].filter((k) => keys.includes(k));
    const data = { label, role, branch, managerId, specialties, active, hide, updatedAt: now() };
    if (id) {
      data.createdAt = members[id].createdAt;
      members[id] = data;
      creds[id].username = username;
      if (password) creds[id].pass = hashPass(password);
      saveMember(id);
      if (!active || password) q.delUserSessions.run(id);
      audit(uid, 'update_member', id, role + (active ? '' : ' موقوف'));
      return { id };
    }
    const nid = rid();
    data.createdAt = now();
    members[nid] = data;
    creds[nid] = { username, pass: hashPass(password) };
    q.insUser.run(nid, username, creds[nid].pass, JSON.stringify(data));
    audit(uid, 'create_member', nid, role);
    return { id: nid };
  },

  createTask(uid, p) {
    const assignee = String(p.assignee || '');
    if (!KG.assignable(members, uid).includes(assignee)) fail('لا تملك صلاحية إسناد مهمة لهذا الشخص', 403);
    const priority = KG.PRIORITIES.includes(p.priority) ? p.priority : 'normal';
    const t = {
      id: rid(), title: str(p.title, 140, 'العنوان', true), desc: str(p.desc, 2000, 'الوصف'),
      assignee, approver: KG.approverFor(members, assignee, uid), creator: uid, priority, due: isoOrNull(p.due),
      status: 'new', createdAt: now(), startedAt: null, doneAt: null, confirmedAt: null, returnCount: 0, proof: '',
      comments: {}, log: {}
    };
    logEntry(t.log, uid, 'أنشأ المهمة');
    saveTask(t);
    audit(uid, 'create_task', t.id, t.title);
    return { id: t.id };
  },

  taskStart(uid, p) {
    const t = getTask(uid, p.id);
    if (t.assignee !== uid) fail('المهمة ليست مسندة إليك', 403);
    if (t.status !== 'new') fail('لا يمكن بدء هذه المهمة الآن');
    t.status = 'started'; t.startedAt = now();
    logEntry(t.log, uid, 'بدأ التنفيذ');
    saveTask(t);
  },

  taskDone(uid, p) {
    const t = getTask(uid, p.id);
    if (t.assignee !== uid) fail('المهمة ليست مسندة إليك', 403);
    if (t.status !== 'new' && t.status !== 'started') fail('لا يمكن إنهاء هذه المهمة الآن');
    const proof = str(p.proof, 1000, 'إثبات الإنجاز', true);
    t.doneAt = now(); t.proof = proof;
    t.status = t.approver ? 'done' : 'confirmed';
    if (!t.approver) t.confirmedAt = t.doneAt;
    logEntry(t.log, uid, 'ضغط «تم»', proof);
    saveTask(t);
    audit(uid, 'task_done', t.id);
  },

  taskConfirm(uid, p) {
    const t = getTask(uid, p.id);
    if (t.approver !== uid || t.assignee === uid) fail('لست معتمد هذه المهمة', 403);
    if (t.status !== 'done') fail('المهمة ليست بانتظار التأكيد');
    t.status = 'confirmed'; t.confirmedAt = now();
    logEntry(t.log, uid, 'أكّد المهمة');
    saveTask(t);
    audit(uid, 'task_confirm', t.id);
  },

  taskReturn(uid, p) {
    const t = getTask(uid, p.id);
    if (t.approver !== uid || t.assignee === uid) fail('لست معتمد هذه المهمة', 403);
    if (t.status !== 'done') fail('المهمة ليست بانتظار التأكيد');
    const reason = str(p.reason, 1000, 'سبب الإرجاع', true);
    t.status = 'started'; t.doneAt = null; t.returnCount = (t.returnCount || 0) + 1;
    logEntry(t.log, uid, 'أرجع المهمة', reason);
    saveTask(t);
    audit(uid, 'task_return', t.id, reason);
  },

  taskComment(uid, p) {
    const t = getTask(uid, p.id);
    t.comments[rid()] = { at: now(), by: uid, text: str(p.text, 1000, 'التعليق', true) };
    saveTask(t);
  },

  createCard(uid, p) {
    if (!KG.roleOf(members, uid)) fail('غير مسموح', 403);
    let amount = null;
    if (p.amount !== null && p.amount !== undefined && p.amount !== '') {
      amount = Number(p.amount);
      if (!isFinite(amount) || amount < 0 || amount > 1e12) fail('المبلغ غير صحيح');
    }
    const c = {
      id: rid(), type: KG.CARD_TYPES.includes(p.type) ? p.type : 'account',
      country: str(p.country, 40, 'الدولة', true), amount,
      currency: KG.CURRENCIES.includes(p.currency) ? p.currency : 'USD',
      deadline: isoOrNull(p.deadline), note: str(p.note, 2000, 'التفاصيل'),
      visibility: ['public', 'custom'].includes(p.visibility) ? p.visibility : 'private',
      viewers: p.visibility === 'custom' ? [...new Set((Array.isArray(p.viewers) ? p.viewers : []).map(String))].filter((k) => k !== uid && members[k] && members[k].active !== false) : [],
      creator: uid, claimedBy: null, status: 'open', createdAt: now(), claimedAt: null, firstReplyAt: null,
      acceptedAt: null, doneAt: null, cancelReason: '', proof: '', seen: {}, replies: {}
    };
    if (c.visibility === 'custom' && !c.viewers.length) fail('اختر من يرى الطلب');
    saveCard(c);
    audit(uid, 'create_card', c.id, c.country);
    return { id: c.id };
  },

  cardSeen(uid, p) {
    const c = getCard(uid, p.id);
    if (c.creator === uid || c.seen[uid]) return { quiet: true };
    c.seen[uid] = now();
    saveCard(c);
  },

  cardClaim(uid, p) {
    const c = getCard(uid, p.id);
    if (!KG.canHandle(members, uid, c)) fail('هذا الطلب ليس من تخصصك', 403);
    if (c.claimedBy) fail('استلمه ' + (members[c.claimedBy] ? members[c.claimedBy].label : 'زميل') + ' قبلك');
    if (c.status !== 'open') fail('الطلب لم يعد مفتوحاً');
    c.claimedBy = uid; c.status = 'claimed'; c.claimedAt = now();
    if (!c.seen[uid]) c.seen[uid] = c.claimedAt;
    saveCard(c);
    audit(uid, 'card_claim', c.id);
  },

  cardReply(uid, p) {
    const c = getCard(uid, p.id);
    const mgr = KG.isManagerRole(KG.roleOf(members, uid));
    if (c.creator !== uid && c.claimedBy !== uid && !mgr) fail('لا يمكنك الرد على هذا الطلب', 403);
    if (c.status === 'done' || c.status === 'cancelled') fail('الطلب مغلق');
    const at = now();
    const files = (Array.isArray(p.files) ? p.files : []).slice(0, 5).map((f) => {
      const m = capp.internal.fileMeta(f && f.id);
      if (!m || m.uploaded_by !== uid || m.kind !== 'card') fail('المرفق غير صحيح');
      return { id: m.id, name: m.name || 'ملف', mime: m.mime };
    });
    c.replies[rid()] = { at, by: uid, text: str(p.text, 2000, 'الرد', !files.length), files };
    if (c.claimedBy === uid && c.status === 'claimed') { c.status = 'replied'; if (!c.firstReplyAt) c.firstReplyAt = at; }
    saveCard(c);
  },

  cardAccept(uid, p) {
    const c = getCard(uid, p.id);
    if (c.creator !== uid) fail('فقط صاحب الطلب يقبل العرض', 403);
    if (c.status !== 'replied') fail('لا يوجد عرض لقبوله');
    c.status = 'accepted'; c.acceptedAt = now();
    saveCard(c);
    audit(uid, 'card_accept', c.id);
  },

  cardDone(uid, p) {
    const c = getCard(uid, p.id);
    if (c.creator !== uid && c.claimedBy !== uid) fail('غير مسموح', 403);
    if (c.status !== 'accepted') fail('الطلب لم يُقبل بعد');
    c.status = 'done'; c.doneAt = now(); c.proof = str(p.proof, 1000, 'إثبات التنفيذ', true);
    saveCard(c);
    audit(uid, 'card_done', c.id);
  },

  cardCancel(uid, p) {
    const c = getCard(uid, p.id);
    if (c.creator !== uid) fail('فقط صاحب الطلب يلغيه', 403);
    if (!['open', 'claimed', 'replied'].includes(c.status)) fail('لا يمكن إلغاء الطلب في هذه المرحلة');
    c.status = 'cancelled'; c.cancelReason = str(p.reason, 1000, 'سبب الإلغاء', true);
    saveCard(c);
    audit(uid, 'card_cancel', c.id, c.cancelReason);
  },

  cardRelease(uid, p) {
    const c = getCard(uid, p.id);
    if (!KG.isManagerRole(KG.roleOf(members, uid))) fail('للمدراء فقط', 403);
    if (!['claimed', 'replied'].includes(c.status)) fail('لا يمكن إعادة فتح الطلب الآن');
    c.status = 'open'; c.claimedBy = null; c.claimedAt = null;
    saveCard(c);
    audit(uid, 'card_release', c.id);
  }
};

/* ---------- النواة المالية ---------- */
const fin = require('./fin.js')({ db, members, KG, audit, fail, str, now, rid });
/* ---------- تطبيق العملاء ---------- */
function isOnline(uid) { for (const s of streams) if (s.uid === uid) return true; return false; }
const capp = require('./cust.js')({ db, members, KG, audit, fail, str, now, rid, fin, broadcast: () => broadcast(), DATA_DIR, isOnline,
  alertStaff: (uid, text, ref) => fin.internal.alertUser(uid, text, ref) });
const allActions = Object.assign({}, actions, fin.actions, capp.staffActions);
const CUSTOMER_HOST = (process.env.CUSTOMER_HOST || '').toLowerCase();

/* ---------- HTTP ---------- */
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
function send(res, status, body, headers) {
  const isStr = typeof body === 'string' || Buffer.isBuffer(body);
  res.writeHead(status, Object.assign({}, SEC_HEADERS, {
    'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(isStr ? body : JSON.stringify(body));
}
function readJson(req, limit) {
  const LIMIT = limit || 600 * 1024;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > LIMIT) { reject(new ApiError('الطلب كبير جداً', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new ApiError('بيانات غير صحيحة')); } });
    req.on('error', reject);
  });
}
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/logic.js': ['logic.js', 'text/javascript; charset=utf-8'],
  '/finui.js': ['finui.js', 'text/javascript; charset=utf-8'],
  '/logo-mark.png': ['logo-mark.png', 'image/png'],
  '/cappui.js': ['cappui.js', 'text/javascript; charset=utf-8'],
  '/qr.js': ['app/qr.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/logo.png': ['logo.png', 'image/png']
};

const APP_DIR = path.join(PUBLIC_DIR, 'app');
const APP_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const helpers = { send: (res, st, body, h) => send(res, st, body, Object.assign({ 'Content-Security-Policy': APP_CSP }, h || {})), readJson, clientIp, isSecure, SEC_HEADERS };

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();

  /* تطبيق العملاء: /app/ (أو النطاق المخصص له بالكامل عبر CUSTOMER_HOST) */
  if (CUSTOMER_HOST && host === CUSTOMER_HOST && !p.startsWith('/app/') && p !== '/healthz') {
    res.writeHead(302, { Location: '/app/' }); return res.end();
  }
  if (p === '/app') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
  /* ربط تطبيق أندرويد (Google Play) بالموقع: يُضبط ANDROID_PACKAGE و ANDROID_SHA256 من بيانات حزمة التطبيق */
  if (req.method === 'GET' && p === '/.well-known/assetlinks.json') {
    const pkg = process.env.ANDROID_PACKAGE, shas = String(process.env.ANDROID_SHA256 || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (!pkg || !shas.length) return send(res, 404, { error: 'not configured' });
    return send(res, 200, [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: shas } }], { 'Cache-Control': 'public, max-age=3600' });
  }
  if (p.startsWith('/app/api/')) return capp.handle(req, res, url, helpers);
  if (req.method === 'GET' && /^\/fonts\/[a-z0-9-]+\.(woff2|css)$/.test(p)) {
    return fs.readFile(path.join(PUBLIC_DIR, p), (e, b) => e ? send(res, 404, 'Not found') : send(res, 200, b, { 'Content-Type': p.endsWith('.css') ? 'text/css; charset=utf-8' : 'font/woff2', 'Cache-Control': 'public, max-age=2592000, immutable' }));
  }
  if (req.method === 'GET' && p.startsWith('/app/')) {
    let f = p.slice(5) || 'index.html';
    if (!/^[a-z0-9._-]+$/i.test(f) || !APP_TYPES[path.extname(f)]) f = 'index.html';
    if (f === 'logo-mark.png') return fs.readFile(path.join(PUBLIC_DIR, 'logo-mark.png'), (e, b) => e ? send(res, 404, 'Not found') : send(res, 200, b, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }));
    if (f === 'logo.png') return fs.readFile(path.join(PUBLIC_DIR, 'logo.png'), (e, b) => e ? send(res, 404, 'Not found') : send(res, 200, b, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }));
    if (f === 'logic.js') return fs.readFile(path.join(PUBLIC_DIR, 'logic.js'), (e, b) => e ? send(res, 404, 'Not found') : send(res, 200, b, { 'Content-Type': APP_TYPES['.js'], 'Cache-Control': 'no-cache' }));
    return fs.readFile(path.join(APP_DIR, f), (err, buf) => {
      if (err) return send(res, 404, 'Not found');
      send(res, 200, buf, { 'Content-Type': APP_TYPES[path.extname(f)], 'Cache-Control': 'no-cache', 'Content-Security-Policy': APP_CSP });
    });
  }

  if (req.method === 'GET' && STATIC[p]) {
    const [file, type] = STATIC[p];
    return fs.readFile(path.join(PUBLIC_DIR, file), (err, buf) => {
      if (err) return send(res, 404, 'Not found');
      send(res, 200, buf, { 'Content-Type': type, 'Cache-Control': file === 'logo.png' ? 'public, max-age=86400' : 'no-cache' });
    });
  }
  if (req.method === 'GET' && p === '/healthz') return send(res, 200, 'ok');

  if (req.method === 'GET' && p === '/api/state') {
    if (Object.keys(members).length === 0) return send(res, 200, { needsSetup: true });
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    return send(res, 200, stateFor(uid));
  }

  if (req.method === 'GET' && p.startsWith('/api/card-file/')) {
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    const [cid, fid] = p.slice('/api/card-file/'.length).split('/');
    let c; try { c = getCard(uid, cid); } catch (e) { return send(res, 404, { error: 'غير موجود' }); }
    const ok = Object.values(c.replies || {}).some((r) => (r.files || []).some((f) => f.id === fid));
    const f = ok ? capp.internal.readFile(fid) : null;
    if (!f) return send(res, 404, { error: 'غير موجود' });
    return send(res, 200, f.data, { 'Content-Type': f.meta.mime, 'Cache-Control': 'private, max-age=600', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" });
  }
  if (req.method === 'GET' && p.startsWith('/api/capp/file/')) {
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    const f = capp.staffFile(uid, p.slice('/api/capp/file/'.length));
    if (!f) return send(res, 404, { error: 'غير موجود' });
    audit(uid, 'file_view', f.meta.id, f.meta.kind);
    return send(res, 200, f.data, { 'Content-Type': f.meta.mime, 'Cache-Control': 'private, max-age=600', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" });
  }
  if (req.method === 'GET' && p.startsWith('/api/capp/')) {
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    const out = capp.staffGet(p, uid, url.searchParams);
    if (out === undefined) return send(res, 404, { error: 'غير موجود' });
    return send(res, 200, out);
  }
  if (req.method === 'GET' && (p.startsWith('/api/fin/') || p === '/api/audit')) {
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    const out = fin.get(p, uid, url.searchParams);
    if (out === undefined) return send(res, 404, { error: 'غير موجود' });
    return send(res, 200, out);
  }

  if (req.method === 'GET' && p === '/api/events') {
    const uid = sessionUser(req);
    if (!uid) return send(res, 401, { error: 'سجّل الدخول' });
    res.writeHead(200, Object.assign({}, SEC_HEADERS, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' }));
    res.write('retry: 3000\n\n');
    const s = { uid, res };
    streams.add(s);
    req.on('close', () => streams.delete(s));
    return;
  }

  if (req.method === 'POST' && p.startsWith('/api/')) {
    // حماية من الطلبات المزوّرة من مواقع أخرى
    if (req.headers['x-kg'] !== '1' || !String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 403, { error: 'طلب مرفوض' });
    const body = await readJson(req, p === '/api/capp/upload' || p === '/api/upload' ? 15 * 1024 * 1024 : undefined);

    if (p === '/api/upload') {
      const uid = sessionUser(req);
      if (!uid || !KG.roleOf(members, uid)) return send(res, 401, { error: 'انتهت الجلسة' });
      const id = capp.internal.saveFile(body.dataUrl, { customerId: null, kind: 'card', name: body.name, by: uid, maxBytes: 10 * 1024 * 1024 });
      return send(res, 200, { ok: true, fileId: id });
    }

    if (p === '/api/capp/upload') {
      const uid = sessionUser(req);
      if (!uid) return send(res, 401, { error: 'انتهت الجلسة' });
      return send(res, 200, { ok: true, fileId: capp.staffUpload(uid, body) });
    }

    if (p === '/api/setup') {
      if (Object.keys(members).length > 0) return send(res, 403, { error: 'تم الإعداد مسبقاً' });
      const username = str(body.username, 40, 'اسم المستخدم', true).toLowerCase();
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) fail('اسم المستخدم: أحرف إنجليزية صغيرة وأرقام فقط، 3 أحرف على الأقل');
      const password = String(body.password || '');
      if (password.length < 8) fail('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
      const label = str(body.label, 60, 'الاسم', true);
      const id = rid();
      const data = { label, role: 'gm', branch: 'صنعاء', managerId: null, specialties: [], active: true, createdAt: now() };
      members[id] = data; creds[id] = { username, pass: hashPass(password) };
      q.insUser.run(id, username, creds[id].pass, JSON.stringify(data));
      audit(id, 'setup', id);
      setCookie(req, res, newSession(id), SESSION_DAYS * 86400);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/login') {
      const username = String(body.username || '').trim().toLowerCase();
      const key = clientIp(req) + '|' + username;
      if (loginBlocked(key)) return send(res, 429, { error: 'محاولات كثيرة خاطئة. حاول بعد 15 دقيقة.' });
      const id = Object.keys(creds).find(k => creds[k].username === username);
      if (!id || !checkPass(String(body.password || ''), creds[id].pass)) {
        loginFailed(key);
        audit(id || null, 'login_failed', username);
        return send(res, 401, { error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      }
      if (members[id].active === false) return send(res, 403, { error: 'حسابك موقوف. تواصل مع المدير العام.' });
      fails.delete(key);
      setCookie(req, res, newSession(id), SESSION_DAYS * 86400);
      audit(id, 'login', id, clientIp(req));
      return send(res, 200, { ok: true });
    }

    if (p === '/api/logout') {
      const t = parseCookies(req).kg_session;
      if (t) q.delSession.run(tokenHash(t));
      setCookie(req, res, '', 0);
      return send(res, 200, { ok: true });
    }

    if (p === '/api/action') {
      const uid = sessionUser(req);
      if (!uid) return send(res, 401, { error: 'انتهت الجلسة. سجّل الدخول من جديد.' });
      const fn = Object.prototype.hasOwnProperty.call(allActions, body.type) ? allActions[body.type] : null;
      if (!fn) return send(res, 400, { error: 'عملية غير معروفة' });
      const result = fn(uid, body.payload || {}) || {};
      if (!result.quiet) { broadcast(); capp.afterStaffAction(); }
      return send(res, 200, Object.assign({ ok: true }, result));
    }
  }

  send(res, 404, { error: 'غير موجود' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    if (err instanceof ApiError) return send(res, err.status, { error: err.message });
    console.error(err);
    send(res, 500, { error: 'خطأ في الخادم' });
  });
});

/* ---------- النسخ الاحتياطي اليومي ---------- */
function backup() {
  try {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const file = path.join(DATA_DIR, 'backups', 'kg-' + stamp + '.db');
    if (!fs.existsSync(file)) db.exec("VACUUM INTO '" + file.replace(/'/g, "''") + "'");
    const all = fs.readdirSync(path.join(DATA_DIR, 'backups')).filter(f => f.endsWith('.db')).sort();
    all.slice(0, Math.max(0, all.length - BACKUP_KEEP)).forEach(f => fs.unlinkSync(path.join(DATA_DIR, 'backups', f)));
    console.log('backup:', path.basename(file));
  } catch (e) { console.error('backup failed', e); }
}
setTimeout(backup, 60 * 1000);
setInterval(backup, 24 * 3600 * 1000);
setInterval(() => { try { if (fin.tick()) broadcast(); } catch (e) { console.error('reminders', e.message); } }, 30000);
setInterval(() => q.pruneSessions.run(Date.now()), 3600 * 1000);

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log('KG internal system on http://' + HOST + ':' + PORT + '  data: ' + DATA_DIR));
}
module.exports = { server, backup, fin, capp, db };

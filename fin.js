'use strict';
/*
 * النواة المالية: الدفتر المحاسبي بالقيد المزدوج، والعمليات، والاعتماد، والحجز،
 * والحوالات، والوكلاء، والصندوق اليومي، والأرصدة الافتتاحية، والتقارير المالية.
 *
 * قواعد لا يُتنازل عنها (القسم 3 من وثيقة المتطلبات):
 *  - كل حركة قيد مزدوج متوازن لكل عملة، والأرصدة تُحسب من القيود ولا تُخزَّن.
 *  - لا تعديل ولا حذف لقيد (محمي بقيود داخل قاعدة البيانات نفسها). التصحيح بقيد عكسي.
 *  - المبالغ أعداد صحيحة بأصغر وحدة للعملة.
 *  - كل عملية تُنفَّذ كاملة أو لا يُنفَّذ منها شيء (معاملة واحدة في القاعدة).
 *  - لا رصيد سالب لحساب عميل، والرصيد المحجوز يُخصم من المتاح فوراً.
 */
const crypto = require('node:crypto');

module.exports = function createFinance(ctx) {
  const { db, members, KG, audit, fail, str, now, rid } = ctx;
  const { CURRENCIES, CASH_BRANCHES, BASE, toMinor, toMajor, fmtMoney } = KG;

  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, type TEXT NOT NULL,
      currency TEXT NOT NULL, owner TEXT, branch TEXT, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS journal (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT NOT NULL, branch TEXT, op_id TEXT,
      ref TEXT, memo TEXT NOT NULL, rate TEXT, approved_by TEXT, reverses INTEGER, reversed_by INTEGER);
    CREATE TABLE IF NOT EXISTS lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, journal_id INTEGER NOT NULL REFERENCES journal(id),
      account_id INTEGER NOT NULL REFERENCES accounts(id), currency TEXT NOT NULL,
      debit INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0), credit INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
      CHECK ((debit = 0) <> (credit = 0)));
    CREATE INDEX IF NOT EXISTS lines_acct ON lines(account_id);
    CREATE INDEX IF NOT EXISTS lines_journal ON lines(journal_id);
    CREATE INDEX IF NOT EXISTS journal_user ON journal(user_id, at);
    CREATE INDEX IF NOT EXISTS journal_op ON journal(op_id);

    CREATE TRIGGER IF NOT EXISTS lines_no_update BEFORE UPDATE ON lines BEGIN SELECT RAISE(ABORT, 'ledger lines are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS lines_no_delete BEFORE DELETE ON lines BEGIN SELECT RAISE(ABORT, 'ledger lines are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS journal_no_delete BEFORE DELETE ON journal BEGIN SELECT RAISE(ABORT, 'journal is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS journal_no_update BEFORE UPDATE ON journal
      WHEN NOT (OLD.reversed_by IS NULL AND NEW.reversed_by IS NOT NULL AND NEW.at = OLD.at AND NEW.memo = OLD.memo
                AND NEW.user_id = OLD.user_id AND IFNULL(NEW.op_id, '') = IFNULL(OLD.op_id, ''))
      BEGIN SELECT RAISE(ABORT, 'journal is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit is immutable'); END;

    CREATE TABLE IF NOT EXISTS holds (
      id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0),
      op_id TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT);
    CREATE INDEX IF NOT EXISTS holds_acct ON holds(account_id, status);
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, branch TEXT, id_no TEXT, kyc TEXT NOT NULL,
      cls TEXT NOT NULL, status TEXT NOT NULL, note TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS ops (
      id TEXT PRIMARY KEY, no INTEGER UNIQUE, kind TEXT NOT NULL, status TEXT NOT NULL, branch TEXT, needs TEXT,
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, decided_at TEXT, reason TEXT,
      summary TEXT, data TEXT NOT NULL, result TEXT);
    CREATE INDEX IF NOT EXISTS ops_status ON ops(status, created_at);
    CREATE TABLE IF NOT EXISTS transfers (
      id TEXT PRIMARY KEY, no TEXT UNIQUE NOT NULL, status TEXT NOT NULL, prev_status TEXT,
      source_kind TEXT NOT NULL, source_branch TEXT, source_agent TEXT, sender_customer TEXT, sender_name TEXT, sender_phone TEXT,
      ben_name TEXT NOT NULL, ben_phone TEXT, ben_customer TEXT, ben_bank TEXT, country TEXT NOT NULL, city TEXT,
      payout_kind TEXT NOT NULL, payout_branch TEXT, payout_agent TEXT,
      amount INTEGER NOT NULL, currency TEXT NOT NULL, commission INTEGER NOT NULL, agent_fee INTEGER NOT NULL DEFAULT 0,
      purpose TEXT, note TEXT, code TEXT, code_fails INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, op_id TEXT,
      paid_at TEXT, paid_by TEXT, paid_note TEXT, cancel_reason TEXT);
    CREATE INDEX IF NOT EXISTS transfers_status ON transfers(status);
    CREATE TABLE IF NOT EXISTS rates (currency TEXT NOT NULL, branch TEXT NOT NULL, buy REAL NOT NULL, sell REAL NOT NULL,
      updated_by TEXT, updated_at TEXT, PRIMARY KEY (currency, branch));
    CREATE TABLE IF NOT EXISTS rate_log (id INTEGER PRIMARY KEY AUTOINCREMENT, currency TEXT, branch TEXT,
      old_buy REAL, old_sell REAL, buy REAL, sell REAL, by TEXT, at TEXT);
    CREATE TABLE IF NOT EXISTS comm_rules (id TEXT PRIMARY KEY, country TEXT NOT NULL, method TEXT NOT NULL, currency TEXT NOT NULL,
      min_amt INTEGER NOT NULL, max_amt INTEGER, fixed INTEGER NOT NULL, pct REAL NOT NULL, min_fee INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, country TEXT, city TEXT, address TEXT, phone TEXT, hours TEXT,
      comm TEXT NOT NULL, credit_usd INTEGER NOT NULL, active INTEGER NOT NULL, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS cash_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, branch TEXT NOT NULL,
      opened_at TEXT NOT NULL, open_counts TEXT NOT NULL, closed_at TEXT, close TEXT, note TEXT, closed_by TEXT);
    CREATE TABLE IF NOT EXISTS opening_drafts (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS idem (key TEXT PRIMARY KEY, user_id TEXT NOT NULL, result TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS seq (name TEXT PRIMARY KEY, val INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT NOT NULL,
      text TEXT NOT NULL, ref TEXT, read INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, created_by TEXT NOT NULL, recipients TEXT NOT NULL, text TEXT NOT NULL,
      due TEXT NOT NULL, sent_at TEXT, cancelled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  `);

  const P = (sql) => db.prepare(sql);
  const q = {
    acctByKey: P('SELECT * FROM accounts WHERE key = ?'),
    acctById: P('SELECT * FROM accounts WHERE id = ?'),
    insAcct: P('INSERT INTO accounts (key, kind, type, currency, owner, branch, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    bal: P('SELECT COALESCE(SUM(debit), 0) AS dr, COALESCE(SUM(credit), 0) AS cr FROM lines WHERE account_id = ?'),
    held: P("SELECT COALESCE(SUM(amount), 0) AS h FROM holds WHERE account_id = ? AND status = 'active'"),
    insJournal: P('INSERT INTO journal (at, user_id, branch, op_id, ref, memo, rate, approved_by, reverses) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    insLine: P('INSERT INTO lines (journal_id, account_id, currency, debit, credit) VALUES (?, ?, ?, ?, ?)'),
    journal: P('SELECT * FROM journal WHERE id = ?'),
    jLines: P('SELECT l.*, a.name, a.kind, a.type, a.owner, a.branch AS abranch FROM lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY l.id'),
    setReversed: P('UPDATE journal SET reversed_by = ? WHERE id = ?'),
    insHold: P("INSERT INTO holds (account_id, amount, op_id, status, created_at) VALUES (?, ?, ?, 'active', ?)"),
    closeHolds: P("UPDATE holds SET status = ?, closed_at = ? WHERE op_id = ? AND status = 'active'"),
    customer: P('SELECT * FROM customers WHERE id = ?'),
    customerByPhone: P('SELECT * FROM customers WHERE phone = ?'),
    insCustomer: P('INSERT INTO customers (id, name, phone, branch, id_no, kyc, cls, status, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    updCustomer: P('UPDATE customers SET name = ?, phone = ?, branch = ?, id_no = ?, kyc = ?, cls = ?, status = ?, note = ?, updated_at = ? WHERE id = ?'),
    op: P('SELECT * FROM ops WHERE id = ?'),
    insOp: P('INSERT INTO ops (id, no, kind, status, branch, needs, created_by, created_at, summary, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    decideOp: P('UPDATE ops SET status = ?, approved_by = ?, decided_at = ?, reason = ?, result = ? WHERE id = ?'),
    transfer: P('SELECT * FROM transfers WHERE id = ?'),
    transferByNo: P('SELECT * FROM transfers WHERE no = ?'),
    rate: P('SELECT * FROM rates WHERE currency = ? AND branch = ?'),
    putRate: P('INSERT INTO rates (currency, branch, buy, sell, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(currency, branch) DO UPDATE SET buy = excluded.buy, sell = excluded.sell, updated_by = excluded.updated_by, updated_at = excluded.updated_at'),
    delRate: P('DELETE FROM rates WHERE currency = ? AND branch = ?'),
    logRate: P('INSERT INTO rate_log (currency, branch, old_buy, old_sell, buy, sell, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    agent: P('SELECT * FROM agents WHERE id = ?'),
    putAgent: P('INSERT INTO agents (id, country, city, address, phone, hours, comm, credit_usd, active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET country = excluded.country, city = excluded.city, address = excluded.address, phone = excluded.phone, hours = excluded.hours, comm = excluded.comm, credit_usd = excluded.credit_usd, active = excluded.active, updated_at = excluded.updated_at'),
    openSession: P('SELECT * FROM cash_sessions WHERE user_id = ? AND closed_at IS NULL'),
    session: P('SELECT * FROM cash_sessions WHERE id = ?'),
    setting: P('SELECT value FROM settings WHERE key = ?'),
    putSetting: P('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    idem: P('SELECT * FROM idem WHERE key = ?'),
    insIdem: P('INSERT INTO idem (key, user_id, result, at) VALUES (?, ?, ?, ?)'),
    seq: P('INSERT INTO seq (name, val) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET val = val + 1 RETURNING val'),
    alert: P('INSERT INTO alerts (at, user_id, text, ref) VALUES (?, ?, ?, ?)')
  };

  /* أحداث تستمع لها وحدة تطبيق العملاء (تُستدعى داخل نفس المعاملة) */
  const hooks = { opDecided: [], transferPaid: [], rateChanged: [] };
  function emit(name, ...args) { for (const f of hooks[name]) f(...args); }

  /* ---------- أدوات ---------- */
  const J = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const role = (uid) => KG.roleOf(members, uid);
  const branchOf = (uid) => (members[uid] && members[uid].branch) || null;
  const label = (uid) => (members[uid] && members[uid].label) || 'مستخدم';
  const isCur = (c) => CURRENCIES.includes(c);
  function cur(v) { const c = String(v || ''); if (!isCur(c)) fail('عملة غير صحيحة'); return c; }
  function money(v, c, lbl, allowZero) {
    const m = toMinor(v, c);
    if (m == null) fail('المبلغ غير صحيح: ' + (lbl || 'المبلغ') + ' (' + c + ' تقبل ' + KG.DEC[c] + ' خانة عشرية)');
    if (!allowZero && m <= 0) fail('المبلغ يجب أن يكون أكبر من صفر');
    return m;
  }
  const M = (minor, c) => fmtMoney(minor, c) + ' ' + c;
  function need(uid, cap) { if (!KG.can(members, uid, cap, setting('rate_delegates', []))) fail('لا تملك صلاحية هذه العملية', 403); }
  function setting(key, def) { const r = q.setting.get(key); return r ? J(r.value, def) : def; }
  function setSetting(key, v) { q.putSetting.run(key, JSON.stringify(v)); }
  function nextSeq(name, start) { return Number(q.seq.get(name, start).val); }
  function phoneNorm(v) {
    const s = String(v || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[\s\-()]/g, '');
    if (!/^\+?\d{7,15}$/.test(s)) fail('رقم الجوال غير صحيح، اكتبه مع مفتاح الدولة مثل +967...');
    return s.startsWith('+') ? s : '+' + s;
  }
  function alertUser(uid, text, ref) { if (uid && members[uid]) q.alert.run(now(), uid, text, ref || null); }
  function alertRole(r, text, ref, branch) {
    for (const id of KG.activeIds(members)) {
      const m = members[id];
      if (m.role === r && (!branch || m.branch === branch)) alertUser(id, text, ref);
    }
  }
  function managerOf(uid) { const m = members[uid]; return m && m.managerId ? m.managerId : null; }

  /* ما يجب حفظه حتى لو فشلت العملية وأُلغيت المعاملة (مثل تنبيه تجاوز السقف) */
  let afterFail = [];
  let depth = 0;
  function tx(fn) {
    if (depth > 0) return fn();
    db.exec('BEGIN IMMEDIATE'); depth++; afterFail = [];
    try { const r = fn(); depth--; db.exec('COMMIT'); afterFail = []; return r; }
    catch (e) {
      depth--; try { db.exec('ROLLBACK'); } catch (e2) { /* */ }
      const later = afterFail; afterFail = [];
      for (const f of later) { try { f(); } catch (e3) { console.error(e3); } }
      throw e;
    }
  }

  /* ---------- شجرة الحسابات: تُنشأ عند أول استخدام ---------- */
  function acct(key, meta) {
    const a = q.acctByKey.get(key);
    if (a) return a.id;
    const r = q.insAcct.run(key, meta.kind, meta.type, meta.currency, meta.owner || null, meta.branch || null, meta.name, now());
    return Number(r.lastInsertRowid);
  }
  function custName(id) { const c = q.customer.get(id); return c ? c.name : id; }
  const A = {
    cash: (b, c) => acct('cash:' + b + ':' + c, { kind: 'cash', type: 'asset', currency: c, branch: b, name: 'صندوق ' + b }),
    cust: (id, c) => acct('cust:' + id + ':' + c, { kind: 'customer', type: 'liability', currency: c, owner: id, name: 'عميل · ' + custName(id) }),
    transit: (c) => acct('transit:' + c, { kind: 'transit', type: 'liability', currency: c, name: 'حوالات قيد التسليم' }),
    comm: (c) => acct('comm:' + c, { kind: 'comm', type: 'income', currency: c, name: 'إيراد عمولات التحويل' }),
    fx: (c) => acct('fx:' + c, { kind: 'fx', type: 'position', currency: c, name: 'مركز الصرف' }),
    agent: (id, c) => acct('agent:' + id + ':' + c, { kind: 'agent', type: 'asset', currency: c, owner: id, name: 'وكيل · ' + label(id) }),
    agentComm: (c) => acct('agentcomm:' + c, { kind: 'agentcomm', type: 'expense', currency: c, name: 'عمولات الوكلاء' }),
    branch: (b, c) => acct('branch:' + b + ':' + c, { kind: 'branch', type: 'asset', currency: c, branch: b, name: 'جاري فرع ' + b }),
    cashDiff: (c) => acct('cashdiff:' + c, { kind: 'cashdiff', type: 'expense', currency: c, name: 'عجز وزيادة الصناديق' }),
    expense: (c) => acct('expense:' + c, { kind: 'expense', type: 'expense', currency: c, name: 'مصروفات تشغيلية' }),
    opening: (c) => acct('opening:' + c, { kind: 'opening', type: 'equity', currency: c, name: 'أرصدة افتتاحية' })
  };
  function account(id) { const a = q.acctById.get(Number(id)); if (!a) fail('الحساب غير موجود', 404); return a; }
  function balance(id) { const b = q.bal.get(id); return Number(b.dr) - Number(b.cr); } // مدين موجب
  function held(id) { return Number(q.held.get(id).h); }
  function custAvail(id) { return -balance(id) - held(id); }
  function bankAccount(id, c) { const a = account(id); if (a.kind !== 'bank') fail('الحساب البنكي غير صحيح'); if (c && a.currency !== c) fail('عملة الحساب البنكي لا تطابق'); return a; }

  /* ---------- تسجيل قيد ---------- */
  function post(e) {
    const lines = e.lines.filter((l) => (l.dr || 0) > 0 || (l.cr || 0) > 0);
    if (lines.length < 2) fail('قيد غير مكتمل');
    const sums = {};
    for (const l of lines) {
      const a = account(l.a);
      for (const v of [l.dr || 0, l.cr || 0]) if (!Number.isSafeInteger(v) || v < 0) fail('مبلغ غير صحيح في القيد');
      if ((l.dr || 0) > 0 && (l.cr || 0) > 0) fail('سطر القيد إما مدين أو دائن');
      l.cur = a.currency; l.kind = a.kind;
      sums[a.currency] = (sums[a.currency] || 0) + (l.dr || 0) - (l.cr || 0);
    }
    for (const c of Object.keys(sums)) if (sums[c] !== 0) fail('القيد غير متوازن في عملة ' + c);
    const at = e.at || now();
    const jid = Number(q.insJournal.run(at, e.uid, e.branch || null, e.opId || null, e.ref || null, e.memo, e.rate == null ? null : String(e.rate), e.approvedBy || null, e.reverses || null).lastInsertRowid);
    for (const l of lines) q.insLine.run(jid, l.a, l.cur, l.dr || 0, l.cr || 0);
    for (const l of lines) if (l.kind === 'customer' && custAvail(l.a) < 0) fail('الرصيد المتاح لا يكفي لهذه العملية');
    return jid;
  }

  /* ---------- العملات (تضيفها الإدارة وتوقفها) ---------- */
  function currencyList() { return setting('currencies', KG.DEFAULT_CURRENCIES); }
  KG.setCurrencies(currencyList());
  for (const sql of ["ALTER TABLE comm_rules ADD COLUMN from_country TEXT NOT NULL DEFAULT '*'", 'ALTER TABLE transfers ADD COLUMN from_country TEXT',
    'ALTER TABLE reminders ADD COLUMN repeat TEXT', 'ALTER TABLE reminders ADD COLUMN last_sent TEXT']) {
    try { db.exec(sql); } catch (e) { /* العمود موجود */ }
  }

  /* الأسعار كانت مقابل الريال اليمني؛ صارت «كم وحدة من العملة مقابل 1 دولار». تحويل مرة واحدة */
  if (setting('rate_basis', null) !== 'USD') {
    const old = db.prepare('SELECT * FROM rates').all();
    const usd = {}; for (const r of old) if (r.currency === 'USD') usd[r.branch] = r;
    const conv = [];
    for (const r of old) {
      if (r.currency === 'USD') continue;
      const u = usd[r.branch] || usd['*']; if (!u) continue;
      conv.push([r.currency, r.branch, +(u.buy / r.sell).toPrecision(8), +(u.sell / r.buy).toPrecision(8), r.updated_by, r.updated_at]);
    }
    for (const b of Object.keys(usd)) conv.push(['YER', b, usd[b].buy, usd[b].sell, usd[b].updated_by, usd[b].updated_at]);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('DELETE FROM rates');
      for (const x of conv) q.putRate.run(...x);
      setSetting('rate_basis', 'USD'); setSetting('rate_basis_since', now());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  /* ---------- الأسعار والتحويل إلى الدولار ---------- */
  function rateRow(c, branch) { return (branch && q.rate.get(c, branch)) || q.rate.get(c, '*') || null; }
  function rateOf(c, branch) { return KG.rateConv(c === 'USD' ? null : rateRow(c, branch), c); }
  function mid(c, branch) { const r = rateOf(c, branch); return r ? (r.buy + r.sell) / 2 : null; }
  function usdOf(minor, c) {
    if (c === 'USD') return minor / 100;
    const m = mid(c), u = mid('USD');
    if (!m || !u) return null;
    return toMajor(minor, c) * m / u;
  }
  function overLimit(minor, c) {
    const limit = Number(setting('approval_limit_usd', 10000));
    const u = usdOf(minor, c);
    return u == null ? true : u > limit;
  }

  /* ---------- العمولات ---------- */
  function methodOf(payoutKind) { return payoutKind === 'bank' ? 'bank' : payoutKind === 'account' ? 'account' : 'cash'; }
  /* الشريحة الأدق: دولة الإرسال ثم دولة الاستلام ثم طريقة التسليم */
  function findRule(fromCountry, country, method, c, amount) {
    const fc = fromCountry || '*';
    const rules = db.prepare('SELECT * FROM comm_rules WHERE currency = ?').all(c).filter((r) =>
      (r.from_country === fc || r.from_country === '*') && (r.country === country || r.country === '*') && (r.method === method || r.method === '*') &&
      amount >= r.min_amt && (r.max_amt == null || amount <= r.max_amt));
    const score = (r) => (r.from_country !== '*') * 4 + (r.country !== '*') * 2 + (r.method !== '*');
    rules.sort((a, b) => score(b) - score(a) || b.min_amt - a.min_amt);
    return rules[0] || null;
  }
  function countryOfBranch(b) { return KG.BRANCH_COUNTRY[b] || null; }
  function feeByRule(r, amount) { return Math.max(r.min_fee, r.fixed + Math.round(amount * r.pct / 100)); }
  function agentFee(agentId, c, amount) {
    const a = q.agent.get(agentId); if (!a) return 0;
    const x = J(a.comm, {})[c]; if (!x) return 0;
    return (x.fixed || 0) + Math.round(amount * (x.pct || 0) / 100);
  }
  function agentExposureUsd(agentId) {
    let total = 0;
    for (const a of db.prepare("SELECT id, currency FROM accounts WHERE kind = 'agent' AND owner = ?").all(agentId)) {
      const u = usdOf(balance(a.id), a.currency); if (u != null) total += u;
    }
    return total; // موجب = الوكيل مدين لنا، سالب = نحن مدينون له
  }
  function checkAgentCredit(agentId, deltaMinor, c) {
    const ag = q.agent.get(agentId);
    if (!ag || !ag.active) fail('الوكيل غير مفعّل في النظام المالي. أكمل ملفه من شاشة «الوكلاء».');
    if (!ag.credit_usd) return;
    const cur0 = agentExposureUsd(agentId), d = usdOf(deltaMinor, c);
    const after = cur0 + (d == null ? 0 : d);
    if (Math.abs(after) > ag.credit_usd && Math.abs(after) > Math.abs(cur0)) {
      const msg = 'الوكيل ' + label(agentId) + ' تجاوز سقف الائتمان (' + ag.credit_usd.toLocaleString('en') + ' USD). أُوقفت عملية جديدة له.';
      afterFail.push(() => { alertRole('gm', msg, 'agent:' + agentId); audit(null, 'agent_credit_block', agentId, msg); });
      fail('تتجاوز هذه العملية سقف ائتمان الوكيل ' + label(agentId) + '. يجب تسوية حسابه أولاً.');
    }
  }

  /* ---------- الصندوق اليومي ---------- */
  function requireSession(uid, branch) {
    const s = q.openSession.get(uid);
    if (!s || s.branch !== branch) fail('افتح صندوقك اليومي أولاً من شاشة «الصندوق» (' + label(uid) + ' · ' + branch + ')');
    return s;
  }
  function expectedCash(s) {
    const mv = {};
    for (const r of db.prepare(`SELECT a.currency AS c, SUM(l.debit) - SUM(l.credit) AS mv FROM lines l
        JOIN journal j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
        WHERE a.kind = 'cash' AND a.branch = ? AND j.user_id = ? AND j.at >= ? GROUP BY a.currency`).all(s.branch, s.user_id, s.opened_at)) mv[r.c] = Number(r.mv);
    const open = J(s.open_counts, {});
    const out = {};
    for (const c of new Set([...Object.keys(open), ...Object.keys(mv)])) out[c] = (open[c] || 0) + (mv[c] || 0);
    return out;
  }

  /* ---------- العملاء ---------- */
  function customerOk(id) {
    const c = q.customer.get(String(id || ''));
    if (!c) fail('العميل غير موجود', 404);
    if (c.status !== 'active') fail('حساب العميل ' + c.name + ' موقوف');
    return c;
  }

  /* ======================================================================
   * أنواع العمليات. كل نوع: prepare يتحقق ويحسب، و exec يسجّل القيود.
   * ما يحتاج اعتماداً يبقى «بانتظار الاعتماد» مع حجز المبلغ، ثم يُنفَّذ عند الاعتماد.
   * ====================================================================== */
  function counterBranch(uid) {
    const b = branchOf(uid);
    if (!CASH_BRANCHES.includes(b)) fail('فرعك لا يتعامل بالنقد. اختر فرعاً من «الفريق».');
    return b;
  }

  const KINDS = {
    deposit: {
      title: 'إيداع نقدي',
      prepare(uid, p) {
        need(uid, 'counter');
        const c = cur(p.currency), amount = money(p.amount, c), cu = customerOk(p.customerId), branch = counterBranch(uid);
        return { branch, cash: true, needs: overLimit(amount, c) ? 'manager' : null, data: { customerId: cu.id, currency: c, amount },
          summary: 'إيداع ' + M(amount, c) + ' · ' + cu.name };
      },
      exec(op, d) {
        const j = post({ uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, memo: 'إيداع نقدي · ' + custName(d.customerId),
          lines: [{ a: A.cash(op.branch, d.currency), dr: d.amount }, { a: A.cust(d.customerId, d.currency), cr: d.amount }] });
        return { journals: [j] };
      }
    },

    withdraw: {
      title: 'سحب نقدي',
      prepare(uid, p) {
        need(uid, 'counter');
        const c = cur(p.currency), amount = money(p.amount, c), cu = customerOk(p.customerId), branch = counterBranch(uid);
        const a = A.cust(cu.id, c);
        if (custAvail(a) < amount) fail('الرصيد المتاح لا يكفي. المتاح: ' + M(Math.max(0, custAvail(a)), c));
        return { branch, cash: true, needs: overLimit(amount, c) ? 'manager' : null, holds: [{ a, amount }],
          data: { customerId: cu.id, currency: c, amount }, summary: 'سحب ' + M(amount, c) + ' · ' + cu.name };
      },
      exec(op, d) {
        const j = post({ uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, memo: 'سحب نقدي · ' + custName(d.customerId),
          lines: [{ a: A.cust(d.customerId, d.currency), dr: d.amount }, { a: A.cash(op.branch, d.currency), cr: d.amount }] });
        return { journals: [j] };
      }
    },

    exchange: {
      title: 'مصارفة',
      prepare(uid, p) {
        need(uid, 'counter');
        const from = cur(p.fromCur), to = cur(p.toCur);
        if (from === to) fail('اختر عملتين مختلفتين');
        const amount = money(p.amount, from);
        const src = p.src === 'account' ? 'account' : 'cash', dst = p.dst === 'account' ? 'account' : 'cash';
        const branch = counterBranch(uid);
        let cu = null;
        if (src === 'account' || dst === 'account') cu = customerOk(p.customerId);
        else if (p.customerId) cu = customerOk(p.customerId);
        let rate;
        if (p.customRate !== undefined && p.customRate !== null && p.customRate !== '') {
          if (!KG.isManagerRole(role(uid))) fail('تعديل السعر للمدير فقط');
          rate = Number(p.customRate);
          if (!(rate > 0) || !isFinite(rate)) fail('السعر غير صحيح');
        } else {
          const rf = rateOf(from, branch), rt = rateOf(to, branch);
          if (!rf || !rt) fail('لم يُضبط سعر ' + (!rf ? from : to) + ' بعد. اضبطه من «الأسعار والعمولات».');
          rate = rf.buy / rt.sell; // نشتري عملة العميل بسعر الشراء ونبيعه الأخرى بسعر البيع
        }
        const outMajor = toMajor(amount, from) * rate;
        const out = Math.floor(outMajor * Math.pow(10, KG.DEC[to]) + 1e-7);
        if (out <= 0) fail('المبلغ صغير جداً');
        const mf = mid(from, branch), mt = mid(to, branch);
        const profitBase = mf && mt ? Math.round((toMajor(amount, from) * mf - toMajor(out, to) * mt) * 100) : null; // سنتات دولار
        const holds = [];
        if (src === 'account') {
          const a = A.cust(cu.id, from);
          if (custAvail(a) < amount) fail('الرصيد المتاح لا يكفي. المتاح: ' + M(Math.max(0, custAvail(a)), from));
          holds.push({ a, amount });
        }
        return { branch, cash: src === 'cash' || dst === 'cash', needs: overLimit(amount, from) ? 'manager' : null, holds,
          data: { customerId: cu ? cu.id : null, walkIn: str(p.walkIn, 80, 'اسم العميل'), from, to, amount, out, rate: Number(rate.toPrecision(10)), custom: p.customRate ? true : false, src, dst, profitBase, profitCur: 'USD' },
          summary: 'مصارفة من ' + M(amount, from) + ' إلى ' + M(out, to) + (cu ? ' · ' + cu.name : '') };
      },
      exec(op, d) {
        const who = d.customerId ? custName(d.customerId) : (d.walkIn || 'عميل نقدي');
        const memo = 'مصارفة من ' + d.from + ' إلى ' + d.to + ' بسعر ' + (+Number(d.rate).toPrecision(6)) + ' · ' + who;
        const srcA = d.src === 'account' ? A.cust(d.customerId, d.from) : A.cash(op.branch, d.from);
        const dstA = d.dst === 'account' ? A.cust(d.customerId, d.to) : A.cash(op.branch, d.to);
        const base = { uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, memo, rate: d.rate };
        const j1 = post(Object.assign({}, base, { lines: [{ a: srcA, dr: d.amount }, { a: A.fx(d.from), cr: d.amount }] }));
        const j2 = post(Object.assign({}, base, { ref: 'j:' + j1, lines: [{ a: A.fx(d.to), dr: d.out }, { a: dstA, cr: d.out }] }));
        return { journals: [j1, j2], out: d.out };
      }
    },

    transfer: {
      title: 'حوالة صادرة',
      prepare(uid, p) {
        const r = role(uid);
        const isAgent = r === 'agent';
        const source = isAgent ? 'agent' : p.source === 'account' ? 'account' : p.source === 'agent' ? 'agent' : 'cash';
        if (isAgent) need(uid, 'agentPortal'); else need(uid, 'counter');
        const c = cur(p.currency), amount = money(p.amount, c);
        const country = str(p.country, 40, 'الدولة', true);
        const payoutKind = ['branch', 'agent', 'account', 'bank'].includes(p.payoutKind) ? p.payoutKind : fail('اختر طريقة التسليم');
        const agSelf = isAgent ? q.agent.get(uid) : null;
        const fromCountry = str(p.fromCountry, 40, 'دولة الإرسال') || (agSelf && agSelf.country) || countryOfBranch(branchOf(uid)) || '*';
        const d = { source, currency: c, amount, fromCountry, country, city: str(p.city, 60, 'المدينة'), payoutKind,
          purpose: str(p.purpose, 120, 'الغرض'), note: str(p.note, 500, 'ملاحظة'),
          benName: str(p.benName, 80, 'اسم المستفيد', true), benPhone: p.benPhone ? phoneNorm(p.benPhone) : '' };
        // المرسل
        if (source === 'account' || p.senderCustomerId) {
          const cu = customerOk(p.senderCustomerId);
          d.senderCustomer = cu.id; d.senderName = cu.name; d.senderPhone = cu.phone;
        } else {
          d.senderName = str(p.senderName, 80, 'اسم المرسل', true); d.senderPhone = p.senderPhone ? phoneNorm(p.senderPhone) : '';
        }
        // جهة التسليم
        if (payoutKind === 'branch') { if (!CASH_BRANCHES.includes(p.payoutBranch)) fail('اختر فرع التسليم'); d.payoutBranch = p.payoutBranch; }
        if (payoutKind === 'agent') {
          const ag = String(p.payoutAgent || '');
          if (!members[ag] || members[ag].role !== 'agent' || members[ag].active === false) fail('اختر الوكيل المسلِّم');
          if (isAgent && ag === uid) fail('لا يمكنك تسليم حوالة سجّلتها بنفسك');
          d.payoutAgent = ag;
        }
        if (payoutKind === 'account') { const b = customerOk(p.benCustomerId); d.benCustomer = b.id; d.benName = b.name; d.benPhone = b.phone; }
        if (payoutKind === 'bank') d.benBank = str(p.benBank, 300, 'بيانات الحساب البنكي (الآيبان)', true);
        // العمولة
        const rule = findRule(fromCountry, country, methodOf(payoutKind), c, amount);
        const ruleFee = rule ? feeByRule(rule, amount) : null;
        let commission = ruleFee;
        if (p.commission !== undefined && p.commission !== null && p.commission !== '') {
          const given = money(p.commission, c, 'العمولة', true);
          if (ruleFee != null && given !== ruleFee && !KG.isManagerRole(r)) fail('العمولة محددة بجدول العمولات (' + M(ruleFee, c) + '). تعديلها للمدير فقط.');
          commission = given;
        }
        if (commission == null) fail('لا توجد شريحة عمولة من ' + (fromCountry === '*' ? 'هذه الدولة' : fromCountry) + ' إلى ' + country + ' لهذا المبلغ. اكتب العمولة يدوياً أو أضف الشريحة من «الأسعار والعمولات».');
        d.commission = commission; d.ruleFee = ruleFee;
        const total = amount + commission;
        let branch, holds = [], needs = null, cash = false;
        if (source === 'agent') {
          d.sourceAgent = isAgent ? uid : String(p.sourceAgent || '');
          if (!members[d.sourceAgent] || members[d.sourceAgent].role !== 'agent') fail('اختر الوكيل القابض');
          checkAgentCredit(d.sourceAgent, total, c);
          branch = isAgent ? branchOf(uid) || 'خارجي' : branchOf(uid);
        } else {
          branch = counterBranch(uid);
          if (source === 'account') {
            const a = A.cust(d.senderCustomer, c);
            if (custAvail(a) < total) fail('الرصيد المتاح لا يكفي. المطلوب ' + M(total, c) + ' والمتاح ' + M(Math.max(0, custAvail(a)), c));
            holds.push({ a, amount: total });
          } else cash = true;
          needs = overLimit(amount, c) ? 'manager' : null;
        }
        if (payoutKind === 'agent') checkAgentCredit(d.payoutAgent, -(amount + agentFee(d.payoutAgent, c, amount)), c);
        return { branch, cash, needs, holds, data: d,
          summary: 'حوالة ' + M(amount, c) + (fromCountry !== '*' ? ' من ' + fromCountry : '') + ' إلى ' + country + ' · ' + d.benName + ' (من ' + d.senderName + ')' };
      },
      exec(op, d) {
        const no = 'KG-' + op.created_at.slice(2, 4) + op.created_at.slice(5, 7) + '-' + nextSeq('transfer', 10001);
        const id = rid();
        const code = String(crypto.randomInt(100000, 1000000));
        const total = d.amount + d.commission;
        let srcA;
        if (d.source === 'account') srcA = A.cust(d.senderCustomer, d.currency);
        else if (d.source === 'agent') srcA = A.agent(d.sourceAgent, d.currency);
        else srcA = A.cash(op.branch, d.currency);
        const status = d.payoutKind === 'account' ? 'paid' : d.payoutKind === 'bank' ? 'processing' : 'ready';
        db.prepare(`INSERT INTO transfers (id, no, status, source_kind, source_branch, source_agent, sender_customer, sender_name, sender_phone,
          ben_name, ben_phone, ben_customer, ben_bank, country, city, payout_kind, payout_branch, payout_agent, amount, currency, commission,
          purpose, note, code, created_by, created_at, op_id, from_country) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          id, no, status, d.source === 'cash' ? 'branch' : d.source, d.source === 'cash' ? op.branch : null, d.sourceAgent || null,
          d.senderCustomer || null, d.senderName, d.senderPhone || null, d.benName, d.benPhone || null, d.benCustomer || null, d.benBank || null,
          d.country, d.city || null, d.payoutKind, d.payoutBranch || null, d.payoutAgent || null, d.amount, d.currency, d.commission,
          d.purpose || null, d.note || null, code, op.created_by, op.created_at, op.id, d.fromCountry && d.fromCountry !== '*' ? d.fromCountry : null);
        const base = { uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, ref: 'transfer:' + no };
        const j1 = post(Object.assign({}, base, { memo: 'حوالة صادرة ' + no + ' إلى ' + d.country + ' · ' + d.benName,
          lines: [{ a: srcA, dr: total }, { a: A.transit(d.currency), cr: d.amount }, { a: A.comm(d.currency), cr: d.commission }] }));
        const journals = [j1];
        if (d.payoutKind === 'account') {
          journals.push(post(Object.assign({}, base, { memo: 'إيداع حوالة ' + no + ' في حساب ' + d.benName,
            lines: [{ a: A.transit(d.currency), dr: d.amount }, { a: A.cust(d.benCustomer, d.currency), cr: d.amount }] })));
          db.prepare('UPDATE transfers SET paid_at = ?, paid_by = ? WHERE id = ?').run(now(), op.created_by, id);
        }
        if (d.payoutAgent) alertUser(d.payoutAgent, 'حوالة جديدة للتسليم ' + no + ': ' + M(d.amount, d.currency) + ' للمستفيد ' + d.benName, 'transfer:' + id);
        return { journals, transferId: id, no, code };
      }
    },

    payout: {
      title: 'تسليم حوالة',
      prepare(uid, p) {
        const t = q.transfer.get(String(p.transferId || ''));
        if (!t) fail('الحوالة غير موجودة', 404);
        if (t.status === 'paid') fail('سُلّمت هذه الحوالة من قبل (' + (t.paid_at || '').slice(0, 16).replace('T', ' ') + ')');
        if (t.status === 'on_hold') fail('الحوالة موقوفة بطلب إلغاء بانتظار الاعتماد');
        const r = role(uid);
        const d = { transferId: t.id, note: str(p.note, 300, 'ملاحظة') };
        let branch = null, cash = false;
        if (p._toAccount) {
          // إيداع الحوالة في حساب المستفيد المسجّل: لا يأتي إلا من طلب العميل نفسه في التطبيق
          if (t.status !== 'ready') fail('الحوالة ليست جاهزة للتسليم');
          if (!(KG.can(members, uid, 'counter') || KG.can(members, uid, 'settle'))) fail('غير مسموح', 403);
          const cu = customerOk(p._toAccount);
          if (t.ben_customer !== cu.id && t.ben_phone !== cu.phone) fail('العميل ليس المستفيد المسجّل لهذه الحوالة');
          d.toAccount = cu.id; branch = cu.branch || branchOf(uid);
          return { branch, cash: false, needs: null, data: d, summary: 'إيداع حوالة ' + t.no + ' في حساب ' + cu.name + ' · ' + M(t.amount, t.currency) };
        }
        if (t.payout_kind === 'bank') {
          if (t.status !== 'processing') fail('الحوالة ليست بانتظار التحويل البنكي');
          need(uid, 'settle');
          d.bankAccountId = bankAccount(p.bankAccountId, t.currency).id;
          d.note = str(p.note, 300, 'مرجع التحويل البنكي', true);
          branch = branchOf(uid);
        } else {
          if (t.status !== 'ready') fail('الحوالة ليست جاهزة للتسليم');
          if (!p.idChecked) fail('أكّد مطابقة هوية المستفيد أولاً');
          if (t.payout_kind === 'agent') {
            if (uid !== t.payout_agent) fail('هذه الحوالة ليست موجّهة لك', 403);
            branch = branchOf(uid) || 'خارجي';
          } else if (t.payout_kind === 'branch') {
            need(uid, 'counter');
            branch = counterBranch(uid);
            if (r !== 'gm' && branch !== t.payout_branch) fail('تُسلَّم هذه الحوالة في فرع ' + t.payout_branch);
            cash = true;
          } else fail('لا يمكن تسليم هذه الحوالة يدوياً');
        }
        return { branch, cash, needs: null, data: d, summary: 'تسليم حوالة ' + t.no + ' · ' + M(t.amount, t.currency) + ' · ' + t.ben_name };
      },
      exec(op, d) {
        const t = q.transfer.get(d.transferId);
        if (!['ready', 'processing'].includes(t.status)) fail('تغيّرت حالة الحوالة، حدّث الصفحة');
        const base = { uid: op.created_by, branch: op.branch, opId: op.id, ref: 'transfer:' + t.no };
        const journals = [];
        let fee = 0;
        if (d.toAccount) {
          journals.push(post(Object.assign({}, base, { memo: 'إيداع حوالة ' + t.no + ' في حساب المستفيد ' + custName(d.toAccount),
            lines: [{ a: A.transit(t.currency), dr: t.amount }, { a: A.cust(d.toAccount, t.currency), cr: t.amount }] })));
          db.prepare('UPDATE transfers SET ben_customer = ? WHERE id = ?').run(d.toAccount, t.id);
        } else if (t.payout_kind === 'bank') {
          journals.push(post(Object.assign({}, base, { memo: 'تحويل بنكي لحوالة ' + t.no + ' · ' + d.note,
            lines: [{ a: A.transit(t.currency), dr: t.amount }, { a: d.bankAccountId, cr: t.amount }] })));
        } else if (t.payout_kind === 'agent') {
          fee = agentFee(t.payout_agent, t.currency, t.amount);
          journals.push(post(Object.assign({}, base, { memo: 'تسليم حوالة ' + t.no + ' عبر الوكيل ' + label(t.payout_agent),
            lines: [{ a: A.transit(t.currency), dr: t.amount }, { a: A.agentComm(t.currency), dr: fee }, { a: A.agent(t.payout_agent, t.currency), cr: t.amount + fee }] })));
        } else {
          journals.push(post(Object.assign({}, base, { memo: 'تسليم حوالة ' + t.no + ' نقداً · ' + t.ben_name,
            lines: [{ a: A.transit(t.currency), dr: t.amount }, { a: A.cash(op.branch, t.currency), cr: t.amount }] })));
          if (t.source_kind === 'branch' && t.source_branch && t.source_branch !== op.branch) {
            journals.push(post(Object.assign({}, base, { memo: 'مستحق بين الفروع: ' + t.source_branch + ' قبض و' + op.branch + ' سلّم · ' + t.no,
              lines: [{ a: A.branch(t.source_branch, t.currency), dr: t.amount }, { a: A.branch(op.branch, t.currency), cr: t.amount }] })));
          }
        }
        db.prepare("UPDATE transfers SET status = 'paid', paid_at = ?, paid_by = ?, paid_note = ?, agent_fee = ? WHERE id = ?").run(now(), op.created_by, d.note || null, fee, t.id);
        if (t.created_by !== op.created_by) alertUser(t.created_by, 'سُلّمت الحوالة ' + t.no + ' للمستفيد ' + t.ben_name, 'transfer:' + t.id);
        emit('transferPaid', q.transfer.get(t.id));
        return { journals, transferId: t.id, no: t.no };
      }
    },

    transfer_cancel: {
      title: 'إلغاء حوالة',
      prepare(uid, p) {
        const t = q.transfer.get(String(p.transferId || ''));
        if (!t) fail('الحوالة غير موجودة', 404);
        if (!['ready', 'processing'].includes(t.status)) fail('لا يمكن إلغاء الحوالة في حالتها الحالية');
        const r = role(uid);
        const d = { transferId: t.id, reason: str(p.reason, 500, 'سبب الإلغاء', true), refundCommission: !!p.refundCommission };
        let branch = branchOf(uid), cash = false, needs = 'manager';
        if (t.source_kind === 'agent') {
          if (uid !== t.source_agent && r !== 'gm' && r !== 'accountant') fail('غير مسموح', 403);
          needs = 'gm';
        } else {
          need(uid, 'counter');
          if (t.source_kind === 'branch' || t.source_kind === 'opening') {
            branch = counterBranch(uid);
            if (t.source_kind === 'branch' && r !== 'gm' && branch !== t.source_branch) fail('يُلغى الإلغاء من فرع ' + t.source_branch + ' الذي استلم المبلغ');
            cash = true;
          }
        }
        return { branch, cash, needs, data: d, summary: 'إلغاء حوالة ' + t.no + ' · ' + M(t.amount, t.currency) + ' · ' + d.reason };
      },
      onPending(op, d) { db.prepare("UPDATE transfers SET prev_status = status, status = 'on_hold' WHERE id = ?").run(d.transferId); },
      onReject(op, d) { db.prepare("UPDATE transfers SET status = prev_status WHERE id = ? AND status = 'on_hold'").run(d.transferId); },
      exec(op, d) {
        const t = q.transfer.get(d.transferId);
        if (!['ready', 'processing', 'on_hold'].includes(t.status)) fail('تغيّرت حالة الحوالة');
        const comm = d.refundCommission ? t.commission : 0;
        let dst;
        if (t.source_kind === 'account') dst = A.cust(t.sender_customer, t.currency);
        else if (t.source_kind === 'agent') dst = A.agent(t.source_agent, t.currency);
        else dst = A.cash(op.branch, t.currency);
        const j = post({ uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, ref: 'transfer:' + t.no,
          memo: 'إلغاء حوالة ' + t.no + ' وإرجاع المبلغ' + (comm ? ' مع العمولة' : '') + ' · ' + d.reason,
          lines: [{ a: A.transit(t.currency), dr: t.amount }, { a: A.comm(t.currency), dr: comm }, { a: dst, cr: t.amount + comm }] });
        db.prepare("UPDATE transfers SET status = 'cancelled', cancel_reason = ? WHERE id = ?").run(d.reason, t.id);
        return { journals: [j], transferId: t.id, no: t.no };
      }
    },

    expense: {
      title: 'مصروف',
      prepare(uid, p) {
        const r = role(uid);
        if (!['gm', 'manager', 'accountant'].includes(r)) fail('لا تملك صلاحية تسجيل المصروفات', 403);
        const c = cur(p.currency), amount = money(p.amount, c);
        const branch = r === 'manager' ? counterBranch(uid) : (CASH_BRANCHES.includes(p.branch) ? p.branch : fail('اختر الفرع'));
        return { branch, cash: false, needs: overLimit(amount, c) || r !== 'gm' ? 'gm' : null,
          data: { currency: c, amount, category: str(p.category, 60, 'البند', true), note: str(p.note, 300, 'ملاحظة') },
          summary: 'مصروف ' + M(amount, c) + ' · ' + str(p.category, 60) + ' · ' + branch };
      },
      exec(op, d) {
        return { journals: [post({ uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, memo: 'مصروف: ' + d.category + (d.note ? ' · ' + d.note : ''),
          lines: [{ a: A.expense(d.currency), dr: d.amount }, { a: A.cash(op.branch, d.currency), cr: d.amount }] })] };
      }
    },

    agent_settle: {
      title: 'تسوية وكيل',
      prepare(uid, p) {
        need(uid, 'settle');
        const ag = String(p.agentId || '');
        if (!members[ag] || members[ag].role !== 'agent') fail('اختر الوكيل');
        const c = cur(p.currency), amount = money(p.amount, c);
        const dir = p.direction === 'receive' ? 'receive' : 'pay';
        const d = { agentId: ag, currency: c, amount, direction: dir, note: str(p.note, 300, 'الإثبات / المرجع', true) };
        if (p.via === 'bank') { d.via = 'bank'; d.bankAccountId = bankAccount(p.bankAccountId, c).id; }
        else { d.via = 'cash'; if (!CASH_BRANCHES.includes(p.branch)) fail('اختر الصندوق'); d.branch = p.branch; }
        return { branch: d.branch || branchOf(uid), cash: false, needs: 'gm', data: d,
          summary: (dir === 'pay' ? 'دفع للوكيل ' : 'قبض من الوكيل ') + label(ag) + ' · ' + M(amount, c) };
      },
      exec(op, d) {
        const payA = d.via === 'bank' ? d.bankAccountId : A.cash(d.branch, d.currency);
        const ag = A.agent(d.agentId, d.currency);
        const lines = d.direction === 'pay' ? [{ a: ag, dr: d.amount }, { a: payA, cr: d.amount }] : [{ a: payA, dr: d.amount }, { a: ag, cr: d.amount }];
        const j = post({ uid: op.created_by, branch: op.branch, opId: op.id, approvedBy: op.approved_by, ref: 'agent:' + d.agentId,
          memo: 'تسوية وكيل ' + label(d.agentId) + ': ' + (d.direction === 'pay' ? 'دفعنا له' : 'قبضنا منه') + ' · ' + d.note, lines });
        alertUser(d.agentId, 'سُجّلت تسوية على حسابك: ' + M(d.amount, d.currency), 'agent:' + d.agentId);
        return { journals: [j] };
      }
    },

    branch_settle: {
      title: 'تسوية بين الفروع',
      prepare(uid, p) {
        need(uid, 'settle');
        if (!CASH_BRANCHES.includes(p.from) || !CASH_BRANCHES.includes(p.to) || p.from === p.to) fail('اختر فرعين مختلفين');
        const c = cur(p.currency), amount = money(p.amount, c);
        return { branch: p.from, cash: false, needs: 'gm', data: { from: p.from, to: p.to, currency: c, amount, note: str(p.note, 300, 'المرجع', true) },
          summary: 'تسوية: ' + p.from + ' يسدد ' + p.to + ' · ' + M(amount, c) };
      },
      exec(op, d) {
        const base = { uid: op.created_by, branch: d.from, opId: op.id, approvedBy: op.approved_by, ref: 'branches' };
        const j1 = post(Object.assign({}, base, { memo: 'نقل نقد من ' + d.from + ' إلى ' + d.to + ' · ' + d.note,
          lines: [{ a: A.cash(d.to, d.currency), dr: d.amount }, { a: A.cash(d.from, d.currency), cr: d.amount }] }));
        const j2 = post(Object.assign({}, base, { memo: 'تسوية المستحق بين ' + d.from + ' و' + d.to,
          lines: [{ a: A.branch(d.to, d.currency), dr: d.amount }, { a: A.branch(d.from, d.currency), cr: d.amount }] }));
        return { journals: [j1, j2] };
      }
    },

    cash_bank: {
      title: 'إيداع أو سحب بنكي',
      prepare(uid, p) {
        need(uid, 'settle');
        const b = bankAccount(p.bankAccountId);
        const amount = money(p.amount, b.currency);
        if (!CASH_BRANCHES.includes(p.branch)) fail('اختر الصندوق');
        const dir = p.direction === 'fromBank' ? 'fromBank' : 'toBank';
        return { branch: p.branch, cash: false, needs: 'gm', data: { bankAccountId: b.id, currency: b.currency, amount, branch: p.branch, direction: dir, note: str(p.note, 300, 'المرجع', true) },
          summary: (dir === 'toBank' ? 'إيداع في ' : 'سحب من ') + b.name + ' · ' + M(amount, b.currency) };
      },
      exec(op, d) {
        const cashA = A.cash(d.branch, d.currency);
        const lines = d.direction === 'toBank' ? [{ a: d.bankAccountId, dr: d.amount }, { a: cashA, cr: d.amount }] : [{ a: cashA, dr: d.amount }, { a: d.bankAccountId, cr: d.amount }];
        return { journals: [post({ uid: op.created_by, branch: d.branch, opId: op.id, approvedBy: op.approved_by, memo: (d.direction === 'toBank' ? 'إيداع نقد في البنك · ' : 'سحب نقد من البنك · ') + d.note, lines })] };
      }
    },

    reversal: {
      title: 'قيد عكسي',
      prepare(uid, p) {
        need(uid, 'settle');
        const j = q.journal.get(Number(p.journalId));
        if (!j) fail('القيد غير موجود', 404);
        if (j.reversed_by) fail('عُكس هذا القيد من قبل بالقيد رقم ' + j.reversed_by);
        if (j.reverses) fail('لا يُعكس قيد عكسي. سجّل العملية الصحيحة من جديد.');
        if (j.ref && j.ref.startsWith('transfer:')) fail('قيود الحوالات لا تُعكس يدوياً. استخدم «إلغاء الحوالة».');
        const pend = db.prepare("SELECT id FROM ops WHERE kind = 'reversal' AND status = 'pending' AND json_extract(data, '$.journalId') = ?").get(j.id);
        if (pend) fail('يوجد طلب عكس لهذا القيد بانتظار الاعتماد');
        return { branch: j.branch, cash: false, needs: 'gm', data: { journalId: j.id, reason: str(p.reason, 500, 'سبب العكس', true) },
          summary: 'عكس القيد رقم ' + j.id + ': ' + j.memo };
      },
      exec(op, d) {
        const j = q.journal.get(d.journalId);
        if (j.reversed_by) fail('عُكس هذا القيد من قبل');
        const lines = q.jLines.all(j.id).map((l) => ({ a: l.account_id, dr: l.credit, cr: l.debit }));
        // يُنسب القيد العكسي لمنفّذ القيد الأصلي حتى يُصحَّح صندوقه اليومي، وطالب العكس محفوظ في العملية والسجل
        const nj = post({ uid: j.user_id, branch: j.branch, opId: op.id, approvedBy: op.approved_by, reverses: j.id, ref: 'j:' + j.id,
          memo: 'قيد عكسي للقيد رقم ' + j.id + ' بطلب ' + label(op.created_by) + ' · ' + d.reason, lines });
        q.setReversed.run(nj, j.id);
        return { journals: [nj] };
      }
    }
  };

  /* ---------- دورة العملية ---------- */
  function rowOp(o) { return o && Object.assign({}, o, { data: J(o.data, {}), result: J(o.result, null) }); }
  function runExec(opRow, approver) {
    const op = rowOp(opRow);
    op.approved_by = approver || null;
    const K = KINDS[op.kind];
    const result = K.exec(op, op.data);
    q.decideOp.run('posted', approver || null, now(), null, JSON.stringify(result), op.id);
    audit(approver || op.created_by, 'op_posted', op.id, op.kind + ' · ' + opRow.summary);
    emit('opDecided', op.id, 'posted', result);
    return result;
  }
  function submit(uid, kind, p) {
    const K = KINDS[kind];
    if (!K) fail('عملية غير معروفة');
    return submitPlan(uid, kind, K.prepare(uid, p));
  }
  /* تسجيل عملية بخطة جاهزة (تستخدمها أيضاً عمليات العميل من التطبيق، ومنشئها 'c:<رقم العميل>') */
  function submitPlan(uid, kind, plan) {
    const K = KINDS[kind];
    const id = rid(), at = now();
    const no = nextSeq('op', 1);
    const data = Object.assign({}, plan.data, { _cash: !!plan.cash });
    q.insOp.run(id, no, kind, 'pending', plan.branch || null, plan.needs || null, uid, at, plan.summary, JSON.stringify(data));
    if (!plan.needs) {
      const row = q.op.get(id);
      if (plan.cash) requireSession(uid, plan.branch);
      const result = runExec(row, null);
      return { opId: id, opNo: no, status: 'posted', result };
    }
    if (plan.cash && kind !== 'transfer_cancel') requireSession(uid, plan.branch);
    for (const h of plan.holds || []) q.insHold.run(h.a, h.amount, id, at);
    for (const h of plan.holds || []) if (custAvail(h.a) < 0) fail('الرصيد المتاح لا يكفي (يوجد مبلغ محجوز لطلب آخر)');
    if (K.onPending) K.onPending(rowOp(q.op.get(id)), plan.data);
    audit(uid, 'op_pending', id, kind + ' · ' + plan.summary);
    notifyApprovers(rowOp(q.op.get(id)));
    return { opId: id, opNo: no, status: 'pending', needs: plan.needs };
  }
  function canApprove(uid, op) {
    const r = role(uid);
    if (op.created_by === uid) return false;
    if (op.needs === 'gm') return r === 'gm';
    if (op.needs === 'manager') return r === 'gm' || (r === 'manager' && branchOf(uid) === op.branch);
    return false;
  }
  function notifyApprovers(op) {
    for (const id of KG.activeIds(members)) if (canApprove(id, op)) alertUser(id, 'طلب بانتظار اعتمادك: ' + op.summary, 'op:' + op.id);
  }
  function approve(uid, p) {
    const row = q.op.get(String(p.opId || ''));
    if (!row || row.status !== 'pending') fail('الطلب غير موجود أو لم يعد بانتظار الاعتماد');
    if (row.created_by === uid) fail('لا تعتمد عملية أنشأتها بنفسك (مبدأ العينين)', 403);
    if (!canApprove(uid, row)) fail('لا تملك صلاحية اعتماد هذا الطلب', 403);
    q.closeHolds.run('consumed', now(), row.id);
    const data = J(row.data, {});
    const op = rowOp(row);
    op._cash = data._cash;
    const K = KINDS[row.kind];
    if (data._cash) requireSession(row.created_by, row.branch);
    const result = K.exec(Object.assign(op, { approved_by: uid }), data);
    q.decideOp.run('posted', uid, now(), null, JSON.stringify(result), row.id);
    audit(uid, 'op_approve', row.id, row.kind + ' · ' + row.summary);
    emit('opDecided', row.id, 'posted', result);
    alertUser(row.created_by, 'اعتُمد طلبك ونُفّذ: ' + row.summary, 'op:' + row.id);
    return { opId: row.id, status: 'posted', result };
  }
  function reject(uid, p) {
    const row = q.op.get(String(p.opId || ''));
    if (!row || row.status !== 'pending') fail('الطلب غير موجود أو لم يعد بانتظار الاعتماد');
    const own = row.created_by === uid;
    if (!own && !canApprove(uid, row)) fail('لا تملك صلاحية رفض هذا الطلب', 403);
    const reason = str(p.reason, 500, 'السبب', true);
    q.closeHolds.run('released', now(), row.id);
    const K = KINDS[row.kind];
    if (K.onReject) K.onReject(rowOp(row), J(row.data, {}));
    q.decideOp.run(own ? 'cancelled' : 'rejected', own ? null : uid, now(), reason, null, row.id);
    audit(uid, own ? 'op_cancel' : 'op_reject', row.id, reason);
    emit('opDecided', row.id, own ? 'cancelled' : 'rejected', null, reason);
    if (!own) alertUser(row.created_by, 'رُفض طلبك: ' + row.summary + ' · السبب: ' + reason, 'op:' + row.id);
    return { opId: row.id };
  }

  /* ---------- الأرصدة الافتتاحية ---------- */
  function openingLocked() { return setting('opening_locked', false) === true; }
  function openingDraft(uid, p) {
    need(uid, 'settle');
    if (openingLocked()) fail('اعتُمدت الأرصدة الافتتاحية وأُقفلت. أي تصحيح يكون بقيد عكسي.');
    const kind = String(p.kind || '');
    const c = cur(p.currency), amount = money(p.amount, c);
    const d = { currency: c, amount };
    if (kind === 'cash') { if (!CASH_BRANCHES.includes(p.branch)) fail('اختر الفرع'); d.branch = p.branch; }
    else if (kind === 'customer') {
      d.name = str(p.name, 80, 'اسم العميل', true); d.phone = phoneNorm(p.phone);
      d.branch = CASH_BRANCHES.includes(p.branch) ? p.branch : CASH_BRANCHES[0];
    } else if (kind === 'agent') {
      if (!members[p.agentId] || members[p.agentId].role !== 'agent') fail('اختر الوكيل');
      d.agentId = p.agentId; d.direction = p.direction === 'owed' ? 'owed' : 'owes';
    } else if (kind === 'bank') { d.bankAccountId = bankAccount(p.bankAccountId, c).id; }
    else if (kind === 'transfer') {
      d.no = str(p.no, 30, 'رقم الحوالة'); d.senderName = str(p.senderName, 80, 'المرسل', true); d.benName = str(p.benName, 80, 'المستفيد', true);
      d.benPhone = p.benPhone ? phoneNorm(p.benPhone) : ''; d.country = str(p.country, 40, 'الدولة', true);
      if (p.payoutKind === 'agent') { if (!members[p.payoutAgent] || members[p.payoutAgent].role !== 'agent') fail('اختر الوكيل'); d.payoutKind = 'agent'; d.payoutAgent = p.payoutAgent; }
      else { if (!CASH_BRANCHES.includes(p.payoutBranch)) fail('اختر فرع التسليم'); d.payoutKind = 'branch'; d.payoutBranch = p.payoutBranch; }
    } else fail('نوع غير صحيح');
    const id = rid();
    db.prepare('INSERT INTO opening_drafts (id, kind, data, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(id, kind, JSON.stringify(d), uid, now());
    return { id };
  }
  function openingImport(uid, p) {
    need(uid, 'settle');
    const text = String(p.csv || '');
    if (text.length > 400000) fail('الملف كبير جداً');
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let n = 0; const errors = [];
    rows.forEach((line, i) => {
      const cols = line.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (i === 0 && !/\d/.test(cols[1] || '')) return; // سطر العناوين
      try {
        openingDraft(uid, { kind: 'customer', name: cols[0], phone: cols[1], branch: cols[2], currency: (cols[3] || '').toUpperCase(), amount: cols[4] });
        n++;
      } catch (e) { errors.push('سطر ' + (i + 1) + ': ' + e.message); }
    });
    if (errors.length) fail('لم يُستورد شيء. صحّح الأخطاء ثم أعد المحاولة:\n' + errors.slice(0, 15).join('\n'));
    return { count: n };
  }
  function openingApprove(uid) {
    need(uid, 'admin');
    if (openingLocked()) fail('اعتُمدت الأرصدة الافتتاحية من قبل');
    const drafts = db.prepare('SELECT * FROM opening_drafts ORDER BY created_at').all();
    if (!drafts.length) fail('لا توجد أرصدة لاعتمادها');
    const opId = rid(), at = now();
    q.insOp.run(opId, nextSeq('op', 1), 'opening', 'pending', null, null, uid, at, 'اعتماد الأرصدة الافتتاحية (' + drafts.length + ' بنداً)', '{}');
    const journals = [];
    for (const r of drafts) {
      const d = J(r.data, {}); const c = d.currency;
      const base = { uid, opId, approvedBy: uid, ref: 'opening' };
      if (r.kind === 'cash') journals.push(post(Object.assign({}, base, { branch: d.branch, memo: 'رصيد افتتاحي · صندوق ' + d.branch, lines: [{ a: A.cash(d.branch, c), dr: d.amount }, { a: A.opening(c), cr: d.amount }] })));
      if (r.kind === 'bank') journals.push(post(Object.assign({}, base, { memo: 'رصيد افتتاحي · ' + account(d.bankAccountId).name, lines: [{ a: d.bankAccountId, dr: d.amount }, { a: A.opening(c), cr: d.amount }] })));
      if (r.kind === 'customer') {
        let cu = q.customerByPhone.get(d.phone);
        if (!cu) { const id = rid(); q.insCustomer.run(id, d.name, d.phone, d.branch, null, 'basic', 'individual', 'active', 'من الأرصدة الافتتاحية', uid, at); cu = q.customer.get(id); }
        journals.push(post(Object.assign({}, base, { branch: d.branch, memo: 'رصيد افتتاحي · ' + cu.name, lines: [{ a: A.opening(c), dr: d.amount }, { a: A.cust(cu.id, c), cr: d.amount }] })));
      }
      if (r.kind === 'agent') {
        const lines = d.direction === 'owes' ? [{ a: A.agent(d.agentId, c), dr: d.amount }, { a: A.opening(c), cr: d.amount }] : [{ a: A.opening(c), dr: d.amount }, { a: A.agent(d.agentId, c), cr: d.amount }];
        journals.push(post(Object.assign({}, base, { memo: 'رصيد افتتاحي · وكيل ' + label(d.agentId), lines })));
      }
      if (r.kind === 'transfer') {
        const id = rid(), no = d.no || ('KG-OPEN-' + nextSeq('transfer_open', 1));
        if (q.transferByNo.get(no)) fail('رقم الحوالة مكرر: ' + no);
        db.prepare(`INSERT INTO transfers (id, no, status, source_kind, sender_name, ben_name, ben_phone, country, payout_kind, payout_branch, payout_agent,
          amount, currency, commission, code, created_by, created_at, op_id) VALUES (?, ?, 'ready', 'opening', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`).run(
          id, no, d.senderName, d.benName, d.benPhone || null, d.country, d.payoutKind, d.payoutBranch || null, d.payoutAgent || null, d.amount, c,
          String(crypto.randomInt(100000, 1000000)), uid, at, opId);
        journals.push(post(Object.assign({}, base, { ref: 'transfer:' + no, memo: 'رصيد افتتاحي · حوالة مفتوحة ' + no, lines: [{ a: A.opening(c), dr: d.amount }, { a: A.transit(c), cr: d.amount }] })));
      }
    }
    q.decideOp.run('posted', uid, now(), null, JSON.stringify({ journals }), opId);
    db.exec('DELETE FROM opening_drafts');
    setSetting('opening_locked', true);
    audit(uid, 'opening_approve', opId, drafts.length + ' بنداً');
    return { count: drafts.length };
  }

  /* ---------- الإجراءات التي يستدعيها الخادم ---------- */
  const fin = {
    finOp(uid, p) { return submit(uid, String(p.kind || ''), p.data || {}); },
    finApprove: approve,
    finReject: reject,

    customerSave(uid, p) {
      need(uid, 'customers');
      const id = p.id ? String(p.id) : null;
      const name = str(p.name, 80, 'الاسم الكامل', true), phone = phoneNorm(p.phone);
      const other = q.customerByPhone.get(phone);
      if (other && other.id !== id) fail('رقم الجوال مسجّل لعميل آخر: ' + other.name);
      const branch = CASH_BRANCHES.includes(p.branch) ? p.branch : (branchOf(uid) || CASH_BRANCHES[0]);
      const kyc = ['basic', 'full'].includes(p.kyc) ? p.kyc : 'basic';
      const cls = ['individual', 'merchant', 'company', 'vip'].includes(p.cls) ? p.cls : 'individual';
      const status = p.status === 'suspended' ? 'suspended' : 'active';
      const idNo = str(p.idNo, 40, 'رقم الهوية'), note = str(p.note, 1000, 'ملاحظات داخلية');
      if (id) {
        if (!q.customer.get(id)) fail('العميل غير موجود', 404);
        q.updCustomer.run(name, phone, branch, idNo, kyc, cls, status, note, now(), id);
        audit(uid, 'customer_update', id, name + ' · ' + status);
        return { id };
      }
      const nid = rid();
      q.insCustomer.run(nid, name, phone, branch, idNo, kyc, cls, status, note, uid, now());
      audit(uid, 'customer_create', nid, name);
      return { id: nid };
    },

    rateSet(uid, p) {
      need(uid, 'rates');
      const c = cur(p.currency);
      if (c === 'USD') fail('الدولار عملة الأساس: اضبط سعر كل عملة مقابل 1 دولار');
      const branch = p.branch === '*' || !p.branch ? '*' : (CASH_BRANCHES.includes(p.branch) ? p.branch : fail('فرع غير صحيح'));
      const old = q.rate.get(c, branch);
      if (p.remove) {
        if (branch === '*') fail('لا يُحذف السعر العام');
        q.delRate.run(c, branch);
        q.logRate.run(c, branch, old ? old.buy : null, old ? old.sell : null, null, null, uid, now());
        return {};
      }
      const buy = Number(String(p.buy).replace(/,/g, '')), sell = Number(String(p.sell).replace(/,/g, ''));
      if (!(buy > 0) || !(sell > 0) || !isFinite(buy) || !isFinite(sell)) fail('السعر غير صحيح');
      if (sell < buy) fail('سعر بيع الدولار يجب أن يكون أعلى من سعر شرائه أو يساويه');
      q.putRate.run(c, branch, buy, sell, uid, now());
      q.logRate.run(c, branch, old ? old.buy : null, old ? old.sell : null, buy, sell, uid, now());
      audit(uid, 'rate_set', c + '@' + branch, buy + ' / ' + sell);
      emit('rateChanged', c, branch, buy, sell);
      return {};
    },

    commRuleSave(uid, p) {
      need(uid, 'admin');
      const c = cur(p.currency);
      const id = p.id ? String(p.id) : rid();
      const country = str(p.country, 40, 'دولة الاستلام') || '*';
      const fromCountry = str(p.fromCountry, 40, 'دولة الإرسال') || '*';
      const method = ['cash', 'bank', 'account', '*'].includes(p.method) ? p.method : '*';
      const minAmt = money(p.minAmt || '0', c, 'من مبلغ', true);
      const maxAmt = p.maxAmt === '' || p.maxAmt == null ? null : money(p.maxAmt, c, 'إلى مبلغ');
      if (maxAmt != null && maxAmt < minAmt) fail('نهاية الشريحة أقل من بدايتها');
      const fixed = money(p.fixed || '0', c, 'المبلغ الثابت', true), minFee = money(p.minFee || '0', c, 'الحد الأدنى', true);
      const pct = Number(p.pct || 0);
      if (!(pct >= 0 && pct <= 50)) fail('النسبة بين 0 و50');
      db.prepare('INSERT INTO comm_rules (id, from_country, country, method, currency, min_amt, max_amt, fixed, pct, min_fee) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET from_country = excluded.from_country, country = excluded.country, method = excluded.method, currency = excluded.currency, min_amt = excluded.min_amt, max_amt = excluded.max_amt, fixed = excluded.fixed, pct = excluded.pct, min_fee = excluded.min_fee')
        .run(id, fromCountry, country, method, c, minAmt, maxAmt, fixed, pct, minFee);
      audit(uid, 'comm_rule_save', id, fromCountry + ' ← ' + country + ' ' + method + ' ' + c);
      return { id };
    },
    currencySave(uid, p) {
      need(uid, 'admin');
      const list = currencyList().map((x) => Object.assign({}, x));
      const code = String(p.code || '').toUpperCase().trim();
      if (!/^[A-Z]{3}$/.test(code)) fail('رمز العملة 3 أحرف إنجليزية، مثل OMR');
      const i = list.findIndex((x) => x.code === code);
      const used = !!(db.prepare('SELECT 1 FROM accounts WHERE currency = ? LIMIT 1').get(code) || db.prepare('SELECT 1 FROM transfers WHERE currency = ? LIMIT 1').get(code));
      if (p.remove) {
        if (code === 'USD') fail('الدولار عملة الأساس ولا يُحذف');
        if (i < 0) fail('العملة غير موجودة');
        const bal = db.prepare('SELECT a.name FROM accounts a JOIN lines l ON l.account_id = a.id WHERE a.currency = ? GROUP BY a.id HAVING SUM(l.debit) - SUM(l.credit) != 0 LIMIT 1').get(code);
        if (bal) fail('لا يمكن إيقاف ' + code + ': فيها رصيد في «' + bal.name + '». صفّر الأرصدة أولاً.');
        db.prepare('DELETE FROM rates WHERE currency = ?').run(code);
        db.prepare('DELETE FROM comm_rules WHERE currency = ?').run(code);
        if (used) list[i].active = false; else list.splice(i, 1);
        audit(uid, 'currency_remove', code, used ? 'إيقاف (لها عمليات سابقة)' : 'حذف');
      } else {
        const name = str(p.name, 30, 'اسم العملة', true);
        const dec = Number(p.dec);
        if (![0, 1, 2, 3].includes(dec)) fail('الخانات العشرية من 0 إلى 3');
        if (i >= 0) {
          if (used && list[i].dec !== dec) fail('لا تُغيَّر الخانات العشرية لعملة لها عمليات');
          Object.assign(list[i], { name, dec, active: true });
        } else list.push({ code, name, dec, active: true });
        audit(uid, 'currency_save', code, name);
      }
      setSetting('currencies', list);
      KG.setCurrencies(list);
      return {};
    },

    commRuleDelete(uid, p) {
      need(uid, 'admin');
      db.prepare('DELETE FROM comm_rules WHERE id = ?').run(String(p.id || ''));
      audit(uid, 'comm_rule_delete', String(p.id || ''));
      return {};
    },
    commQuote(uid, p) {
      const c = cur(p.currency), amount = money(p.amount, c);
      const rule = findRule(str(p.fromCountry, 40) || countryOfBranch(branchOf(uid)) || '*', str(p.country, 40) || '*', methodOf(p.payoutKind), c, amount);
      return { quiet: true, fee: rule ? feeByRule(rule, amount) : null };
    },

    settingsSave(uid, p) {
      need(uid, 'admin');
      const lim = Number(p.approvalLimitUsd);
      if (!(lim >= 0) || !isFinite(lim)) fail('حد الموافقة غير صحيح');
      setSetting('approval_limit_usd', Math.round(lim));
      const del = Array.isArray(p.rateDelegates) ? p.rateDelegates.filter((id) => members[id] && members[id].role !== 'agent') : [];
      setSetting('rate_delegates', del);
      audit(uid, 'settings', null, 'حد الموافقة ' + lim + ' USD');
      return {};
    },

    bankCreate(uid, p) {
      need(uid, 'admin');
      const c = cur(p.currency), name = str(p.name, 80, 'اسم الحساب البنكي', true);
      const id = acct('bank:' + rid() + ':' + c, { kind: 'bank', type: 'asset', currency: c, branch: CASH_BRANCHES.includes(p.branch) ? p.branch : null, name: 'بنك · ' + name });
      audit(uid, 'bank_create', String(id), name);
      return { id };
    },

    agentSave(uid, p) {
      need(uid, 'admin');
      const id = String(p.id || '');
      if (!members[id] || members[id].role !== 'agent') fail('اختر مستخدماً بدور «وكيل خارجي»');
      const comm = {};
      for (const c of CURRENCIES) {
        const x = (p.comm || {})[c]; if (!x) continue;
        const fixed = x.fixed === '' || x.fixed == null ? 0 : money(x.fixed, c, 'عمولة ' + c, true);
        const pct = Number(x.pct || 0); if (!(pct >= 0 && pct <= 20)) fail('نسبة عمولة الوكيل بين 0 و20');
        if (fixed || pct) comm[c] = { fixed, pct };
      }
      const credit = Math.round(Number(p.creditUsd || 0));
      if (!(credit >= 0)) fail('سقف الائتمان غير صحيح');
      q.putAgent.run(id, str(p.country, 40, 'الدولة'), str(p.city, 60, 'المدينة'), str(p.address, 200, 'العنوان'), str(p.phone, 30, 'التواصل'), str(p.hours, 80, 'الدوام'),
        JSON.stringify(comm), credit, p.active === false ? 0 : 1, now());
      audit(uid, 'agent_save', id, 'سقف ' + credit + ' USD');
      return {};
    },

    cashOpen(uid, p) {
      need(uid, 'counter');
      const branch = counterBranch(uid);
      const open = q.openSession.get(uid);
      if (open) fail(open.opened_at.slice(0, 10) === now().slice(0, 10) ? 'صندوقك مفتوح بالفعل' : 'لم يُغلق صندوق يوم ' + open.opened_at.slice(0, 10) + ' بعد. أغلقه أولاً.');
      const counts = {};
      for (const c of CURRENCIES) { const v = (p.counts || {})[c]; if (v !== undefined && v !== '' && v !== null) counts[c] = money(v, c, 'رصيد ' + c, true); }
      const id = rid();
      db.prepare('INSERT INTO cash_sessions (id, user_id, branch, opened_at, open_counts) VALUES (?, ?, ?, ?, ?)').run(id, uid, branch, now(), JSON.stringify(counts));
      audit(uid, 'cash_open', id, branch);
      return { id };
    },

    cashClose(uid, p) {
      const s = p.sessionId ? q.session.get(String(p.sessionId)) : q.openSession.get(uid);
      if (!s || s.closed_at) fail('لا يوجد صندوق مفتوح');
      const r = role(uid);
      const allowed = s.user_id === uid || r === 'gm' || (r === 'manager' && branchOf(uid) === s.branch);
      if (!allowed) fail('لا تملك صلاحية إغلاق هذا الصندوق', 403);
      const expected = expectedCash(s);
      const result = {}; const journals = [];
      const cs = new Set([...Object.keys(expected), ...Object.keys(p.counts || {}).filter((c) => isCur(c) && p.counts[c] !== '' && p.counts[c] != null)]);
      for (const c of cs) {
        const v = (p.counts || {})[c];
        if (v === undefined || v === '' || v === null) fail('أدخل المبلغ الفعلي لعملة ' + c);
        const actual = money(v, c, 'الفعلي ' + c, true);
        const exp = expected[c] || 0;
        result[c] = { expected: exp, actual, diff: actual - exp };
      }
      const note = str(p.note, 500, 'ملاحظة');
      const diffs = Object.keys(result).filter((c) => result[c].diff !== 0);
      if (diffs.length && !note) fail('يوجد فرق في الصندوق. اكتب ملاحظة توضّح السبب.');
      for (const c of diffs) {
        const d = result[c].diff, a = A.cash(s.branch, c), x = A.cashDiff(c);
        journals.push(post({ uid: s.user_id, branch: s.branch, ref: 'session:' + s.id, approvedBy: uid !== s.user_id ? uid : null,
          memo: (d > 0 ? 'زيادة' : 'عجز') + ' في صندوق ' + label(s.user_id) + ' عند الإغلاق · ' + note,
          lines: d > 0 ? [{ a, dr: d }, { a: x, cr: d }] : [{ a: x, dr: -d }, { a, cr: -d }] }));
      }
      db.prepare('UPDATE cash_sessions SET closed_at = ?, close = ?, note = ?, closed_by = ? WHERE id = ?').run(now(), JSON.stringify(result), note || null, uid, s.id);
      if (diffs.length) {
        const txt = 'فرق في إغلاق صندوق ' + label(s.user_id) + ': ' + diffs.map((c) => M(result[c].diff, c)).join('، ') + ' · ' + note;
        const mgr = managerOf(s.user_id);
        if (mgr) alertUser(mgr, txt, 'session:' + s.id); else alertRole('gm', txt, 'session:' + s.id);
      }
      audit(uid, 'cash_close', s.id, diffs.length ? 'بفرق' : 'مطابق');
      return { result, journals };
    },

    openingDraft, openingImport, openingApprove,
    openingRemove(uid, p) {
      need(uid, 'settle');
      if (openingLocked()) fail('أُقفلت الأرصدة الافتتاحية');
      db.prepare('DELETE FROM opening_drafts WHERE id = ?').run(String(p.id || ''));
      return {};
    },

    /* تنبيه للفريق: نص يصل لأشخاص محددين في وقت محدد */
    reminderCreate(uid, p) {
      const allowed = KG.assignable(members, uid);
      if (!allowed.length) fail('لا تملك صلاحية إرسال تنبيهات', 403);
      const text = str(p.text, 500, 'نص التنبيه', true);
      const to = [...new Set((Array.isArray(p.recipients) ? p.recipients : []).map(String))];
      if (!to.length) fail('اختر من يصله التنبيه');
      for (const r of to) if (!allowed.includes(r)) fail('لا يمكنك إرسال تنبيه إلى ' + label(r), 403);
      let due, repeat = null;
      if (p.repeat && p.repeat.kind) {
        // تكرار مثل منبّه الجوال: كل يوم، أو أيام محددة من الأسبوع، أو يوم محدد من كل شهر، في ساعة محددة بتوقيت المرسل
        const k = p.repeat.kind;
        if (!['daily', 'days', 'monthly'].includes(k)) fail('نوع التكرار غير صحيح');
        const m = /^(\d{1,2}):(\d{2})$/.exec(String(p.repeat.time || ''));
        if (!m || +m[1] > 23 || +m[2] > 59) fail('اكتب الساعة مثل 09:00');
        const days = k === 'days' ? [...new Set((p.repeat.days || []).map(Number))].filter((d) => d >= 0 && d <= 6) : [];
        if (k === 'days' && !days.length) fail('اختر يوماً واحداً على الأقل');
        const dom = k === 'monthly' ? Number(p.repeat.dom) : null;
        if (k === 'monthly' && !(dom >= 1 && dom <= 31)) fail('اختر يوم الشهر من 1 إلى 31');
        const off = Number(p.repeat.off); // دقائق شرق غرينتش لجهاز المرسل
        repeat = { kind: k, h: +m[1], mi: +m[2], days, dom, off: off >= -720 && off <= 840 ? off : 180 };
        due = nextOccurrence(repeat, Date.now());
      } else {
        due = p.due ? new Date(p.due) : new Date();
        if (isNaN(due.getTime())) fail('الوقت غير صحيح');
        if (due.getTime() > Date.now() + 366 * 864e5) fail('الوقت بعيد جداً');
        if (due.getTime() < Date.now()) due = new Date();
      }
      const id = rid();
      db.prepare('INSERT INTO reminders (id, created_by, recipients, text, due, created_at, repeat) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, uid, JSON.stringify(to), text, due.toISOString(), now(), repeat ? JSON.stringify(repeat) : null);
      audit(uid, 'alert_create', id, to.map(label).join('، ') + ' · ' + due.toISOString());
      deliverReminders();
      return { id };
    },
    reminderCancel(uid, p) {
      const r = db.prepare('SELECT * FROM reminders WHERE id = ?').get(String(p.id || ''));
      if (!r || (r.created_by !== uid && role(uid) !== 'gm')) fail('غير موجود', 404);
      if (r.sent_at && !r.repeat) fail('وصل التنبيه بالفعل');
      db.prepare('UPDATE reminders SET cancelled = 1 WHERE id = ?').run(r.id);
      return {};
    },

    alertsRead(uid) { db.prepare('UPDATE alerts SET read = 1 WHERE user_id = ? AND read = 0').run(uid); return {}; }
  };

  /* رمز التسليم: يُفحص خارج المعاملة حتى تُحسب المحاولات الخاطئة، و5 أخطاء تقفل الحوالة */
  function checkCode(uid, p) {
    const d = p.data || {};
    const t = q.transfer.get(String(d.transferId || ''));
    if (!t || t.payout_kind === 'bank') return;
    if (t.code_fails >= 5) fail('أُقفلت الحوالة بعد 5 محاولات رمز خاطئة. يفتحها المدير العام.');
    const a = Buffer.from(String(d.code || '').trim()), b = Buffer.from(String(t.code || ''));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      db.prepare('UPDATE transfers SET code_fails = code_fails + 1 WHERE id = ?').run(t.id);
      audit(uid, 'payout_bad_code', t.id, t.no);
      if (t.code_fails + 1 >= 5) alertRole('gm', 'أُقفلت الحوالة ' + t.no + ' بعد 5 محاولات رمز خاطئة', 'transfer:' + t.id);
      fail('رمز التسليم غير صحيح');
    }
  }
  fin.transferUnlock = (uid, p) => {
    need(uid, 'admin');
    db.prepare('UPDATE transfers SET code_fails = 0 WHERE id = ?').run(String(p.id || ''));
    audit(uid, 'transfer_unlock', String(p.id || ''));
    return {};
  };
  fin.transferNewCode = (uid, p) => {
    need(uid, 'admin');
    const t = q.transfer.get(String(p.id || ''));
    if (!t || !['ready', 'processing'].includes(t.status)) fail('لا يمكن تغيير رمز هذه الحوالة');
    const code = String(crypto.randomInt(100000, 1000000));
    db.prepare('UPDATE transfers SET code = ?, code_fails = 0 WHERE id = ?').run(code, t.id);
    audit(uid, 'transfer_new_code', t.id, t.no);
    return { code };
  };

  /* كل إجراء مالي: معاملة واحدة + منع التكرار بمفتاح فريد يرسله المتصفح */
  const wrapped = {};
  for (const name of Object.keys(fin)) {
    wrapped[name] = (uid, p) => {
      const key = typeof p.idem === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(p.idem) ? uid + ':' + p.idem : null;
      if (key) { const prev = q.idem.get(key); if (prev) return Object.assign(J(prev.result, {}), { duplicate: true }); }
      if (name === 'finOp' && p.data && typeof p.data === 'object') for (const k of Object.keys(p.data)) if (k[0] === '_') delete p.data[k];
      if (name === 'finOp' && String(p.kind) === 'payout') checkCode(uid, p);
      return tx(() => {
        const r = name === 'finOp' ? submit(uid, String(p.kind || ''), p.data || {}) : fin[name](uid, p);
        if (key) q.insIdem.run(key, uid, JSON.stringify(r || {}), now());
        return r;
      });
    };
  }

  /* ======================================================================
   * ما يراه كل مستخدم
   * ====================================================================== */
  function transferView(uid, t) {
    const r = role(uid), b = branchOf(uid);
    const full = r === 'gm' || r === 'accountant' || t.created_by === uid || t.source_agent === uid ||
      (r === 'manager' || r === 'employee') && t.source_kind === 'branch' && t.source_branch === b;
    const v = {
      id: t.id, no: t.no, status: t.status, sourceKind: t.source_kind, sourceBranch: t.source_branch, sourceAgent: t.source_agent,
      benName: t.ben_name, country: t.country, city: t.city, payoutKind: t.payout_kind, payoutBranch: t.payout_branch, payoutAgent: t.payout_agent,
      amount: t.amount, currency: t.currency, createdAt: t.created_at, paidAt: t.paid_at, paidBy: t.paid_by, locked: t.code_fails >= 5
    };
    if (r === 'agent' && t.payout_agent === uid && t.source_agent !== uid) { v.agentFee = t.agent_fee; return v; } // الوكيل المسلِّم: الاسم والمبلغ وعمولته فقط
    Object.assign(v, { senderName: t.sender_name, senderPhone: t.sender_phone, senderCustomer: t.sender_customer, benPhone: t.ben_phone,
      benCustomer: t.ben_customer, benBank: t.ben_bank, commission: t.commission, agentFee: t.agent_fee, purpose: t.purpose, note: t.note,
      createdBy: t.created_by, paidNote: t.paid_note, cancelReason: t.cancel_reason, opId: t.op_id });
    if (full) v.code = t.code;
    return v;
  }
  function balancesByOwner(kind) {
    const out = {};
    for (const r of db.prepare(`SELECT a.id, a.owner, a.currency, COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal,
        (SELECT COALESCE(SUM(h.amount), 0) FROM holds h WHERE h.account_id = a.id AND h.status = 'active') AS held
        FROM accounts a LEFT JOIN lines l ON l.account_id = a.id WHERE a.kind = ? GROUP BY a.id`).all(kind)) {
      (out[r.owner] = out[r.owner] || {})[r.currency] = { bal: Number(r.bal), held: Number(r.held), acct: r.id };
    }
    return out;
  }
  function cashBalances() {
    const out = {};
    for (const r of db.prepare(`SELECT a.id, a.branch, a.currency, COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal
        FROM accounts a LEFT JOIN lines l ON l.account_id = a.id WHERE a.kind = 'cash' GROUP BY a.id`).all()) {
      (out[r.branch] = out[r.branch] || {})[r.currency] = { bal: Number(r.bal), acct: r.id };
    }
    return out;
  }
  function sessionView(s) {
    const v = { id: s.id, user: s.user_id, branch: s.branch, openedAt: s.opened_at, openCounts: J(s.open_counts, {}), closedAt: s.closed_at, close: J(s.close, null), note: s.note, closedBy: s.closed_by };
    if (!s.closed_at) v.expected = expectedCash(s);
    return v;
  }
  function opView(o) {
    const d = J(o.data, {}); delete d._cash;
    return { id: o.id, no: o.no, kind: o.kind, status: o.status, branch: o.branch, needs: o.needs, createdBy: o.created_by, createdAt: o.created_at,
      approvedBy: o.approved_by, decidedAt: o.decided_at, reason: o.reason, summary: o.summary, data: d, result: J(o.result, null) };
  }

  function stateFor(uid) {
    const r = role(uid), b = branchOf(uid);
    const delegates = setting('rate_delegates', []);
    const can = (cap) => KG.can(members, uid, cap, delegates);
    const out = {
      settings: { approvalLimitUsd: setting('approval_limit_usd', 10000), rateDelegates: delegates, openingLocked: openingLocked(), base: BASE },
      currencies: currencyList(),
      rates: db.prepare('SELECT currency, branch, buy, sell, updated_by AS updatedBy, updated_at AS updatedAt FROM rates').all(),
      alerts: db.prepare('SELECT id, at, text, ref, read FROM alerts WHERE user_id = ? ORDER BY id DESC LIMIT 40').all(uid),
      reminders: db.prepare("SELECT id, created_by AS createdBy, recipients, text, due, sent_at AS sentAt, repeat, last_sent AS lastSent FROM reminders WHERE cancelled = 0 AND (created_by = ? OR ? = 'gm') AND (sent_at IS NULL OR sent_at >= ?) ORDER BY due LIMIT 50")
        .all(uid, r, new Date(Date.now() - 7 * 864e5).toISOString()).map((x) => Object.assign(x, { recipients: J(x.recipients, []), repeat: J(x.repeat, null) }))
    };
    if (r === 'agent') {
      const ag = q.agent.get(uid);
      out.agentMe = { profile: ag ? Object.assign({}, ag, { comm: J(ag.comm, {}) }) : null, balances: balancesByOwner('agent')[uid] || {} };
      out.transfers = db.prepare("SELECT * FROM transfers WHERE payout_agent = ? OR source_agent = ? ORDER BY created_at DESC LIMIT 300").all(uid, uid).map((t) => transferView(uid, t));
      out.agents = KG.activeIds(members).filter((k) => members[k].role === 'agent' && k !== uid).map((k) => ({ id: k, label: members[k].label }));
      out.ops = db.prepare('SELECT * FROM ops WHERE created_by = ? ORDER BY created_at DESC LIMIT 50').all(uid).map(opView);
      out.commRules = db.prepare('SELECT * FROM comm_rules').all();
      return out;
    }
    if (r === 'rep') { out.commRules = db.prepare('SELECT * FROM comm_rules').all(); return out; }
    out.commRules = db.prepare('SELECT * FROM comm_rules ORDER BY from_country, country, currency, min_amt').all();
    if (can('customers')) {
      const bals = balancesByOwner('customer');
      out.customers = db.prepare('SELECT * FROM customers ORDER BY name').all().map((c) => ({
        id: c.id, name: c.name, phone: c.phone, branch: c.branch, idNo: c.id_no, kyc: c.kyc, cls: c.cls, status: c.status, note: c.note,
        createdAt: c.created_at, createdBy: c.created_by, balances: bals[c.id] || {} }));
    }
    const agentBals = (r === 'gm' || r === 'accountant') ? balancesByOwner('agent') : null;
    out.agents = KG.activeIds(members).filter((k) => members[k].role === 'agent').map((k) => {
      const ag = q.agent.get(k);
      const v = { id: k, label: members[k].label, country: ag ? ag.country : '', city: ag ? ag.city : '', active: ag ? !!ag.active : false };
      if (agentBals) Object.assign(v, { profile: ag ? Object.assign({}, ag, { comm: J(ag.comm, {}) }) : null, balances: agentBals[k] || {}, exposureUsd: Math.round(agentExposureUsd(k) * 100) / 100 });
      return v;
    });
    let tq, targs;
    if (r === 'gm' || r === 'accountant') { tq = 'SELECT * FROM transfers WHERE status IN (\'ready\', \'processing\', \'on_hold\') OR created_at >= ? ORDER BY created_at DESC LIMIT 1000'; targs = [new Date(Date.now() - 45 * 864e5).toISOString()]; }
    else { tq = 'SELECT * FROM transfers WHERE (source_branch = ? OR payout_branch = ? OR created_by = ?) AND (status IN (\'ready\', \'processing\', \'on_hold\') OR created_at >= ?) ORDER BY created_at DESC LIMIT 600'; targs = [b, b, uid, new Date(Date.now() - 45 * 864e5).toISOString()]; }
    out.transfers = db.prepare(tq).all(...targs).map((t) => transferView(uid, t));
    const pend = db.prepare("SELECT * FROM ops WHERE status = 'pending' ORDER BY created_at").all().filter((o) => o.created_by === uid || canApprove(uid, o) || r === 'gm' || r === 'accountant');
    let recent;
    if (r === 'gm' || r === 'accountant') recent = db.prepare("SELECT * FROM ops WHERE status != 'pending' ORDER BY created_at DESC LIMIT 300").all();
    else if (r === 'manager') recent = db.prepare("SELECT * FROM ops WHERE status != 'pending' AND (branch = ? OR created_by = ?) ORDER BY created_at DESC LIMIT 300").all(b, uid);
    else recent = db.prepare("SELECT * FROM ops WHERE status != 'pending' AND created_by = ? ORDER BY created_at DESC LIMIT 150").all(uid);
    out.ops = pend.concat(recent).map(opView);
    out.canApprove = pend.filter((o) => canApprove(uid, o)).map((o) => o.id);
    const mine = q.openSession.get(uid);
    out.mySession = mine ? sessionView(mine) : null;
    if (r === 'gm' || r === 'accountant') out.sessions = db.prepare('SELECT * FROM cash_sessions WHERE closed_at IS NULL OR opened_at >= ? ORDER BY opened_at DESC LIMIT 200').all(new Date(Date.now() - 30 * 864e5).toISOString()).map(sessionView);
    else if (r === 'manager') out.sessions = db.prepare('SELECT * FROM cash_sessions WHERE branch = ? AND (closed_at IS NULL OR opened_at >= ?) ORDER BY opened_at DESC LIMIT 200').all(b, new Date(Date.now() - 30 * 864e5).toISOString()).map(sessionView);
    if (r === 'gm' || r === 'accountant' || r === 'manager') {
      const cb = cashBalances();
      out.cash = r === 'manager' ? { [b]: cb[b] || {} } : cb;
    }
    if (r === 'gm' || r === 'accountant') {
      out.banks = db.prepare("SELECT a.id, a.name, a.currency, a.branch, COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal FROM accounts a LEFT JOIN lines l ON l.account_id = a.id WHERE a.kind = 'bank' GROUP BY a.id").all().map((x) => Object.assign({}, x, { bal: Number(x.bal) }));
      out.openingDrafts = openingLocked() ? [] : db.prepare('SELECT * FROM opening_drafts ORDER BY created_at').all().map((d) => ({ id: d.id, kind: d.kind, data: J(d.data, {}), createdBy: d.created_by }));
    }
    return out;
  }

  /* ======================================================================
   * القراءات الثقيلة: الدفتر والكشوف والتقارير
   * ====================================================================== */
  function normalSide(a) { return a.type === 'asset' || a.type === 'expense' ? 1 : -1; }
  function journalRows(where, args, limit, offset) {
    const js = db.prepare('SELECT * FROM journal ' + where + ' ORDER BY id DESC LIMIT ? OFFSET ?').all(...args, limit, offset);
    return js.map((j) => Object.assign({}, j, { lines: q.jLines.all(j.id).map((l) => ({ account: l.account_id, name: l.name, kind: l.kind, owner: l.owner, branch: l.abranch, currency: l.currency, debit: l.debit, credit: l.credit })) }));
  }
  function statement(a, from, to) {
    const ns = normalSide(a);
    const fromIso = from || '0000', toIso = to || '9999';
    const before = db.prepare('SELECT COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS b FROM lines l JOIN journal j ON j.id = l.journal_id WHERE l.account_id = ? AND j.at < ?').get(a.id, fromIso);
    let run = Number(before.b) * ns;
    const opening = run;
    let tin = 0, tout = 0;
    const rows = db.prepare(`SELECT l.debit, l.credit, j.id AS jid, j.at, j.memo, j.ref, j.user_id, j.reverses, j.reversed_by FROM lines l JOIN journal j ON j.id = l.journal_id
      WHERE l.account_id = ? AND j.at >= ? AND j.at < ? ORDER BY j.id`).all(a.id, fromIso, toIso).map((x) => {
      const amt = (Number(x.debit) - Number(x.credit)) * ns;
      run += amt; if (amt > 0) tin += amt; else tout -= amt;
      return { journal: x.jid, at: x.at, memo: x.memo, ref: x.ref, by: x.user_id, amount: amt, balance: run, reverses: x.reverses, reversedBy: x.reversed_by };
    });
    return { account: { id: a.id, name: a.name, kind: a.kind, type: a.type, currency: a.currency, owner: a.owner, branch: a.branch }, normal: ns > 0 ? 'debit' : 'credit',
      opening, closing: run, totalIn: tin, totalOut: tout, rows, held: a.kind === 'customer' ? held(a.id) : 0 };
  }
  function trial() {
    const rows = db.prepare(`SELECT a.id, a.name, a.kind, a.type, a.currency, a.owner, a.branch, COALESCE(SUM(l.debit), 0) AS dr, COALESCE(SUM(l.credit), 0) AS cr
      FROM accounts a LEFT JOIN lines l ON l.account_id = a.id GROUP BY a.id ORDER BY a.currency, a.type, a.name`).all()
      .map((x) => Object.assign({}, x, { dr: Number(x.dr), cr: Number(x.cr) }));
    const totals = {};
    for (const x of rows) { const t = totals[x.currency] = totals[x.currency] || { dr: 0, cr: 0, balDr: 0, balCr: 0 }; t.dr += x.dr; t.cr += x.cr; const b = x.dr - x.cr; if (b > 0) t.balDr += b; else t.balCr -= b; }
    return { rows, totals, balanced: Object.values(totals).every((t) => t.dr === t.cr && t.balDr === t.balCr), journalCount: Number(db.prepare('SELECT COUNT(*) AS n FROM journal').get().n) };
  }
  function report(uid, query) {
    const r = role(uid);
    const from = query.get('from') || '0000', to = query.get('to') || '9999';
    let branch = query.get('branch') || '';
    if (r === 'manager') branch = branchOf(uid);
    const bq = branch ? ' AND (t.source_branch = ? OR t.payout_branch = ?)' : '';
    const bargs = branch ? [branch, branch] : [];
    const volume = db.prepare(`SELECT t.country, t.currency, COUNT(*) AS n, SUM(t.amount) AS amount, SUM(t.commission) AS commission FROM transfers t
      WHERE t.status != 'cancelled' AND t.source_kind != 'opening' AND t.created_at >= ? AND t.created_at < ?` + bq + ' GROUP BY t.country, t.currency ORDER BY n DESC').all(from, to, ...bargs);
    const jb = branch ? ' AND j.branch = ?' : '';
    const jargs = branch ? [branch] : [];
    const income = db.prepare(`SELECT a.kind, a.currency, SUM(l.credit) - SUM(l.debit) AS net FROM lines l JOIN journal j ON j.id = l.journal_id JOIN accounts a ON a.id = l.account_id
      WHERE a.kind IN ('comm', 'agentcomm', 'cashdiff', 'expense') AND j.at >= ? AND j.at < ?` + jb + ' GROUP BY a.kind, a.currency').all(from, to, ...jargs);
    const fx = db.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN json_extract(data, '$.profitCur') = 'USD' THEN json_extract(data, '$.profitBase') END) AS profit FROM ops WHERE kind = 'exchange' AND status = 'posted' AND decided_at >= ? AND decided_at < ?` + (branch ? ' AND branch = ?' : '')).get(from, to, ...jargs);
    const opsCount = db.prepare(`SELECT kind, status, COUNT(*) AS n FROM ops WHERE created_at >= ? AND created_at < ?` + (branch ? ' AND branch = ?' : '') + ' GROUP BY kind, status').all(from, to, ...jargs);
    const sessions = db.prepare(`SELECT * FROM cash_sessions WHERE closed_at IS NOT NULL AND closed_at >= ? AND closed_at < ?` + (branch ? ' AND branch = ?' : '') + ' ORDER BY closed_at DESC').all(from, to, ...jargs)
      .map(sessionView).filter((s) => s.close && Object.values(s.close).some((x) => x.diff !== 0));
    const custTotals = db.prepare(`SELECT a.currency, SUM(l.credit) - SUM(l.debit) AS total FROM lines l JOIN accounts a ON a.id = l.account_id WHERE a.kind = 'customer' GROUP BY a.currency`).all();
    const transit = db.prepare(`SELECT a.currency, SUM(l.credit) - SUM(l.debit) AS total FROM lines l JOIN accounts a ON a.id = l.account_id WHERE a.kind = 'transit' GROUP BY a.currency`).all();
    const cb = cashBalances();
    const out = { from, to, branch, volume, income, fx: { count: Number(fx.n || 0), profitBase: Number(fx.profit || 0), base: BASE }, opsCount, sessions,
      cash: branch ? { [branch]: cb[branch] || {} } : cb };
    if (r === 'gm' || r === 'accountant') {
      out.customerTotals = custTotals; out.transit = transit;
      out.branches = db.prepare(`SELECT a.branch, a.currency, SUM(l.debit) - SUM(l.credit) AS net FROM lines l JOIN accounts a ON a.id = l.account_id WHERE a.kind = 'branch' GROUP BY a.branch, a.currency HAVING net != 0`).all();
      const ab = balancesByOwner('agent');
      out.agents = KG.activeIds(members).filter((k) => members[k].role === 'agent').map((k) => {
        const ag = q.agent.get(k);
        const st = db.prepare("SELECT COUNT(*) AS n, currency, SUM(agent_fee) AS fees, SUM(amount) AS amount FROM transfers WHERE payout_agent = ? AND status = 'paid' AND paid_at >= ? AND paid_at < ? GROUP BY currency").all(k, from, to);
        return { id: k, label: members[k].label, country: ag ? ag.country : '', credit: ag ? ag.credit_usd : 0, exposureUsd: Math.round(agentExposureUsd(k) * 100) / 100, balances: ab[k] || {}, paid: st };
      });
    }
    return out;
  }

  function get(path, uid, query) {
    const delegates = setting('rate_delegates', []);
    const can = (cap) => KG.can(members, uid, cap, delegates);
    if (path === '/api/fin/journal') {
      if (!can('ledger')) fail('غير مسموح', 403);
      const limit = Math.min(200, Number(query.get('limit')) || 50), offset = Math.max(0, Number(query.get('offset')) || 0);
      const s = (query.get('q') || '').trim();
      if (/^\d+$/.test(s)) return { rows: journalRows('WHERE id = ?', [Number(s)], 1, 0) };
      if (s) return { rows: journalRows('WHERE memo LIKE ? OR ref LIKE ?', ['%' + s + '%', '%' + s + '%'], limit, offset) };
      return { rows: journalRows('', [], limit, offset), total: Number(db.prepare('SELECT COUNT(*) AS n FROM journal').get().n) };
    }
    if (path === '/api/fin/statement') {
      let a;
      const c = query.get('currency');
      if (query.get('customer')) {
        if (!can('customers')) fail('غير مسموح', 403);
        if (!q.customer.get(query.get('customer'))) fail('العميل غير موجود', 404);
        a = account(A.cust(query.get('customer'), cur(c)));
      } else if (query.get('agent')) {
        const ag = query.get('agent');
        if (!(can('ledger') || ag === uid)) fail('غير مسموح', 403);
        if (!members[ag] || members[ag].role !== 'agent') fail('الوكيل غير موجود', 404);
        a = account(A.agent(ag, cur(c)));
      } else {
        if (!can('ledger')) fail('غير مسموح', 403);
        a = account(query.get('account'));
      }
      return statement(a, query.get('from'), query.get('to'));
    }
    if (path === '/api/fin/trial') { if (!can('ledger')) fail('غير مسموح', 403); return trial(); }
    if (path === '/api/fin/accounts') {
      if (!can('ledger')) fail('غير مسموح', 403);
      return { rows: db.prepare(`SELECT a.id, a.name, a.kind, a.type, a.currency, a.owner, a.branch, COALESCE(SUM(l.debit), 0) - COALESCE(SUM(l.credit), 0) AS bal
        FROM accounts a LEFT JOIN lines l ON l.account_id = a.id GROUP BY a.id ORDER BY a.kind, a.currency, a.name`).all().map((x) => Object.assign({}, x, { bal: Number(x.bal) })) };
    }
    if (path === '/api/fin/report') { if (!can('finReports')) fail('غير مسموح', 403); return report(uid, query); }
    if (path === '/api/fin/ratelog') {
      return { rows: db.prepare('SELECT * FROM rate_log ORDER BY id DESC LIMIT 200').all() };
    }
    if (path === '/api/fin/rates30') {
      const since = [new Date(Date.now() - 30 * 864e5).toISOString(), setting('rate_basis_since', '')].sort().pop();
      return { rows: db.prepare('SELECT currency, branch, buy, sell, at FROM rate_log WHERE at >= ? AND buy IS NOT NULL ORDER BY id').all(since) };
    }
    if (path === '/api/audit') {
      if (!can('admin')) fail('غير مسموح', 403);
      const offset = Math.max(0, Number(query.get('offset')) || 0);
      const s = (query.get('q') || '').trim(), who = query.get('user') || '';
      let where = 'WHERE 1 = 1'; const args = [];
      if (s) { where += ' AND (action LIKE ? OR detail LIKE ? OR ref LIKE ?)'; args.push('%' + s + '%', '%' + s + '%', '%' + s + '%'); }
      if (who) { where += ' AND user_id = ?'; args.push(who); }
      return { rows: db.prepare('SELECT * FROM audit ' + where + ' ORDER BY id DESC LIMIT 100 OFFSET ?').all(...args, offset) };
    }
    return undefined;
  }

  /* يرسل التنبيهات التي حان وقتها؛ يُستدعى كل نصف دقيقة. يعيد عدد ما أُرسل */
  /* الموعد التالي لتنبيه متكرر بعد لحظة معيّنة */
  function nextOccurrence(rp, after) {
    const off = rp.off * 60000, base = new Date(after + off);
    for (let d = 0; d < 400; d++) {
      const y = base.getUTCFullYear(), mo = base.getUTCMonth(), day = base.getUTCDate() + d;
      const local = new Date(Date.UTC(y, mo, day));
      const last = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
      const ok = rp.kind === 'daily' || (rp.kind === 'days' && rp.days.includes(local.getUTCDay())) ||
        (rp.kind === 'monthly' && local.getUTCDate() === Math.min(rp.dom, last));
      if (!ok) continue;
      const t = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), rp.h, rp.mi) - off;
      if (t > after) return new Date(t);
    }
    return new Date(after + 864e5);
  }
  function deliverReminders() {
    const due = db.prepare('SELECT * FROM reminders WHERE sent_at IS NULL AND cancelled = 0 AND due <= ?').all(new Date().toISOString());
    for (const r of due) {
      for (const u of J(r.recipients, [])) if (members[u] && members[u].active !== false) alertUser(u, '🔔 ' + r.text + ' — من ' + label(r.created_by), 'rem:' + r.id);
      const rp = J(r.repeat, null);
      if (rp) db.prepare('UPDATE reminders SET due = ?, last_sent = ? WHERE id = ?').run(nextOccurrence(rp, Date.now()).toISOString(), now(), r.id);
      else db.prepare('UPDATE reminders SET sent_at = ?, last_sent = ? WHERE id = ?').run(now(), now(), r.id);
    }
    return due.length;
  }

  return { actions: wrapped, stateFor, get, hooks, tick: deliverReminders,
    internal: { post, A, balance, trial, KINDS, tx, submit, submitPlan, approve, reject, custAvail, held, rateOf, mid, usdOf, findRule, feeByRule, methodOf,
      transferView, statement, account, setting, setSetting, alertUser, alertRole, overLimit, nextSeq, customerOk, phoneNorm, q,
      afterFail: (f) => afterFail.push(f) } };
};

'use strict';
/*
 * اختبار شامل لشروط القبول في وثيقة المتطلبات (الأقسام 3، 5، 8، 11).
 * التشغيل: node --disable-warning=ExperimentalWarning test/api.test.js
 * يشغّل الخادم على قاعدة بيانات مؤقتة ثم يحذفها.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-test-'));
process.env.DATA_DIR = DATA;
process.env.PORT = '0';
const { server, db } = require('../server.js');

let BASE;
const passed = [];
function ok(name) { passed.push(name); console.log('  ✓ ' + name); }

class Client {
  constructor() { this.cookie = ''; }
  async req(method, url, body) {
    const r = await fetch(BASE + url, { method, headers: Object.assign({ 'Content-Type': 'application/json', 'X-KG': '1' }, this.cookie ? { Cookie: this.cookie } : {}), body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  }
  async act(type, payload) { const r = await this.req('POST', '/api/action', { type, payload }); if (r.status !== 200) throw Object.assign(new Error(r.data.error || ('HTTP ' + r.status)), { status: r.status }); return r.data; }
  async fails(type, payload, re) { const r = await this.req('POST', '/api/action', { type, payload }); assert.notEqual(r.status, 200, type + ' should fail'); if (re) assert.match(r.data.error, re); return r.data.error; }
  async op(kind, data, idem) { return this.act('finOp', { kind, data, idem: idem || crypto.randomUUID() }); }
  async state() { const r = await this.req('GET', '/api/state'); assert.equal(r.status, 200); return r.data; }
  async get(url) { const r = await this.req('GET', url); if (r.status !== 200) throw new Error(r.data.error); return r.data; }
}
async function login(u, p) { const c = new Client(); const r = await c.req('POST', '/api/login', { username: u, password: p }); assert.equal(r.status, 200, 'login ' + u); return c; }

(async () => {
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  BASE = 'http://127.0.0.1:' + server.address().port;
  try {
    /* ---------- الإعداد ---------- */
    const gm = new Client();
    assert.equal((await gm.req('POST', '/api/setup', { label: 'المدير العام', username: 'admin', password: 'password1' })).status, 200);
    const mk = async (username, label, role, branch, managerId, specialties) => (await gm.act('saveMember', { username, label, role, branch, managerId, specialties: specialties || [], password: 'password1' })).id;
    const mgrS = await mk('mgrs', 'مدير صنعاء', 'manager', 'صنعاء');
    const empS = await mk('emps', 'موظف صنعاء', 'employee', 'صنعاء', mgrS);
    const mgrI = await mk('mgri', 'مدير إسطنبول', 'manager', 'إسطنبول');
    const empI = await mk('empi', 'موظف إسطنبول', 'employee', 'إسطنبول', mgrI);
    const accId = await mk('acc', 'المحاسب', 'accountant', 'صنعاء');
    const agT = await mk('agt', 'وكيل أكساراي', 'agent', 'خارجي', null, ['تركيا']);
    const rep = await mk('rep1', 'مندوب 1', 'rep', 'صنعاء', mgrS);
    const S = await login('emps', 'password1'), MS = await login('mgrs', 'password1'), I = await login('empi', 'password1');
    const ACC = await login('acc', 'password1'), AG = await login('agt', 'password1'), REP = await login('rep1', 'password1');

    await gm.act('rateSet', { currency: 'YER', branch: '*', buy: 530, sell: 535 });
    await gm.act('rateSet', { currency: 'SAR', branch: '*', buy: 3.73239, sell: 3.83 });
    await gm.act('rateSet', { currency: 'TRY', branch: '*', buy: 35.3, sell: 38.2 });
    await gm.act('settingsSave', { approvalLimitUsd: 10000, rateDelegates: [] });
    await gm.act('commRuleSave', { country: 'تركيا', method: 'cash', currency: 'USD', minAmt: '0', maxAmt: '', fixed: '15', pct: 0, minFee: '0' });
    await gm.act('commRuleSave', { country: '*', method: '*', currency: 'USD', minAmt: '0', maxAmt: '', fixed: '0', pct: 1, minFee: '10' });
    await gm.act('agentSave', { id: agT, country: 'تركيا', city: 'إسطنبول', comm: { USD: { fixed: '5', pct: 0 } }, creditUsd: 50000, active: true });
    await S.fails('rateSet', { currency: 'YER', buy: 1, sell: 2 }, /صلاحية/);
    ok('الإعداد: المستخدمون، الأسعار، العمولات، الوكيل، وموظف لا يغيّر السعر');

    const cust = (await S.act('customerSave', { name: 'أحمد علي', phone: '+967777000001', branch: 'صنعاء' })).id;
    const cust2 = (await S.act('customerSave', { name: 'سعيد محمد', phone: '+967777000002', branch: 'صنعاء' })).id;
    await S.fails('customerSave', { name: 'مكرر', phone: '+967777000001' }, /مسجّل/);
    await REP.fails('customerSave', { name: 'x', phone: '+967777000099' }, /صلاحية/);

    /* ---------- الصندوق اليومي شرط للعمليات النقدية ---------- */
    await S.fails('finOp', { kind: 'deposit', data: { customerId: cust, currency: 'USD', amount: '100' }, idem: crypto.randomUUID() }, /افتح صندوقك/);
    await S.act('cashOpen', { counts: { USD: '1000', YER: '500000' } });
    await S.fails('cashOpen', { counts: {} }, /مفتوح/);
    ok('لا عملية نقدية بدون فتح الصندوق اليومي');

    /* ---------- الإيداع ومنع التكرار ---------- */
    const idem = crypto.randomUUID();
    const r1 = await S.op('deposit', { customerId: cust, currency: 'USD', amount: '4,250.00' }, idem);
    const r2 = await S.op('deposit', { customerId: cust, currency: 'USD', amount: '4,250.00' }, idem);
    assert.equal(r1.status, 'posted'); assert.equal(r2.duplicate, true); assert.equal(r2.opId, r1.opId);
    let st = await S.state();
    let c1 = st.fin.customers.find((c) => c.id === cust);
    assert.equal(-c1.balances.USD.bal, 425000);
    ok('إرسال نفس الطلب مرتين (انقطاع ثم إعادة) يُنفَّذ مرة واحدة فقط');

    await S.fails('finOp', { kind: 'deposit', data: { customerId: cust, currency: 'USD', amount: '1.234' }, idem: crypto.randomUUID() }, /خانة عشرية/);
    await S.fails('finOp', { kind: 'deposit', data: { customerId: cust, currency: 'YER', amount: '10.5' }, idem: crypto.randomUUID() }, /خانة عشرية/);
    ok('المبالغ أعداد صحيحة بأصغر وحدة، والكسور الزائدة تُرفض');

    /* ---------- لا رصيد سالب، والسحب المتزامن ---------- */
    await S.fails('finOp', { kind: 'withdraw', data: { customerId: cust, currency: 'USD', amount: '5000' }, idem: crypto.randomUUID() }, /لا يكفي/);
    const both = await Promise.all([
      S.req('POST', '/api/action', { type: 'finOp', payload: { kind: 'withdraw', idem: crypto.randomUUID(), data: { customerId: cust, currency: 'USD', amount: '3000' } } }),
      S.req('POST', '/api/action', { type: 'finOp', payload: { kind: 'withdraw', idem: crypto.randomUUID(), data: { customerId: cust, currency: 'USD', amount: '3000' } } })
    ]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 400]);
    st = await S.state(); c1 = st.fin.customers.find((c) => c.id === cust);
    assert.equal(-c1.balances.USD.bal, 125000);
    ok('طلبا سحب متزامنان أكبر من الرصيد: يُنفَّذ واحد ويُرفض الآخر، ولا رصيد سالب');

    /* ---------- الاعتماد فوق السقف + الحجز + مبدأ العينين ---------- */
    await S.op('deposit', { customerId: cust2, currency: 'USD', amount: '30000' }).then(async (r) => {
      assert.equal(r.status, 'pending');
      await S.fails('finApprove', { opId: r.opId }, /بنفسك/);
      await I.fails('finApprove', { opId: r.opId }, /صلاحية/); // موظف فرع آخر
      const ok2 = await MS.act('finApprove', { opId: r.opId });
      assert.equal(ok2.status, 'posted');
    });
    const w = await S.op('withdraw', { customerId: cust2, currency: 'USD', amount: '25000' });
    assert.equal(w.status, 'pending');
    st = await S.state();
    let c2 = st.fin.customers.find((c) => c.id === cust2);
    assert.equal(c2.balances.USD.held, 2500000);
    await S.fails('finOp', { kind: 'withdraw', data: { customerId: cust2, currency: 'USD', amount: '6000' }, idem: crypto.randomUUID() }, /لا يكفي/);
    await MS.act('finReject', { opId: w.opId, reason: 'لم يحضر العميل' });
    st = await S.state(); c2 = st.fin.customers.find((c) => c.id === cust2);
    assert.equal(c2.balances.USD.held, 0);
    ok('المبلغ فوق السقف ينتظر اعتماد المدير، يُحجز فوراً، ولا يعتمده منفّذه، ويُفك الحجز عند الرفض');

    /* ---------- المصارفة ---------- */
    await S.act('cashOpen', {}).catch(() => {});
    const ex = await S.op('exchange', { customerId: cust, fromCur: 'USD', toCur: 'SAR', amount: '100', src: 'account', dst: 'account' });
    assert.equal(ex.status, 'posted');
    // 100 USD × 530 / 142 = 373.239... ⇒ 373.23 SAR
    assert.equal(ex.result.out, 37323);
    ok('المصارفة بين حسابين: قيدان مرتبطان بسعر الشراء والبيع');

    /* ---------- حوالة من الرصيد عبر وكيل + رمز التسليم ---------- */
    const tr = await S.op('transfer', { source: 'account', senderCustomerId: cust, benName: 'محمد يلدز', benPhone: '+905551112233', country: 'تركيا', city: 'إسطنبول', payoutKind: 'agent', payoutAgent: agT, currency: 'USD', amount: '500' });
    assert.equal(tr.status, 'posted');
    const { transferId, code, no } = tr.result;
    assert.match(no, /^KG-\d{4}-\d+$/);
    st = await S.state(); c1 = st.fin.customers.find((c) => c.id === cust);
    assert.equal(-c1.balances.USD.bal, 125000 - 10000 - 51500);
    let agState = await AG.state();
    const seen = agState.fin.transfers.find((t) => t.id === transferId);
    assert.equal(seen.code, undefined); assert.equal(seen.senderPhone, undefined); assert.equal(seen.benName, 'محمد يلدز');
    await AG.fails('finOp', { kind: 'payout', data: { transferId, code: '000000', idChecked: true }, idem: crypto.randomUUID() }, /غير صحيح/);
    await I.fails('finOp', { kind: 'payout', data: { transferId, code, idChecked: true }, idem: crypto.randomUUID() });
    const po = await AG.op('payout', { transferId, code, idChecked: true, note: 'سُلّمت بالجواز' });
    assert.equal(po.status, 'posted');
    await AG.fails('finOp', { kind: 'payout', data: { transferId, code, idChecked: true }, idem: crypto.randomUUID() }, /سُلّمت/);
    ok('الوكيل يرى اسم المستفيد والمبلغ فقط، ويسلّم برمز التسليم، ولا تُسلَّم الحوالة مرتين');

    /* ---------- حوالة نقدية بين فرعين ---------- */
    const tr2 = await S.op('transfer', { source: 'cash', senderName: 'عميل نقدي', senderPhone: '+967711111111', benName: 'خالد', country: 'تركيا', payoutKind: 'branch', payoutBranch: 'إسطنبول', currency: 'USD', amount: '1000' });
    await I.fails('finOp', { kind: 'payout', data: { transferId: tr2.result.transferId, code: tr2.result.code, idChecked: true }, idem: crypto.randomUUID() }, /افتح صندوقك/);
    await I.act('cashOpen', { counts: { USD: '5000' } });
    await S.fails('finOp', { kind: 'payout', data: { transferId: tr2.result.transferId, code: tr2.result.code, idChecked: true }, idem: crypto.randomUUID() }, /فرع إسطنبول/);
    await I.op('payout', { transferId: tr2.result.transferId, code: tr2.result.code, idChecked: true });
    let rep1 = await ACC.get('/api/fin/report');
    const net = Object.fromEntries(rep1.branches.map((b) => [b.branch, Number(b.net)]));
    assert.deepEqual(net, { 'صنعاء': 100000, 'إسطنبول': -100000 });
    ok('حوالة تُستلم في صنعاء وتُسلَّم في إسطنبول تنشئ مستحقاً بين الفرعين تلقائياً');

    /* ---------- مبلغ يقبضه الوكيل لصالح الشركة ---------- */
    const ain = await AG.op('transfer', { senderName: 'مرسل تركي', benName: 'علي', country: 'اليمن', payoutKind: 'branch', payoutBranch: 'صنعاء', currency: 'USD', amount: '200', commission: '10' });
    assert.equal(ain.status, 'posted');
    await S.op('payout', { transferId: ain.result.transferId, code: ain.result.code, idChecked: true });

    /* ---------- كشف الوكيل في واجهته = كشفه عند المحاسب ---------- */
    const t3 = await S.op('transfer', { source: 'cash', senderName: 'س', benName: 'ص', country: 'تركيا', payoutKind: 'agent', payoutAgent: agT, currency: 'USD', amount: '300' });
    const t4 = await S.op('transfer', { source: 'cash', senderName: 'س', benName: 'ع', country: 'تركيا', payoutKind: 'agent', payoutAgent: agT, currency: 'USD', amount: '700' });
    await AG.op('payout', { transferId: t3.result.transferId, code: t3.result.code, idChecked: true });
    await AG.op('payout', { transferId: t4.result.transferId, code: t4.result.code, idChecked: true });
    const mine = await AG.get('/api/fin/statement?agent=' + agT + '&currency=USD');
    const theirs = await ACC.get('/api/fin/statement?agent=' + agT + '&currency=USD');
    assert.deepEqual(mine, theirs);
    // 3 حوالات سلّمها (500+300+700 + عمولة 5 لكل واحدة) وقبض 210 ⇒ الشركة مدينة له بـ 1305
    assert.equal(mine.closing, -(150000 + 1500) + 21000);
    await AG.fails('finOp', { kind: 'agent_settle', data: { agentId: agT, currency: 'USD', amount: '1', direction: 'pay', via: 'cash', branch: 'صنعاء', note: 'x' }, idem: crypto.randomUUID() }, /صلاحية/);
    const forbid = await AG.req('GET', '/api/fin/statement?customer=' + cust + '&currency=USD');
    assert.equal(forbid.status, 403);
    const set = await ACC.op('agent_settle', { agentId: agT, currency: 'USD', amount: '1305', direction: 'pay', via: 'cash', branch: 'صنعاء', note: 'تسوية شهرية · إيصال 55' });
    assert.equal(set.status, 'pending');
    await gm.act('finApprove', { opId: set.opId });
    assert.equal((await AG.get('/api/fin/statement?agent=' + agT + '&currency=USD')).closing, 0);
    ok('بعد 3 حوالات ومبلغ مقبوض: كشف الوكيل في واجهته يطابق كشف المحاسب حتى آخر رقم، والتسوية تصفّره');

    /* ---------- سقف ائتمان الوكيل ---------- */
    await gm.act('agentSave', { id: agT, country: 'تركيا', comm: { USD: { fixed: '5' } }, creditUsd: 1000, active: true });
    await S.fails('finOp', { kind: 'transfer', data: { source: 'cash', senderName: 'س', benName: 'ص', country: 'تركيا', payoutKind: 'agent', payoutAgent: agT, currency: 'USD', amount: '2000' }, idem: crypto.randomUUID() }, /سقف ائتمان/);
    const gmAlerts = (await gm.state()).fin.alerts;
    assert.ok(gmAlerts.some((a) => /سقف الائتمان/.test(a.text)));
    ok('تجاوز سقف ائتمان الوكيل يوقف العملية وينبّه المدير العام');

    /* ---------- إلغاء حوالة باعتماد ---------- */
    const t5 = await S.op('transfer', { source: 'cash', senderName: 'س', benName: 'ص', country: 'تركيا', payoutKind: 'branch', payoutBranch: 'إسطنبول', currency: 'USD', amount: '100' });
    const cn = await S.op('transfer_cancel', { transferId: t5.result.transferId, reason: 'طلب العميل', refundCommission: true });
    assert.equal(cn.status, 'pending');
    await I.fails('finOp', { kind: 'payout', data: { transferId: t5.result.transferId, code: t5.result.code, idChecked: true }, idem: crypto.randomUUID() }, /موقوفة/);
    await MS.act('finApprove', { opId: cn.opId });
    ok('إلغاء الحوالة يوقف تسليمها فوراً ويحتاج اعتماد المدير');

    /* ---------- القيد العكسي ---------- */
    const dep = await S.op('deposit', { customerId: cust2, currency: 'YER', amount: '100000' });
    const jid = dep.result.journals[0];
    await S.fails('finOp', { kind: 'reversal', data: { journalId: jid, reason: 'x' }, idem: crypto.randomUUID() }, /صلاحية/);
    const rv = await ACC.op('reversal', { journalId: jid, reason: 'أُدخل بالخطأ' });
    await ACC.fails('finApprove', { opId: rv.opId }, /بنفسك/);
    await gm.act('finApprove', { opId: rv.opId });
    st = await S.state(); c2 = st.fin.customers.find((c) => c.id === cust2);
    assert.equal(c2.balances.YER.bal, 0);
    await ACC.fails('finOp', { kind: 'reversal', data: { journalId: jid, reason: 'مرة ثانية' }, idem: crypto.randomUUID() }, /عُكس/);
    assert.throws(() => db.prepare('UPDATE lines SET debit = 1 WHERE id = 1').run(), /immutable/);
    assert.throws(() => db.prepare('DELETE FROM journal WHERE id = 1').run(), /immutable/);
    assert.throws(() => db.prepare('DELETE FROM audit').run(), /immutable/);
    ok('لا تعديل ولا حذف لأي قيد حتى من داخل القاعدة، والتصحيح بقيد عكسي يعتمده المدير العام');

    /* ---------- إغلاق الصندوق بفرق ---------- */
    st = await S.state();
    const expUSD = st.fin.mySession.expected.USD;
    await S.fails('cashClose', { counts: { USD: KG(expUSD - 1000), YER: '500000' } }, /ملاحظة/);
    const cl = await S.act('cashClose', { counts: { USD: KG(expUSD - 1000), YER: '500000' }, note: 'عجز 10 دولار' });
    assert.equal(cl.result.USD.diff, -1000);
    const mgrAlerts = (await MS.state()).fin.alerts;
    assert.ok(mgrAlerts.some((a) => /فرق في إغلاق/.test(a.text)));
    ok('إغلاق الصندوق يقارن الفعلي بالمحسوب، ويسجّل الفرق بقيد، وينبّه المدير المباشر');

    /* ---------- الأرصدة الافتتاحية ---------- */
    await ACC.act('openingDraft', { kind: 'cash', branch: 'موسكو', currency: 'RUB', amount: '96400' });
    await ACC.act('openingImport', { csv: 'الاسم,الجوال,الفرع,العملة,الرصيد\nفاطمة,+967777000010,صنعاء,USD,1500\nأحمد علي,+967777000001,صنعاء,SAR,12800' });
    await ACC.fails('openingApprove', {}, /صلاحية/);
    await gm.act('openingApprove', {});
    await ACC.fails('openingDraft', { kind: 'cash', branch: 'موسكو', currency: 'RUB', amount: '1' }, /أُقفلت|اعتُمدت/);
    st = await gm.state();
    assert.equal(-st.fin.customers.find((c) => c.phone === '+967777000010').balances.USD.bal, 150000);
    ok('الأرصدة الافتتاحية تُستورد من Excel/CSV، ويعتمدها المدير العام دفعة واحدة، ثم تُقفل');

    /* ---------- ميزان المراجعة ---------- */
    const tb = await ACC.get('/api/fin/trial');
    assert.equal(tb.balanced, true);
    for (const c of Object.keys(tb.totals)) assert.equal(tb.totals[c].dr, tb.totals[c].cr);
    st = await gm.state();
    for (const cu of st.fin.customers) for (const c of Object.keys(cu.balances)) {
      const s2 = await gm.get('/api/fin/statement?customer=' + cu.id + '&currency=' + c);
      assert.equal(s2.closing + cu.balances[c].bal, 0);
    }
    ok('مجموع المدين = مجموع الدائن لكل عملة، ورصيد كل عميل = مجموع قيوده = رصيد كشفه');

    /* ---------- الصلاحيات ---------- */
    assert.equal((await S.req('GET', '/api/fin/trial')).status, 403);
    assert.equal((await REP.req('GET', '/api/fin/report')).status, 403);
    assert.equal((await AG.req('GET', '/api/audit')).status, 403);
    assert.equal((await REP.state()).fin.customers, undefined);
    assert.equal((await AG.state()).fin.customers, undefined);
    const aud = await gm.get('/api/audit');
    assert.ok(aud.rows.length > 20);
    ok('الصلاحيات تُفحص في الخادم: المندوب والوكيل لا يرون العملاء، والموظف لا يرى الدفتر');

    const rep2 = await gm.get('/api/fin/report');
    assert.ok(rep2.fx.count >= 1);
    assert.ok(rep2.volume.length >= 1);
    ok('التقرير المالي: حجم التحويلات، العمولات، ربح الصرف، الصناديق، الوكلاء، الفروع');

    console.log('\nكل الاختبارات نجحت (' + passed.length + ')');
  } catch (e) {
    console.error('\n✗ فشل:', e.message); console.error(e.stack); process.exitCode = 1;
  } finally {
    server.close(); fs.rmSync(DATA, { recursive: true, force: true }); process.exit(process.exitCode || 0);
  }
})();

function KG(minor) { return (minor / 100).toFixed(2); }

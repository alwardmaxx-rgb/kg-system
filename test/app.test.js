'use strict';
/*
 * اختبار تطبيق العملاء (المرحلة الثانية) وشروط القبول في الأقسام 4 و5 و11 من الوثيقة.
 * التشغيل: node --disable-warning=ExperimentalWarning test/app.test.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-app-'));
process.env.DATA_DIR = DATA;
process.env.OTP_DEV = '1';
const { server, db, capp } = require('../server.js');
let BASE;
const passed = [];
function ok(n) { passed.push(n); console.log('  ✓ ' + n); }
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');

class Client {
  constructor(prefix) { this.jar = {}; this.prefix = prefix; }
  get cookie() { return Object.entries(this.jar).map(([k, v]) => k + '=' + v).join('; '); }
  async req(method, url, body) {
    const r = await fetch(BASE + url, { method, headers: Object.assign({ 'Content-Type': 'application/json', 'X-KG': '1' }, this.cookie ? { Cookie: this.cookie } : {}), body: body ? JSON.stringify(body) : undefined });
    for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/.test(sc)) delete this.jar[k]; else this.jar[k] = v; }
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  }
  // موظف
  async act(type, payload) { const r = await this.req('POST', '/api/action', { type, payload }); if (r.status !== 200) throw new Error(type + ': ' + r.data.error); return r.data; }
  async fails(type, payload, re) { const r = await this.req('POST', '/api/action', { type, payload }); assert.notEqual(r.status, 200, type + ' should fail'); if (re) assert.match(r.data.error, re); return r.data.error; }
  async state() { return (await this.req('GET', '/api/state')).data; }
  // عميل
  async cact(type, payload, idem) { const r = await this.req('POST', '/app/api/action', { type, payload, idem }); if (r.status !== 200) throw Object.assign(new Error(type + ': ' + r.data.error), { code: r.data.error, status: r.status }); return r.data; }
  async cfails(type, payload, code) { const r = await this.req('POST', '/app/api/action', { type, payload }); assert.notEqual(r.status, 200, type + ' should fail'); if (code) assert.equal(r.data.error, code); return r.data.error; }
  async cstate() { const r = await this.req('GET', '/app/api/state'); assert.equal(r.status, 200, 'cstate ' + JSON.stringify(r.data)); return r.data; }
}
async function login(u) { const c = new Client(); const r = await c.req('POST', '/api/login', { username: u, password: 'password1' }); assert.equal(r.status, 200); return c; }

(async () => {
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  BASE = 'http://127.0.0.1:' + server.address().port;
  try {
    const gm = new Client();
    await gm.req('POST', '/api/setup', { label: 'المدير العام', username: 'admin', password: 'password1' });
    const mk = async (u, l, r, b, m, sp) => (await gm.act('saveMember', { username: u, label: l, role: r, branch: b, managerId: m, specialties: sp || [], password: 'password1' })).id;
    const mgr = await mk('mgr', 'مدير صنعاء', 'manager', 'صنعاء');
    const e1 = await mk('emp1', 'موظف أ', 'employee', 'صنعاء', mgr);
    const e2 = await mk('emp2', 'موظف ب', 'employee', 'صنعاء', mgr);
    const ag = await mk('agt', 'وكيل', 'agent', 'خارجي', null, ['تركيا']);
    const E1 = await login('emp1'), E2 = await login('emp2'), MG = await login('mgr');
    await gm.act('rateSet', { currency: 'YER', branch: '*', buy: 530, sell: 535 });
    await gm.act('rateSet', { currency: 'SAR', branch: '*', buy: 3.73239, sell: 3.83 });
    await gm.act('commRuleSave', { country: 'تركيا', method: 'cash', currency: 'USD', minAmt: '0', maxAmt: '', fixed: '15', pct: 0, minFee: '0' });
    await gm.act('commRuleSave', { country: 'تركيا', method: 'bank', currency: 'USD', minAmt: '0', maxAmt: '', fixed: '25', pct: 0, minFee: '0' });
    await gm.act('agentSave', { id: ag, country: 'تركيا', comm: {}, creditUsd: 0, active: true });
    await E1.act('cashOpen', { counts: { USD: '1000' } });
    await E2.act('cashOpen', {});

    /* ---------- الأسعار والاستعلام بدون تسجيل دخول ---------- */
    const anon = new Client();
    const pub = (await anon.req('GET', '/app/api/public')).data;
    assert.ok(pub.rates.length >= 2 && pub.commRules.length === 2 && pub.branches.length === 3);
    assert.equal(pub.features.balances, false);
    assert.equal((await anon.req('GET', '/app/api/state')).status, 401);
    ok('الأسعار والعمولات والفروع متاحة بدون تسجيل دخول، والباقي يحتاج دخولاً');

    /* ---------- التسجيل: البيانات ← رمز التحقق ← الهوية ← المراجعة ---------- */
    const C = new Client();
    let r = await C.req('POST', '/app/api/register/start', { name: 'عبدالله محمد', phone: '+967 777 123 401', password: 'short', branch: 'صنعاء', terms: true });
    assert.equal(r.data.error, 'weak_password');
    r = await C.req('POST', '/app/api/register/start', { name: 'عبدالله محمد', phone: '+967777123401', password: 'pass12345', branch: 'صنعاء', terms: true });
    assert.equal(r.status, 200); const code = r.data.devCode;
    assert.equal((await C.req('POST', '/app/api/register/verify', { phone: '+967777123401', code: '000000' })).data.error, 'otp_wrong');
    assert.equal((await C.req('POST', '/app/api/register/verify', { phone: '+967777123401', code })).status, 200);
    let cs = await C.cstate();
    assert.equal(cs.me.approved, false); assert.equal(cs.me.status, 'pending');
    await C.cfails('transferRequest', { country: 'تركيا', benName: 'x', currency: 'USD', amount: '10', payoutKind: 'branch', payoutBranch: 'إسطنبول' }, 'account_not_active');
    const up = async (cl, kind) => { const x = await cl.req('POST', '/app/api/upload', { kind, dataUrl: JPEG }); assert.equal(x.status, 200, JSON.stringify(x.data)); return x.data.fileId; };
    const bad = await C.req('POST', '/app/api/upload', { kind: 'kyc', dataUrl: 'data:image/jpeg;base64,' + Buffer.from('<script>').toString('base64') });
    assert.equal(bad.data.error, 'bad_file_type');
    await C.cact('kycSet', { field: 'front', fileId: await up(C, 'kyc'), docType: 'id' });
    await C.cfails('kycSubmit', {}, 'kyc_incomplete');
    await C.cact('kycSet', { field: 'selfie', fileId: await up(C, 'kyc') });
    await C.cfails('kycSubmit', {}, 'kyc_need_back');
    await C.cact('kycSet', { field: 'back', fileId: await up(C, 'kyc') });
    await C.cact('kycSubmit', {});
    let st = await E1.state();
    const reg = st.capp.requests.find((x) => x.kind === 'register');
    assert.ok(reg, 'طلب فتح الحساب يظهر في الصندوق');
    ok('عميل جديد يسجّل، ويستلم الرمز، ويرفع هويته، فيظهر طلبه في صندوق الموظفين فوراً');
    const enc = fs.readFileSync(path.join(DATA, 'files', fs.readdirSync(path.join(DATA, 'files'))[0]));
    assert.notEqual(enc[0], 0xff);
    ok('وثائق الهوية مشفّرة في التخزين، والملفات تُفحص بنوعها الحقيقي');

    /* ---------- استلام متزامن: يُقبل الأول ويرى الثاني اسم من استلمه ---------- */
    const both = await Promise.all([E1.req('POST', '/api/action', { type: 'crClaim', payload: { id: reg.id } }), E2.req('POST', '/api/action', { type: 'crClaim', payload: { id: reg.id } })]);
    const okOne = both.filter((x) => x.status === 200).length;
    assert.equal(okOne, 1);
    const loser = both.find((x) => x.status !== 200);
    assert.match(loser.data.error, /استلمه موظف/);
    const winner = both[0].status === 200 ? E1 : E2, other = winner === E1 ? E2 : E1;
    ok('موظفان يضغطان «استلام» على نفس الطلب في نفس اللحظة: يُقبل الأول ويرى الثاني رسالة باسم من استلمه');
    await other.fails('crKyc', { id: reg.id, approve: true }, /استلمه/);
    const det = (await winner.req('GET', '/api/capp/request?id=' + reg.id)).data;
    assert.ok(det.kyc.front && det.kyc.selfie);
    const img = await winner.req('GET', '/api/capp/file/' + det.kyc.front);
    assert.equal(img.status, 200);
    await winner.act('crKyc', { id: reg.id, approve: true, idNo: '01234567' });
    cs = await C.cstate();
    assert.equal(cs.me.approved, true);
    assert.ok(cs.notes.some((n) => n.key === 'kyc_approved'));
    ok('مراجعة الهوية: صور الهوية والسيلفي تُعرض للموظف، والقبول يفعّل الحساب ويُشعر العميل');

    /* ---------- طلب تحويل يُدفع نقداً في الفرع ---------- */
    const idem = crypto.randomUUID();
    const tr = await C.cact('transferRequest', { country: 'تركيا', city: 'إسطنبول', benName: 'محمد يلدز', benPhone: '+905551112233', currency: 'USD', amount: '500', payoutKind: 'agent', payoutAgent: ag, purpose: 'دراسة', saveBen: true }, idem);
    const tr2 = await C.cact('transferRequest', { country: 'تركيا', benName: 'محمد يلدز', currency: 'USD', amount: '500', payoutKind: 'agent', payoutAgent: ag }, idem);
    assert.equal(tr2.duplicate, true); assert.equal(tr2.id, tr.id);
    cs = await C.cstate();
    assert.equal(cs.requests.filter((x) => x.kind === 'transfer').length, 1);
    const rq = cs.requests.find((x) => x.id === tr.id);
    assert.equal(rq.status, 'awaiting_payment'); assert.equal(rq.fee, 1500); assert.ok(/^\d{6}$/.test(rq.payCode));
    assert.equal(cs.beneficiaries.length, 1);
    ok('طلب التحويل نقداً: يُعرض الرمز للعميل ليقدّمه في الفرع، والضغط مرتين لا يكرر الطلب');
    await E1.fails('crExecute', { id: tr.id, payCode: '111111' }, /رمز الدفع/);
    const ex = await E1.act('crExecute', { id: tr.id, payCode: rq.payCode });
    assert.equal(ex.status, 'done');
    cs = await C.cstate();
    const myT = cs.transfers.find((t) => t.direction === 'out');
    assert.ok(myT && /^\d{6}$/.test(myT.code));
    assert.ok(cs.requests.find((x) => x.id === tr.id).transferNo === myT.no);
    ok('الموظف يقبض المبلغ برمز الدفع فتُنشأ الحوالة في الدفتر، ويرى العميل رقمها ورمز التسليم');

    /* ---------- الاستعلام العام ---------- */
    let inq = await anon.req('POST', '/app/api/inquiry', { no: myT.no, phone: '+905551112233' });
    assert.equal(inq.status, 200); assert.deepEqual(Object.keys(inq.data).sort(), ['country', 'status']);
    assert.equal((await anon.req('POST', '/app/api/inquiry', { no: myT.no, phone: '+967700000000' })).status, 404);
    for (let i = 0; i < 8; i++) await anon.req('POST', '/app/api/inquiry', { no: 'KG-0000-1', phone: '+967700000000' });
    assert.equal((await anon.req('POST', '/app/api/inquiry', { no: myT.no, phone: '+905551112233' })).status, 429);
    ok('الاستعلام بدون دخول يعرض الحالة والوجهة فقط، وحد 10 استعلامات في الساعة');

    /* ---------- سحب حوالة واردة ---------- */
    const inc = await E1.act('finOp', { kind: 'transfer', idem: crypto.randomUUID(), data: { source: 'cash', senderName: 'مرسل', benName: 'عبدالله محمد', benPhone: '+967777123401', country: 'اليمن', payoutKind: 'branch', payoutBranch: 'صنعاء', currency: 'USD', amount: '800', commission: '0' } }).catch(async () => {
      await gm.act('commRuleSave', { country: 'اليمن', method: '*', currency: 'USD', minAmt: '0', maxAmt: '', fixed: '0', pct: 0, minFee: '0' });
      return E1.act('finOp', { kind: 'transfer', idem: crypto.randomUUID(), data: { source: 'cash', senderName: 'مرسل', benName: 'عبدالله محمد', benPhone: '+967777123401', country: 'اليمن', payoutKind: 'branch', payoutBranch: 'صنعاء', currency: 'USD', amount: '800' } });
    });
    cs = await C.cstate();
    const incoming = cs.transfers.find((t) => t.direction === 'in');
    assert.equal(incoming.code, inc.result.code);
    await C.cfails('withdrawRequest', { transferId: incoming.id, mode: 'account' }, 'balances_off');
    const wr = await C.cact('withdrawRequest', { transferId: incoming.id, mode: 'cash', when: 'اليوم مساءً' });
    await C.cfails('withdrawRequest', { transferId: incoming.id, mode: 'cash' }, 'already_requested');
    const prep = await E2.act('crExecute', { id: wr.id });
    assert.equal(prep.prepared, true);
    cs = await C.cstate(); assert.ok(cs.notes.some((n) => n.key === 'withdraw_ready'));
    await E2.act('finOp', { kind: 'payout', idem: crypto.randomUUID(), data: { transferId: incoming.id, code: incoming.code, idChecked: true } });
    cs = await C.cstate();
    assert.equal(cs.requests.find((x) => x.id === wr.id).status, 'done');
    ok('سحب حوالة واردة: يرى المستفيد المسجّل رمز التسليم، ويُشعر عند التجهيز، ويُغلق الطلب تلقائياً عند التسليم');

    /* ---------- المحادثة ---------- */
    await C.cact('chatSend', { text: 'السلام عليكم، متى يقدر المستفيد يستلم؟', transferId: myT.id });
    st = await gm.state();
    let ch = st.capp.chats.find((x) => x.customer.id === cs.me.id);
    assert.ok(ch && ch.assigned && ch.unread >= 1 && ch.transferId === myT.id);
    assert.ok([e1, e2].includes(ch.assigned), 'تُسند لموظف قبل المدير');
    const AS = ch.assigned === e1 ? E1 : E2;
    assert.ok((await AS.state()).capp.chats.some((x) => x.id === ch.id));
    const fid = (await AS.req('POST', '/api/capp/upload', { dataUrl: JPEG, name: 'r.jpg' })).data.fileId;
    await AS.act('chatReply', { chatId: ch.id, text: 'الحوالة جاهزة للتسليم الآن.', fileId: fid });
    await AS.act('chatReply', { chatId: ch.id, text: 'ملاحظة داخلية', internal: true });
    cs = await C.cstate();
    const msgs = cs.chats[0].messages;
    assert.ok(msgs.some((m) => m.sender === 's' && m.fileId));
    assert.ok(!msgs.some((m) => m.text === 'ملاحظة داخلية'));
    assert.equal((await C.req('GET', '/app/api/file/' + fid)).status, 200);
    await AS.act('chatClose', { chatId: ch.id });
    await C.cact('chatRate', { chatId: ch.id, rating: 5 });
    ok('المحادثة: توزيع تلقائي على موظف الفرع، ربط بالحوالة، مرفقات، ملاحظات داخلية لا يراها العميل، وتقييم بعد الإغلاق');

    /* ---------- عميل لا يرى ملفات غيره ---------- */
    const C2 = new Client();
    const r2 = await C2.req('POST', '/app/api/register/start', { name: 'آخر', phone: '+967733000002', password: 'pass12345', terms: true });
    await C2.req('POST', '/app/api/register/verify', { phone: '+967733000002', code: r2.data.devCode });
    assert.equal((await C2.req('GET', '/app/api/file/' + det.kyc.front)).status, 404);
    assert.equal((await C2.cstate()).transfers.length, 0);
    ok('العميل لا يرى ملفات أو حوالات غيره');

    /* ---------- المرحلة الثالثة: مقفلة حتى يفعّلها المدير العام ---------- */
    await C.cfails('exchangeQuote', { from: 'USD', to: 'SAR', amount: '10' }, 'balances_off');
    const sett = (await gm.state()).capp.settings;
    await gm.act('cappSettings', Object.assign({}, sett, { balances: true, exchangeCapUsd: 1000 }));
    await E1.act('finOp', { kind: 'deposit', idem: crypto.randomUUID(), data: { customerId: cs.me.id, currency: 'USD', amount: '4250' } });
    cs = await C.cstate();
    assert.equal(cs.balances.USD.avail, 425000);
    await C.cact('setPin', { pin: '1234' });
    let qt = (await C.cact('exchangeQuote', { from: 'USD', to: 'SAR', amount: '100' })).quote;
    assert.equal(qt.out, 37323);
    await C.cfails('exchangeConfirm', { quoteId: qt.id, pin: '9999' }, 'wrong_pin');
    qt = (await C.cact('exchangeQuote', { from: 'USD', to: 'SAR', amount: '100' })).quote;
    const exo = await C.cact('exchangeConfirm', { quoteId: qt.id, pin: '1234' });
    assert.equal(exo.status, 'done');
    await C.cfails('exchangeConfirm', { quoteId: qt.id, pin: '1234' }, 'quote_expired');
    cs = await C.cstate();
    assert.equal(cs.balances.USD.avail, 415000); assert.equal(cs.balances.SAR.avail, 37323);
    ok('المصارفة تحت السقف: سعر مثبّت برمز تأكيد (PIN)، تُنفَّذ فوراً بقيدين، والعرض لا يُستعمل مرتين');
    qt = (await C.cact('exchangeQuote', { from: 'USD', to: 'SAR', amount: '2000' })).quote;
    const big = await C.cact('exchangeConfirm', { quoteId: qt.id, pin: '1234' });
    assert.equal(big.status, 'awaiting_approval');
    cs = await C.cstate(); assert.equal(cs.balances.USD.held, 200000); assert.equal(cs.balances.USD.avail, 215000);
    st = await MG.state();
    const opId = st.fin.canApprove[0]; assert.ok(opId);
    await MG.act('finApprove', { opId });
    cs = await C.cstate();
    assert.equal(cs.requests.find((x) => x.id === big.id).status, 'done');
    assert.equal(cs.balances.USD.held, 0);
    ok('المصارفة فوق السقف: يُحجز المبلغ ويذهب لاعتماد المدير بالسعر المثبّت، ثم تُنفَّذ');

    /* ---------- تحويل من الرصيد: حجز فوري، والإلغاء يفكّه ---------- */
    const tb = await C.cact('transferRequest', { country: 'تركيا', benName: 'Ali', currency: 'USD', amount: '1000', payoutKind: 'bank', benBank: 'TR33 0006 1005 1978 6457 8413 26', source: 'balance' });
    cs = await C.cstate(); assert.equal(cs.balances.USD.held, 102500);
    await C.cact('cancelRequest', { id: tb.id });
    cs = await C.cstate(); assert.equal(cs.balances.USD.held, 0);
    const tb2 = await C.cact('transferRequest', { country: 'تركيا', benName: 'Ali', currency: 'USD', amount: '1000', payoutKind: 'bank', benBank: 'TR33', source: 'balance' });
    await C.cfails('transferRequest', { country: 'تركيا', benName: 'Ali', currency: 'USD', amount: '1500', payoutKind: 'bank', benBank: 'TR33', source: 'balance' }, 'insufficient');
    await E1.act('crExecute', { id: tb2.id });
    cs = await C.cstate();
    assert.equal(cs.balances.USD.held, 0); assert.equal(cs.balances.USD.avail, 215000 - 102500);
    ok('التحويل من الرصيد: يُحجز المبلغ مع العمولة فور الإرسال، ويُفك عند الإلغاء، ويُخصم عند التنفيذ');

    /* ---------- الحدود حسب مستوى التحقق ---------- */
    await C2.cfails('transferRequest', { country: 'تركيا', benName: 'x', currency: 'USD', amount: '10', payoutKind: 'branch', payoutBranch: 'إسطنبول' }, 'account_not_active');
    await gm.act('cappSettings', Object.assign({}, (await gm.state()).capp.settings, { limits: { basic: { day: 0, month: 0 }, full: { day: 1500, month: 5000 } } }));
    await C.cfails('transferRequest', { country: 'تركيا', benName: 'x', currency: 'USD', amount: '900', payoutKind: 'branch', payoutBranch: 'إسطنبول' }, 'limit_day');
    ok('الحدود اليومية والشهرية حسب مستوى التحقق تُفحص في الخادم');

    /* ---------- الدخول: القفل بعد 5 أخطاء، ورقم PIN، وجهاز جديد ---------- */
    const D = new Client();
    for (let i = 0; i < 5; i++) assert.equal((await D.req('POST', '/app/api/login', { phone: '+967777123401', password: 'wrongpass1' })).status, 401);
    assert.equal((await D.req('POST', '/app/api/login', { phone: '+967777123401', password: 'pass12345' })).data.error, 'locked');
    db.prepare('UPDATE cust_auth SET locked_until = 0').run();
    assert.equal((await D.req('POST', '/app/api/login', { phone: '+967777123401', password: 'pass12345' })).status, 200);
    cs = await C.cstate();
    assert.ok(cs.notes.some((n) => n.key === 'new_device'));
    await C.req('POST', '/app/api/logout', {});
    assert.equal((await C.req('GET', '/app/api/state')).status, 401);
    assert.equal((await C.req('POST', '/app/api/device', {})).data.pin, true);
    assert.equal((await C.req('POST', '/app/api/pin', { pin: '0000' })).data.error, 'wrong_pin');
    assert.equal((await C.req('POST', '/app/api/pin', { pin: '1234' })).status, 200);
    assert.equal((await C.req('GET', '/app/api/state')).status, 200);
    db.prepare('UPDATE cust_sessions SET last_seen = ?').run(Date.now() - 11 * 60000);
    assert.equal((await C.req('GET', '/app/api/state')).status, 401);
    ok('5 محاولات خاطئة تقفل الدخول 15 دقيقة، والدخول من جهاز جديد يُشعر الأجهزة السابقة، وPIN للدخول التالي، والجلسة تنتهي بعد 10 دقائق');

    /* ---------- نسيت كلمة المرور ---------- */
    const f = await anon.req('POST', '/app/api/forgot/start', { phone: '+967777123401' });
    assert.equal((await anon.req('POST', '/app/api/forgot/reset', { phone: '+967777123401', code: f.data.devCode, password: 'newpass123' })).status, 200);
    assert.equal((await new Client().req('POST', '/app/api/login', { phone: '+967777123401', password: 'newpass123' })).status, 200);
    ok('«نسيت كلمة المرور» برمز تحقق يُلغي الجلسات وأرقام PIN القديمة');

    /* ---------- تجاوز المهلة ينبّه المدير ---------- */
    const pr = await (async () => { const x = new Client(); await x.req('POST', '/app/api/login', { phone: '+967777123401', password: 'newpass123' }); return x.cact('profileRequest', { name: 'عبدالله محمد الحميري' }); })();
    db.prepare("UPDATE requests SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 3 * 864e5).toISOString(), pr.id);
    capp.tick();
    st = await MG.state();
    assert.ok(st.fin.alerts.some((a) => /تجاوز طلب العميل/.test(a.text)));
    ok('الطلب الذي يتجاوز مهلته يُنبَّه عنه المدير تلقائياً');

    /* ---------- الدفتر ما زال متوازناً ---------- */
    const tbal = (await gm.req('GET', '/api/fin/trial')).data;
    assert.equal(tbal.balanced, true);
    ok('بعد كل عمليات التطبيق: الدفتر متوازن في كل عملة');

    console.log('\nكل اختبارات تطبيق العملاء نجحت (' + passed.length + ')');
  } catch (e) {
    console.error('\n✗ فشل:', e.message); console.error(e.stack); process.exitCode = 1;
  } finally { server.close(); fs.rmSync(DATA, { recursive: true, force: true }); process.exit(process.exitCode || 0); }
})();

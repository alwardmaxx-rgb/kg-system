// نسخة تجريبية ببيانات وهمية: تشغيل ← افتح المتصفح ← جرّب.
// التشغيل: node demo.js   (أو npm run demo)
// تُحذف البيانات التجريبية وتُنشأ من جديد في كل تشغيل، داخل مجلد demo-data فقط.
// لا تستخدمها مع بيانات حقيقية: رموز التحقق تظهر في الشاشة وكل كلمات المرور password1.
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.PORT) || 3000;
// مجلد demo-data بجانب النظام، أو مجلد مؤقت إن لم يكن قابلاً للكتابة (كما في الخوادم السحابية)
let DEMO_DIR = path.join(__dirname, 'demo-data');
try { fs.rmSync(DEMO_DIR, { recursive: true, force: true }); fs.mkdirSync(DEMO_DIR, { recursive: true }); }
catch (e) { DEMO_DIR = path.join(require('os').tmpdir(), 'kg-demo'); fs.rmSync(DEMO_DIR, { recursive: true, force: true }); }
process.env.DATA_DIR = DEMO_DIR;
// إن ضُبط واتساب (WA_TOKEN و WA_PHONE_ID) تُرسل الرموز فعلاً حتى في النسخة التجريبية، وإلا تظهر في الشاشة
if (!(process.env.WA_TOKEN && process.env.WA_PHONE_ID)) process.env.OTP_DEV = '1';
const { server, db } = require('./server.js');
const crypto=require('crypto');
const B='http://127.0.0.1:'+PORT;
class C{constructor(){this.c=''}async r(m,u,b){const x=await fetch(B+u,{method:m,headers:{'Content-Type':'application/json','X-KG':'1',...(this.c?{Cookie:this.c}:{})},body:b?JSON.stringify(b):undefined});const s=x.headers.get('set-cookie');if(s)this.c=s.split(';')[0];const d=await x.json().catch(()=>({}));if(x.status!==200)throw new Error(u+' '+JSON.stringify(b).slice(0,120)+' => '+d.error);return d}
act(t,p){return this.r('POST','/api/action',{type:t,payload:p})} op(k,d){return this.act('finOp',{kind:k,data:d,idem:crypto.randomUUID()})}}
async function login(u){const c=new C();await c.r('POST','/api/login',{username:u,password:'password1'});return c}
server.listen(PORT,'0.0.0.0',async()=>{try{
 const gm=new C(); await gm.r('POST','/api/setup',{label:'خلدون جميل',username:'admin',password:'password1'});
 const mk=async(u,l,r,b,m,s)=>(await gm.act('saveMember',{username:u,label:l,role:r,branch:b,managerId:m,specialties:s||[],password:'password1'})).id;
 const mS=await mk('mgrs','مدير صنعاء','manager','صنعاء'); const eS=await mk('emps','موظف أ','employee','صنعاء',mS,['ألمانيا']);
 const mI=await mk('mgri','مدير إسطنبول','manager','إسطنبول'); const eI=await mk('empi','موظف ب','employee','إسطنبول',mI,['تركيا']);
 await mk('acc','المحاسب','accountant','صنعاء'); const ag=await mk('agt','وكيل أكساراي','agent','خارجي',null,['تركيا']); const ag2=await mk('agm','وكيل موسكو','agent','خارجي',null,['روسيا']);
 for(const [c,b,s] of [['YER',530,535],['SAR',3.75,3.77],['RUB',88,90],['TRY',41,41.6],['EUR',0.92,0.935],['AED',3.67,3.68]]) await gm.act('rateSet',{currency:c,branch:'*',buy:b,sell:s});
 await gm.act('rateSet',{currency:'YER',branch:'*',buy:531,sell:536});
 await gm.act('rateSet',{currency:'YER',branch:'موسكو',buy:528,sell:538});
 await gm.act('commRuleSave',{country:'تركيا',method:'cash',currency:'USD',minAmt:'0',maxAmt:'1000',fixed:'15',pct:0,minFee:'0'});
 await gm.act('commRuleSave',{country:'تركيا',method:'cash',currency:'USD',minAmt:'1000.01',maxAmt:'',fixed:'0',pct:1.5,minFee:'20'});
 await gm.act('commRuleSave',{country:'*',method:'*',currency:'USD',minAmt:'0',maxAmt:'',fixed:'5',pct:2,minFee:'10'});
 await gm.act('commRuleSave',{country:'روسيا',method:'*',currency:'RUB',minAmt:'0',maxAmt:'',fixed:'0',pct:1,minFee:'200'});
 await gm.act('agentSave',{id:ag,country:'تركيا',city:'إسطنبول · أكساراي',comm:{USD:{fixed:'5'}},creditUsd:20000,active:true});
 await gm.act('agentSave',{id:ag2,country:'روسيا',city:'موسكو',comm:{RUB:{pct:'0.5'}},creditUsd:10000,active:true});
 const bank=(await gm.act('bankCreate',{name:'بنك الكريمي · حساب الشركة',currency:'USD',branch:'صنعاء'})).id;
 const acc=await login('acc');
 await acc.act('openingDraft',{kind:'cash',branch:'صنعاء',currency:'USD',amount:'85000'});
 await acc.act('openingDraft',{kind:'cash',branch:'صنعاء',currency:'YER',amount:'42000000'});
 await acc.act('openingDraft',{kind:'cash',branch:'صنعاء',currency:'SAR',amount:'120000'});
 await acc.act('openingDraft',{kind:'cash',branch:'إسطنبول',currency:'USD',amount:'60000'});
 await acc.act('openingDraft',{kind:'cash',branch:'إسطنبول',currency:'TRY',amount:'900000'});
 await acc.act('openingDraft',{kind:'cash',branch:'موسكو',currency:'RUB',amount:'2400000'});
 await acc.act('openingDraft',{kind:'bank',bankAccountId:bank,currency:'USD',amount:'150000'});
 await acc.act('openingImport',{csv:'الاسم,الجوال,الفرع,العملة,الرصيد\nعبدالله محمد الحميري,+967777123401,صنعاء,USD,4250\nعبدالله محمد الحميري,+967777123401,صنعاء,SAR,12800\nعبدالله محمد الحميري,+967777123401,صنعاء,YER,1350000\nعبدالله محمد الحميري,+967777123401,صنعاء,RUB,96400\nمؤسسة النور التجارية,+967733555010,صنعاء,USD,38000\nفاطمة أحمد,+967711222333,صنعاء,USD,900\nإيفان بتروف,+79161234567,موسكو,RUB,250000'});
 await acc.act('openingDraft',{kind:'agent',agentId:ag,direction:'owed',currency:'USD',amount:'1200'});
 await gm.act('openingApprove',{});
 const S=await login('emps'),I=await login('empi'),MS=await login('mgrs'),AG=await login('agt');
 await S.act('cashOpen',{counts:{USD:'5000',YER:'2000000',SAR:'3000'}}); await I.act('cashOpen',{counts:{USD:'4000',TRY:'50000'}});
 const st=await S.r('GET','/api/state'); const cu=n=>st.fin.customers.find(c=>c.name.startsWith(n)).id;
 const c1=cu('عبدالله'),c2=cu('مؤسسة'),c3=cu('فاطمة');
 await S.op('deposit',{customerId:c3,currency:'USD',amount:'2200'});
 await S.op('exchange',{customerId:c1,fromCur:'SAR',toCur:'USD',amount:'3760',src:'account',dst:'account'});
 const t1=await S.op('transfer',{source:'account',senderCustomerId:c1,benName:'محمد يلدز',benPhone:'+905551112233',country:'تركيا',city:'إسطنبول',payoutKind:'agent',payoutAgent:ag,currency:'USD',amount:'500',purpose:'مصاريف دراسة'});
 await AG.op('payout',{transferId:t1.result.transferId,code:t1.result.code,idChecked:true,note:'جواز سفر'});
 const t2=await S.op('transfer',{source:'cash',senderName:'علي حسن',senderPhone:'+967770000111',benName:'خالد العمري',benPhone:'+905320001122',country:'تركيا',payoutKind:'branch',payoutBranch:'إسطنبول',currency:'USD',amount:'800'});
 await I.op('payout',{transferId:t2.result.transferId,code:t2.result.code,idChecked:true});
 await S.op('transfer',{source:'cash',senderName:'نبيل سعيد',senderPhone:'+967771234567',benName:'أحمد كايا',country:'تركيا',payoutKind:'branch',payoutBranch:'إسطنبول',currency:'USD',amount:'1200'});
 await S.op('transfer',{source:'account',senderCustomerId:c2,benName:'Müller GmbH',country:'ألمانيا',payoutKind:'bank',benBank:'Deutsche Bank · DE89 3704 0044 0532 0130 00',currency:'USD',amount:'5000',purpose:'بضاعة'});
 await S.op('transfer',{source:'cash',senderName:'سالم',benName:'محمد علي',country:'تركيا',payoutKind:'agent',payoutAgent:ag,currency:'USD',amount:'300'});
 await AG.op('transfer',{senderName:'Mehmet Öz',benName:'يحيى صالح',benPhone:'+967775556666',country:'اليمن',payoutKind:'branch',payoutBranch:'صنعاء',currency:'USD',amount:'650'});
 await S.op('deposit',{customerId:c2,currency:'USD',amount:'25000'}); // pending
 await S.op('withdraw',{customerId:c1,currency:'USD',amount:'200'});
 await acc.op('agent_settle',{agentId:ag,currency:'USD',amount:'1200',direction:'pay',via:'bank',bankAccountId:bank,note:'حوالة بنكية رقم 7781'});
 await S.act('customerSave',{name:'سارة عبدالرحمن',phone:'+967700998877',branch:'صنعاء',kyc:'full',cls:'vip',idNo:'01234567'});
 const tk=await gm.act('createTask',{title:'مطابقة صندوق فرع صنعاء لنهاية اليوم',assignee:eS,priority:'high',due:new Date(Date.now()+5*3600e3).toISOString()});
 await seedApp(gm,S,I,MS,ag);printInfo();
}catch(e){console.error('تعذّر تجهيز البيانات التجريبية:',e.message);process.exit(1)}});
async function seedApp(gm,S,I,MS,ag){
  const JPEG='data:image/png;base64,'+require('fs').readFileSync(path.join(__dirname,'public','app','icon-192.png')).toString('base64');
  const c=new C();
  const r=await c.r('POST','/app/api/register/start',{name:'عبدالله محمد الحميري',phone:'+967777123401',password:'pass12345',branch:'صنعاء',terms:true});
  await c.r('POST','/app/api/register/verify',{phone:'+967777123401',code:r.devCode});
  for(const f of ['front','back','selfie']){const u=await c.r('POST','/app/api/upload',{kind:'kyc',dataUrl:JPEG});await c.r('POST','/app/api/action',{type:'kycSet',payload:{field:f,fileId:u.fileId,docType:'id'}});}
  await c.r('POST','/app/api/action',{type:'kycSubmit',payload:{}});
  let st=await S.r('GET','/api/state'); const reg=st.capp.requests.find(x=>x.kind==='register');
  await S.act('crKyc',{id:reg.id,approve:true});
  await gm.act('cappSettings',Object.assign({},(await gm.r('GET','/api/state')).capp.settings,{balances:true}));
  // second pending customer for staff screens
  const c2=new C(); const r2=await c2.r('POST','/app/api/register/start',{name:'سارة أحمد',phone:'+967711000222',password:'pass12345',branch:'صنعاء',terms:true});
  await c2.r('POST','/app/api/register/verify',{phone:'+967711000222',code:r2.devCode});
  for(const f of ['front','back','selfie']){const u=await c2.r('POST','/app/api/upload',{kind:'kyc',dataUrl:JPEG});await c2.r('POST','/app/api/action',{type:'kycSet',payload:{field:f,fileId:u.fileId,docType:'id'}});}
  await c2.r('POST','/app/api/action',{type:'kycSubmit',payload:{}});
  const tr=await c.r('POST','/app/api/action',{type:'transferRequest',payload:{country:'تركيا',city:'إسطنبول',benName:'محمد يلدز',benPhone:'+905551112233',currency:'USD',amount:'500',payoutKind:'agent',payoutAgent:ag,purpose:'مصاريف دراسة',saveBen:true}});
  const tr2=await c.r('POST','/app/api/action',{type:'transferRequest',payload:{country:'تركيا',benName:'أحمد كايا',currency:'USD',amount:'300',payoutKind:'branch',payoutBranch:'إسطنبول'}});
  const cs=(await c.r('GET','/app/api/state'));
  const rq=cs.requests.find(x=>x.id===tr.id);
  await S.act('crExecute',{id:tr.id,payCode:rq.payCode});
  await S.op('transfer',{source:'cash',senderName:'علي سالم',benName:'عبدالله محمد الحميري',benPhone:'+967777123401',country:'اليمن',payoutKind:'branch',payoutBranch:'صنعاء',currency:'USD',amount:'800'});
  await c.r('POST','/app/api/action',{type:'chatSend',payload:{text:'السلام عليكم، متى يقدر المستفيد يستلم الحوالة في إسطنبول؟'}});
  st=await S.r('GET','/api/state'); const ch=st.capp.chats[0];
  if(ch){ await S.act('chatReply',{chatId:ch.id,text:'وعليكم السلام. الحوالة جاهزة للتسليم الآن عند الوكيل في أكساراي.'}); await S.act('chatReply',{chatId:ch.id,text:'يحتاج المستفيد جواز السفر ورقم الحوالة فقط.'}); }
  await c.r('POST','/app/api/action',{type:'chatSend',payload:{text:'تمام، شكراً لكم.'}});
  await c.r('POST','/app/api/action',{type:'profileRequest',payload:{name:'عبدالله محمد علي الحميري'}});
  // حساب المالك للتجربة: الجوال +967775086874. كلمة المرور محفوظة هنا مشفّرة فقط (scrypt)، لا نصّها.
  const ownerId=crypto.randomUUID().replace(/-/g,'').slice(0,16), now=new Date().toISOString();
  db.prepare("INSERT INTO customers (id,name,phone,branch,id_no,kyc,cls,status,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(ownerId,'مستخدم تجريبي','+967775086874','صنعاء',null,'full','vip','active','حساب المالك للتجربة','demo',now);
  db.prepare("INSERT INTO cust_auth (customer_id,pass,approved,created_at) VALUES (?,?,1,?)").run(ownerId,'scrypt$vQOP2x8qgz6vPgNWogJCgw==$sOYGv5xXzn4yWRR2mZgjWIiajxBQW7ziJK9URKGwe6Jh2DDY0bPzDjsVhwVGN2uYpmwyPCJVwiDYX6CS6q86Jw==',now);
  db.prepare("INSERT INTO kyc (customer_id,status,doc_type,updated_at) VALUES (?,'approved','id',?)").run(ownerId,now);
  await S.op('deposit',{customerId:ownerId,currency:'USD',amount:'2500'});
  await S.op('deposit',{customerId:ownerId,currency:'SAR',amount:'7800'});
  await S.op('deposit',{customerId:ownerId,currency:'YER',amount:'1350000'});
  await S.op('transfer',{source:'cash',senderName:'فهد العمري',senderPhone:'+966500000111',benName:'مستخدم تجريبي',benPhone:'+967775086874',country:'اليمن',payoutKind:'branch',payoutBranch:'صنعاء',currency:'USD',amount:'350'});
}

function printInfo(){
  console.log(`
════════════════════════════════════════════════════════
  النسخة التجريبية تعمل الآن (بيانات وهمية)
════════════════════════════════════════════════════════
  لوحة الموظفين:   http://localhost:${PORT}/
  تطبيق العملاء:   http://localhost:${PORT}/app/

  كلمة المرور لكل الحسابات: password1

  الموظفون (اسم المستخدم):
    admin   المدير العام
    mgrs    مدير فرع صنعاء
    emps    موظف أ · صنعاء (صندوقه مفتوح)
    empi    موظف ب · إسطنبول (صندوقه مفتوح)
    mgri    مدير إسطنبول
    acc     المحاسب
    agt     وكيل أكساراي (تركيا)
    agm     وكيل موسكو

  العملاء في التطبيق (رقم الجوال +967):
    777123401  عبدالله الحميري · حساب مفعّل وله أرصدة
               كلمة المرور: pass12345
    711000222  سارة أحمد · بانتظار مراجعة الهوية
               كلمة المرور: pass12345
    775086874  حسابك التجريبي · مفعّل وله أرصدة وحوالة واردة
               كلمة المرور: التي اخترتها

  رمز التحقق عند التسجيل يظهر في الشاشة نفسها (نسخة تجريبية).
  للإيقاف: Ctrl + C
════════════════════════════════════════════════════════`);
}

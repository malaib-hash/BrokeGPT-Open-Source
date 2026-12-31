import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../api/pfos.js';
import {configuration,createGitHubStore} from '../server/github.js';
import {FORMAT,MAX_BYTES,normalizeEnvelope} from '../server/database.js';
import {fixture,mockGitHub} from './helpers/mock-github.mjs';
import {demoData} from '../public/lib/demo.js';
const cfg={owner:'owner',repo:'private-repo',token:'fake-server-secret',origin:'https://private.example',branch:'finance-data',writable:true};
const headers={origin:cfg.origin,'content-type':'application/json','sec-fetch-site':'same-origin'};
function handler(mock,config=cfg){return createHandler({getConfig:()=>config,makeStore:c=>createGitHubStore(c,mock.fetch),now:()=>new Date('2026-12-15T20:00:00Z')});}
function request(h,{method='GET',body,headers:head={},url='/api/pfos'}={}){
 const result={headers:{}};const res={setHeader(k,v){result.headers[k]=v},end(x){result.body=JSON.parse(x);result.status=this.statusCode}};
 return h({method,body,url,headers:{...headers,...head}},res).then(()=>result);
}
const get=(h)=>request(h),post=(h,version,action,input)=>request(h,{method:'POST',body:{version,action,input}});
test('production configuration fails closed: no token/data access from unconfirmed or preview/local environment',()=>{
 const e={VERCEL:'1',VERCEL_ENV:'production',BROKEGPT_PROTECTION_CONFIRMED:'true',BROKEGPT_GITHUB_OWNER:'owner',BROKEGPT_GITHUB_REPO:'private-repo',BROKEGPT_GITHUB_TOKEN:'fake-server-secret',BROKEGPT_ALLOWED_ORIGIN:'https://private.example'};
 assert.deepEqual(configuration(e),{...cfg,writable:false});
 for(const x of [{VERCEL:'0'},{VERCEL_ENV:'preview'},{BROKEGPT_PROTECTION_CONFIRMED:'false'},{BROKEGPT_GITHUB_TOKEN:''},{BROKEGPT_ALLOWED_ORIGIN:'http://evil.example'},{BROKEGPT_ALLOWED_ORIGIN:'https://private.example/path'}])assert.equal(configuration({...e,...x}),null);
 assert.equal(configuration({...e,BROKEGPT_ENABLE_WRITES:'true'}).writable,true);
});
test('unconfigured/missing/inaccessible/unverified/public store fail closed without demo creation or token leakage',async()=>{
 const m=mockGitHub(),h=handler(m);
 let r=await get(handler(m,null));assert.equal(r.status,503);assert.equal(m.calls.length,0);assert.match(r.headers['Cache-Control'],/no-store/);
 for(const mode of ['missing','badread','readfail','public']){m.mode=mode;r=await get(h);assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(r.body),/fake-server-secret/);assert.equal(m.writes,0);}
});
test('same-origin JSON and write switch required; no unauthorized write',async()=>{
 const m=mockGitHub(),h=handler(m),r=await get(h);
 for(const override of [{origin:'https://evil.example'},{origin:''},{'content-type':'text/plain'},{'sec-fetch-site':'cross-site'}]){
  assert.equal((await request(h,{method:'POST',headers:override,body:{version:r.body.version,action:'checking',input:{balance:42}}})).status,403);
 }
 assert.equal((await post(handler(m,{...cfg,writable:false}),r.body.version,'checking',{balance:42})).status,403);
 assert.equal(m.writes,0);
});
test('all financial tables/settings preserved; same commit visible on refreshed/new device/new handler',async()=>{
 const m=mockGitHub(),h=handler(m);const r=await get(h);
 const initial=m.doc, saved=await post(h,r.body.version,'checking',{balance:12345.67});assert.equal(saved.status,200);assert.equal(saved.body.state.today.checkingBalance,12345.67);assert.notEqual(saved.body.version,r.body.version);assert.equal(saved.body.version,m.sha);
 const fresh=await get(handler(m));assert.equal(fresh.body.state.today.checkingBalance,12345.67);assert.equal(fresh.body.version,saved.body.version);
 for(const name of Object.keys(initial.data))if(!['Accounts','FinancialEvents'].includes(name))assert.deepEqual(m.doc.data[name],initial.data[name],name);
 assert.equal(m.writes,1);assert.ok(m.calls.every(c=>c.hasToken));assert.ok(m.calls.filter(c=>c.method==='PUT').every(c=>c.url.endsWith('/contents/data.json')));
 assert.doesNotMatch(JSON.stringify(saved.body),/fake-server-secret/);
});
test('stale client version rejected and actual in-flight SHA race rejected; newer record is preserved',async()=>{
 const m=mockGitHub(),h=handler(m);const a=await get(h),b=await get(h);
 assert.equal((await post(h,a.body.version,'checking',{balance:111})).status,200);
 assert.equal((await post(h,b.body.version,'checking',{balance:222})).status,409);assert.equal(m.doc.data.Accounts[0].currentBalance,111);
 const c=await get(h);m.mode='race';assert.equal((await post(h,c.body.version,'checking',{balance:222})).status,409);assert.equal(m.doc.data.Accounts[0].currentBalance,9876);assert.equal(m.writes,1);
});
test('failed write unchanged; uncertain commit not retried; stale replay cannot duplicate',async()=>{
 const m=mockGitHub(),h=handler(m),r=await get(h),before=m.doc;
 m.mode='fail';let out=await post(h,r.body.version,'refund',{amount:50,category:'Expense',adjustment_type:'refund',notes:'return'});assert.equal(out.status,503);assert.match(out.body.error,/not confirmed/i);assert.deepEqual(m.doc,before);assert.doesNotMatch(JSON.stringify(out.body),/fake-server-secret/);
 m.mode='timeout-after-commit';out=await post(h,r.body.version,'refund',{amount:50,category:'Expense',adjustment_type:'refund',notes:'return'});assert.equal(out.status,503);assert.equal(m.writes,1);
 m.mode='normal';assert.equal((await post(h,r.body.version,'refund',{amount:50,category:'Expense',adjustment_type:'refund',notes:'return'})).status,409);assert.equal(m.writes,1);
});
test('JSON export round-trip and explicit full import; reject sample, partial, malformed and stale',async()=>{
 const m=mockGitHub(),h=handler(m),r=await request(h,{url:'/api/pfos?export=1'});assert.equal(r.status,200);
 const {version,format,data}=r.body;assert.deepEqual({format,data},m.doc);
 const copy=structuredClone({format,data});copy.data.Accounts[0].currentBalance=9500;copy.data.Config.find(x=>x.key==='targetDailyAllowance').value=99;
 for(const [confirm,document] of [['',copy],['REPLACE',{format,data:{Accounts:[]}}],['REPLACE',{format,data:demoData()}],['REPLACE',{...copy,extra:'corrupt'}]]){
  assert.equal((await post(h,version,'import',{confirm,document})).status,400);assert.equal(m.writes,0);
 }
 const missingExtra=structuredClone(copy);delete missingExtra.data.Windfalls;assert.equal((await post(h,version,'import',{confirm:'REPLACE',document:missingExtra})).status,400);
 assert.equal((await post(h,'0'.repeat(40),'import',{confirm:'REPLACE',document:copy})).status,409);
 const res=await post(h,version,'import',{confirm:'REPLACE',document:copy});assert.equal(res.status,200);assert.equal(res.body.state.today.targetDailyAllowance,99);assert.deepEqual(m.doc,normalizeEnvelope(copy));
});
test('invalid money, duplicate record/row, prototype keys and oversized payload rejected',async()=>{
 const m=mockGitHub(),h=handler(m),r=await get(h);
 for(const change of [d=>d.Accounts[0].currentBalance='nonsense',d=>d.Accounts.push({...d.Accounts[0]}),d=>d.Accounts[1].__row=d.Accounts[0].__row,d=>d.Config[0].value='bad',d=>d.Config.push(JSON.parse('{"key":"bad","__proto__":{}}'))]){
  const copy=fixture();change(copy.data);assert.equal((await post(h,r.body.version,'import',{confirm:'REPLACE',document:copy})).status,400);
 }
 const tooBig=await request(h,{method:'POST',body:JSON.stringify({oversize:'x'.repeat(MAX_BYTES+10000)})});assert.equal(tooBig.status,413);assert.equal(m.writes,0);
});

test('every v1.9 mutation uses one GitHub CAS and preserves all unmodeled tables',async()=>{
 const m=mockGitHub(),h=handler(m),unchanged=Object.fromEntries(['Windfalls','WindfallAllocations','DailySnapshots','SimulatorScenarios'].map(k=>[k,m.doc.data[k]]));
 const moves=[
 ['cards',{cards:[{card_id:'cc_1',current_balance:100}]}],
 ['accountBalances',{accounts:[{id:'bucket_travel',currentBalance:5000}],cards:[{card_id:'cc_2',current_balance:99}]}],
 ['remaining',{id:'plan_groceries',remaining:100}],
 ['adjustBatch',{spends:[{id:'plan_groceries',amount:20}],refunds:[],newRefunds:[{amount:10,category:'Expense',adjustment_type:'reimbursement',notes:'return'}]}],
 ['masterBudget',{plans:[{id:'plan_groceries',monthlyAmount:950}],income:[{id:'budget_income_1',amount:3900,frequency:'bimonthly'}],policies:[{id:'policy_travel',amount:400}]}],
 ['refund',{category:'Expense',amount:100,adjustment_type:'refund',notes:'return'}],
 ['editRefund',{id:'fixture_refund',amount:400,notes:'test'}],
 ['account',{id:'bucket_travel',name:'Travel renamed',currentBalance:5000}],
 ['contribution',{id:'contrib_401k',per_paycheck:1000,ytd_amount:21000,annual_cap:24000}],
 ['budget',{id:'budget_income_1',label:'Primary paycheck',amount:4000,frequency:'monthly'}],
 ['move',{from:'bucket_travel',to:'bucket_emergency_savings',amount:50}],
 ['paycheck',{amount:2000,paycheckType:'mid_month_paycheck',date:'2026-12-15'}],
 ['reset',{confirm:'RESET'}]
 ];
 for(const [action,input] of moves){
  const before=m.writes,loaded=await get(h);const saved=await post(h,loaded.body.version,action,input);
  assert.equal(saved.status,200,action+': '+JSON.stringify(saved.body));assert.equal(m.writes,before+1,action);
  assert.equal((await get(handler(m))).body.version,saved.body.version);
  for(const [k,v] of Object.entries(unchanged))assert.deepEqual(m.doc.data[k],v,k);
 }
 assert.equal(m.doc.data.Paychecks.length,1);assert.equal(m.doc.data.FundingRuns.length,1);assert.ok(m.doc.data.FundingLedger.length>0);assert.ok(m.doc.data.Logs.length>0);
});
test('refund writes without a meaningful note are rejected before GitHub CAS',async()=>{
 const m=mockGitHub(),h=handler(m),r=await get(h),before=structuredClone(m.doc);
 for(const notes of [undefined,'','  ',null,{}]){
  for(const [action,input] of [
   ['refund',{category:'Expense',amount:100,adjustment_type:'refund',notes}],
   ['editRefund',{id:'fixture_refund',amount:100,notes}],
   ['adjustBatch',{refunds:[{id:'fixture_refund',amount:100,notes}]}],
   ['adjustBatch',{newRefunds:[{category:'Expense',amount:100,adjustment_type:'reimbursement',notes}]}]
  ]){const res=await post(h,r.body.version,action,input);assert.equal(res.status,400);assert.match(res.body.error,/note is required/i);assert.equal(m.writes,0);assert.deepEqual(m.doc,before);}
 }
 const saved=await post(h,r.body.version,'refund',{category:'Expense',amount:20,notes:'Return',adjustment_type:'refund'});assert.equal(saved.status,200);assert.equal(m.writes,1);assert.equal(saved.body.state.refunds.at(-1).notes,'Return');
});


test('new budget actions persist via one CAS, preserve history, and reject stale or invalid writes',async()=>{
 const m=mockGitHub(),h=handler(m),initial=await get(h);const unchanged=structuredClone(m.doc.data.CategoryAdjustments);
 let res=await post(h,initial.body.version,'addPlanItem',{name:'Synthetic line',monthlyAmount:90,required:'yes'});assert.equal(res.status,200);const id=res.body.result.id;
 const previous=res.body.version;res=await post(h,previous,'renamePlanItem',{id,name:'Renamed line'});assert.equal(res.status,200);
 assert.equal((await post(h,previous,'setPlanItemActive',{id,active:false,confirm:true})).status,409);
 res=await post(h,res.body.version,'setPlanItemActive',{id,active:false,confirm:true});assert.equal(res.status,200);assert.equal(res.body.state.plans.some(x=>x.id===id),false);
 res=await post(h,res.body.version,'renamePolicy',{id:'policy_travel',name:'Renamed policy'});assert.equal(res.status,200);
 const copy=await get(handler(m));assert.equal(copy.body.state.masterPlanItems.find(x=>x.id===id).name,'Renamed line');assert.equal(copy.body.state.policies.find(x=>x.id==='policy_travel').name,'Renamed policy');assert.deepEqual(m.doc.data.CategoryAdjustments,unchanged);assert.equal(m.writes,4);
 const bad=await post(h,copy.body.version,'renamePolicy',{id:'policy_travel',name:'  '});assert.equal(bad.status,400);assert.equal(m.writes,4);
});
test('API monthly reset retains exact reimbursement after refresh',async()=>{
 const m=mockGitHub(),h=handler(m),r=await get(h);
 const added=await post(h,r.body.version,'refund',{category:'Expense',amount:75,adjustment_type:'reimbursement',notes:'Protected'});
 const kept=structuredClone(m.doc.data.CategoryAdjustments.filter(x=>['refund','reimbursement'].includes(x.adjustment_type)));
 const reset=await post(h,added.body.version,'reset',{confirm:'RESET'});assert.equal(reset.status,200);assert.deepEqual(m.doc.data.CategoryAdjustments.filter(x=>['refund','reimbursement'].includes(x.adjustment_type)),kept);
 assert.equal((await get(handler(m))).body.state.refunds.find(x=>x.notes==='Protected').amount,75);
});

test('funding policy and budget structural edits in one CAS, invalid change atomic, no data history deleted',async()=>{
 const m=mockGitHub(),h=handler(m),initial=await get(h),before=structuredClone(m.doc);
 const payload={plans:[{id:'plan_rent',name:'Rent renamed'}],policies:[{id:'policy_travel',isActive:false}],newPolicies:[{id:'draft-1',name:'New allocation',amount:50,destinationAccountId:'bucket_travel',fundingSource:'mid_month_paycheck'}]};
 const invalid=await post(h,initial.body.version,'masterBudget',{...payload,newPolicies:[{...payload.newPolicies[0],destinationAccountId:'fake'}]});assert.equal(invalid.status,400);assert.deepEqual(m.doc,before);assert.equal(m.writes,0);
 const result=await post(h,initial.body.version,'masterBudget',payload);assert.equal(result.status,200);assert.equal(m.writes,1);assert.equal(result.body.result.budgetChangeCount,3);assert.deepEqual(m.doc.data.CategoryAdjustments,before.data.CategoryAdjustments);
 const fresh=await get(handler(m));assert.equal(fresh.body.state.masterPlanItems.find(x=>x.id==='plan_rent').name,'Rent renamed');assert.ok(fresh.body.state.policies.some(x=>x.name==='New allocation'));assert.equal(fresh.body.state.policies.some(x=>x.id==='policy_travel'),false);
 assert.equal((await post(h,initial.body.version,'masterBudget',payload)).status,409);
});

test('account and card structural updates persist atomically; stale writes, balances and linked removals fail closed',async()=>{
 const m=mockGitHub(),h=handler(m),initial=await get(h),before=structuredClone(m.doc);
 const bad=await post(h,initial.body.version,'accountBalances',{cards:[{card_id:'cc_1',isArchived:true}],accounts:[{id:'bucket_extra_savings',name:'Renamed savings'}]});assert.equal(bad.status,400);assert.deepEqual(m.doc,before);assert.equal(m.writes,0);
 const result=await post(h,initial.body.version,'accountBalances',{accounts:[{id:'bucket_extra_savings',currentBalance:0,isArchived:true},{id:'bucket_travel',name:'Trip savings'}],cards:[{card_id:'cc_3',current_balance:0,isArchived:true},{card_id:'cc_1',card_name:'Card renamed'}]});
 assert.equal(result.status,200);assert.equal(m.writes,1);assert.equal(result.body.result.balanceChangeCount,4);assert.deepEqual(m.doc.data.CategoryAdjustments,before.data.CategoryAdjustments);
 const fresh=await get(handler(m));assert.equal(fresh.body.state.accounts.find(x=>x.id==='bucket_travel').name,'Trip savings');assert.ok(fresh.body.state.masterAccounts.find(x=>x.id==='bucket_extra_savings').isArchived);assert.ok(fresh.body.state.masterCards.find(x=>x.card_id==='cc_3').isArchived);
 assert.equal((await post(h,initial.body.version,'accountBalances',{cards:[{card_id:'cc_3',isArchived:false}]})).status,409);
 const restored=await post(h,fresh.body.version,'accountBalances',{accounts:[{id:'bucket_extra_savings',isArchived:false}],cards:[{card_id:'cc_3',isArchived:false}]});assert.equal(restored.status,200);assert.equal(restored.body.state.accounts.find(x=>x.id==='bucket_extra_savings').currentBalance,0);assert.equal(restored.body.state.cards.find(x=>x.card_id==='cc_3').current_balance,0);
});

test('new accounts/cards and explicit nonzero archival saved atomically; no history rewritten',async()=>{
 const m=mockGitHub(),h=handler(m),first=await get(h),before=structuredClone(m.doc);
 const input={accounts:[{id:'bucket_extra_savings',isArchived:true,confirmArchivedBalance:1200}],cards:[{card_id:'cc_3',isArchived:true,confirmArchivedBalance:260}],newAccounts:[{id:'draft-1',name:'New account',accountType:'savings',currentBalance:100}],newCards:[{id:'draft-2',card_name:'New card',current_balance:5}]};
 const wrong=await post(h,first.body.version,'accountBalances',{...input,cards:[{card_id:'cc_3',isArchived:true,confirmArchivedBalance:200}]});assert.equal(wrong.status,400);assert.equal(m.writes,0);assert.deepEqual(m.doc,before);
 const result=await post(h,first.body.version,'accountBalances',input);assert.equal(result.status,200);assert.equal(m.writes,1);assert.equal(result.body.state.masterAccounts.find(x=>x.id==='bucket_extra_savings').currentBalance,1200);assert.equal(result.body.state.masterCards.find(x=>x.card_id==='cc_3').current_balance,260);
 const fresh=await get(handler(m));assert.ok(fresh.body.state.accounts.some(x=>x.name==='New account'));assert.ok(fresh.body.state.cards.some(x=>x.card_name==='New card'));assert.deepEqual(m.doc.data.CategoryAdjustments,before.data.CategoryAdjustments);
});

// Optional full real browser test. No external network, no real token/data.
// Run with installed Playwright and Chromium, e.g. BROWSER_EXECUTABLE=/usr/bin/chromium node tests/browser-smoke.mjs.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {createHandler} from '../api/pfos.js';
import {createGitHubStore} from '../server/github.js';
import {fixture,mockGitHub} from './helpers/mock-github.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const synthetic=fixture();synthetic.data.PlanItems.push(
 {id:'legacy_savings_fixture',name:'Legacy Savings Fixture',category:'Savings',monthlyAmount:10000,isActive:true,isRequiredForAllowance:false,behaviorType:'savings_allocation',displayOrder:20},
 {id:'legacy_birthday_fixture',name:'Legacy Birthday Fixture',category:'Savings',monthlyAmount:3000,isActive:true,isRequiredForAllowance:false,behaviorType:'savings_allocation',displayOrder:21});
const mock=mockGitHub(synthetic),root=resolve(import.meta.dirname,'../public');
let origin,api;
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff':'font/woff'};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/pfos')return api(req,res);
 try{
  const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
  if(!file.startsWith(root+sep))throw Error();
  const data=await readFile(file);res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream');res.end(data);
 }catch{res.statusCode=404;res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
origin='http://127.0.0.1:'+server.address().port;
const config={owner:'owner',repo:'private-repo',token:'fake-server-secret',origin,branch:'finance-data',writable:true};
const create=()=>createHandler({getConfig:()=>config,makeStore:c=>createGitHubStore(c,mock.fetch)});
api=create();
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
let errors=[];
const check=async(label,fn)=>{await fn();console.log('PASS:',label)};
try{
 const ca=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:900}}),cb=await browser.newContext({viewport:{width:390,height:844}});
 const a=await ca.newPage(),b=await cb.newPage();
 for(const p of [a,b]){p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());}
 const ready=async p=>{await p.goto(origin);await p.locator('#modeTag').filter({hasText:'SHARED DATA'}).waitFor();};
 const click=async(p,selector)=>p.locator(selector).first().click();
 const save=async(p)=>{await p.locator('#save').click();await p.locator('#dialog').waitFor({state:'hidden'});};
 await check('both fresh desktop/mobile contexts load the same shared records, no demo/login',async()=>{await ready(a);await ready(b);assert.equal(await a.locator('#todayChecking').textContent(),'$8,420.00');assert.equal(await b.locator('#todayChecking').textContent(),'$8,420.00');assert.equal(await a.evaluate(()=>localStorage.length),0);});
 await check('actual Today checking UPDATE autosaves, refresh and other device read it',async()=>{
  await click(a,'[data-action="checking"]');await a.locator('#f_balance').fill('9000');await save(a);assert.equal(mock.doc.data.Accounts[0].currentBalance,9000);
  await ready(a);await ready(b);assert.equal(await a.locator('#todayChecking').textContent(),'$9,000.00');assert.equal(await b.locator('#todayChecking').textContent(),'$9,000.00');
 });
 await check('two sessions stale-write rejection leaves form open, latest financial data intact',async()=>{
  await click(a,'[data-action="recordRefund"]');await a.locator('#f_amount').fill('25');await a.locator('#f_notes').fill('Synthetic browser reimbursement');await save(a);
  const count=mock.doc.data.CategoryAdjustments.length;await click(b,'[data-action="checking"]');await b.locator('#f_balance').fill('123');await b.locator('#save').click();
  await b.locator('#dialogError').filter({hasText:'Records changed'}).waitFor();assert.equal(await b.locator('#f_balance').inputValue(),'123');assert.equal(mock.doc.data.Accounts[0].currentBalance,9000);assert.equal(mock.doc.data.CategoryAdjustments.length,count);
  await b.locator('#cancel').click();await ready(b);
 });
 await check('failed write explicitly retains entries without mutating saved records',async()=>{
  mock.mode='fail';await click(a,'[data-action="checking"]');await a.locator('#f_balance').fill('9999');await a.locator('#save').click();await a.locator('#dialogError').filter({hasText:'not confirmed'}).waitFor();assert.equal(await a.locator('#f_balance').inputValue(),'9999');assert.equal(mock.doc.data.Accounts[0].currentBalance,9000);mock.mode='normal';await save(a);
 });
 await check('Adjust, Budget, Accounts, Caps and Simulate tabs render and batch save remains functional',async()=>{
  for(const page of ['caps','adjust','accounts','budget','sim','today']){await a.locator('#nav [data-page="'+page+'"]').click();await a.locator('#content[data-view="'+page+'"]').waitFor();}
  await a.locator('#nav [data-page="accounts"]').click();const account=a.locator('[data-draft="accountBalance"][data-id="bucket_travel"]');await account.fill('4100');await a.locator('#accountsSave').click();await a.locator('#status').filter({hasText:'1 balances saved'}).waitFor({state:'attached'});
  assert.equal(mock.doc.data.Accounts.find(x=>x.id==='bucket_travel').currentBalance,4100);
 });
 await check('mobile Accounts: add, rename, confirmed nonzero archive, restore and single CAS',async()=>{
  await ready(b);await b.locator('#mobileNav [data-page="accounts"]').click();
  assert.equal(await b.locator('[data-account-archive]').count(),0);assert.equal(await b.locator('[data-account-bar]').isVisible(),false);
  await b.locator('[data-account-edit="account"]').click();assert.equal(await b.locator('[data-account-archive="account"][data-id="acct_checking_primary"]').count(),0);
  assert.equal(await b.locator('[data-account-archive="account"][data-id="bucket_monthly_reserve"]').count(),0);
  await b.locator('[data-account-archive="account"][data-id="bucket_travel"]').click();assert.match(await b.locator('[data-account-archive-error="bucket_travel"]').textContent(),/Budget first/);
  b.once('dialog',dialog=>dialog.dismiss());await b.locator('[data-account-archive="account"][data-id="bucket_extra_savings"]').click();assert.equal(await b.locator('[data-draft="accountBalance"][data-id="bucket_extra_savings"][data-field="currentBalance"]').inputValue(),'1200');
  const writes=mock.writes;
  await b.locator('[data-draft="accountBalance"][data-id="bucket_travel"][data-field="name"]').fill('Holiday savings');
  b.once('dialog',dialog=>dialog.accept());await b.locator('[data-account-archive="account"][data-id="bucket_extra_savings"]').click();assert.ok(await b.getByText('Removed accounts (1)').isVisible());
  await b.locator('[data-account-add="account"]').click();await b.locator('[data-draft="newAccount"][data-field="name"]').fill('New savings');
  await b.locator('[data-draft="newAccount"][data-field="currentBalance"]').fill('200');
  await b.locator('[data-account-edit="card"]').click();await b.locator('[data-draft="cardBalance"][data-id="cc_1"][data-field="card_name"]').fill('Everyday card');
  b.once('dialog',dialog=>dialog.accept());await b.locator('[data-account-archive="card"][data-id="cc_3"]').click();
  await b.locator('[data-account-add="card"]').click();await b.locator('[data-draft="newCard"][data-field="card_name"]').fill('New card');await b.locator('[data-draft="newCard"][data-field="current_balance"]').fill('10');
  assert.equal(mock.writes,writes);await b.locator('#accountsSave').click();await b.locator('#status').filter({hasText:'6 balances saved'}).waitFor({state:'attached'});assert.equal(mock.writes,writes+1);
  assert.equal(mock.doc.data.Accounts.find(r=>r.id==='bucket_extra_savings').currentBalance,1200);assert.equal(mock.doc.data.CreditCards.find(r=>r.card_id==='cc_3').current_balance,260);
  await ready(a);await a.locator('#nav [data-page="accounts"]').click();assert.ok(await a.getByText('Holiday savings',{exact:true}).isVisible());assert.ok(await a.getByText('Everyday card',{exact:true}).isVisible());assert.equal(await a.locator('[data-draft="cardBalance"][data-id="cc_3"]').count(),0);assert.ok(await a.getByText('New savings',{exact:true}).isVisible());assert.ok(await a.getByText('New card',{exact:true}).isVisible());
  await a.locator('[data-account-edit="account"]').click();await a.getByText('Removed accounts (1)').click();assert.ok(await a.getByText('Last recorded $1,200.00 · excluded').isVisible());await a.locator('[data-account-archive="account"][data-id="bucket_extra_savings"]').click();
  await a.locator('[data-account-edit="card"]').click();await a.getByText('Removed cards (1)').click();await a.locator('[data-account-archive="card"][data-id="cc_3"]').click();
  await a.locator('#accountsSave').click();await a.locator('#status').filter({hasText:'2 balances saved'}).waitFor({state:'attached'});
  assert.equal(mock.doc.data.Accounts.find(r=>r.id==='bucket_extra_savings').isArchived,false);assert.equal(mock.doc.data.CreditCards.find(r=>r.card_id==='cc_3').isArchived,false);
 });
 await check('mobile compact budget and policy edit mode, single save, reset protection',async()=>{
  await ready(b);await b.locator('#mobileNav [data-page="budget"]').click();
  assert.equal(await b.getByText('Legacy Savings Fixture',{exact:true}).count(),0);
  assert.equal(await b.getByText('Legacy Birthday Fixture',{exact:true}).count(),0);
  const expected=mock.doc.data.PlanItems.filter(x=>x.isActive&&x.isRequiredForAllowance).reduce((n,x)=>n+Number(x.monthlyAmount),0);
  assert.equal(await b.locator('#budRequired').textContent(),expected.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2}));

  assert.equal(await b.locator('[data-budget-toggle]').count(),0);assert.equal(await b.locator('[data-budget-bar]').isVisible(),false);
  const writes=mock.writes;
  await b.locator('[data-budget-edit="plan"]').click();
  assert.ok(await b.getByText('Excluded from budget (2)',{exact:true}).isVisible());assert.equal(await b.locator('[data-draft="plan"][data-id="legacy_savings_fixture"][data-field="name"]').isVisible(),false);
  await b.getByText('Excluded from budget (2)',{exact:true}).click();assert.ok(await b.locator('[data-draft="plan"][data-id="legacy_savings_fixture"][data-field="name"]').isVisible());
  await b.getByText('Excluded from budget (2)',{exact:true}).click();
  await b.locator('[data-budget-add="plan"]').click();
  await b.locator('[data-draft="newPlan"][data-field="name"]').fill('Browser line');
  await b.locator('[data-draft="newPlan"][data-field="monthlyAmount"]').fill('100');
  await b.locator('[data-draft="plan"][data-id="plan_rent"][data-field="name"]').fill('Renamed rent');
  await b.locator('[data-budget-toggle="plan"][data-id="plan_utilities"]').click();
  assert.ok(await b.getByText('Removed lines (1)').isVisible());
  await b.locator('[data-budget-edit="policy"]').click();
  await b.locator('[data-draft="policy"][data-id="policy_travel"][data-field="name"]').fill('Vacation policy');
  await b.locator('[data-budget-toggle="policy"][data-id="policy_taxes"]').click();
  assert.equal(await b.locator('[data-budget-toggle="policy"][data-id="policy_monthly_reserve"]').count(),0);
  await b.locator('[data-budget-add="policy"]').click();
  await b.locator('[data-draft="newPolicy"][data-field="name"]').fill('Future travel');
  await b.locator('[data-draft="newPolicy"][data-field="amount"]').fill('50');
  await b.locator('[data-draft="newPolicy"][data-field="destinationAccountId"]').selectOption('bucket_travel');
  assert.equal(mock.writes,writes);await b.locator('#budgetSave').click();await b.locator('#status').filter({hasText:'budget changes saved'}).waitFor({state:'attached'});
  assert.equal(mock.writes,writes+1);assert.equal(mock.doc.data.PlanItems.find(x=>x.id==='plan_utilities').isActive,false);assert.equal(mock.doc.data.FundingPolicies.find(x=>x.id==='policy_taxes').isActive,false);
  assert.equal(await b.locator('[data-budget-bar]').isVisible(),false);
  const kept=structuredClone(mock.doc.data.CategoryAdjustments.filter(x=>['refund','reimbursement'].includes(x.adjustment_type)));
  assert.ok(kept.some(x=>x.notes==='Synthetic browser reimbursement'));
  await click(b,'[data-action="reset"]');await b.locator('#f_confirm').fill('RESET');await save(b);
  assert.deepEqual(mock.doc.data.CategoryAdjustments.filter(x=>['refund','reimbursement'].includes(x.adjustment_type)),kept);
  await ready(a);await a.locator('#nav [data-page="budget"]').click();assert.ok(await a.getByText('Browser line',{exact:true}).isVisible());assert.ok(await a.getByText('Vacation policy',{exact:true}).isVisible());assert.ok(await a.getByText('Future travel',{exact:true}).isVisible());
  await a.locator('#nav [data-page="adjust"]').click();assert.ok(await a.locator('input[value="Synthetic browser reimbursement"]').count()>0);
 });
 await check('JSON export/download, explicit import, save remains enabled afterwards',async()=>{
  await a.locator('#switchMode').click();const download=a.waitForEvent('download');await a.locator('[data-export]').click();const file=await download;const path=await file.path();const json=JSON.parse(await readFile(path,'utf8'));assert.equal(json.format,'brokegpt-data-v2');assert.deepEqual(json,mock.doc);
  json.data.Config.find(x=>x.key==='targetDailyAllowance').value=88;
  await a.locator('#importFile').setInputFiles({name:'fixture-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))});
  await a.locator('#importBackup').check();await a.locator('#importConfirm').fill('REPLACE');await a.locator('#importForm button[type="submit"]').click();
  await a.locator('#status').filter({hasText:'Complete financial backup imported and saved'}).waitFor({state:'attached'});assert.equal(mock.doc.data.Config.find(x=>x.key==='targetDailyAllowance').value,88);assert.equal(await a.locator('[data-action="checking"]').first().isEnabled(),true);
 });
 await check('replacement server handler (simulated deploy) does not reset data; another device reloads new state',async()=>{
  const committed=mock.sha,writes=mock.writes;api=create();await ready(b);assert.equal(mock.sha,committed);assert.equal(mock.writes,writes);assert.equal(await b.locator('#todayChecking').textContent(),'$9,999.00');
 });
 await check('missing persistence blocks app and never silently loads demo',async()=>{mock.mode='missing';await a.goto(origin);await a.locator('#content').filter({hasText:'missing or inaccessible'}).waitFor();assert.equal(await a.locator('#modeTag').textContent(),'NOT CONNECTED');assert.equal(await a.locator('#todayChecking').count(),0);mock.mode='normal';});
 assert.deepEqual(errors,[]);console.log('PASS: no uncaught browser errors; no external network; GitHub protocol mocked.');
 await ca.close();await cb.close();
}finally{await browser.close();await new Promise(r=>server.close(r));}

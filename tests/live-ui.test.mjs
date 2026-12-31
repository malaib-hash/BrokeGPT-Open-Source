import test from 'node:test';import assert from 'node:assert/strict';
import {createHandler} from '../api/pfos.js';import {createGitHubStore} from '../server/github.js';import {mockGitHub,fixture} from './helpers/mock-github.mjs';
// Actual production UI handlers and API, synthetic GitHub REST transport.
// DOM harness (not a rendered browser). Two independent client module instances.
test('shared startup, autosave, refresh/new session, stale and failed writes, import, read-only failure',async()=>{
 const mock=mockGitHub();const cfg={owner:'owner',repo:'private-repo',token:'fake-server-secret',origin:'https://test.invalid',branch:'finance-data',writable:true};
 let handler=createHandler({getConfig:()=>cfg,makeStore:c=>createGitHubStore(c,mock.fetch)});
 const OriginalFormData=globalThis.FormData,OriginalFetch=globalThis.fetch;
 let elements,selectors,localWrites=0;
 function el(){return {innerHTML:'',textContent:'',value:'',style:{},dataset:{},disabled:false,open:false,events:new Map(),classList:{toggle(){}},addEventListener(n,fn){this.events.set(n,fn)},focus(){},showModal(){this.open=true},close(){this.open=false}}}
 function context(){elements=new Map();selectors=new Map();const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id)};globalThis.document={getElementById:get,querySelector:s=>{if(!selectors.has(s))selectors.set(s,el());return selectors.get(s)},querySelectorAll:()=>[]};globalThis.window={location:{protocol:'https:'},scrollTo(){},addEventListener(){}};return get;}
 globalThis.localStorage={getItem:()=>{throw Error('No local storage reads for live record')},setItem:()=>{localWrites++},removeItem:()=>{localWrites++}};
 globalThis.FormData=class {constructor(form){return new Map(Object.entries(form.mockValues))}};
 globalThis.fetch=async(url,options={})=>{const result={};await handler({method:options.method||'GET',url,body:options.body,headers:{origin:cfg.origin,'content-type':'application/json','sec-fetch-site':'same-origin'}},{setHeader(){},end(x){result.body=x;result.status=this.statusCode}});return new Response(result.body,{status:result.status,headers:{'content-type':'application/json'}});};
 const wait=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5))}throw Error('Timed out waiting for UI state')};
 try{
  let get=context();await import('../public/app.js?liveA');await wait(()=>get('modeTag').textContent==='SHARED DATA');
  assert.match(get('content').innerHTML,/id="todayChecking">\$8,420\.00/);assert.equal(get('status').innerHTML,'');assert.equal(get('syncStatusText').textContent,'Shared records loaded.');assert.equal(get('modeTag').dataset.state,'synced');
  const click=(selector,dataset)=>get('content').events.get('click')({target:{closest:s=>s===selector?{dataset}:null}});
  const submit=async values=>get('dialogForm').events.get('submit')({preventDefault(){},target:{mockValues:values}});
  click('[data-action]',{action:'checking'});await submit({balance:'9000'});assert.equal(get('dialog').open,false);assert.match(get('status').innerHTML,/Changes saved/);assert.equal(mock.doc.data.Accounts[0].currentBalance,9000);
  await get('refresh').onclick();assert.match(get('content').innerHTML,/id="todayChecking">\$9,000\.00/);assert.equal(get('status').innerHTML,'');assert.equal(get('syncStatusText').textContent,'Shared records refreshed.');
  // Failure retains the actual modal and state; no success until acknowledged.
  mock.mode='fail';click('[data-action]',{action:'checking'});await submit({balance:'9999'});assert.equal(get('dialog').open,true);assert.match(get('dialogError').textContent,/not confirmed/);assert.equal(mock.doc.data.Accounts[0].currentBalance,9000);
  mock.mode='normal';await submit({balance:'9999'});assert.equal(mock.doc.data.Accounts[0].currentBalance,9999);
  const external=mock.doc;external.data.Accounts[0].currentBalance=8123;mock.externalChange(external);
  click('[data-action]',{action:'checking'});await submit({balance:'10'});assert.equal(get('dialog').open,true);assert.match(get('dialogError').textContent,/Records changed/);assert.equal(mock.doc.data.Accounts[0].currentBalance,8123);get('cancel').onclick();
  await get('refresh').onclick();assert.match(get('content').innerHTML,/id="todayChecking">\$8,123\.00/);
  const before=mock.writes;handler=createHandler({getConfig:()=>cfg,makeStore:c=>createGitHubStore(c,mock.fetch)});
  get=context();await import('../public/app.js?liveB');await wait(()=>get('modeTag').textContent==='SHARED DATA');assert.match(get('content').innerHTML,/id="todayChecking">\$8,123\.00/);assert.equal(mock.writes,before);
  // Actual UI action handlers through the production API and synthetic GitHub transport.
  const nav=page=>get('nav').events.get('click')({target:{closest:s=>s==='[data-page]'?{dataset:{page}}:null}});
  nav('budget');assert.doesNotMatch(get('content').innerHTML,/data-budget-toggle=/);assert.match(get('content').innerHTML,/draft-bar is-clean/);
  const change=(draft,id,field,value)=>get('content').events.get('input')({target:{dataset:{draft,id,field},value}});
  const beforeBudget=mock.writes;click('[data-budget-edit]',{budgetEdit:'plan'});assert.match(get('content').innerHTML,/data-budget-add="plan"/);
  click('[data-budget-add]',{budgetAdd:'plan'});const planDraftId=get('content').innerHTML.match(/data-draft="newPlan" data-id="([^"]+)"/)[1];
  change('newPlan',planDraftId,'name','Browser synthetic');change('newPlan',planDraftId,'monthlyAmount','25');change('plan','plan_rent','name','Renamed rent');
  click('[data-budget-toggle]',{budgetToggle:'plan',id:'plan_utilities'});assert.match(get('content').innerHTML,/Removed lines/);
  click('[data-budget-edit]',{budgetEdit:'policy'});change('policy','policy_travel','name','Vacation');
  click('[data-budget-toggle]',{budgetToggle:'policy',id:'policy_taxes'});
  click('[data-budget-add]',{budgetAdd:'policy'});const policyDraftId=get('content').innerHTML.match(/data-draft="newPolicy" data-id="([^"]+)"/)[1];
  change('newPolicy',policyDraftId,'name','New policy');change('newPolicy',policyDraftId,'amount','15');change('newPolicy',policyDraftId,'destinationAccountId','bucket_travel');
  assert.equal(mock.writes,beforeBudget);click('[data-save-draft]',{saveDraft:'budget'});await wait(()=>mock.writes===beforeBudget+1&&get('status').innerHTML.includes('budget changes saved'));
  assert.equal(mock.doc.data.PlanItems.find(r=>r.id==='plan_rent').name,'Renamed rent');assert.equal(mock.doc.data.PlanItems.find(r=>r.id==='plan_utilities').isActive,false);
  assert.equal(mock.doc.data.FundingPolicies.find(r=>r.id==='policy_travel').name,'Vacation');assert.equal(mock.doc.data.FundingPolicies.find(r=>r.id==='policy_taxes').isActive,false);
  assert.ok(mock.doc.data.PlanItems.some(r=>r.name==='Browser synthetic'));assert.ok(mock.doc.data.FundingPolicies.some(r=>r.name==='New policy'));
  nav('today');click('[data-action]',{action:'recordRefund'});await submit({amount:'45',notes:'Rollover reimbursement'});
  const keep=structuredClone(mock.doc.data.CategoryAdjustments.filter(r=>['refund','reimbursement'].includes(r.adjustment_type)));
  nav('budget');click('[data-action]',{action:'reset'});assert.match(get('dialogFields').innerHTML,/reimbursements/);await submit({confirm:'RESET'});
  assert.deepEqual(mock.doc.data.CategoryAdjustments.filter(r=>['refund','reimbursement'].includes(r.adjustment_type)),keep);
  await get('refresh').onclick();assert.match(get('content').innerHTML,/Browser synthetic/);assert.match(get('content').innerHTML,/Vacation/);
  nav('adjust');assert.match(get('content').innerHTML,/Rollover reimbursement/);
  // Real UI import handler through API; explicit file and checkbox. Confirm buttons enabled afterwards.
  get('switchMode').onclick();assert.match(get('content').innerHTML,/Import and replace records/);
  const doc=mock.doc;doc.data.Config.find(x=>x.key==='targetDailyAllowance').value=99;
  get('importFile').files=[{size:JSON.stringify(doc).length,text:async()=>JSON.stringify(doc)}];get('importBackup').checked=true;get('importConfirm').value='REPLACE';
  get('content').events.get('submit')({target:{id:'importForm',elements:[]},preventDefault(){}});await wait(()=>get('status').innerHTML.includes('Complete financial backup imported'));
  assert.equal(mock.doc.data.Config.find(x=>x.key==='targetDailyAllowance').value,99);assert.doesNotMatch(get('content').innerHTML,/data-action="checking" disabled/);
  mock.mode='missing';get=context();await import('../public/app.js?liveC');await wait(()=>get('content').innerHTML.includes('missing or inaccessible'));assert.equal(get('modeTag').textContent,'NOT CONNECTED');assert.doesNotMatch(get('content').innerHTML,/todayChecking/);assert.equal(localWrites,0);
 }finally{globalThis.fetch=OriginalFetch;globalThis.FormData=OriginalFormData;delete globalThis.document;delete globalThis.window;delete globalThis.localStorage}
});

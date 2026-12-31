import test from 'node:test';import assert from 'node:assert/strict';
// Minimal DOM event harness exercises real render and interaction handlers.
// This is not a visual/browser layout test.
test('Today quick actions, simple reimbursement, and one-save Accounts; Adjust and Budget retain batch editing',async()=>{
 const elements=new Map(),selectorElements=new Map(),storage=new Map(),OriginalFormData=globalThis.FormData;
 function element(){return {innerHTML:'',textContent:'',value:'',style:{},dataset:{},disabled:false,open:false,events:new Map(),classList:{toggle(){}},addEventListener(name,fn){this.events.set(name,fn)},focus(){},showModal(){this.open=true},close(){this.open=false}}}
 const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)};
 const query=s=>{if(!selectorElements.has(s))selectorElements.set(s,element());return selectorElements.get(s)};
 globalThis.document={getElementById:get,querySelector:query,querySelectorAll:()=>[]};globalThis.window={location:{protocol:'file:'},scrollTo(){}};
 globalThis.localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 globalThis.FormData=class {constructor(form){return new Map(Object.entries(form.mockValues))}};
 await import('../public/app.js');
 const html=()=>get('content').innerHTML,click=(selector,dataset)=>get('content').events.get('click')({target:{closest:s=>s===selector?{dataset}:null}});
 const input=(draft,id,field,value)=>get('content').events.get('input')({target:{dataset:{draft,id,field},value}});
 const nav=page=>get('nav').events.get('click')({target:{closest:s=>s==='[data-page]'?{dataset:{page}}:null}});
 const modalInput=(id,value)=>{get(id).value=value;get('dialogFields').events.get('input')({target:get(id)})};
 const submit=async values=>{await get('dialogForm').events.get('submit')({preventDefault(){},target:{mockValues:values}})};
 assert.match(html(),/finance-instrument/);assert.match(html(),/Pending obligations/);assert.equal((html().match(/popovertarget="info-/g)||[]).length,11);assert.match(html(),/instrument-amount allowance-(above|below|equal)/);assert.match(html(),/Checking account/);assert.match(html(),/id="todayChecking"/);
 assert.doesNotMatch(html(),/cashflow-instrument/);assert.match(html(),/Your money journey/);assert.ok(html().indexOf('Checking account')<html().indexOf('About Cash position'));assert.equal((html().match(/>Available to spend /g)||[]).length,1);assert.match(html(),/journey-in/);
 assert.ok(html().indexOf("Refunds \& reimbursements")<html().indexOf("Available to spend"));assert.match(html(),/journey-final/);assert.match(html(),/journey-equation/);
 click('[data-action]',{action:'recordSpend'});
 assert.equal(get('dialog').open,true);assert.equal(get('pageTitle').textContent,'Today');assert.equal(get('dialogTitle').textContent,'Record spending');
 modalInput('f_id','plan_groceries');modalInput('f_amount','100');
 assert.match(get('quickSpendPreview').innerHTML,/\$155\.00/);
 await submit({id:'plan_groceries',amount:'100',notes:'Market'});
 assert.equal(get('dialog').open,false);assert.equal(get('pageTitle').textContent,'Today');
 let d=JSON.parse(storage.get('brokegpt-template-demo-v1'));assert.equal(d.CategoryAdjustments.at(-1).amount,100);assert.equal(d.CategoryAdjustments.at(-1).notes,'Market');
 assert.match(get('status').innerHTML,/\$155\.00 remaining/);
 assert.doesNotMatch(html(),/data-action="recordSpend" disabled/);

 click('[data-action]',{action:'recordRefund'});assert.equal(get('dialog').open,true);assert.equal(get('pageTitle').textContent,'Today');assert.equal(get('dialogTitle').textContent,'Log reimbursement');
 assert.doesNotMatch(get('dialogFields').innerHTML,/name="(?:kind|category|date|adjustment_type)"/);
 assert.match(get('dialogFields').innerHTML,/name="amount"/);assert.match(get('dialogFields').innerHTML,/name="notes"/);
 const beforeReimbursement=storage.get('brokegpt-template-demo-v1');
 await submit({amount:'-25',notes:'Invalid'});assert.match(get('dialogError').textContent,/positive reimbursement/);assert.equal(storage.get('brokegpt-template-demo-v1'),beforeReimbursement);
 await submit({amount:'60',notes:'  '});assert.match(get('dialogError').textContent,/note is required/i);assert.equal(storage.get('brokegpt-template-demo-v1'),beforeReimbursement);
 modalInput('f_amount','60');assert.match(get('quickRefundPreview').innerHTML,/Available after reimbursement/);
 await submit({amount:'60',notes:'Reimbursement'});
 d=JSON.parse(storage.get('brokegpt-template-demo-v1'));assert.equal(d.CategoryAdjustments.at(-1).amount,60);assert.equal(d.CategoryAdjustments.at(-1).adjustment_type,'reimbursement');assert.equal(d.CategoryAdjustments.at(-1).category,'Expense');assert.equal(get('pageTitle').textContent,'Today');assert.equal(get('dialog').open,false);
 click('[data-action]',{action:'recordSpend'});get('cancel').onclick();assert.equal(get('dialog').open,false);assert.equal(get('pageTitle').textContent,'Today');

 nav('adjust');assert.match(html(),/class="refund-edit"><input class="inline-text"/);assert.doesNotMatch(html(),/class="refund-edit"><div><strong>/);assert.match(html(),/Note \(required\)/);assert.match(html(),/Record spending/);assert.match(html(),/data-draft="spend"/);
 input('spend','plan_groceries','amount','100');assert.equal(query('[data-spend-rem="2"] strong').innerHTML,'$55.00');assert.equal(get('adjustSave').disabled,false);
 input('spend','plan_transport','amount','25');assert.match(get('adjustDraftInfo').textContent,/2 pending changes/);
 click('[data-save-draft]',{saveDraft:'adjust'});
 d=JSON.parse(storage.get('brokegpt-template-demo-v1'));assert.deepEqual(d.CategoryAdjustments.slice(-2).map(r=>[r.plan_item_id,r.amount,r.adjustment_type]),[['plan_groceries',100,'spend'],['plan_transport',25,'spend']]);
 assert.match(get('status').innerHTML,/2 changes recorded/);

 nav('budget');assert.match(html(),/Master budget/);assert.match(html(),/data-draft="plan"/);assert.match(html(),/master-plan-header"><span>Category<\/span><span>Budget<\/span><span>Remaining/);assert.match(html(),/master-spent/);assert.doesNotMatch(html(),/class="master-recorded"/);
 input('plan','plan_groceries','monthlyAmount','900');assert.equal(query('[data-budget-rem="2"] strong').innerHTML,'$305.00');
 input('policy','policy_travel','amount','350');assert.match(get('budgetDraftInfo').textContent,/2 unsaved budget changes/);
 click('[data-save-draft]',{saveDraft:'budget'});
 const d2=JSON.parse(storage.get('brokegpt-template-demo-v1'));assert.equal(d2.PlanItems.find(r=>r.id==='plan_groceries').monthlyAmount,900);assert.equal(d2.FundingPolicies.find(r=>r.id==='policy_travel').amount,350);assert.equal(d2.CategoryAdjustments.length,d.CategoryAdjustments.length);
 nav('adjust');assert.match(html(),/\$305\.00/);assert.equal(get('adjustSave').disabled,true);
 // Check the chart's actual sign semantics, including a positive net refund and negative cash.
 nav('today');click('[data-action]',{action:'recordRefund'});
 await submit({amount:'1000',notes:'Positive net refund fixture'});
 assert.match(html(),/journey-in/);
 click('[data-action]',{action:'checking'});await submit({balance:'-100'});
 assert.match(html(),/journey-balance/);
 assert.match(html(),/class="amount-negative" *>-\$/);
 // One batch account reconciliation includes checking, savings, and card balances.
 assert.match(html(),/data-action="checking"[^>]*>Update ↗/);
 assert.match(html(),/transaction-button paycheck-button/);assert.match(html(),/transaction-button move-button/);
 nav('accounts');assert.match(html(),/Save balances/);assert.match(html(),/data-draft="accountBalance"/);assert.match(html(),/data-draft="cardBalance"/);assert.doesNotMatch(html(),/data-action="account"/);
 const beforeBalances=storage.get('brokegpt-template-demo-v1');
 input('accountBalance','acct_checking_primary','currentBalance','9000');
 input('accountBalance','bucket_travel','currentBalance','4000');
 input('cardBalance','cc_1','current_balance','1200');
 assert.equal(get('accountsDraftInfo').textContent,'3 unsaved balance changes');
 assert.equal(get('accountsSave').disabled,false);
 assert.equal(storage.get('brokegpt-template-demo-v1'),beforeBalances);
 input('cardBalance','cc_1','current_balance','');assert.equal(get('accountsSave').disabled,true);
 input('cardBalance','cc_1','current_balance','1200');assert.equal(get('accountsSave').disabled,false);
 nav('today');click('[data-action]',{action:'checking'});assert.equal(get('dialog').open,false);assert.match(get('status').innerHTML,/unsaved Accounts/);
 nav('accounts');click('[data-save-draft]',{saveDraft:'accounts'});
 const saved=JSON.parse(storage.get('brokegpt-template-demo-v1'));
 assert.equal(saved.Accounts.find(x=>x.id==='acct_checking_primary').currentBalance,9000);
 assert.equal(saved.Accounts.find(x=>x.id==='bucket_travel').currentBalance,4000);
 assert.equal(saved.CreditCards.find(x=>x.card_id==='cc_1').current_balance,1200);
 assert.equal(saved.CreditCards.find(x=>x.card_id==='cc_2').current_balance,665);
 assert.match(get('status').innerHTML,/3 balances saved/);
 assert.equal(get('accountsSave').disabled,true);
 nav('today');assert.match(html(),/id="todayChecking">\$9,000\.00/);


 globalThis.FormData=OriginalFormData;delete globalThis.document;delete globalThis.window;delete globalThis.localStorage;
});

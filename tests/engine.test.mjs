import test from 'node:test';import assert from 'node:assert/strict';import {demoData} from '../public/lib/demo.js';import {project,transact,simulate,waterfall,dateParts,SCHEMA,previewSpending,previewMasterBudget,previewAccountBalances} from '../public/lib/engine.js';import {serialize,FORMAT} from '../server/database.js';
const date=new Date('2026-12-30T20:00:00Z');const tx=(d,a,i)=>transact(d,a,i,date);const fresh=()=>demoData();
test('legacy dashboard values reconcile and savings excluded',()=>{const t=project(fresh(),date).today;assert.equal(t.cashPosition,6045);assert.equal(t.remainingObligations,2560);assert.equal(t.totalRefundReimbursements,640);assert.equal(t.availableCash,4125);assert.equal(t.daysRemaining,2);assert.equal(t.dailyAllowance,2062.5);assert.equal(t.savingsAccountTotal,40120);});
test('signed negative ledger adjustment reconciles the waterfall',()=>{const data=fresh();data.Accounts[0].currentBalance=2000;data.CreditCards=[{current_balance:1100}];data.PlanItems=[];data.MonthlyPlanStatus=[{remainingAmount:200,status:'open'}];data.CategoryAdjustments=[{amount:-500,adjustment_type:'refund'}];const t=project(data,date).today;assert.equal(t.availableCash,200);assert.equal(t.cashPosition,900);assert.equal(t.dailyAllowance,100);assert.equal(waterfall(t).at(-1).value,200);assert.equal(waterfall(t).find(x=>x.label==='Refunds / reimbursements').value,-500)});
test('checking update changes balance, event and derived cash without touching source',()=>{const d=fresh(),r=tx(d,'checking',{balance:9000});assert.equal(r.state.today.checkingBalance,9000);assert.equal(r.state.today.availableCash,4705);assert.equal(d.Accounts[0].currentBalance,8420);assert.equal(r.operations.length,2)});
test('card update all-or-nothing on invalid card',()=>{const d=fresh();assert.throws(()=>tx(d,'cards',{cards:[{card_id:'cc_1',current_balance:200},{card_id:'no',current_balance:7}]}));assert.equal(d.CreditCards[0].current_balance,1450);const r=tx(d,'cards',{cards:[{card_id:'cc_1',current_balance:200}]});assert.equal(r.state.today.totalCardLiabilities,1125)});
test('reduce category frees remaining obligations',()=>{const d=fresh(),r=tx(d,'remaining',{id:'plan_rent',remaining:900});assert.equal(r.state.today.availableCash,4325);assert.equal(r.state.plans[0].remainingAmount,900);assert.throws(()=>tx(d,'remaining',{id:'plan_rent',remaining:1200}));});
test('signed refund and edit adjust current cash',()=>{const d=fresh(),r=tx(d,'refund',{category:'Expense',amount:100,adjustment_type:'refund',notes:'return'});assert.equal(r.state.today.availableCash,4225);const id=r.state.refunds.at(-1).adjustment_id;const s=tx(r.data,'editRefund',{id,amount:-100,notes:'test'});assert.equal(s.state.today.availableCash,4025)});
test('savings move conserves balances and prevents overdraft',()=>{const d=fresh(),r=tx(d,'move',{from:'bucket_travel',to:'bucket_emergency_savings',amount:123.45});assert.equal(r.state.today.savingsAccountTotal,project(d,date).today.savingsAccountTotal);assert.equal(r.state.accounts.find(x=>x.id==='bucket_travel').currentBalance,3516.55);assert.equal(r.data.FundingLedger.length,1);assert.throws(()=>tx(d,'move',{from:'bucket_travel',to:'bucket_emergency_savings',amount:99999}));assert.throws(()=>tx(d,'move',{from:'acct_checking_primary',to:'bucket_travel',amount:1}));});
test('midmonth paycheck allocation and reserve sweep preserve legacy checking semantics',()=>{const d=fresh(),r=tx(d,'paycheck',{amount:2000,paycheckType:'mid_month_paycheck',date:'2026-12-15'});assert.equal(r.result.fundingRun.allocatedAmount,2000);assert.equal(r.result.fundingRun.remainderAmount,650);assert.equal(r.state.today.checkingBalance,8420);assert.equal(r.state.today.savingsAccountTotal,42120);assert.equal(r.data.FundingLedger.length,5);assert.equal(r.data.Paychecks.length,1);assert.equal(r.data.FundingRuns.length,1)});
test('paycheck shortfall truncates next priority',()=>{const r=tx(fresh(),'paycheck',{amount:400,paycheckType:'mid_month_paycheck'});assert.deepEqual(r.result.fundingRun.allocations.map(x=>x.amount),[300,100]);assert.equal(r.result.fundingRun.remainderAmount,0)});
test('endmonth paycheck no matching fixed policies goes to reserve',()=>{const r=tx(fresh(),'paycheck',{amount:400,paycheckType:'end_month_paycheck'});assert.equal(r.result.fundingRun.allocations[0].destinationAccountId,'bucket_monthly_reserve');assert.equal(r.result.fundingRun.remainderAmount,400)});
test('cap contribution calculations',()=>{const r=tx(fresh(),'contribution',{id:'contrib_401k',per_paycheck:1000,ytd_amount:21000,annual_cap:24000});const c=r.state.contributions.find(x=>x.tracker_id==='contrib_401k');assert.equal(c.paychecks_left,3);assert.equal(c.months_left,2)});
test('budget income frequency and 31-day legacy baseline',()=>{const d=fresh(),b=project(d,date).budget;assert.equal(b.netIncome,12150);assert.equal(b.funding,1350);assert.equal(b.daysInMonth,31);const r=tx(d,'budget',{id:'budget_income_1',label:'Primary',amount:4000,frequency:'monthly'});assert.equal(r.state.budget.netIncome,8550);assert.equal(r.state.budget.dailySpendBaseline,Math.round(r.state.budget.leftToSpend/31*100)/100)});
test('simulation nonmutating',()=>{const d=fresh(),p=project(d,date),s=simulate(p,100,310);assert.equal(s.expenseScenarioDaily,p.today.dailyAllowance-50);assert.equal(s.incomeScenarioDaily,p.budget.dailySpendBaseline+10);assert.equal(project(d,date).today.availableCash,p.today.availableCash)});
test('monthly reset protects refunds AND reimbursements and toll/work, requires confirmation',()=>{const d=fresh();d.CategoryAdjustments.push({__row:20,plan_item_id:'plan_toll',adjustment_type:'correction'},{__row:21,plan_item_id:'',adjustment_type:'reimbursement'});assert.throws(()=>tx(d,'reset',{confirm:'yes'}));const r=tx(d,'reset',{confirm:'RESET'});assert.equal(r.data.CategoryAdjustments.length,3);assert.ok(r.operations.every(x=>x.kind==='delete'));assert.ok(r.operations.every((x,i,a)=>!i||a[i-1].row>x.row))});
test('JSON serialization preserves literal text and numeric balance without formula evaluation',()=>{const d=fresh(),r=tx(d,'account',{id:'acct_checking_primary',name:'=1+1',currentBalance:4});const {bytes}=serialize({format:FORMAT,data:r.data},{allowDemo:true});const parsed=JSON.parse(bytes);assert.equal(parsed.data.Accounts[0].name,'=1+1');assert.equal(parsed.data.Accounts[0].currentBalance,4);assert.equal(parsed.data.Accounts[0].__row,2)});
test('timezone and year-end date boundary',()=>{assert.equal(dateParts(new Date('2026-12-31T02:00:00Z'),'America/Los_Angeles').date,'2026-12-30');assert.equal(dateParts(new Date('2028-02-28T20:00:00Z'),'America/Los_Angeles').remaining,2)});

test('waterfall drops intermediate cash-position row and reconciles all signed steps',()=>{
 const t=project(fresh(),date).today,w=waterfall(t);
 assert.deepEqual(w.map(x=>x.label),['Checking','Cards','Obligations','Refunds / reimbursements','Available cash']);
 assert.equal(w.slice(0,-1).reduce((sum,x)=>sum+x.value,0),w.at(-1).value);
});
test('groceries example: $900 budget, record $100 once, $800 remains without debiting cards or checking',()=>{
 const d=fresh(),g=d.PlanItems.find(x=>x.id==='plan_groceries');g.monthlyAmount=900;d.CategoryAdjustments=d.CategoryAdjustments.filter(x=>x.plan_item_id!==g.id);
 const before=project(d,date),r=tx(d,'adjustBatch',{spends:[{id:g.id,amount:100}]});
 const p=r.state.plans.find(x=>x.id===g.id);
 assert.equal(p.spentAmount,100);assert.equal(p.remainingAmount,800);assert.equal(p.monthlyAmount,900);
 assert.equal(r.state.today.checkingBalance,before.today.checkingBalance);assert.equal(r.state.today.totalCardLiabilities,before.today.totalCardLiabilities);
 assert.equal(r.data.CategoryAdjustments.at(-1).adjustment_type,'spend');assert.equal(r.data.CategoryAdjustments.at(-1).amount,100);
 assert.equal(d.CategoryAdjustments.filter(x=>x.plan_item_id===g.id).length,0);
});
test('batch spending records each positive expense; repeated entries add to ledger',()=>{
 const d=fresh(),r=tx(d,'adjustBatch',{spends:[{id:'plan_groceries',amount:100},{id:'plan_transport',amount:25.50}]});
 assert.equal(r.result.spendingRecorded,125.50);assert.equal(r.operations.length,2);
 const r2=tx(r.data,'adjustBatch',{spends:[{id:'plan_groceries',amount:50}]});
 assert.equal(r2.state.plans.find(x=>x.id==='plan_groceries').spentAmount,545);
 assert.equal(r2.state.plans.find(x=>x.id==='plan_groceries').remainingAmount,105);
});
test('overspend preserves actual ledger entry, zero remaining and explicit overage',()=>{
 const r=tx(fresh(),'adjustBatch',{spends:[{id:'plan_groceries',amount:300}]});
 const p=r.state.plans.find(x=>x.id==='plan_groceries');
 assert.equal(p.spentAmount,695);assert.equal(p.remainingAmount,0);assert.equal(p.overBudgetAmount,45);assert.equal(r.data.CategoryAdjustments.at(-1).amount,300);
});
test('adjustment batch atomic validation: invalid or duplicate spend leaves original unchanged',()=>{
 const d=fresh(),old=structuredClone(d);
 assert.throws(()=>tx(d,'adjustBatch',{spends:[{id:'plan_groceries',amount:100},{id:'plan_transport',amount:-2}]}));
 assert.throws(()=>tx(d,'adjustBatch',{spends:[{id:'plan_groceries',amount:100},{id:'plan_groceries',amount:5}]}));
 assert.throws(()=>tx(d,'adjustBatch',{spends:[{id:'plan_groceries',amount:100}],newRefunds:[{category:'',amount:4,adjustment_type:'refund'}]}));
 assert.deepEqual(d,old);
});
test('single adjustment batch can combine spending, signed refund edit and new refund',()=>{
 const d=fresh(),r=tx(d,'adjustBatch',{spends:[{id:'plan_groceries',amount:100}],refunds:[{id:'demo_refund',amount:-500,notes:'amended'}],newRefunds:[{category:'Expense',amount:50,notes:'return',adjustment_type:'reimbursement'}]});
 assert.equal(r.result.adjustmentCount,3);assert.equal(r.state.today.totalRefundReimbursements,-450);assert.equal(r.state.plans.find(x=>x.id==='plan_groceries').remainingAmount,155);
});
test('master budget updates plan, income and funding in a single transaction without changing recorded expenses',()=>{
 const d=fresh(),old=structuredClone(d.CategoryAdjustments),r=tx(d,'masterBudget',{plans:[{id:'plan_groceries',monthlyAmount:900}],income:[{id:'budget_income_1',amount:4200,frequency:'bimonthly'}],policies:[{id:'policy_travel',amount:350}]});
 assert.equal(r.result.budgetChangeCount,3);assert.equal(r.operations.length,3);assert.deepEqual(r.data.CategoryAdjustments,old);
 const g=r.state.plans.find(x=>x.id==='plan_groceries');assert.equal(g.monthlyAmount,900);assert.equal(g.spentAmount,395);assert.equal(g.remainingAmount,505);
 assert.equal(r.state.budget.netIncome,12950);assert.equal(r.state.budget.funding,1400);assert.equal(r.state.budget.leftToSpend,7020);
});
test('master plan exposes nonrequired items but their amounts do not change allowance baseline',()=>{
 const d=fresh();d.PlanItems.push({__row:50,id:'extra',name:'Optional',monthlyAmount:123,isActive:true,isRequiredForAllowance:false});
 const before=project(d,date),r=tx(d,'masterBudget',{plans:[{id:'extra',monthlyAmount:300}]});
 assert.equal(r.state.masterPlanItems.find(x=>x.id==='extra').monthlyAmount,300);
 assert.equal(r.state.plans.some(x=>x.id==='extra'),false);assert.equal(r.state.budget.requiredPlanItems,before.budget.requiredPlanItems);
});
test('master budget validation rejects invalid funds or fixed edits to automatic sweep',()=>{
 const d=fresh(),old=structuredClone(d);
 assert.throws(()=>tx(d,'masterBudget',{plans:[{id:'plan_groceries',monthlyAmount:-1}]}));
 assert.throws(()=>tx(d,'masterBudget',{income:[{id:'budget_income_1',frequency:'weekly',amount:123}]}));
 assert.throws(()=>tx(d,'masterBudget',{policies:[{id:'policy_monthly_reserve',amount:20}]}));
 assert.deepEqual(d,old);
});
test('inline previews exactly match committed spending and master budget calculations',()=>{
 const d=fresh(),p=project(d,date),spends=[{id:'plan_groceries',amount:100},{id:'plan_transport',amount:25}],prev=previewSpending(p,spends),r=tx(d,'adjustBatch',{spends});
 for(const pr of prev.plans){const actual=r.state.plans.find(x=>x.id===pr.id);assert.equal(pr.remainingAmount,actual.remainingAmount);assert.equal(pr.spentAmount,actual.spentAmount);}
 const input={plans:[{id:'plan_groceries',monthlyAmount:900}],income:[{id:'budget_income_1',amount:4200,frequency:'bimonthly'}],policies:[{id:'policy_travel',amount:350}]},b=previewMasterBudget(p,input),result=tx(d,'masterBudget',input).state.budget;
 for(const k of ['netIncome','funding','requiredPlanItems','monthlyAvailable','leftToSpend','dailySpendBaseline'])assert.equal(b[k],result[k],k);
});


test('one balance transaction reconciles checking, savings and credit cards, preserves other fields',()=>{
 const d=fresh();d.CreditCards[0].notes='Original note';const original=structuredClone(d);
 const input={accounts:[{id:'acct_checking_primary',currentBalance:'9000'},{id:'bucket_travel',currentBalance:4000},{id:'bucket_taxes',currentBalance:1550}],cards:[{card_id:'cc_1',current_balance:1200}]};
 const v=previewAccountBalances(project(d,date),input);assert.equal(v.changeCount,3);assert.equal(v.cashPosition,6875);assert.equal(v.savingsAccountTotal,40480);
 const r=tx(d,'accountBalances',input);assert.equal(r.result.balanceChangeCount,3);assert.equal(r.state.today.cashPosition,v.cashPosition);assert.equal(r.state.today.savingsAccountTotal,v.savingsAccountTotal);
 assert.equal(r.data.CreditCards[0].notes,'Original note');assert.equal(r.data.Accounts[1].name,d.Accounts[1].name);assert.deepEqual(d,original);
 assert.equal(r.operations.filter(x=>x.kind==='patch').length,3);assert.equal(r.data.FinancialEvents.length,1);
});
test('balance batch rejects unknown, duplicate, blank and invalid balances without partial writes',()=>{
 const d=fresh(),original=structuredClone(d);
 for(const cards of [[{card_id:'unknown',current_balance:100}],[{card_id:'cc_1',current_balance:1},{card_id:'cc_1',current_balance:2}],[{card_id:'cc_1',current_balance:''}],[{card_id:'cc_1',current_balance:'oops'}],[{card_id:'cc_1',current_balance:' '}],[{card_id:'cc_1',current_balance:1e308}]])assert.throws(()=>tx(d,'accountBalances',{accounts:[{id:'acct_checking_primary',currentBalance:9000}],cards}));
 assert.deepEqual(d,original);assert.throws(()=>tx(d,'accountBalances',{accounts:[{id:'acct_checking_primary',currentBalance:8420}]}),/No changed balances/);
});

test('refund note required on new and edited rows; legacy blanks untouched; valid arithmetic unchanged',()=>{
 const d=fresh();const before=structuredClone(d);const id=d.CategoryAdjustments.find(r=>r.adjustment_id==='demo_refund').adjustment_id;
 for(const notes of [undefined,'','  ',{},null]){
  for(const [action,input] of [['refund',{category:'Expense',amount:1,notes}],['editRefund',{id,amount:1,notes}],['adjustBatch',{refunds:[{id,amount:1,notes}]}],['adjustBatch',{newRefunds:[{category:'Expense',adjustment_type:'reimbursement',amount:1,notes}]}]])assert.throws(()=>tx(d,action,input),/note is required/i);
 }
 assert.deepEqual(d,before);const legacy=structuredClone(d);legacy.CategoryAdjustments.find(r=>r.adjustment_id===id).notes='';
 assert.equal(project(legacy,date).today.availableCash,project(d,date).today.availableCash);
 const r=tx(legacy,'checking',{balance:11111});assert.equal(r.data.CategoryAdjustments.find(x=>x.adjustment_id===id).notes,'');
 const a=tx(d,'refund',{category:'Expense',amount:100,notes:'  return  '});assert.equal(a.state.refunds.at(-1).notes,'return');assert.equal(a.state.today.availableCash-project(d,date).today.availableCash,100);
});


test('rollover retains exact signed refund and reimbursement records, case/whitespace variants, toll/work',()=>{
 const d=fresh(); d.CategoryAdjustments.push({__row:40,adjustment_id:'r1',adjustment_type:' Reimbursement ',amount:-31.07,notes:'Loan'},
 {__row:41,adjustment_id:'r2',adjustment_type:'REFUND',amount:24.18,notes:'Credit'},
 {__row:42,adjustment_id:'r3',adjustment_type:'reimbursement',amount:12,notes:'Return'},
 {__row:43,adjustment_id:'t1',plan_item_id:'plan_work',adjustment_type:'correction',amount:20});
 const keep=d.CategoryAdjustments.filter(x=>['refund','reimbursement'].includes(String(x.adjustment_type).trim().toLowerCase())||x.plan_item_id==='plan_work');
 const before=structuredClone(d),r=tx(d,'reset',{confirm:'RESET'});
 assert.deepEqual(d,before);assert.deepEqual(r.data.CategoryAdjustments,keep);assert.equal(r.state.today.totalRefundReimbursements,project(d,date).today.totalRefundReimbursements);
 for(const k of Object.keys(d).filter(k=>k!=='CategoryAdjustments'))assert.deepEqual(r.data[k],d[k],k);
 assert.deepEqual(tx(r.data,'reset',{confirm:'RESET'}).data,r.data);
});
test('rename fixed and reserve policies without changing identity, allocation or ledger history',()=>{
 let d=fresh();const before=project(d,date).budget;
 const first=tx(d,'renamePolicy',{id:'policy_travel',name:'  Holidays  '});d=first.data;
 d=tx(d,'renamePolicy',{id:'policy_monthly_reserve',name:'Reserve surplus'}).data;
 assert.deepEqual(project(d,date).budget,before);assert.equal(d.FundingPolicies[0].name,'Holidays');
 const base=tx(fresh(),'paycheck',{amount:2000,paycheckType:'mid_month_paycheck'}),out=tx(d,'paycheck',{amount:2000,paycheckType:'mid_month_paycheck'});
 assert.deepEqual(base.result.fundingRun.allocations.map(({policyName,...x})=>x),out.result.fundingRun.allocations.map(({policyName,...x})=>x));
 assert.equal(out.result.fundingRun.allocations.at(-1).policyName,'Reserve surplus');
 assert.throws(()=>tx(d,'renamePolicy',{id:'policy_travel',name:' '}));assert.throws(()=>tx(d,'renamePolicy',{id:'bad',name:'New'}));
});
test('add rename remove and restore budget line, keep original history and exact allowance math',()=>{
 const d=fresh(),b=project(d,date),r=tx(d,'addPlanItem',{name:'New line',monthlyAmount:123.45,required:'yes'}),id=r.result.id;
 assert.equal(r.state.budget.requiredPlanItems,b.budget.requiredPlanItems+123.45);
 assert.equal(r.state.today.remainingObligations,b.today.remainingObligations+123.45);
 const sp=tx(r.data,'adjustBatch',{spends:[{id,amount:20}]});
 const renamed=tx(sp.data,'renamePlanItem',{id,name:'New label'});assert.equal(renamed.state.plans.find(x=>x.id===id).name,'New label');
 assert.deepEqual(renamed.data.CategoryAdjustments,sp.data.CategoryAdjustments);assert.equal(renamed.state.plans.find(x=>x.id===id).spentAmount,20);
 const archived=tx(renamed.data,'setPlanItemActive',{id,active:false,confirm:true});assert.equal(archived.state.plans.some(x=>x.id===id),false);assert.equal(archived.state.budget.requiredPlanItems,b.budget.requiredPlanItems);
 assert.deepEqual(archived.data.CategoryAdjustments,sp.data.CategoryAdjustments);assert.equal(archived.data.PlanItems.find(x=>x.id===id).isActive,false);
 assert.throws(()=>tx(archived.data,'adjustBatch',{spends:[{id,amount:10}]}));
 const restored=tx(archived.data,'setPlanItemActive',{id,active:true,confirm:true});assert.equal(restored.state.plans.find(x=>x.id===id).spentAmount,20);
 assert.equal(restored.state.budget.requiredPlanItems,renamed.state.budget.requiredPlanItems);
});
test('invalid line edits fail; optional line and archived monthly status preserve existing obligation contract',()=>{
 const d=fresh();d.MonthlyPlanStatus.push({__row:2,id:'s',planItemId:'plan_rent',remainingAmount:1200,status:'open'});
 const before=structuredClone(d);
 for(const [a,i] of [['addPlanItem',{name:' ',monthlyAmount:1,required:'yes'}],['addPlanItem',{name:'New',monthlyAmount:-1,required:'yes'}],['addPlanItem',{name:'New',monthlyAmount:true,required:'yes'}],['addPlanItem',{name:'New',monthlyAmount:' ',required:'yes'}],['addPlanItem',{name:'New',monthlyAmount:1,required:'maybe'}],['renamePlanItem',{id:'plan_rent',name:{}}],['setPlanItemActive',{id:'plan_rent',active:false,confirm:false}],['setPlanItemActive',{id:'plan_rent',active:'false',confirm:true}]])assert.throws(()=>tx(d,a,i));
 assert.deepEqual(d,before);
 const optional=tx(d,'addPlanItem',{name:'Optional',monthlyAmount:99,required:'no'});assert.equal(optional.state.budget.requiredPlanItems,project(d,date).budget.requiredPlanItems);
 const removed=tx(d,'setPlanItemActive',{id:'plan_rent',active:false,confirm:true});assert.deepEqual(removed.data.MonthlyPlanStatus,d.MonthlyPlanStatus);assert.equal(removed.state.today.remainingObligations,project(d,date).today.remainingObligations);
});

test('structural budget draft preview matches one atomic commit with fixed policy add/archive and history preservation',()=>{
 const d=fresh();const priorRun=tx(d,'paycheck',{amount:2000,paycheckType:'mid_month_paycheck'}).data, before=structuredClone(priorRun);
 const input={plans:[{id:'plan_groceries',name:'Food',monthlyAmount:700},{id:'plan_transport',isActive:false}],newPlans:[{id:'draft-1',name:'New expense',monthlyAmount:42,isRequiredForAllowance:true}],policies:[{id:'policy_travel',name:'Vacation'},{id:'policy_taxes',isActive:false}],newPolicies:[{id:'draft-2',name:'Future fund',amount:75,destinationAccountId:'bucket_travel',fundingSource:'end_month_paycheck'}]};
 const v=previewMasterBudget(project(priorRun,date),input),r=tx(priorRun,'masterBudget',input);
 assert.deepEqual(priorRun,before);assert.deepEqual(r.data.CategoryAdjustments,before.CategoryAdjustments);assert.deepEqual(r.data.FundingLedger,before.FundingLedger);assert.equal(r.result.budgetChangeCount,6);
 assert.equal(r.state.budget.requiredPlanItems,v.requiredPlanItems);assert.equal(r.state.budget.funding,v.funding);
 assert.equal(r.state.plans.find(x=>x.id==='plan_groceries').name,'Food');assert.equal(r.state.plans.some(x=>x.id==='plan_transport'),false);
 assert.equal(r.state.policies.some(x=>x.id==='policy_taxes'),false);
 const added=r.state.policies.find(x=>x.name==='Future fund');assert.ok(added.id.startsWith('policy_'));assert.equal(added.destinationAccountId,'bucket_travel');
 const run=tx(r.data,'paycheck',{amount:100,paycheckType:'end_month_paycheck'});assert.equal(run.result.fundingRun.allocations[0].policyId,added.id);assert.equal(run.result.fundingRun.allocations[0].amount,75);assert.equal(run.result.fundingRun.remainderAmount,25);
 const restored=tx(r.data,'masterBudget',{plans:[{id:'plan_transport',isActive:true}],policies:[{id:'policy_taxes',isActive:true}]});assert.ok(restored.state.plans.some(x=>x.id==='plan_transport'));assert.ok(restored.state.policies.some(x=>x.id==='policy_taxes'));
});
test('structural edits fail closed: invalid names or destinations, duplicate draft IDs, reserve archive, missing amounts',()=>{
 const d=fresh(),before=structuredClone(d),base={id:'draft-1',name:'New',amount:10,destinationAccountId:'bucket_travel',fundingSource:'any_paycheck'};
 for(const x of [{newPolicies:[{...base,destinationAccountId:'acct_checking_primary'}]},{newPolicies:[{...base,amount:-1}]},{newPolicies:[{...base,amount:''}]},{newPolicies:[{...base,name:'Monthly reserve'}]},{newPolicies:[{...base,fundingSource:'never'}]},{newPolicies:[base,base]},{policies:[{id:'policy_monthly_reserve',isActive:false}]},{plans:[{id:'plan_rent',name:'  '}]},{plans:[{id:'plan_rent',isActive:'false'}]},{newPlans:[{id:'draft-1',name:'New',monthlyAmount:0,isRequiredForAllowance:'yes'}]}])
  assert.throws(()=>tx(d,'masterBudget',x));assert.deepEqual(d,before);
});

test('account/card rename and zero-balance removal preserve IDs and history, with one preview parity',()=>{
 const d=fresh(),prior=tx(d,'paycheck',{amount:2000,paycheckType:'mid_month_paycheck'}).data;
 const input={accounts:[{id:'bucket_travel',name:'Vacation savings'},{id:'bucket_extra_savings',currentBalance:0,isArchived:true}],cards:[{card_id:'cc_1',card_name:'Renamed card'},{card_id:'cc_3',current_balance:0,isArchived:true}]};
 const before=structuredClone(prior),v=previewAccountBalances(project(prior,date),input),r=tx(prior,'accountBalances',input);
 assert.deepEqual(prior,before);assert.equal(r.result.balanceChangeCount,4);assert.equal(r.state.today.cashPosition,v.cashPosition);assert.equal(r.state.today.savingsAccountTotal,v.savingsAccountTotal);
 assert.equal(r.state.accounts.find(x=>x.id==='bucket_travel').name,'Vacation savings');assert.equal(r.state.cards.find(x=>x.card_id==='cc_1').card_name,'Renamed card');
 assert.equal(r.state.accounts.some(x=>x.id==='bucket_extra_savings'),false);assert.equal(r.state.cards.some(x=>x.card_id==='cc_3'),false);
 assert.equal(r.data.Accounts.find(x=>x.id==='bucket_extra_savings').isArchived,true);assert.equal(r.data.CreditCards.find(x=>x.card_id==='cc_3').isArchived,true);
 assert.deepEqual(r.data.FundingLedger,prior.FundingLedger);assert.deepEqual(r.data.FundingPolicies,prior.FundingPolicies);assert.deepEqual(r.data.CategoryAdjustments,prior.CategoryAdjustments);
 const restored=tx(r.data,'accountBalances',{accounts:[{id:'bucket_extra_savings',isArchived:false}],cards:[{card_id:'cc_3',isArchived:false}]});
 assert.equal(restored.state.accounts.find(x=>x.id==='bucket_extra_savings').currentBalance,0);assert.equal(restored.state.cards.find(x=>x.card_id==='cc_3').current_balance,0);
});
test('account removal protects balances, primary, reserve and active funding links; archived records cannot receive funds',()=>{
 const d=fresh(),before=structuredClone(d);
 for(const x of [{accounts:[{id:'bucket_extra_savings',isArchived:true}]},{cards:[{card_id:'cc_1',isArchived:true}]},{accounts:[{id:'acct_checking_primary',currentBalance:0,isArchived:true}]},{accounts:[{id:'bucket_monthly_reserve',currentBalance:0,isArchived:true}]},{accounts:[{id:'bucket_travel',currentBalance:0,isArchived:true}]},{cards:[{card_id:'cc_1',card_name:'  '}]},{cards:[{card_id:'cc_3',isArchived:'true'}]}])assert.throws(()=>tx(d,'accountBalances',x));
 assert.deepEqual(d,before);
 const archived=tx(d,'accountBalances',{accounts:[{id:'bucket_extra_savings',currentBalance:0,isArchived:true}],cards:[{card_id:'cc_3',current_balance:0,isArchived:true}]}).data;
 assert.throws(()=>tx(archived,'move',{from:'bucket_travel',to:'bucket_extra_savings',amount:1}));
 assert.throws(()=>tx(archived,'cards',{cards:[{card_id:'cc_3',current_balance:5}]}));
 assert.throws(()=>tx(archived,'accountBalances',{cards:[{card_id:'cc_3',current_balance:5}]}));
 assert.throws(()=>tx(archived,'masterBudget',{newPolicies:[{id:'draft-1',name:'Extra',amount:10,destinationAccountId:'bucket_extra_savings',fundingSource:'mid_month_paycheck'}]}));
 const linked=fresh();linked.PlanItems[0].fundingAccountId='bucket_extra_savings';assert.throws(()=>tx(linked,'accountBalances',{accounts:[{id:'bucket_extra_savings',currentBalance:0,isArchived:true}]}));
});

test('add accounts and cards, explicitly archive nonzero without falsifying balance, restore, preview math parity',()=>{
 const d=fresh(),before=structuredClone(d),p=project(d,date);
 const input={accounts:[{id:'bucket_extra_savings',isArchived:true,confirmArchivedBalance:1200}],cards:[{card_id:'cc_3',isArchived:true,confirmArchivedBalance:260}],newAccounts:[{id:'draft-1',name:'New savings',accountType:'savings',currentBalance:250},{id:'draft-2',name:'Secondary',accountType:'checking',currentBalance:900}],newCards:[{id:'draft-3',card_name:'New card',current_balance:50}]};
 const v=previewAccountBalances(p,input),r=tx(d,'accountBalances',input);assert.deepEqual(d,before);assert.equal(r.result.balanceChangeCount,5);assert.equal(r.data.Accounts.find(x=>x.id==='bucket_extra_savings').currentBalance,1200);assert.equal(r.data.CreditCards.find(x=>x.card_id==='cc_3').current_balance,260);
 assert.equal(r.state.today.savingsAccountTotal,p.today.savingsAccountTotal-1200+250);assert.equal(r.state.today.totalCardLiabilities,p.today.totalCardLiabilities-260+50);assert.equal(r.state.today.checkingBalance,p.today.checkingBalance);assert.equal(r.state.today.cashPosition,v.cashPosition);assert.equal(r.state.today.savingsAccountTotal,v.savingsAccountTotal);
 assert.ok(r.state.accounts.find(x=>x.name==='New savings').id.startsWith('acct_'));assert.ok(r.state.cards.find(x=>x.card_name==='New card').card_id.startsWith('card_'));
 const restored=tx(r.data,'accountBalances',{accounts:[{id:'bucket_extra_savings',isArchived:false}],cards:[{card_id:'cc_3',isArchived:false}]});assert.equal(restored.state.accounts.find(x=>x.id==='bucket_extra_savings').currentBalance,1200);assert.equal(restored.state.cards.find(x=>x.card_id==='cc_3').current_balance,260);
 for(const k of ['CategoryAdjustments','FundingLedger','FundingPolicies','Paychecks'])assert.deepEqual(r.data[k],d[k]);
});
test('new record invalid type, name, amount and duplicate draft ID rejected; nonzero archive requires exact consent',()=>{
 const d=fresh(),before=structuredClone(d),base={id:'draft-1',name:'New account',accountType:'savings',currentBalance:0};
 for(const x of [{newAccounts:[{...base,name:' '}]},{newAccounts:[{...base,accountType:'reserve'}]},{newAccounts:[{...base,name:'Monthly reserve'}]},{newAccounts:[{...base,currentBalance:' '}]},{newAccounts:[base,base]},{newCards:[{id:'draft-1',card_name:'New card',current_balance:''}]},{accounts:[{id:'bucket_extra_savings',isArchived:true,confirmArchivedBalance:1199}]},{accounts:[{id:'bucket_travel',isArchived:true,confirmArchivedBalance:3640}]},{cards:[{card_id:'cc_3',isArchived:true,confirmArchivedBalance:'260'}]}])assert.throws(()=>tx(d,'accountBalances',x));assert.deepEqual(d,before);
});

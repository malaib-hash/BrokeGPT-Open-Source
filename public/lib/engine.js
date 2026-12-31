/* Deterministic PFOS contracts migrated from the supplied Apps Script. No I/O. */
export const SCHEMA={
Config:'key value valueType description updatedAt',Accounts:'id name accountType role currentBalance lastBalanceUpdateAt displayOrder isActive isArchived createdAt updatedAt',CreditCards:'card_id card_name current_balance last_updated notes isArchived',PlanItems:'id name category monthlyAmount dueDay behaviorType statusRule fundingAccountId isRequiredForAllowance displayOrder isActive createdAt updatedAt',MonthlyPlanStatus:'id month planItemId expectedAmount paidAmount remainingAmount status paidDate sourceEventId notes createdAt updatedAt',CategoryAdjustments:'adjustment_id date plan_item_id category amount adjustment_type notes created_at',ContributionTrackers:'tracker_id name per_paycheck ytd_amount annual_cap paychecks_left months_left notes updated_at',BudgetInputs:'input_id label input_group amount notes updated_at',FundingPolicies:'id name destinationAccountId amount fundingSource priority isRemainderPolicy isActive createdAt updatedAt',FundingRuns:'id paycheckId runDate startingAmount allocatedAmount remainderAmount status createdAt updatedAt',FundingLedger:'id fundingRunId policyId sourceAccountId destinationAccountId amount ledgerDate status notes createdAt',Adjustments:'id item adjustmentType amount eventDate expectedResolutionDate status affectsAllowance resolvedDate notes createdAt updatedAt',Paychecks:'id receivedDate accountId grossOrNetAmount source fundingRunId status notes createdAt updatedAt',FinancialEvents:'id eventDate eventType accountId planItemId amount relatedEntityType relatedEntityId notes createdAt createdBy',Logs:'id timestamp level service action entityType entityId message payloadJson'};
for(const k of Object.keys(SCHEMA)) SCHEMA[k]=SCHEMA[k].split(' ');
export const money=v=>{const n=typeof v==='number'?v:Number(String(v??'').replace(/[$,]/g,''));return Number.isFinite(n)?n:0};
export const round=v=>Math.round((Number(v)||0)*100)/100;
const sum=(a,f)=>a.reduce((s,r)=>s+f(r),0), active=v=>v===true||v===1||String(v).toLowerCase()==='true';
const type=v=>String(v??'').trim().toLowerCase(), rows=(d,k)=>d[k]||[], config=(d,k,f)=>rows(d,'Config').find(r=>r.key===k)?.value??f;
const checking=d=>rows(d,'Accounts').find(r=>r.id===config(d,'primaryCheckingAccountId','acct_checking_primary'))||rows(d,'Accounts').find(r=>r.id==='acct_checking_primary')||rows(d,'Accounts').find(r=>r.accountType==='checking'||r.role==='operating');
const archived=r=>r?.isArchived===true;
const reserveAccount=d=>rows(d,'Accounts').find(r=>r.id==='bucket_monthly_reserve')||rows(d,'Accounts').find(r=>type(r.name)==='monthly reserve'||r.role==='reserve');
function accountRemovalBlock(d,r){
 if(r.id===checking(d)?.id||r.id==='acct_checking_primary')return 'The primary checking account cannot be removed.';
 if(r.id===reserveAccount(d)?.id||r.id==='bucket_monthly_reserve')return 'The automatic Monthly Reserve account cannot be removed.';
 if(rows(d,'FundingPolicies').some(p=>active(p.isActive)&&p.destinationAccountId===r.id))return 'Remove its active funding policy in Budget first.';
 if(rows(d,'PlanItems').some(p=>active(p.isActive)&&p.fundingAccountId===r.id))return 'Remove its linked active budget line in Budget first.';
 return null;
}
const required=d=>rows(d,'PlanItems').filter(r=>active(r.isActive)&&active(r.isRequiredForAllowance)).sort((a,b)=>money(a.displayOrder)-money(b.displayOrder));
const impact=d=>rows(d,'CategoryAdjustments').reduce((index,r)=>{if(r.plan_item_id&&!['refund','reimbursement'].includes(type(r.adjustment_type)))index[r.plan_item_id]=(index[r.plan_item_id]||0)+money(r.amount);return index},{});
export function dateParts(date=new Date(),timeZone='America/Los_Angeles'){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));const last=new Date(Date.UTC(p.year,p.month,0)).getUTCDate();return {...p,last,remaining:last-p.day+1,date:`${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}`};}
export function project(d, now=new Date()){
 const allAccounts=rows(d,'Accounts').slice().sort((a,b)=>money(a.displayOrder)-money(b.displayOrder)),allCards=rows(d,'CreditCards');
 // Archived identities remain in the ledger but cannot hide balances or referenced destinations.
 for(const r of allAccounts.filter(archived)){if(accountRemovalBlock(d,r))throw Error('Invalid archived account binding.')}
 // A deliberately archived balance is retained in master records but excluded from tracked totals.
 const accounts=allAccounts.filter(r=>!archived(r)),cards=allCards.filter(r=>!archived(r));const c=money(checking(d)?.currentBalance), savings=sum(accounts.filter(a=>type(a.accountType)!=='checking'),a=>money(a.currentBalance)), liabilities=sum(cards,r=>money(r.current_balance)), i=impact(d), statuses=rows(d,'MonthlyPlanStatus');
 const masterPlanItems=rows(d,'PlanItems').slice().sort((a,b)=>money(a.displayOrder)-money(b.displayOrder)).map(p=>{const monthlyAmount=money(p.monthlyAmount),spentAmount=round(money(i[p.id]));return {id:p.id,name:p.name,category:p.category||p.name,monthlyAmount,spentAmount,remainingAmount:round(Math.max(monthlyAmount-spentAmount,0)),overBudgetAmount:round(Math.max(spentAmount-monthlyAmount,0)),isActive:active(p.isActive),isRequiredForAllowance:active(p.isRequiredForAllowance),behaviorType:p.behaviorType||'',dueDay:p.dueDay||''}});
 const plans=masterPlanItems.filter(p=>p.isActive&&p.isRequiredForAllowance);
 const obligations=statuses.length?sum(statuses.filter(r=>!['paid','skipped'].includes(r.status)),r=>Math.max(money(r.remainingAmount)-money(i[r.planItemId]),0)):sum(plans,r=>r.remainingAmount);
 const refunds=sum(rows(d,'CategoryAdjustments').filter(r=>['refund','reimbursement'].includes(type(r.adjustment_type))),r=>money(r.amount));const pending=sum(rows(d,'Adjustments').filter(r=>r.status==='pending'&&active(r.affectsAllowance)),r=>money(r.amount));
 const calendar=dateParts(now,config(d,'timezone','America/Los_Angeles'));const available=c-liabilities-obligations+refunds+pending,target=money(config(d,'targetDailyAllowance',0)),daily=available/calendar.remaining;
 const today={primaryCheckingAccountId:checking(d)?.id??null,dailyAllowance:round(daily),targetDailyAllowance:round(target),variance:round(daily-target),daysRemaining:calendar.remaining,checkingBalance:round(c),savingsAccountTotal:round(savings),totalCardLiabilities:round(liabilities),cashPosition:round(c-liabilities),totalRefundReimbursements:round(refunds),availableCash:round(available),remainingObligations:round(obligations),obligationSource:statuses.length?'monthly_status':'plan_items',pendingAdjustmentsTotal:round(pending),lastUpdateAt:now.toISOString(),date:calendar.date};
 const masterPolicies=rows(d,'FundingPolicies').slice().sort((a,b)=>money(a.priority)-money(b.priority));
 const inputs=rows(d,'BudgetInputs').filter(r=>r.input_group==='income').map(r=>({...r,amount:money(r.amount),frequency:r.notes||'monthly'}));const income=sum(inputs,r=>r.amount*(r.frequency==='bimonthly'?2:1));const policies=rows(d,'FundingPolicies').filter(r=>active(r.isActive)).sort((a,b)=>money(a.priority)-money(b.priority));const funding=sum(policies,r=>money(r.amount)),requiredTotal=sum(plans,r=>r.monthlyAmount),monthlyAvailable=income-funding,left=monthlyAvailable-requiredTotal;
 const contributions=rows(d,'ContributionTrackers').map(r=>{const per=money(r.per_paycheck),ytd=money(r.ytd_amount),cap=money(r.annual_cap),remain=Math.max(cap-ytd,0),checks=per>0?Math.ceil(remain/per):0;return {...r,per_paycheck:per,ytd_amount:ytd,annual_cap:cap,paychecks_left:checks,months_left:Math.ceil(checks/2)}});
 const accountDTO=r=>({id:r.id,name:r.name,accountType:r.accountType,role:r.role,currentBalance:money(r.currentBalance),isActive:r.isActive,isArchived:archived(r),removalBlock:accountRemovalBlock(d,r),requiredAccount:r.id===checking(d)?.id||r.id===reserveAccount(d)?.id||r.id==='acct_checking_primary'||r.id==='bucket_monthly_reserve',legacyReserveNameOnly: r.id===reserveAccount(d)?.id&&r.id!=='bucket_monthly_reserve'&&r.role!=='reserve'&&type(r.name)==='monthly reserve'});
 const cardDTO=r=>({card_id:r.card_id,card_name:r.card_name,current_balance:money(r.current_balance),isArchived:archived(r)});
 return {today,accounts:accounts.map(accountDTO),cards:cards.map(cardDTO),masterAccounts:allAccounts.map(accountDTO),masterCards:allCards.map(cardDTO),plans,masterPlanItems,refunds:rows(d,'CategoryAdjustments').filter(r=>['refund','reimbursement'].includes(type(r.adjustment_type))).map(({adjustment_id,date,category,amount,adjustment_type,notes,__row})=>({adjustment_id,date,category,amount:money(amount),adjustment_type,notes,row:__row})),contributions,masterPolicies:masterPolicies.map(({id,name,destinationAccountId,amount,fundingSource,priority,isRemainderPolicy,isActive})=>({id,name,destinationAccountId,amount:money(amount),fundingSource,priority,isRemainderPolicy:active(isRemainderPolicy),isActive:active(isActive)})),policies:policies.map(({id,name,destinationAccountId,amount,fundingSource,priority,isRemainderPolicy})=>({id,name,destinationAccountId,amount:money(amount),fundingSource,priority,isRemainderPolicy:active(isRemainderPolicy)})),budget:{inputs,netIncome:round(income),funding:round(funding),requiredPlanItems:round(requiredTotal),monthlyAvailable:round(monthlyAvailable),leftToSpend:round(left),dailySpendBaseline:round(left/31),daysInMonth:31}};
}
export function simulate(state,expense=0,incomeDelta=0){const {today:t,budget:b}=state;return {baseExpenseDaily:t.dailyAllowance,expenseScenarioAvailableCash:round(t.availableCash-money(expense)),expenseScenarioDaily:round((t.availableCash-money(expense))/t.daysRemaining),baseIncomeDaily:b.dailySpendBaseline,incomeScenarioDaily:round((b.leftToSpend+money(incomeDelta))/b.daysInMonth),incomeScenarioLeftToSpend:round(b.leftToSpend+money(incomeDelta))};}
export function waterfall(t){return [{label:'Checking',value:t.checkingBalance,total:true},{label:'Cards',value:-t.totalCardLiabilities},{label:'Obligations',value:-t.remainingObligations},{label:'Refunds / reimbursements',value:t.totalRefundReimbursements},{label:'Pending adjustments',value:t.pendingAdjustmentsTotal},{label:'Available cash',value:t.availableCash,total:true}].filter(r=>r.label!=='Pending adjustments'||r.value!==0)}
const need=(condition,msg)=>{if(!condition)throw Error(msg)};
const numeric=(v,label,{min=-Infinity}={})=>{need(v!==null&&v!==''&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=min,`${label} must be a valid number${min===0?' (zero or more)':''}.`);return round(Number(v))};
const positive=(v,label)=>{const n=numeric(v,label);need(n>0,`${label} must be greater than zero.`);return n};
const requiredName=value=>{need(typeof value==='string'&&value.trim()&&value.trim().length<=120,'Enter a name (1–120 characters).');return value.trim()};
const amountField=(v,label)=>{need((typeof v==='number'||typeof v==='string')&&String(v).trim()!=='',label+' is required.');return numeric(v,label,{min:0})};
const policyName=(r,value)=>{const name=requiredName(value);need(!(type(r.name)==='monthly reserve'&&r.id!=='policy_monthly_reserve'&&!r.isRemainderPolicy),'This legacy reserve policy needs an explicit remainder identity before renaming.');need(type(name)!=='monthly reserve'||r.id==='policy_monthly_reserve'||r.isRemainderPolicy||type(r.name)==='monthly reserve','Monthly Reserve is reserved for the remainder policy.');return name};
const reservePolicy=r=>r.isRemainderPolicy||r.id==='policy_monthly_reserve'||type(r.name)==='monthly reserve';
const str=v=>String(v??'').slice(0,1000), uuid=prefix=>prefix+'_'+globalThis.crypto.randomUUID();
const dateValue=(v,now)=>{if(!v)return now.toISOString().slice(0,10);need(/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Invalid date.');return v};
// Draft previews do not mutate the source, checking balance, cards or ledger.
export function previewSpending(state, entries=[]){
 const byId=new Map(), available=new Map(state.plans.map(p=>[p.id,p]));
 for(const x of entries){need(available.has(x.id),'Unknown spending category.');need(!byId.has(x.id),'Duplicate spending category.');const amount=numeric(x.amount,'New spending',{min:0});byId.set(x.id,amount);}
 const plans=state.plans.map(p=>{const entered=byId.get(p.id)||0,spentAmount=round(p.spentAmount+entered);return {...p,entered,spentAmount,remainingAmount:round(Math.max(p.monthlyAmount-spentAmount,0)),overBudgetAmount:round(Math.max(spentAmount-p.monthlyAmount,0))}});
 return {plans,totalEntered:round(sum(plans,p=>p.entered)),spent:round(sum(plans,p=>p.spentAmount)),budgeted:round(sum(plans,p=>p.monthlyAmount)),remaining:round(sum(plans,p=>p.remainingAmount)),overBudget:round(sum(plans,p=>p.overBudgetAmount))};
}
export function previewMasterBudget(state,input={}){
 const changeMap=(changes,valid,label,validator)=>{need(Array.isArray(changes),label+' changes must be an array.');const m=new Map();for(const x of changes){need(x&&valid.has(x.id),label+' record not found.');need(!m.has(x.id),'Duplicate '+label+' change.');m.set(x.id,validator(x,valid.get(x.id)))}return m};
 const p=changeMap(input.plans||[],new Map(state.masterPlanItems.map(r=>[r.id,r])),'Plan item',(x,r)=>{
   const out={};if(Object.hasOwn(x,'monthlyAmount'))out.monthlyAmount=amountField(x.monthlyAmount,'Monthly budget');if(Object.hasOwn(x,'name'))out.name=requiredName(x.name);
   if(Object.hasOwn(x,'isActive')){need(typeof x.isActive==='boolean','Invalid active status.');out.isActive=x.isActive}
   need(Object.keys(out).length>0,'No plan changes.');return out;
 });
 const i=changeMap(input.income||[],new Map(state.budget.inputs.map(r=>[r.input_id,r])),'Income',x=>{need(['monthly','bimonthly'].includes(x.frequency),'Invalid income frequency.');return {amount:numeric(x.amount,'Income'),frequency:x.frequency}});
 const allPolicies=state.masterPolicies||state.policies.map(r=>({...r,isActive:true}));
 const f=changeMap(input.policies||[],new Map(allPolicies.map(r=>[r.id,r])),'Funding policy',(x,r)=>{
   const out={};if(Object.hasOwn(x,'amount')){need(!reservePolicy(r),'Remainder sweep is not a fixed funding policy.');out.amount=amountField(x.amount,'Funding amount')}
   if(Object.hasOwn(x,'name'))out.name=policyName(r,x.name);
   if(Object.hasOwn(x,'isActive')){need(typeof x.isActive==='boolean','Invalid active status.');need(!reservePolicy(r),'The automatic remainder sweep cannot be removed or restored here.');if(x.isActive)need(state.accounts.some(a=>a.id===r.destinationAccountId),'Restore the destination account first.');out.isActive=x.isActive}
   need(Object.keys(out).length>0,'No policy changes.');return out;
 });
 const newRows=(changes,seen,label,validate)=>{need(Array.isArray(changes),label+' must be an array.');return changes.map(x=>{need(x&&typeof x.id==='string'&&/^draft-[0-9]+$/.test(x.id)&&!seen.has(x.id),'Invalid or duplicate draft identity.');seen.add(x.id);return {id:x.id,...validate(x)}})};
 const addedPlans=newRows(input.newPlans||[],new Set(state.masterPlanItems.map(r=>r.id)),'New budget lines',x=>{need(typeof x.isRequiredForAllowance==='boolean','Choose whether the line affects the allowance.');const name=requiredName(x.name);return {name,category:name,monthlyAmount:amountField(x.monthlyAmount,'Monthly budget'),spentAmount:0,isActive:true,isRequiredForAllowance:x.isRequiredForAllowance,behaviorType:'',dueDay:''}});
 const eligible=new Set(state.accounts.filter(a=>type(a.accountType)!=='checking'&&active(a.isActive)).map(a=>a.id));
 const addedPolicies=newRows(input.newPolicies||[],new Set(allPolicies.map(r=>r.id)),'New funding policies',x=>{
   const name=requiredName(x.name);need(type(name)!=='monthly reserve','Monthly Reserve is reserved for the remainder policy.');
   need(eligible.has(x.destinationAccountId),'Choose an active non-checking funding destination.');need(['mid_month_paycheck','end_month_paycheck','other_paycheck','any_paycheck'].includes(x.fundingSource),'Choose paycheck timing.');
   return {name,amount:amountField(x.amount,'Funding amount'),destinationAccountId:x.destinationAccountId,fundingSource:x.fundingSource,isActive:true,isRemainderPolicy:false};
 });
 const plans=[...state.masterPlanItems.map(r=>({...r,...p.get(r.id)})),...addedPlans].map(r=>({...r,remainingAmount:round(Math.max(r.monthlyAmount-r.spentAmount,0)),overBudgetAmount:round(Math.max(r.spentAmount-r.monthlyAmount,0))}));
 const inputs=state.budget.inputs.map(r=>({...r,...i.get(r.input_id)}));const masterPolicies=[...allPolicies.map(r=>({...r,...f.get(r.id)})),...addedPolicies];const policies=masterPolicies.filter(r=>r.isActive);
 const netIncome=sum(inputs,r=>r.amount*(r.frequency==='bimonthly'?2:1)),funding=sum(policies,r=>r.amount),requiredPlanItems=sum(plans.filter(r=>r.isActive&&r.isRequiredForAllowance),r=>r.monthlyAmount),monthlyAvailable=netIncome-funding,leftToSpend=monthlyAvailable-requiredPlanItems,daysInMonth=state.budget.daysInMonth;
 return {plans,inputs,policies,masterPolicies,planChanges:p,policyChanges:f,addedPlans,addedPolicies,netIncome:round(netIncome),funding:round(funding),requiredPlanItems:round(requiredPlanItems),monthlyAvailable:round(monthlyAvailable),leftToSpend:round(leftToSpend),dailySpendBaseline:round(leftToSpend/daysInMonth),daysInMonth};
}
// Validate and project a balance reconciliation before any sheet mutation.
export function previewAccountBalances(state,input={}){
 const validate=(entries,records,key,valueKey,nameKey,label)=>{
   need(Array.isArray(entries),label+' changes must be an array.');
   const valid=new Map(records.map(r=>[r[key],r])),seen=new Set(),changes=[];
   for(const x of entries){need(x&&valid.has(x[key]),label+' record not found.');need(!seen.has(x[key]),'Duplicate '+label.toLowerCase()+' change.');seen.add(x[key]);const old=valid.get(x[key]),out={[key]:x[key]};
     if(Object.hasOwn(x,valueKey)){const raw=x[valueKey];need((typeof raw==='number'||typeof raw==='string')&&String(raw).trim()!=='',label+' balance is required.');
       const amount=numeric(raw,label+' balance');need(Number.isFinite(amount),label+' balance must be finite.');if(amount!==old[valueKey])out[valueKey]=amount;}
     if(Object.hasOwn(x,nameKey)){const name=requiredName(x[nameKey]);if(name!==old[nameKey]){
       need(!old.legacyReserveNameOnly,'This legacy reserve account needs an explicit reserve identity before renaming.');
       need(label!=='Account'||type(name)!=='monthly reserve'||old.id==='bucket_monthly_reserve'||old.role==='reserve'||type(old.name)==='monthly reserve','Monthly Reserve is a reserved account identity.');out[nameKey]=name;}}
     if(Object.hasOwn(x,'isArchived')){need(typeof x.isArchived==='boolean','Invalid removed status.');if(x.isArchived!==!!old.isArchived)out.isArchived=x.isArchived;}
     const removing=out.isArchived??!!old.isArchived,balance=out[valueKey]??old[valueKey];
     if(removing){need(!old.removalBlock,old.removalBlock||'Linked account cannot be removed.');
       if(old.isArchived)need(!Object.hasOwn(out,valueKey), 'Restore the removed record before changing its balance.');
       else if(balance!==0)need(typeof x.confirmArchivedBalance==='number'&&x.confirmArchivedBalance===balance,label+' has a nonzero balance. Confirm excluding the exact balance from tracked totals.');}
     if(Object.keys(out).length>1)changes.push(out);
   }
   return changes;
 };
 const accountRecords=state.masterAccounts||state.accounts,cardRecords=state.masterCards||state.cards;
 const accountChanges=validate(input.accounts??[],accountRecords,'id','currentBalance','name','Account');
 const cardChanges=validate(input.cards??[],cardRecords,'card_id','current_balance','card_name','Credit card');
 const validateNew=(entries,records,key,validator)=>{
   need(Array.isArray(entries),'New records must be an array.');const seen=new Set(records.map(r=>r[key]));
   return entries.map(x=>{need(x&&typeof x.id==='string'&&/^draft-[0-9]+$/.test(x.id)&&!seen.has(x.id),'Invalid or duplicate new record identity.');seen.add(x.id);return validator(x)});
 };
 const balanceInput=(v,label)=>{need((typeof v==='number'||typeof v==='string')&&String(v).trim()!=='',label+' is required.');return numeric(v,label)};
 const addedAccounts=validateNew(input.newAccounts??[],accountRecords,'id',x=>{
   const name=requiredName(x.name);need(type(name)!=='monthly reserve','Monthly Reserve is a reserved account identity.');
   need(['savings','brokerage','checking'].includes(x.accountType),'Choose a supported account type.');
   return {id:x.id,name,accountType:x.accountType,role:x.accountType==='checking'?'secondary':'funding_bucket',currentBalance:balanceInput(x.currentBalance,'Account balance'),isActive:true,isArchived:false};
 });
 const addedCards=validateNew(input.newCards??[],cardRecords,'card_id',x=>({card_id:x.id,card_name:requiredName(x.card_name),current_balance:balanceInput(x.current_balance,'Credit card liability'),isArchived:false}));
 const a=new Map(accountChanges.map(x=>[x.id,x])),c=new Map(cardChanges.map(x=>[x.card_id,x]));
 const accounts=[...accountRecords.map(r=>({...r,...a.get(r.id)})).filter(r=>!r.isArchived),...addedAccounts];
 const cards=[...cardRecords.map(r=>({...r,...c.get(r.card_id)})).filter(r=>!r.isArchived),...addedCards];
 const checkingBalance=accounts.find(r=>r.id===state.today.primaryCheckingAccountId)?.currentBalance??state.today.checkingBalance;
 const totalCardLiabilities=round(sum(cards,r=>r.current_balance)),savingsAccountTotal=round(sum(accounts.filter(r=>type(r.accountType)!=='checking'),r=>r.currentBalance));
 return {accountChanges,cardChanges,addedAccounts,addedCards,changeCount:accountChanges.length+cardChanges.length+addedAccounts.length+addedCards.length,checkingBalance,totalCardLiabilities,savingsAccountTotal,cashPosition:round(checkingBalance-totalCardLiabilities)};
}
export function transact(source, action, input={}, now=new Date()){
 const d=structuredClone(source),ops=[],at=now.toISOString(),event=(r)=>append('FinancialEvents',{id:uuid('event'),eventDate:at.slice(0,10),createdAt:at,createdBy:'ui',...r});
 function refundNote(value){need(typeof value==='string'&&value.trim().length>0,'A note is required for every refund or reimbursement.');return str(value.trim())}
 function find(table,key,value){const r=rows(d,table).find(x=>x[key]===value);need(r,`${table} record not found.`);return r}
 function patch(table,row,changes){const filtered=Object.fromEntries(Object.entries(changes).filter(([k])=>SCHEMA[table].includes(k)));if(SCHEMA[table].includes('updatedAt')&&!filtered.updatedAt)filtered.updatedAt=at;Object.assign(row,filtered);ops.push({kind:'patch',table,row:row.__row,changes:filtered});}
 function append(table,record){d[table]??=[];const row={...record,__row:Math.max(1,...d[table].map(r=>r.__row||1))+1};d[table].push(row);ops.push({kind:'append',table,record});return row}
 function remove(table,row){ops.push({kind:'delete',table,row:row.__row});d[table]=d[table].filter(r=>r!==row)}
 function setRemaining(id,value,notes){const plan=find('PlanItems','id',id);need(active(plan.isActive)&&active(plan.isRequiredForAllowance),'Plan item is not active and required.');const remaining=Math.max(money(plan.monthlyAmount)-money(impact(d)[id]),0),desired=numeric(value,'Remaining amount',{min:0});need(desired<=remaining,'Remaining cannot be increased through this action. Use a refund/reimbursement or review the plan.');const amount=round(remaining-desired);if(amount)append('CategoryAdjustments',{adjustment_id:uuid('catadj'),date:at.slice(0,10),plan_item_id:id,category:plan.category||plan.name,amount,adjustment_type:'correction',notes:str(notes)||`Set remaining to ${desired}`,created_at:at});}
 let result={};
 switch(action){
 case 'checking':{const r=checking(d);need(r,'Primary checking account not found.');const value=numeric(input.balance,'Checking balance');patch('Accounts',r,{currentBalance:value,lastBalanceUpdateAt:at});event({eventType:'balance_update',accountId:r.id,amount:value,notes:'Checking balance updated from Today screen'});break;}
 case 'cards':{need(Array.isArray(input.cards)&&input.cards.length>0,'Card balances are required.');for(const x of input.cards){const r=find('CreditCards','card_id',x.card_id);need(!archived(r),'Credit card is removed. Restore it first.');patch('CreditCards',r,{current_balance:numeric(x.current_balance,'Card balance'),last_updated:at});}break;}
 case 'accountBalances':{
   const v=previewAccountBalances(project(d,now),input);need(v.changeCount>0,'No changed balances to save.');need(v.changeCount<=500,'Batch is too large.');
   const primary=checking(d)?.id;
   for(const x of v.accountChanges){const {id,...changes}=x,r=find('Accounts','id',id);if(Object.hasOwn(changes,'currentBalance'))changes.lastBalanceUpdateAt=at;patch('Accounts',r,changes);if(r.id===primary&&Object.hasOwn(changes,'currentBalance'))event({eventType:'balance_update',accountId:r.id,amount:x.currentBalance,notes:'Checking balance updated from Accounts screen'});}
   for(const x of v.cardChanges){const {card_id,...changes}=x,r=find('CreditCards','card_id',card_id);if(Object.hasOwn(changes,'current_balance'))changes.last_updated=at;patch('CreditCards',r,changes);}
   let position=Math.max(0,...rows(d,'Accounts').map(r=>money(r.displayOrder)));
   for(const x of v.addedAccounts){const {id,...record}=x;append('Accounts',{...record,id:uuid('acct'),displayOrder:++position,lastBalanceUpdateAt:at,createdAt:at,updatedAt:at});}
   for(const x of v.addedCards){const {card_id,...record}=x;append('CreditCards',{...record,card_id:uuid('card'),last_updated:at,notes:''});}
   result={balanceChangeCount:v.changeCount};break;
 }
 case 'remaining':setRemaining(input.id,input.remaining,input.notes);break;
 case 'adjustBatch':{
   const spends=input.spends||[],edits=input.refunds||[],newRefunds=input.newRefunds||[];
   need(Array.isArray(spends)&&Array.isArray(edits)&&Array.isArray(newRefunds),'Invalid adjustment batch.');
   need(spends.length+edits.length+newRefunds.length>0,'No changes to record.');need(spends.length+edits.length+newRefunds.length<=500,'Batch is too large.');
   previewSpending(project(d,now),spends);
   const localDate=dateParts(now,config(d,'timezone','America/Los_Angeles')).date,seen=new Set();let total=0,count=0;
   for(const x of spends){const plan=find('PlanItems','id',x.id),amount=positive(x.amount,'New spending');append('CategoryAdjustments',{adjustment_id:uuid('catadj'),date:localDate,plan_item_id:plan.id,category:plan.category||plan.name,amount,adjustment_type:'spend',notes:str(x.notes)||'Spending recorded in BrokeGPT',created_at:at});total=round(total+amount);count++}
   for(const x of edits){const r=String(x.id).startsWith('row:')?find('CategoryAdjustments','__row',Number(String(x.id).slice(4))):find('CategoryAdjustments','adjustment_id',x.id);need(['refund','reimbursement'].includes(type(r.adjustment_type)),'Not a refund/reimbursement.');need(!seen.has(r.__row),'Duplicate refund edit.');seen.add(r.__row);patch('CategoryAdjustments',r,{amount:numeric(x.amount,'Signed refund amount'),notes:refundNote(x.notes)});count++}
   for(const x of newRefunds){need(['refund','reimbursement'].includes(x.adjustment_type),'Invalid refund type.');need(str(x.category).trim(),'Refund category is required.');append('CategoryAdjustments',{adjustment_id:uuid('catadj'),date:x.date?dateValue(x.date,now):localDate,plan_item_id:'',category:str(x.category),amount:numeric(x.amount,'Signed refund amount'),adjustment_type:x.adjustment_type,notes:refundNote(x.notes),created_at:at});count++}
   result={adjustmentCount:count,spendingRecorded:total};break;
 }
 case 'addPlanItem':{
   const name=requiredName(input.name);need((typeof input.monthlyAmount==='number'||typeof input.monthlyAmount==='string')&&String(input.monthlyAmount).trim()!=='','Monthly budget is required.');const amount=numeric(input.monthlyAmount,'Monthly budget',{min:0});need(['yes','no'].includes(input.required),'Choose whether the line affects the allowance.');
   const id=uuid('plan');append('PlanItems',{id,name,category:name,monthlyAmount:amount,isRequiredForAllowance:input.required==='yes',isActive:true,displayOrder:Math.max(0,...rows(d,'PlanItems').map(r=>money(r.displayOrder)))+1,createdAt:at,updatedAt:at});result={id};break;
 }
 case 'renamePlanItem':{const r=find('PlanItems','id',input.id);patch('PlanItems',r,{name:requiredName(input.name)});break;}
 case 'setPlanItemActive':{
   const r=find('PlanItems','id',input.id);need(typeof input.active==='boolean','Choose an active status.');need(input.confirm===true,'Confirm the budget line change.');
   patch('PlanItems',r,{isActive:input.active});break;
 }
 case 'renamePolicy':{
   const r=find('FundingPolicies','id',input.id);need(active(r.isActive),'Funding policy is not active.');
   const name=requiredName(input.name);
   // A legacy name-only reserve fallback cannot safely be renamed until its identity is explicit.
   need(!(type(r.name)==='monthly reserve'&&r.id!=='policy_monthly_reserve'&&!active(r.isRemainderPolicy)),'This legacy reserve policy needs an explicit remainder identity before renaming.');
   need(type(name)!=='monthly reserve'||r.id==='policy_monthly_reserve'||active(r.isRemainderPolicy)||type(r.name)==='monthly reserve','Monthly Reserve is reserved for the remainder policy.');
   patch('FundingPolicies',r,{name});break;
 }
 case 'masterBudget':{
   const plans=input.plans||[],income=input.income||[],policies=input.policies||[],newPlans=input.newPlans||[],newPolicies=input.newPolicies||[];
   const preview=previewMasterBudget(project(d,now),{plans,income,policies,newPlans,newPolicies});
   const count=plans.length+income.length+policies.length+newPlans.length+newPolicies.length;need(count>0,'No budget changes to save.');need(count<=500,'Batch is too large.');
   for(const [id,changes] of preview.planChanges)patch('PlanItems',find('PlanItems','id',id),changes);
   for(const x of income){const r=find('BudgetInputs','input_id',x.id);patch('BudgetInputs',r,{amount:numeric(x.amount,'Income'),notes:x.frequency,updated_at:at});}
   for(const [id,changes] of preview.policyChanges)patch('FundingPolicies',find('FundingPolicies','id',id),changes);
   let order=Math.max(0,...rows(d,'PlanItems').map(r=>money(r.displayOrder)));
   for(const x of preview.addedPlans)append('PlanItems',{id:uuid('plan'),name:x.name,category:x.category,monthlyAmount:x.monthlyAmount,isRequiredForAllowance:x.isRequiredForAllowance,isActive:true,displayOrder:++order,createdAt:at,updatedAt:at});
   let priority=Math.max(0,...rows(d,'FundingPolicies').filter(r=>!active(r.isRemainderPolicy)).map(r=>money(r.priority)));
   for(const x of preview.addedPolicies)append('FundingPolicies',{id:uuid('policy'),name:x.name,destinationAccountId:x.destinationAccountId,amount:x.amount,fundingSource:x.fundingSource,priority:++priority,isRemainderPolicy:false,isActive:true,createdAt:at,updatedAt:at});
   result={budgetChangeCount:count};break;
 }

 case 'refund':{need(['refund','reimbursement'].includes(input.adjustment_type||'refund'),'Invalid refund type.');need(str(input.category).trim(),'Category is required.');append('CategoryAdjustments',{adjustment_id:uuid('catadj'),date:dateValue(input.date,now),plan_item_id:'',category:str(input.category),amount:numeric(input.amount,'Signed amount'),adjustment_type:input.adjustment_type||'refund',notes:refundNote(input.notes),created_at:at});break;}
 case 'editRefund':{const r=String(input.id).startsWith('row:')?find('CategoryAdjustments','__row',Number(String(input.id).slice(4))):find('CategoryAdjustments','adjustment_id',input.id);need(['refund','reimbursement'].includes(type(r.adjustment_type)),'Not a refund/reimbursement.');patch('CategoryAdjustments',r,{amount:numeric(input.amount,'Signed amount'),notes:refundNote(input.notes)});break;}
 case 'account':{const r=find('Accounts','id',input.id);need(!archived(r),'Account is removed. Restore it first.');const v=previewAccountBalances(project(d,now),{accounts:[{id:input.id,name:input.name,currentBalance:input.currentBalance}]});if(v.accountChanges.length){const {id,...changes}=v.accountChanges[0];if(Object.hasOwn(changes,'currentBalance'))changes.lastBalanceUpdateAt=at;patch('Accounts',r,changes);}break;}
 case 'contribution':{const r=find('ContributionTrackers','tracker_id',input.id),per=numeric(input.per_paycheck,'Per paycheck',{min:0}),ytd=numeric(input.ytd_amount,'Year to date',{min:0}),cap=numeric(input.annual_cap,'Annual cap',{min:0}),checks=per>0?Math.ceil(Math.max(cap-ytd,0)/per):0;patch('ContributionTrackers',r,{per_paycheck:per,ytd_amount:ytd,annual_cap:cap,paychecks_left:checks,months_left:Math.ceil(checks/2),updated_at:at});break;}
 case 'budget':{const r=find('BudgetInputs','input_id',input.id);need(['monthly','bimonthly'].includes(input.frequency),'Invalid frequency.');patch('BudgetInputs',r,{label:str(input.label)||r.label,input_group:'income',amount:numeric(input.amount,'Income'),notes:input.frequency,updated_at:at});break;}
 case 'move':{const from=find('Accounts','id',input.from),to=find('Accounts','id',input.to),amount=positive(input.amount,'Transfer amount');need(!archived(from)&&!archived(to),'Restore removed accounts before moving savings.');need(from.id!==to.id&&type(from.accountType)!=='checking'&&type(to.accountType)!=='checking','Choose two different non-checking accounts.');need(money(from.currentBalance)>=amount,'Insufficient source balance.');patch('Accounts',from,{currentBalance:round(money(from.currentBalance)-amount),lastBalanceUpdateAt:at});patch('Accounts',to,{currentBalance:round(money(to.currentBalance)+amount),lastBalanceUpdateAt:at});const id=uuid('save_move');append('FundingLedger',{id,policyId:'manual_savings_move',sourceAccountId:from.id,destinationAccountId:to.id,amount,ledgerDate:dateValue(input.date,now),status:'posted',notes:str(input.notes)||'Manual savings move',createdAt:at});event({eventType:'transfer_recorded',accountId:to.id,amount,relatedEntityType:'FundingLedger',relatedEntityId:id,notes:str(input.notes)||`Moved savings from ${from.name} to ${to.name}`});break;}
 case 'paycheck':{const amount=positive(input.amount,'Paycheck'),paycheckType=input.paycheckType;need(['mid_month_paycheck','end_month_paycheck','other_paycheck'].includes(paycheckType),'Invalid paycheck type.');const c=checking(d),reserve=reserveAccount(d);need(c&&reserve,'Primary checking or Monthly Reserve account not found.');const received=dateValue(input.date,now),paycheckId=uuid('pay'),fundingRunId=uuid('fundrun'),policies=rows(d,'FundingPolicies').filter(r=>active(r.isActive)&&money(r.amount)>0&&!active(r.isRemainderPolicy)&&[paycheckType,'any_paycheck'].includes(r.fundingSource)).sort((a,b)=>money(a.priority)-money(b.priority));let rem=amount;const allocations=[];for(const p of policies){const a=round(Math.min(money(p.amount),rem));if(a<=0)continue;allocations.push({policyId:p.id,policyName:p.name,destinationAccountId:p.destinationAccountId,amount:a});rem=round(rem-a)}if(rem>0){const all=rows(d,'FundingPolicies'),p=all.find(r=>r.id==='policy_monthly_reserve')||all.find(r=>active(r.isRemainderPolicy)&&r.destinationAccountId===reserve.id)||all.find(r=>type(r.name)==='monthly reserve');allocations.push({policyId:p?.id||'policy_monthly_reserve',policyName:p?.name||'Monthly Reserve',destinationAccountId:reserve.id,amount:rem,isRemainder:true});}
 for(const a of allocations)need(!archived(find('Accounts','id',a.destinationAccountId)),'Funding destination is removed. Restore it before recording paycheck.');append('Paychecks',{id:paycheckId,receivedDate:received,accountId:c.id,grossOrNetAmount:amount,source:paycheckType,fundingRunId,status:'funding_applied',notes:str(input.notes),createdAt:at,updatedAt:at});append('FundingRuns',{id:fundingRunId,paycheckId,runDate:received,startingAmount:amount,allocatedAmount:amount,remainderAmount:rem,status:'applied',createdAt:at,updatedAt:at});for(const a of allocations){const dest=find('Accounts','id',a.destinationAccountId);append('FundingLedger',{id:uuid('fund'),fundingRunId,policyId:a.policyId,sourceAccountId:c.id,destinationAccountId:dest.id,amount:a.amount,ledgerDate:received,status:'posted',notes:a.isRemainder?'Remainder swept to Monthly Reserve':'Applied from paycheck',createdAt:at});patch('Accounts',dest,{currentBalance:round(money(dest.currentBalance)+a.amount),lastBalanceUpdateAt:at})}event({eventDate:received,eventType:'paycheck_received',accountId:c.id,amount,relatedEntityType:'Paycheck',relatedEntityId:paycheckId,notes:str(input.notes)||`Paycheck added: ${paycheckType}`});append('Logs',{id:uuid('log'),timestamp:at,level:'info',service:'PaycheckService',action:'addPaycheck',entityType:'Paycheck',entityId:paycheckId,message:'Paycheck funding applied',payloadJson:JSON.stringify({amount,allocatedAmount:amount,remainderAmount:rem})});result={fundingRun:{allocatedAmount:amount,remainderAmount:rem,allocations}};break;}
 case 'reset':{need(input.confirm==='RESET','Type RESET to confirm.');const r=rows(d,'CategoryAdjustments').filter(r=>!['refund','reimbursement'].includes(type(r.adjustment_type))&&!['plan_toll','plan_work'].includes(String(r.plan_item_id).trim())).sort((a,b)=>b.__row-a.__row);r.forEach(x=>remove('CategoryAdjustments',x));result={resetCount:r.length};break;}
 default:throw Error('Unsupported action.');}
 return {data:d,operations:ops,state:project(d,now),result};
}


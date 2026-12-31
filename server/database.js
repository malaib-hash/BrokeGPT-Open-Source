import {SCHEMA,project} from '../public/lib/engine.js';
export const FORMAT='brokegpt-data-v2';
export const MAX_BYTES=900*1024; // GitHub Contents inline JSON and Vercel payload headroom.
export class DataError extends Error {}
const fail=m=>{throw new DataError(m)};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const forbidden=new Set(['__proto__','constructor','prototype']);
function jsonSafe(x,depth=0){
 if(depth>20)fail('Financial JSON is nested too deeply.');
 if(x===null||typeof x==='string'||typeof x==='boolean'||(typeof x==='number'&&Number.isFinite(x)))return;
 if(Array.isArray(x)){for(const v of x)jsonSafe(v,depth+1);return;}
 if(!object(x))fail('Financial JSON contains a non-JSON value.');
 for(const [k,v] of Object.entries(x)){if(forbidden.has(k))fail('Financial JSON contains an unsafe key.');jsonSafe(v,depth+1);}
}
const ids={Config:'key',CreditCards:'card_id',CategoryAdjustments:'adjustment_id',ContributionTrackers:'tracker_id',BudgetInputs:'input_id'};
const numFields={Accounts:['currentBalance'],CreditCards:['current_balance'],PlanItems:['monthlyAmount'],MonthlyPlanStatus:['expectedAmount','paidAmount','remainingAmount'],CategoryAdjustments:['amount'],ContributionTrackers:['per_paycheck','ytd_amount','annual_cap'],BudgetInputs:['amount'],FundingPolicies:['amount'],FundingRuns:['startingAmount','allocatedAmount','remainderAmount'],FundingLedger:['amount'],Adjustments:['amount'],Paychecks:['grossOrNetAmount'],FinancialEvents:['amount']};
function numberLike(v){return v===''||v===null||v===undefined||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v.replace(/[$,]/g,'')))}
export function isDemo(data){
 return data?.CategoryAdjustments?.some(x=>String(x.adjustment_id||'').startsWith('demo_')||String(x.notes||'').includes('(demo)'))||
 (data?.CreditCards?.length===3&&data.CreditCards.every((x,i)=>x.card_id==='cc_'+(i+1)&&x.card_name==='Card '+String.fromCharCode(65+i)));
}
export function normalizeData(source,{allowDemo=false}={}){
 jsonSafe(source);if(!object(source))fail('Expected a financial database object containing table arrays.');
 const data=structuredClone(source);
 for(const name of Object.keys(SCHEMA))if(!Array.isArray(data[name]))fail('Missing required financial table: '+name+'.');
 // Preserve every extra legacy table and field; do not project away history.
 for(const [name,records] of Object.entries(data)){
  if(!Array.isArray(records))fail('Expected a table array: '+name+'.');
  const seenRows=new Set(),seenIds=new Set(),key=ids[name]||'id';
  for(const row of records){
   if(!object(row))fail('Invalid row in '+name+'.');
   if(['Accounts','CreditCards'].includes(name)&&Object.hasOwn(row,'isArchived')&&typeof row.isArchived!=='boolean')fail('Invalid archived status in '+name+'.');
   const id=row[key];if((id===undefined||id===null||id==='')&&name in SCHEMA&&name!=='CategoryAdjustments')fail('Missing record identity in '+name+'.');
   if(id!==undefined&&id!==null&&id!==''){if(typeof id!=='string'||seenIds.has(id))fail('Invalid or duplicate identity in '+name+'.');seenIds.add(id);}
   if(row.__row!==undefined){if(!Number.isSafeInteger(row.__row)||row.__row<2||seenRows.has(row.__row))fail('Invalid or duplicate row number in '+name+'.');seenRows.add(row.__row);}
   for(const field of numFields[name]||[])if(!numberLike(row[field]))fail('Invalid numeric field in '+name+'.'+field+'.');
  }
  let next=2;for(const row of records)if(row.__row===undefined){while(seenRows.has(next))next++;row.__row=next;seenRows.add(next++);}
 }
 if(!allowDemo&&isDemo(data))fail('Fictional demo records cannot replace the shared financial database.');
 const settings=new Map(data.Config.map(r=>[r.key,r.value]));
 if(!settings.has('targetDailyAllowance')||!numberLike(settings.get('targetDailyAllowance'))||settings.get('targetDailyAllowance')===''||settings.get('targetDailyAllowance')===null)fail('Missing or invalid targetDailyAllowance setting.');
 if(typeof settings.get('timezone')!=='string'||!settings.get('timezone'))fail('Missing timezone setting.');
 try{new Intl.DateTimeFormat('en-US',{timeZone:settings.get('timezone')});}catch{fail('Invalid timezone setting.');}
 if(typeof settings.get('primaryCheckingAccountId')!=='string'||!data.Accounts.some(x=>x.id===settings.get('primaryCheckingAccountId')&&(x.accountType==='checking'||x.role==='operating')))fail('Missing primary checking account binding.');
 try{project(data);}catch{fail('Financial configuration cannot be projected.');}
 return data;
}
export function normalizeEnvelope(source,options={}){
 if(!object(source)||source.format!==FORMAT||!Object.hasOwn(source,'data')||Object.keys(source).some(x=>!['format','data'].includes(x)))fail('Expected a BrokeGPT v2 JSON export.');
 jsonSafe(source);
 return {format:FORMAT,data:normalizeData(source.data,options)};
}
export function serialize(envelope,{allowDemo=false}={}){
 const normalized=normalizeEnvelope(envelope,{allowDemo});
 const bytes=Buffer.from(JSON.stringify(normalized,null,2)+'\n');
 if(bytes.length>MAX_BYTES)fail('Financial JSON exceeds the 900 KiB limit. No records were saved.');
 return {normalized,bytes};
}

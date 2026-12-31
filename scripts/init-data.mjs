// Create a new, blank private ledger. No network; never overwrite a file.
import { writeFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { SCHEMA } from '../public/lib/engine.js';
import { FORMAT, serialize } from '../server/database.js';

export function emptyLedger(timezone='UTC', dailyTarget=0) {
  if (typeof dailyTarget !== 'number' || !Number.isFinite(dailyTarget) || dailyTarget < 0) throw Error('Daily target must be a finite number of zero or more.');
  new Intl.DateTimeFormat('en-US', {timeZone:timezone}).format();
  const data = Object.fromEntries(Object.keys(SCHEMA).map(k => [k, []]));
  const put = (name, row) => data[name].push({...row, __row:data[name].length+2});
  for (const [key,value] of [['targetDailyAllowance',dailyTarget],['timezone',timezone],['primaryCheckingAccountId','acct_checking_primary']]) put('Config',{key,value});
  put('Accounts',{id:'acct_checking_primary',name:'Checking',accountType:'checking',role:'operating',currentBalance:0,displayOrder:1,isActive:true});
  put('Accounts',{id:'bucket_monthly_reserve',name:'Monthly Reserve',accountType:'reserve',role:'reserve',currentBalance:0,displayOrder:2,isActive:true});
  put('FundingPolicies',{id:'policy_monthly_reserve',name:'Monthly Reserve',destinationAccountId:'bucket_monthly_reserve',amount:0,fundingSource:'any_paycheck',priority:99,isActive:true,isRemainderPolicy:true});
  for (const [input_id,label] of [['income_primary','Primary income'],['income_secondary','Secondary income'],['income_other','Other income']]) put('BudgetInputs',{input_id,label,input_group:'income',amount:0,notes:'monthly'});
  put('ContributionTrackers',{tracker_id:'contrib_retirement',name:'Retirement contribution',per_paycheck:0,ytd_amount:0,annual_cap:0});
  return {format:FORMAT,data};
}
const main = async () => {
  const [output,zone='UTC',amount='0',...rest] = process.argv.slice(2);
  if (!output || rest.length || amount.trim()==='') throw Error('Usage: npm run init:data -- /private/path/data.json [IANA-timezone] [daily-target]');
  const out=resolve(output), publicDir=resolve(import.meta.dirname,'../public');
  const rel=relative(publicDir,out);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel))) throw Error('Never create financial records under public/.');
  const {bytes,normalized}=serialize(emptyLedger(zone,Number(amount)));
  await writeFile(out,bytes,{flag:'wx',mode:0o600});
  console.log('Created a NEW blank private ledger:',Object.keys(normalized.data).length,'tables;',bytes.length,'bytes. No demo data or network access.');
};
if(process.argv[1] && resolve(process.argv[1])===resolve(import.meta.filename)) {
  main().catch(e=>{console.error('Initialization refused:',e.message);process.exitCode=1;});
}

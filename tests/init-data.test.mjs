import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {emptyLedger} from '../scripts/init-data.mjs';
import {serialize,normalizeEnvelope,isDemo,FORMAT} from '../server/database.js';
import {project,transact,SCHEMA} from '../public/lib/engine.js';

test('fresh blank ledger is valid, has complete schema and no demo or personal balances',()=>{
  const x=emptyLedger('UTC',35);
  assert.equal(x.format,FORMAT);assert.deepEqual(Object.keys(x.data),Object.keys(SCHEMA));assert.ok(!isDemo(x.data));
  assert.equal(project(normalizeEnvelope(x).data,new Date('2026-12-20T15:00:00Z')).today.availableCash,0);
  assert.equal(project(x.data).today.targetDailyAllowance,35);
  assert.ok(x.data.Accounts.every(r=>r.currentBalance===0));
  assert.equal(x.data.CreditCards.length,0);assert.equal(x.data.CategoryAdjustments.length,0);
  assert.equal(x.data.Paychecks.length,0);assert.equal(x.data.FinancialEvents.length,0);
  assert.ok(serialize(x).bytes.length>0);
});
test('blank ledger can be customized and used for a paycheck; engine remains unchanged',()=>{
  const d=emptyLedger('UTC',50).data,now=new Date('2026-12-20T12:00:00Z');
  const a=transact(d,'checking',{balance:500},now);
  const pay=transact(a.data,'paycheck',{amount:100,paycheckType:'mid_month_paycheck',date:'2026-12-20'},now);
  assert.equal(pay.state.today.checkingBalance,500);assert.equal(pay.state.accounts.find(r=>r.id==='bucket_monthly_reserve').currentBalance,100);
  assert.equal(d.Accounts[0].currentBalance,0);
  assert.equal(pay.result.fundingRun.allocations[0].amount,100);
});
test('CLI creates data only once, refuses invalid settings and public output',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'brokegpt-blank-'));
  const output=join(dir,'data.json'),script=new URL('../scripts/init-data.mjs',import.meta.url);
  const go=(...args)=>execFileSync(process.execPath,[fileURLToPath(script),...args],{stdio:'pipe'});
  try{go(output,'America/New_York','65');const original=await readFile(output);assert.equal(project(JSON.parse(original).data).today.targetDailyAllowance,65);
    assert.throws(()=>go(output,'UTC','5'));assert.deepEqual(await readFile(output),original);
    assert.throws(()=>go(join(dir,'invalid.json'),'not-a-timezone','5'));
    assert.throws(()=>go(join(dir,'invalid2.json'),'UTC','-5'));
    assert.throws(()=>go(fileURLToPath(new URL('../public/data.json',import.meta.url)),'UTC','5'));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('initial blank ledger works through actual private-store API adapter with mock remote, including read-only and update',async()=>{
 const {createHandler}=await import('../api/pfos.js');
 const {createGitHubStore}=await import('../server/github.js');
 const {mockGitHub}=await import('./helpers/mock-github.mjs');
 const mock=mockGitHub(emptyLedger('UTC',40));const cfg={owner:'owner',repo:'private-repo',token:'fake-server-secret',origin:'https://private.example',branch:'finance-data',writable:false};
 const handler=createHandler({getConfig:()=>cfg,makeStore:c=>createGitHubStore(c,mock.fetch)});
 const call=async(method,body)=>{let out;const res={statusCode:0,setHeader(){},end(s){out={status:this.statusCode,body:JSON.parse(s)};}};await handler({method,url:'/api/pfos',headers:{origin:cfg.origin,'content-type':'application/json','sec-fetch-site':'same-origin'},body},res);return out;};
 const first=await call('GET');assert.equal(first.status,200);assert.equal(first.body.state.today.checkingBalance,0);assert.equal(first.body.writable,false);
 const write={version:first.body.version,action:'checking',input:{balance:250}};
 assert.equal((await call('POST',write)).status,403);assert.equal(mock.writes,0);
 cfg.writable=true;assert.equal((await call('POST',write)).status,200);
 assert.equal(mock.writes,1);assert.equal((await call('GET')).body.state.today.checkingBalance,250);
 assert.equal((await call('POST',write)).status,409);assert.equal(mock.writes,1);
});

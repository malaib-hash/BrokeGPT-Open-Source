import {createHash} from 'node:crypto';
import {MAX_BYTES,normalizeEnvelope,serialize,DataError} from './database.js';
const SHA=/^[0-9a-f]{40}$/;
export const validSha=x=>typeof x==='string'&&SHA.test(x);
export const blobSha=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export class StoreError extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new StoreError(status,message)};
export function configuration(env=process.env){
 // Explicitly keep the live token out of local and preview runs. Protection
 // confirmation is an operator assertion, not an authentication mechanism.
 if(env.VERCEL!=='1'||env.VERCEL_ENV!=='production'||env.BROKEGPT_PROTECTION_CONFIRMED!=='true')return null;
 const {BROKEGPT_GITHUB_TOKEN:token,BROKEGPT_GITHUB_OWNER:owner,BROKEGPT_GITHUB_REPO:repo,BROKEGPT_ALLOWED_ORIGIN:origin}=env;
 if(!token||!owner||!repo||!origin||!/^[-\w.]+$/.test(owner)||!/^[-\w.]+$/.test(repo))return null;
 try{const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:')return null;}catch{return null;}
 return {token,owner,repo,origin,branch:'finance-data',writable:env.BROKEGPT_ENABLE_WRITES==='true'};
}
export function createGitHubStore(config,fetchImpl=fetch){
 const repository='https://api.github.com/repos/'+encodeURIComponent(config.owner)+'/'+encodeURIComponent(config.repo);
 const endpoint=repository+'/contents/data.json';
 const headers={Accept:'application/vnd.github+json',Authorization:'Bearer '+config.token,'X-GitHub-Api-Version':'2026-03-10','Cache-Control':'no-cache'};
 async function request(url,opts={}){
  try{return await fetchImpl(url,{...opts,headers:{...headers,...opts.headers},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}
  catch{fail(503,opts.method==='PUT'?'Save not confirmed. It may have reached GitHub. Refresh and inspect the record before retrying.':'Could not reach the private data store. Retry loading.');}
 }
 async function ensurePrivate(){
  const res=await request(repository);
  if(!res.ok)fail(503,'Private repository could not be verified. No financial data was read or written.');
  let repo;try{repo=await res.json();}catch{fail(503,'Private repository verification failed.');}
  if(repo.private!==true)fail(503,'Configured repository is not private. Financial access blocked.');
 }
 async function read(){
  await ensurePrivate();
  const res=await request(endpoint+'?ref='+encodeURIComponent(config.branch));
  if(res.status===404)fail(503,'Shared data.json is missing or inaccessible. No sample data was created. Ask the owner to check the private data branch and token.');
  if(!res.ok)fail(503,'Could not read the private data store. Check repository access and try again.');
  let j,bytes,raw;
  try{
   j=await res.json();if(j.type!=='file'||j.encoding!=='base64'||!validSha(j.sha)||typeof j.content!=='string'||!Number.isSafeInteger(j.size)||j.size<0||j.size>MAX_BYTES)throw Error();
   bytes=Buffer.from(j.content.replace(/\s/g,''),'base64');if(bytes.length!==j.size||blobSha(bytes)!==j.sha)throw Error();
   raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch{fail(503,'Shared data.json could not be verified. No financial records were changed.');}
  try{return {envelope:normalizeEnvelope(raw),version:j.sha};}
  catch(e){if(e instanceof DataError)fail(503,'Shared data.json is invalid: '+e.message+' No records were changed.');throw e;}
 }
 async function write(envelope,expectedSha){
  if(!validSha(expectedSha))fail(409,'Missing or invalid saved version. Refresh before saving.');
  const {normalized,bytes}=serialize(envelope);
  await ensurePrivate();
  const expectedNew=blobSha(bytes);
  const res=await request(endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'BrokeGPT: save financial records',content:bytes.toString('base64'),sha:expectedSha,branch:config.branch})});
  if(res.status===409||res.status===422)fail(409,'Save rejected by GitHub (stale or conflicting version). Your changes were not applied. Refresh and inspect the latest records before retrying.');
  if(!res.ok)fail(503,'Save not confirmed by GitHub. Refresh and inspect the record before retrying; no automatic retry was made.');
  let j;try{j=await res.json();}catch{fail(503,'Save acknowledgement could not be verified. Refresh and inspect before retrying.');}
  if(res.status!==200||j.content?.sha!==expectedNew)fail(503,'Save acknowledgement could not be verified. Refresh and inspect before retrying.');
  return {envelope:normalized,version:expectedNew};
 }
 return {read,write};
}

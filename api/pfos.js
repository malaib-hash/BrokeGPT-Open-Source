import {project,transact} from '../public/lib/engine.js';
import {normalizeEnvelope,FORMAT,MAX_BYTES,DataError} from '../server/database.js';
import {configuration,createGitHubStore,validSha,StoreError} from '../server/github.js';
function reply(res,status,data){
 res.statusCode=status;
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(data));
}
async function body(req){
 let x=req.body;
 if(x===undefined){let bytes=0,parts=[];for await(const chunk of req){const b=Buffer.from(chunk);bytes+=b.length;if(bytes>MAX_BYTES+8192)throw new StoreError(413,'Import or request is too large. Nothing was saved.');parts.push(b);}x=Buffer.concat(parts).toString('utf8');}
 if(Buffer.isBuffer(x))x=x.toString('utf8');
 if(typeof x==='string'){if(Buffer.byteLength(x)>MAX_BYTES+8192)throw new StoreError(413,'Request too large.');try{x=JSON.parse(x);}catch{throw new StoreError(400,'Invalid JSON request.');}}
 else if(Buffer.byteLength(JSON.stringify(x??null))>MAX_BYTES+8192)throw new StoreError(413,'Request too large.');
 if(!x||typeof x!=='object'||Array.isArray(x))throw new StoreError(400,'Expected a JSON request object.');
 return x;
}
export function createHandler({getConfig=()=>configuration(),makeStore=c=>createGitHubStore(c),now=()=>new Date()}={}){
 return async function handler(req,res){
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return reply(res,405,{error:'Method not allowed.'});}
  const config=getConfig();
  if(!config)return reply(res,503,{error:'Shared workspace is not configured or its production access protection is not confirmed. No demo or personal data was loaded.'});
  try{
   const store=makeStore(config);
   if(req.method==='GET'){
    const loaded=await store.read();
    const path=new URL(req.url||'/api/pfos','http://internal.invalid');
    if(path.searchParams.get('export')==='1')return reply(res,200,{...loaded.envelope,version:loaded.version});
    return reply(res,200,{state:project(loaded.envelope.data,now()),version:loaded.version,writable:config.writable});
   }
   if(req.headers.origin!==config.origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return reply(res,403,{error:'Invalid request origin or content type.'});
   if(!config.writable)return reply(res,403,{error:'Shared workspace writes are disabled.'});
   const input=await body(req);
   if(!validSha(input.version))return reply(res,409,{error:'Saved version missing. Refresh before saving.'});
   const loaded=await store.read();
   if(loaded.version!==input.version)return reply(res,409,{error:'Records changed since this screen was loaded. Nothing was saved. Refresh and inspect the latest record before retrying.'});
   let envelope,result;
   try{
    if(input.action==='import'){
     if(input.input?.confirm!=='REPLACE'||!input.input?.document)throw new DataError('Confirm the import with REPLACE.');
     envelope=normalizeEnvelope(input.input.document);
     if(Object.keys(loaded.envelope.data).some(k=>!Object.hasOwn(envelope.data,k)))throw new DataError('Import omits an existing financial table. Use a complete backup.');
     result={imported:true};
    }else{
     const tx=transact(loaded.envelope.data,input.action,input.input,now());
     envelope={format:FORMAT,data:tx.data};result=tx.result;
    }
   }catch(e){return reply(res,400,{error:e instanceof DataError?e.message:(typeof e.message==='string'&&e.message.length<180?e.message:'Invalid financial update.')});}
   const saved=await store.write(envelope,loaded.version);
   // State corresponds to the exact acknowledged blob, NOT a later concurrent read.
   return reply(res,200,{state:project(saved.envelope.data,now()),version:saved.version,result,writable:config.writable});
  }catch(e){return reply(res,e instanceof StoreError?e.status:e instanceof DataError?400:500,{error:e instanceof StoreError||e instanceof DataError?e.message:'Request could not be confirmed. Refresh and inspect before retrying.'});}
 };
}
export default createHandler();

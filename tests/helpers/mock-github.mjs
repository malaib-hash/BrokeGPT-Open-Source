import {demoData} from '../../public/lib/demo.js';
import {blobSha} from '../../server/github.js';
import {FORMAT,serialize} from '../../server/database.js';
export function fixture(){
 const d=demoData();
 for(const x of d.CategoryAdjustments){x.adjustment_id=x.adjustment_id.replace(/^demo_/,'fixture_');x.notes='Synthetic test fixture';}
 for(const [i,c] of d.CreditCards.entries())c.card_name='Test liability '+(i+1);
 d.Config.push({key:'customUserSetting',value:'preserve me',__row:99});
 d.Windfalls=[{id:'fixture-windfall',amount:25,unmodeled:'preserve',__row:2}];d.WindfallAllocations=[];d.DailySnapshots=[{id:'fixture-snapshot',date:'2026-01-01',summary:'preserve'}];d.SimulatorScenarios=[];return {format:FORMAT,data:d};
}
export function mockGitHub(initial=fixture()){
 let bytes=serialize(initial).bytes,sha=blobSha(bytes),writes=0,gets=0,mode='normal',calls=[];
 const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 return {
  set mode(v){mode=v},get mode(){return mode},get sha(){return sha},get writes(){return writes},get gets(){return gets},get doc(){return JSON.parse(bytes.toString())},get calls(){return calls},
  externalChange(next){bytes=serialize(next).bytes;sha=blobSha(bytes);},
  async fetch(url,opts){
   const u=new URL(url);calls.push({url,method:opts.method||'GET',hasToken:opts.headers.Authorization==='Bearer fake-server-secret'});
   if(u.pathname==='/repos/owner/private-repo')return response(200,{private:mode!=='public'});
   if(!u.pathname.endsWith('/contents/data.json'))return response(404,{message:'missing'});
   if(!opts.method){gets++;if(mode==='missing')return response(404,{});if(mode==='badread')return response(200,{type:'file',encoding:'base64',sha,size:4,content:'bad'});if(mode==='readfail')return response(500,{message:'do not reveal fake-server-secret'});
    return response(200,{type:'file',encoding:'base64',sha,size:bytes.length,content:bytes.toString('base64')});}
   if(opts.method!=='PUT')return response(405,{});
   const body=JSON.parse(opts.body);
   if(body.branch!=='finance-data'||!body.sha)throw Error('unsafe write');
   if(mode==='fail')return response(503,{message:'do not reveal fake-server-secret'});
   if(mode==='race'){const change=structuredClone(JSON.parse(bytes));change.data.Accounts[0].currentBalance=9876;bytes=serialize(change).bytes;sha=blobSha(bytes);return response(409,{});}
   if(body.sha!==sha)return response(409,{});
   bytes=Buffer.from(body.content,'base64');sha=blobSha(bytes);writes++;
   if(mode==='timeout-after-commit')throw Error('response dropped');
   return response(200,{content:{sha}});
  }
 };
}

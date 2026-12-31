// Test only: synthetic data, loopback, zero real GitHub traffic.
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {resolve,extname,sep} from 'node:path';
import {createHandler} from '../api/pfos.js';import {createGitHubStore} from '../server/github.js';import {mockGitHub} from './helpers/mock-github.mjs';
const mock=mockGitHub(),port=Number(process.env.MOCK_PORT||32147),origin='http://127.0.0.1:'+port,root=resolve(import.meta.dirname,'../public');
const cfg={owner:'owner',repo:'private-repo',token:'fake-server-secret',origin,branch:'finance-data',writable:true},handler=createHandler({getConfig:()=>cfg,makeStore:c=>createGitHubStore(c,mock.fetch)});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff':'font/woff'};
const s=createServer(async(req,res)=>{const u=new URL(req.url,origin);if(u.pathname==='/api/pfos')return handler(req,res);try{const f=resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));if(!f.startsWith(root+sep))throw Error();res.setHeader('Content-Type',types[extname(f)]||'application/octet-stream');res.end(await readFile(f));}catch{res.statusCode=404;res.end('Not found');}});
s.listen(port,'127.0.0.1',()=>console.log('Synthetic loopback test only:',origin));

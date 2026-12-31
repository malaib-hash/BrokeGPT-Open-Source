// Local conversion ONLY: no network, no deployment or writes to existing file.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import {FORMAT,serialize} from '../server/database.js';
const [input,output]=process.argv.slice(2);
if(!input||!output||resolve(input)===resolve(output)){console.error('Usage: npm run prepare:data -- existing-full-export.json /safe/private/location/data.json');process.exit(2);}
try{
 const raw=JSON.parse(await readFile(input,'utf8'));
 const env=raw.format===FORMAT?raw:{format:FORMAT,data:raw};
 const {bytes,normalized}=serialize(env);
 await writeFile(output,bytes,{flag:'wx',mode:0o600});
 console.log('Validated',Object.keys(normalized.data).length,'tables;',bytes.length,'bytes. Created a NEW local file only. Inspect and back up before uploading.');
}catch(e){console.error('Conversion refused:',e.message);process.exitCode=1;}

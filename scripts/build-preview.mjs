import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..','public'),read=path=>readFile(resolve(root,path),'utf8');
const [html,css,engine,demo,app]=await Promise.all(['index.html','styles.css','lib/engine.js','lib/demo.js','app.js'].map(read));
let embeddedCSS=css;
for(const font of ['space-grotesk-regular.woff','space-grotesk-bold.woff','dm-mono-regular.woff']){
 const encoded=(await readFile(resolve(root,'fonts',font))).toString('base64');
 embeddedCSS=embeddedCSS.replace('url("/fonts/'+font+'")','url("data:font/woff;base64,'+encoded+'")');
}
const license=(await Promise.all(['space-grotesk-OFL.txt','dm-mono-OFL.txt'].map(f=>readFile(resolve(root,'fonts',f),'utf8')))).join('\n\n').replaceAll('--','- -');
const stripImports=s=>s.replace(/^import[^\n]*;\n/gm,'');
const previewApp=stripImports(app).replace("mode==='demo'?'DEMO DATA'","mode==='demo'?'DEMO PREVIEW'");
const output=resolve(process.argv[2]||'BrokeGPT-Demo-Preview.html');
const brandIcon=(await readFile(resolve(root,"icons/app-icon.svg"))).toString("base64");
const embeddedHtml=html.replaceAll('/icons/app-icon.svg','data:image/svg+xml;base64,'+brandIcon).replace(/<link rel="(?:manifest|apple-touch-icon|icon)"[^>]*href="\/(?:icons\/|manifest\.|apple-touch-icon)[^>]*>/g,"");
const preview=embeddedHtml.replace('<link rel="stylesheet" href="/styles.css">','<!-- Embedded font licenses\n'+license+'\n--><style>'+embeddedCSS+'</style>').replace('<script type="module" src="/app.js"></script>','<script type="module">\n'+engine+'\n'+stripImports(demo)+'\n'+previewApp+'\n</script>');
await writeFile(output,preview);
console.log('Demo-only preview written:',output);

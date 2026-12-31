import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const root=new URL('../public/',import.meta.url);const text=f=>readFile(new URL(f,root),'utf8');
test('same generic wallet icon across desktop and mobile and Apple home-screen icon',async()=>{
 const html=await text('index.html'),svg=await text('icons/app-icon.svg');
 assert.match(html,/class="brand-mark" src="\/icons\/app-icon.svg"/);assert.match(html,/class="mobile-brand-mark" src="\/icons\/app-icon.svg"/);
 assert.doesNotMatch(html,/>B\.<\/button>|brand-mark">B</);assert.match(html,/rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,[A-Za-z0-9+/=]+"/);
 assert.match(html,/rel="manifest" href="\/manifest.webmanifest\?v=220"/);assert.ok(svg.includes('#C7F464')&&svg.includes('#0B1F3B'));assert.match(svg,/Generic pixel wallet/);assert.ok((svg.match(/<rect x=/g)||[]).length>20);
 const manifest=JSON.parse(await text('manifest.webmanifest'));assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');
 for(const [file,size] of [['favicon-32.png',32],['apple-touch-icon.png',180],['icon-192.png',192],['icon-512.png',512]]){const b=await readFile(new URL('icons/'+file,root));assert.equal(b.readUInt32BE(16),size);assert.equal(b.readUInt32BE(20),size);assert.ok(b.subarray(1,4).equals(Buffer.from('PNG')))}
 assert.deepEqual(manifest.icons.map(i=>i.sizes),['192x192','512x512']);
 const png=await readFile(new URL('icons/apple-touch-icon.png',root));
 for(const name of ['apple-touch-icon.png','apple-touch-icon-v211.png']) assert.deepEqual(await readFile(new URL(name,root)),png);
 assert.match(html,/href="data:image\/png;base64,[A-Za-z0-9+/=]+"/);
 assert.deepEqual(Buffer.from(html.match(/rel="apple-touch-icon" sizes="180x180" href="data:image\/png;base64,([^"]+)"/)[1],'base64'),png);
 for(const icon of manifest.icons){const size=icon.sizes.split('x')[0];assert.deepEqual(Buffer.from(icon.src.split(',')[1],'base64'),await readFile(new URL('icons/icon-'+size+'.png',root)));}

});
test('quiet sync no inline success banner, timed successful save toast, persistent errors and compact controls',async()=>{
 const js=await text('app.js'),css=await text('styles.css'),html=await text('index.html');
 assert.match(js,/quietSync\('Shared records refreshed\.'\)/);assert.match(js,/quietSync\(writable\?'Shared records loaded\.'/);assert.doesNotMatch(js,/notice\('Shared records refreshed\.',/);
 assert.match(js,/kind==='success'\)\{noticeTimer=setTimeout/);assert.match(css,/\.status-message\.success\{position:fixed/);
 assert.match(css,/\.status-message\.error,\.status-message\.info\{position:relative/);assert.match(css,/\.mobile-brand-mark\{display:block/);assert.match(css,/\.top-actions \.round-button\{width:44px;height:44px/);
 assert.match(html,/id="mobileMode" title="Data &amp; backup" aria-label="Data &amp; backup"/);assert.match(html,/id="syncStatusText" role="status" aria-live="polite"/);assert.doesNotMatch(js,/haa-retro-mark/);
});

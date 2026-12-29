const {test, expect} = require('@playwright/test');
const { finishPill } = require('./luna-setup');
const {mkdtemp,cp,mkdir,readFile,writeFile,readdir,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join,resolve,extname} = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const http = require('node:http');
const ROOT=resolve(__dirname,'..');
const SHA={A:'a'.repeat(40),B:'b'.repeat(40),C:'c'.repeat(40)};
let tmp,server,origin,builds,live,damage,requests;
test.use({serviceWorkers:'allow'});
test.describe.configure({mode:'default'});
test.beforeAll(async()=>{
  tmp=await mkdtemp(join(tmpdir(),'luna-updater-'));
  builds={};
  for(const name of ['A','B','C']){
    const source=join(tmp,name+'-source'), target=join(tmp,name);
    await mkdir(source);
    for(const entry of ['index.html','privacy.html','sw.js','manifest.webmanifest','assets','scripts','styles','tools',...(await readdir(ROOT)).filter(n=>/^icon-.*\.png$/.test(n))])await cp(join(ROOT,entry),join(source,entry),{recursive:true});
    const js=join(source,'scripts/app.js');
    await writeFile(js,(await readFile(js,'utf8'))+`\nwindow.__fixtureBuild='${name}';\n`);
    const calendar=join(source,'scripts/calendar.js');
    await writeFile(calendar,(await readFile(calendar,'utf8'))+'\n// fixture '+name+'\n');
    execFileSync(process.execPath,[join(source,'tools/build-web.mjs'),target,SHA[name]]);
    builds[name]=target;
  }
  const legacy=join(tmp,'legacy');
  await mkdir(legacy);await cp(join(ROOT,'tests/fixtures/d673a87'),legacy,{recursive:true});
  await cp(join(ROOT,'tests/fixtures/d673a87/manifest.webmanifest'),join(legacy,'manifest.webmanifest'));
  for(const entry of ['assets',...(await readdir(ROOT)).filter(n=>/^icon-.*\.png$/.test(n))])await cp(join(ROOT,entry),join(legacy,entry),{recursive:true});
  await cp(join(ROOT,'tests/fixtures/d673a87/styles'),join(legacy,'styles'),{recursive:true});
  const oldBuild='d673a87d6f66375d9c0216c4160588f9b0126ca6';
  await writeFile(join(legacy,'index.html'),(await readFile(join(legacy,'index.html'),'utf8')).replace('name="luna-build" content="development"',`name="luna-build" content="${oldBuild}"`));
  await writeFile(join(legacy,'version.txt'),oldBuild+'\n');builds.legacy=legacy;
  server=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost'),path=u.pathname==='/'?'index.html':u.pathname.slice(1);
    requests.push([live,path]);
    try{
      const overridden=damage?.(path,live);
      if(overridden?.status){res.writeHead(overridden.status);res.end('bad');return}
      const content=await readFile(join(builds[overridden?.build||live],overridden?.path||path));
      const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.txt':'text/plain','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'}[extname(path)]||'application/octet-stream';
      res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});res.end(content);
    }catch{res.writeHead(404);res.end('missing')}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
});
test.afterAll(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(tmp)await rm(tmp,{recursive:true,force:true})});
test.beforeEach(()=>{live='A';damage=null;requests=[]});
const buildOf=page=>page.locator('meta[name=luna-build]').getAttribute('content');
const checkpoint=page=>page.evaluate(()=>localStorage.getItem('luna-v1'));
async function open(page) {
  await page.goto(origin);
  await finishPill(page, { day: 1, prev: false });
  await page.locator('.dashboard').waitFor();
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.reload();
  await page.locator('.dashboard').waitFor();
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('A');
}
async function waitInstalled(page,build){
  await page.evaluate(async()=>{try{await (await navigator.serviceWorker.getRegistration()).update()}catch{}});
  await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting),{timeout:15000}).toBe(true);
  const status=await page.evaluate(async build=>{
    return lunaWorkerMessage((await navigator.serviceWorker.getRegistration()).waiting,'CHECK',build,10000);
  },build);
  expect(status).toBe('verified');
}
async function prompt(page){
  await page.evaluate(()=>lunaCheckUpdates());await expect(page.locator('#luna-update-bar')).toBeVisible();
}
test('Pages manifest hashes the full stamped shell, including late scripts and all assets',async()=>{
  for(const name of ['A','B']){
    const root=builds[name],raw=await readFile(join(root,'shell-manifest-'+SHA[name]+'.json'));
    const manifest=JSON.parse(raw);
    expect(await readFile(join(root,'privacy.html'),'utf8')).toBe(await readFile(join(ROOT,'privacy.html'),'utf8'));
    expect(manifest.build).toBe(SHA[name]);
    expect(Object.keys(manifest.files)).toEqual(expect.arrayContaining(['index.html','scripts/start.js','scripts/store.js','scripts/app.js','assets/pets/pixel_dragon.webp','assets/sky/moon.webp']));
    const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
    expect(await readFile(join(root,'sw.js'),'utf8')).toContain(hash(raw));
    for(const [path,digest] of Object.entries(manifest.files))expect(hash(await readFile(join(root,path)))).toBe(digest);
    expect(await readFile(join(root,'index.html'),'utf8')).toContain('name="luna-build" content="'+SHA[name]+'"');
  }
});
test('single pinned tab updates with guarded click; stale legacy version flag cannot suppress it; offline bytes remain exact',async({page,context})=>{
  await open(page);
  await page.evaluate(()=>{localStorage.setItem('luna-ui-version','b'.repeat(40));window.lunaBeforeUpdate=async()=>{localStorage.setItem('test-backup','ok');return true}});
  const before=await checkpoint(page);
  live='B';
  await waitInstalled(page,SHA.B);
  await prompt(page);
  await page.locator('#luna-update-bar button').click();
  await expect.poll(()=>buildOf(page),{timeout:20000}).toBe(SHA.B);
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await page.evaluate(()=>localStorage.getItem('test-backup'))).toBe('ok');
  expect(await checkpoint(page)).toBe(before);
  await context.setOffline(true);
  await page.reload();
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await buildOf(page)).toBe(SHA.B);
  expect(await checkpoint(page)).toBe(before);
  await expect(page.locator('#luna-update-bar')).toHaveCount(0);
});
test('guard missing or false and a second open tab never reload or change records',async({page,context})=>{
  await open(page); const before=await checkpoint(page);
  live='B';await waitInstalled(page,SHA.B);
  await page.evaluate(()=>delete window.lunaBeforeUpdate);
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('Проверка сохранения данных ещё недоступна');
  await page.evaluate(()=>window.lunaBeforeUpdate=async()=>false);
  await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('заверши запись');
  expect(await checkpoint(page)).toBe(before);
  const second=await context.newPage();await second.goto(origin);await second.locator('.dashboard').waitFor();
  await page.evaluate(()=>window.lunaBeforeUpdate=async()=>true);
  await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('Закрой все вкладки');
  expect(await buildOf(second)).toBe(SHA.A);
  expect(await buildOf(page)).toBe(SHA.A);
  expect(await checkpoint(page)).toBe(before);
  await second.close();
});
test('waiting shell damaged before natural activation offline retains prior shell; network repair switches after reload',async({page,context})=>{
  await open(page); const before=await checkpoint(page);
  live='B';await waitInstalled(page,SHA.B);
  await page.evaluate(async build=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.endsWith('shell:'+build)));
    await cache.delete(new URL('index.html',location.href));
  },SHA.B);
  // Chromium's offline simulation does not reliably disable the service worker's own fetch.
  damage=()=>({status:503});
  await context.setOffline(true);
  await page.close();
  const next=await context.newPage();await next.goto(origin);
  await next.locator('.dashboard').waitFor();
  expect(await buildOf(next)).toBe(SHA.A);
  expect(await next.evaluate(()=>window.__fixtureBuild)).toBe('A');
  expect(await checkpoint(next)).toBe(before);
  await context.setOffline(false);damage=null;
  await next.reload();
  await expect.poll(()=>buildOf(next)).toBe(SHA.B);
  await expect.poll(()=>next.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await checkpoint(next)).toBe(before);
});
test('mixed bytes / missing dependency during B install keep A; C deployment can be retried',async({page,context})=>{
  await open(page);const before=await checkpoint(page);
  live='B';damage=(path)=>path==='scripts/app.js'?{build:'A'}:null;
  await page.evaluate(async()=>{try{await (await navigator.serviceWorker.getRegistration()).update()}catch{}});
  await expect.poll(()=>page.evaluate(async()=>!(await navigator.serviceWorker.getRegistration()).installing),{timeout:15000}).toBe(true);
  expect(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(false);
  await context.setOffline(true);await page.reload();
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('A');
  expect(await checkpoint(page)).toBe(before);
  await context.setOffline(false);
  live='C';damage=null;
  await waitInstalled(page,SHA.C);
  await page.evaluate(()=>window.lunaBeforeUpdate=async()=>true);await prompt(page);
  await page.locator('#luna-update-bar button').click();
  await expect.poll(()=>buildOf(page),{timeout:20000}).toBe(SHA.C);
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('C');
  expect(await checkpoint(page)).toBe(before);
});
test('uncontrolled mixed production index cannot execute app or mutate records',async({page})=>{
  live='B';damage=(path)=>path==='scripts/calendar.js'?{build:'A'}:path==='scripts/app.js'?{status:404}:null;
  await page.addInitScript(()=>localStorage.setItem('luna-v1','{"sentinel":"keep"}'));
  await page.goto(origin);
  await expect(page.locator('#app')).toContainText('Не удалось загрузить целую версию');
  expect(await checkpoint(page)).toBe('{"sentinel":"keep"}');
  expect(await page.evaluate(()=>window.__fixtureBuild)).toBeUndefined();
});

test('a pinned old document receives old lazy resources after explicit activation and worker restart',async({page,context})=>{
  await open(page);live='B';await waitInstalled(page,SHA.B);
  await page.evaluate(async build=>{
    window.__changed=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>window.__changed=true,{once:true});
    const reg=await navigator.serviceWorker.getRegistration();
    return lunaWorkerMessage(reg.waiting,'ACTIVATE',build,10000);
  },SHA.B);
  await expect.poll(()=>page.evaluate(()=>window.__changed)).toBe(true);
  // Deliberately leave the old document open instead of reloading.
  expect(await buildOf(page)).toBe(SHA.A);
  const cdp=await context.newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  const js=await page.evaluate(()=>fetch('scripts/app.js?luna_refresh=ignored').then(r=>r.text()));
  expect(js).toContain("window.__fixtureBuild='A'");
  expect(js).not.toContain("window.__fixtureBuild='B'");
  const newPage=await context.newPage();await newPage.goto(origin);
  await expect.poll(()=>newPage.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await buildOf(newPage)).toBe(SHA.B);
  expect(await page.evaluate(()=>fetch('scripts/app.js').then(r=>r.text()))).toContain("window.__fixtureBuild='A'");
  await newPage.close();
});

test('a late guard refusal leaves the old document pinned; retry only reloads after both phases pass',async({page})=>{
  await open(page);live='B';await waitInstalled(page,SHA.B);
  await page.evaluate(()=>{window.guardPhases=[];window.lunaBeforeUpdate=async({phase})=>{guardPhases.push(phase);return phase==='before-activate'}});
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('заверши запись');
  expect(await page.evaluate(()=>guardPhases)).toEqual(['before-activate','before-reload']);
  expect(await buildOf(page)).toBe(SHA.A);
  expect(await page.evaluate(()=>fetch('scripts/app.js').then(r=>r.text()))).toContain("window.__fixtureBuild='A'");
  await page.evaluate(()=>window.lunaBeforeUpdate=async()=>true);
  await page.locator('#luna-update-bar button').click();
  await expect.poll(()=>buildOf(page)).toBe(SHA.B);
});
test('wrong manifest, a missing dependency and a mid-install C deploy fail closed until retry',async({page})=>{
  await open(page);
  live='B';
  async function rejectInstall(){
    await page.evaluate(async()=>{try{await (await navigator.serviceWorker.getRegistration()).update()}catch{}});
    await expect.poll(()=>page.evaluate(async()=>!(await navigator.serviceWorker.getRegistration()).installing),{timeout:15000}).toBe(true);
    expect(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(false);
    expect(await buildOf(page)).toBe(SHA.A);
  }
  damage=path=>path==='shell-manifest-'+SHA.B+'.json'?{build:'A',path:'shell-manifest-'+SHA.A+'.json'}:null;
  await rejectInstall();
  damage=path=>path==='scripts/app.js'?{status:404}:null;
  await rejectInstall();
  // The B manifest from the failed attempt remains cached; switch the live
  // release on the missing dependency to simulate publication during repair.
  damage=path=>{if(path==='scripts/app.js'){live='C';return {build:'C'}}return null};
  await rejectInstall();
  expect(live).toBe('C');
  damage=null;await waitInstalled(page,SHA.C);
  await page.evaluate(()=>window.lunaBeforeUpdate=async()=>true);
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect.poll(()=>buildOf(page)).toBe(SHA.C);
});

test('real pre-update hook snapshots actual bytes without Disk, reuses unchanged copy and restores through Settings',async({page})=>{
  await open(page);
  await page.evaluate(()=>{S.days['2026-11-10']={note:'before-update'};save()});
  const before=await checkpoint(page);
  const daily=await page.evaluate(()=>localStorage.getItem('luna-snap-daily'));
  live='B';await waitInstalled(page,SHA.B);
  await page.locator('#quick-entry').click();
  await page.locator('#nt').fill('unsaved draft');
  expect(await page.evaluate(async build=>window.lunaBeforeUpdate({build,phase:'before-activate'}),SHA.B)).toBe(false);
  await page.locator('.sheet-close').first().click();
  await page.locator('#draft-drop').click();
  let releaseSync;const syncGate=new Promise(resolve=>{releaseSync=resolve});
  await page.route('https://cloud-api.yandex.net/**',async route=>{await syncGate;await route.abort()});
  await page.evaluate(()=>{ydSet({tok:'synthetic-token',exp:Date.now()+60000});ydSync()});
  await expect.poll(()=>page.evaluate(()=>YD.busy)).toBe(true);
  expect(await page.evaluate(async build=>window.lunaBeforeUpdate({build,phase:'before-activate'}),SHA.B)).toBe(false);
  releaseSync();await expect.poll(()=>page.evaluate(()=>YD.busy)).toBe(false);
  await page.evaluate(()=>localStorage.removeItem('luna-yd'));
  expect(await page.evaluate(()=>storeUpdateSnapshots())).toEqual([]);
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect.poll(()=>buildOf(page)).toBe(SHA.B);
  await expect.poll(()=>page.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await page.evaluate(()=>localStorage.getItem('luna-started-build'))).toBe(SHA.B);
  const snaps=await page.evaluate(()=>storeUpdateSnapshots());
  expect(snaps).toHaveLength(1);expect(snaps[0].raw).toBe(before);
  expect(await page.evaluate(()=>localStorage.getItem('luna-snap-daily'))).toBe(daily);
  expect(await checkpoint(page)).toBe(before);
  await page.evaluate(()=>{S.days['2026-11-10'].note='newer';save()});
  await page.locator('#set').click();await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.locator('[data-update-snap]').click();await expect(page.locator('#cy')).toBeVisible();
  expect(await page.evaluate(()=>S.days['2026-11-10'].note)).toBe('newer');
  await page.locator('#cy').click();
  await expect.poll(()=>page.evaluate(()=>S.days['2026-11-10'].note)).toBe('before-update');
  expect(await page.evaluate(()=>storeUpdateSnapshots())).toHaveLength(1);
  // Repeat restore: no duplicate history records.
  await page.locator('#set').click();await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.locator('[data-update-snap]').click();await page.locator('#cy').click();
  await expect.poll(()=>page.evaluate(()=>Object.keys(S.days).filter(x=>x==='2026-11-10').length)).toBe(1);
});
test('second real phase snapshots only changed raw; keeps newest three without overwriting pre/daily',async({page})=>{
  await open(page);
  const result=await page.evaluate(async build=>{
    storeSnapPre();const pre=localStorage.getItem('luna-snap-pre'),daily=localStorage.getItem('luna-snap-daily');
    const run=phase=>window.lunaBeforeUpdate({build,phase});
    const statuses=[await run('before-activate'),await run('before-reload')];
    const unchanged=storeUpdateSnapshots().length;
    for(let i=1;i<=4;i++){S.days['2026-11-10']={note:'note-'+i};save();statuses.push(await run('before-reload'))}
    return {statuses,unchanged,snaps:storeUpdateSnapshots().map(x=>JSON.parse(x.raw).days['2026-11-10'].note),pre:localStorage.getItem('luna-snap-pre')===pre,daily:localStorage.getItem('luna-snap-daily')===daily};
  },SHA.B);
  expect(result).toEqual({statuses:[true,true,true,true,true,true],unchanged:1,snaps:['note-4','note-3','note-2'],pre:true,daily:true});
});
test('quota blocks explicit update and automatic new-build startup; retry preserves the raw profile',async({page,context})=>{
  await open(page);const before=await checkpoint(page);
  live='B';await waitInstalled(page,SHA.B);
  await context.addInitScript(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='luna-snap-update' && !localStorage.getItem('test-quota-released'))throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)};
  });
  // Apply the same quota fault to the already-open document.
  await page.evaluate(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='luna-snap-update')throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)}});
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('Не удалось сохранить копию');
  expect(await buildOf(page)).toBe(SHA.A);expect(await checkpoint(page)).toBe(before);
  await page.close();
  const next=await context.newPage();await next.goto(origin);
  await expect(next.locator('#store-update-recovery')).toBeVisible();
  expect(await buildOf(next)).toBe(SHA.B);
  expect(await next.locator('#setup-start')).toHaveCount(0);expect(await checkpoint(next)).toBe(before);
  expect(await next.evaluate(()=>window.__fixtureBuild)).toBeUndefined();
  expect(await next.evaluate(()=>localStorage.getItem('luna-started-build'))).toBe(SHA.A);
  await next.evaluate(()=>localStorage.setItem('test-quota-released','1'));
  await next.locator('#store-update-retry').click();
  await expect.poll(()=>next.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await next.evaluate(()=>storeUpdateSnapshots()[0].raw)).toBe(before);
  expect(await checkpoint(next)).toBe(before);
});
test('exact v28 migrates to combined shell; verified old fallback survives legacy cache deletion and network loss',async({page,context})=>{
  const old='d673a87d6f66375d9c0216c4160588f9b0126ca6';
  live='legacy';await page.goto(origin);await page.locator('#go').click();await page.locator('.dashboard').waitFor();
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(()=>{S.days['2026-11-10']={note:'legacy-note'};save()});
  const before=await checkpoint(page);
  live='B';
  await page.evaluate(async()=>await (await navigator.serviceWorker.getRegistration()).update());
  await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting),{timeout:15000}).toBe(true);
  expect(await page.evaluate(async old=>(await caches.keys()).some(n=>n.endsWith('shell:'+old)),old)).toBe(true);
  await page.evaluate(async b=>{
    for(const n of await caches.keys())if(n.startsWith('luna-'))await caches.delete(n);
    const name=(await caches.keys()).find(n=>n.endsWith('shell:'+b));
    await (await caches.open(name)).delete(new URL('index.html',location.href));
  },SHA.B);
  damage=()=>({status:503});await context.setOffline(true);await page.close();
  const next=await context.newPage();await next.goto(origin);await next.locator('.dashboard').waitFor();
  expect(await buildOf(next)).toBe(old);expect(await checkpoint(next)).toBe(before);
  damage=null;await context.setOffline(false);await next.reload();
  await expect.poll(()=>next.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await next.evaluate(()=>storeUpdateSnapshots()[0].raw)).toBe(before);
  expect(await next.evaluate(()=>S.days['2026-11-10'].note)).toBe('legacy-note');
  expect(await next.evaluate(()=>localStorage.getItem('luna-started-build'))).toBe(SHA.B);
  const startedEpoch=await next.evaluate(()=>localStorage.getItem('luna-started-legacy-epoch'));
  expect(startedEpoch).toMatch(/^[0-9a-f]{32}$/);
  // B has already started once. Damage it again and write a day in the true
  // legacy fallback (which cannot itself update the new startup marker).
  await next.evaluate(async b=>{
    const name=(await caches.keys()).find(n=>n.endsWith('shell:'+b));
    await (await caches.open(name)).delete(new URL('index.html',location.href));
  },SHA.B);
  damage=()=>({status:503});await context.setOffline(true);
  await next.reload();await next.locator('.dashboard').waitFor();
  expect(await buildOf(next)).toBe(old);
  await next.evaluate(()=>{S.days['2026-11-10'].note='edited-on-legacy';save()});
  const edited=await checkpoint(next);
  expect(await next.evaluate(()=>localStorage.getItem('luna-started-build'))).toBe(SHA.B);
  damage=null;await context.setOffline(false);await next.reload();
  await expect.poll(()=>next.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await next.evaluate(()=>storeUpdateSnapshots()[0].raw)).toBe(edited);
  expect(await next.evaluate(()=>S.days['2026-11-10'].note)).toBe('edited-on-legacy');
  expect(await next.evaluate(()=>localStorage.getItem('luna-started-legacy-epoch'))).not.toBe(startedEpoch);
});
test('production native-only authoritative state is backed up before first write; bridge or snapshot failure blocks startup',async({page,context})=>{
  // Seed with a real synthetic profile from the app, then clear the web mirror.
  await open(page);await page.evaluate(()=>{S.days['2026-11-10']={note:'native-only'};save()});
  const native=await checkpoint(page);await page.close();
  await context.addInitScript(({native})=>{
    if(!localStorage.getItem('mock-native'))localStorage.setItem('mock-native',native);
    localStorage.removeItem('luna-v1');
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k==='luna-snap-update'&&localStorage.getItem('mock-native-quota'))throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)};
    window.AndroidApp={hasPillActions:true,validPillSession:()=>true,notificationsAllowed:()=>true,setBars:()=>{},setSchedule:()=>{},versionCode:()=>1,
      pillStorage(session,op,body){
        if(op==='load'){
          if(localStorage.getItem('mock-bridge-fail'))throw Error('bridge unavailable');
          return JSON.stringify({state:localStorage.getItem('mock-native')});
        }
        if(op==='outstanding')return JSON.stringify({dates:[]});
        if(op==='save'){
          if(!localStorage.getItem('luna-snap-update'))throw Error('native save before snapshot');
          localStorage.setItem('mock-native',JSON.parse(body).state);
          localStorage.setItem('mock-save-called','yes');
          return JSON.stringify({actions:[]});
        }
        return '{}';
      }
    };
    window.addEventListener('load',()=>window.postMessage('luna-pill/test','*'));
    if(!localStorage.getItem('mock-bridge-ready'))localStorage.setItem('mock-bridge-fail','1');
  },{native});
  live='B';
  // A new uncontolled origin path still starts only after verified native snapshot.
  const next=await context.newPage();await next.goto(origin);
  // Explicitly update worker on the network; A may already be active. A itself
  // is already marked started, but any bridge failure still closes production startup.
  await expect(next.locator('#store-update-recovery')).toBeVisible();
  expect(await next.evaluate(()=>localStorage.getItem('mock-native'))).toBe(native);
  expect(await next.evaluate(()=>localStorage.getItem('mock-save-called'))).toBeNull();
  // Clear the bridge fault, force the current worker to fetch B, then reopen.
  await next.evaluate(async()=>{localStorage.removeItem('mock-bridge-fail');localStorage.setItem('mock-bridge-ready','1');localStorage.setItem('mock-native-quota','1');try{await (await navigator.serviceWorker.getRegistration()).update()}catch{}});
  await expect.poll(()=>next.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(true);
  await next.close();
  const recovered=await context.newPage();await recovered.goto(origin);
  await expect(recovered.locator('#store-update-recovery')).toBeVisible();
  expect(await recovered.evaluate(()=>localStorage.getItem('mock-native'))).toBe(native);
  expect(await recovered.evaluate(()=>localStorage.getItem('mock-save-called'))).toBeNull();
  await recovered.evaluate(()=>localStorage.removeItem('mock-native-quota'));
  await recovered.locator('#store-update-retry').click();
  await expect.poll(()=>recovered.evaluate(()=>window.__fixtureBuild)).toBe('B');
  expect(await recovered.evaluate(()=>storeUpdateSnapshots()[0].raw)).toBe(native);
  expect(await recovered.evaluate(()=>S.days['2026-11-10'].note)).toBe('native-only');
  expect(await recovered.evaluate(()=>localStorage.getItem('mock-save-called'))).toBe('yes');
});

test('profile changed during app.js download is snapshotted again before startup normalization',async({browser,page})=>{
  await open(page);await page.evaluate(()=>{S.days['2026-11-10']={note:'first'};save()});
  const first=await checkpoint(page);const changed=JSON.stringify({...JSON.parse(first),days:{'2026-11-10':{note:'arrived during boot'}}});
  live='B';
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.addInitScript(raw=>localStorage.setItem('luna-v1',raw),first);
    const fresh=await context.newPage();
    let release,requested;const gate=new Promise(r=>release=r),entered=new Promise(r=>requested=r);
    await fresh.route('**/scripts/app.js',async route=>{requested();await gate;await route.continue()});
    const navigation=fresh.goto(origin,{waitUntil:'domcontentloaded'});
    await entered;
    expect(await fresh.evaluate(()=>storeUpdateSnapshots()[0].raw)).toBe(first);
    await fresh.evaluate(raw=>localStorage.setItem('luna-v1',raw),changed);
    release();await navigation;
    await expect.poll(()=>fresh.evaluate(()=>window.__fixtureBuild)).toBe('B');
    expect(await fresh.evaluate(()=>storeUpdateSnapshots().map(x=>x.raw))).toEqual([changed,first]);
    expect(await fresh.evaluate(()=>S.days['2026-11-10'].note)).toBe('arrived during boot');
    expect(await fresh.evaluate(()=>localStorage.getItem('luna-started-build'))).toBe(SHA.B);
  }finally{await context.close()}
});

test('an open diary with missing authoritative raw refuses update rather than pretending first empty install',async({page})=>{
  await open(page);await page.evaluate(()=>{S.days['2026-11-10']={note:'still in memory'};save()});
  live='B';await waitInstalled(page,SHA.B);
  await page.evaluate(()=>localStorage.removeItem('luna-v1'));
  await prompt(page);await page.locator('#luna-update-bar button').click();
  await expect(page.locator('#luna-update-bar')).toContainText('Не удалось прочитать сохранённый профиль');
  expect(await buildOf(page)).toBe(SHA.A);
  expect(await page.evaluate(()=>S.days['2026-11-10'].note)).toBe('still in memory');
  expect(await page.evaluate(()=>storeUpdateSnapshots())).toEqual([]);
  expect(await checkpoint(page)).toBeNull();
});

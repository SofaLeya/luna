const {test, expect} = require('@playwright/test');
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
    for(const entry of ['index.html','sw.js','manifest.webmanifest','assets','scripts','styles','tools',...(await readdir(ROOT)).filter(n=>/^icon-.*\.png$/.test(n))])await cp(join(ROOT,entry),join(source,entry),{recursive:true});
    const js=join(source,'scripts/app.js');
    await writeFile(js,(await readFile(js,'utf8'))+`\nwindow.__fixtureBuild='${name}';\n`);
    const calendar=join(source,'scripts/calendar.js');
    await writeFile(calendar,(await readFile(calendar,'utf8'))+'\n// fixture '+name+'\n');
    execFileSync(process.execPath,[join(source,'tools/build-web.mjs'),target,SHA[name]]);
    builds[name]=target;
  }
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
  await page.locator('#go').click();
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
    expect(manifest.build).toBe(SHA[name]);
    expect(Object.keys(manifest.files)).toEqual(expect.arrayContaining(['index.html','scripts/start.js','scripts/app.js','assets/pets/pixel_dragon.webp','assets/sky/moon.webp']));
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

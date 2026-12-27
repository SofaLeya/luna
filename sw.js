// Immutable, verified application shell. Source mode is localhost-only.
const BUILD = 'development';
const MANIFEST_HASH = 'development';
const LEGACY = null;
const FILES = [
  'index.html', 'manifest.webmanifest', 'styles/base.css', 'styles/screens.css', 'styles/setup.css',
  'scripts/start.js', 'scripts/app.js', 'scripts/store.js', 'scripts/screens.js', 'scripts/calendar.js', 'scripts/blister.js', 'assets/fonts/manrope-cyrillic.woff2', 'assets/fonts/manrope-latin.woff2',
  'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png',
  ...['dream','moon','pink','stars','dusk','crescent','cloudbank'].map(id => 'assets/sky/' + id + '.webp'),
  ...['kitty','bunny','fox','panda','corgi','unicorn','dragon','deer','penguin','koala','owl',
    'llama','hedgehog','dino','capybara','raccoon','whale','axolotl','unicorn-rest',
    'pixel_kitty','pixel_bunny','pixel_fox','pixel_ghost','pixel_mooncat','pixel_hedgehog','pixel_owl','pixel_dragon'].map(id => 'assets/pets/' + id + '.webp'),
];
const base = new URL(self.registration.scope);
const urlFor = path => new URL(path,base).href;
const prefix='lunashell:v2:'+encodeURIComponent(base.href)+':';
const metaName=prefix+'metadata';
const cacheName=build=>prefix+'shell:'+build;
const key=(type,id)=>urlFor('__luna_meta__/'+type+'/'+encodeURIComponent(id));
const validBuild = id => typeof id==='string' && (/^[0-9a-f]{40}$/.test(id) || id==='development');
const dev = BUILD==='development' && /^(127\.0\.0\.1|localhost)$/.test(base.hostname);
const digest = async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const manifestPath = build=>`shell-manifest-${build}.json`;
const failure = () => new Response('Не удалось загрузить целую версию Луны. Проверь интернет и повтори.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
function parseManifest(raw,build) {
  const m=JSON.parse(raw);
  if(m.build!==build || !m.files || typeof m.files!=='object' || Array.isArray(m.files) || !m.files['index.html']) throw Error('manifest');
  for(const [path,hash] of Object.entries(m.files)) {
    if(!/^(?:index\.html|manifest\.webmanifest|icon-[\w-]+\.png|(?:scripts|styles|assets)\/[\w./-]+)$/.test(path) ||
      path.split('/').some(part=>!part||part==='.'||part==='..') || !/^[0-9a-f]{64}$/.test(hash)) throw Error('manifest path/hash');
  }
  if(build!==LEGACY?.build && !m.files['scripts/store.js']) throw Error('missing required scripts/store.js');
  for(const path of ['scripts/start.js','scripts/app.js','scripts/screens.js','scripts/calendar.js','scripts/blister.js','styles/base.css','styles/screens.css','manifest.webmanifest','icon-192.png']) {
    if(!m.files[path])throw Error('missing required '+path);
  }
  return m;
}
async function metaRead(type,id) {
  const r=await (await caches.open(metaName)).match(key(type,id));
  try{return r?await r.json():null}catch{return null}
}
async function metaWrite(type,id,value) {
  await (await caches.open(metaName)).put(key(type,id),new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}}));
}
async function fetchExact(path,hash) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetch(urlFor(path),{cache:'no-store',redirect:'error',signal:controller.signal});
    if(!response.ok || response.url!==urlFor(path) || await digest(await response.clone().arrayBuffer())!==hash) throw Error('wrong bytes: '+path);
    return response;
  }finally{clearTimeout(timer)}
}
async function matches(response,hash) {
  return !!response && response.ok && await digest(await response.clone().arrayBuffer())===hash;
}
async function getManifest(build,expectedHash,allowNetwork=false) {
  const cache=await caches.open(cacheName(build));
  let response=await cache.match(key('manifest',build));
  if(!await matches(response,expectedHash)) {
    if(!allowNetwork)throw Error('manifest missing');
    response=await fetchExact(manifestPath(build),expectedHash);
    parseManifest(await response.clone().text(),build);
    await cache.put(key('manifest',build),response.clone());
  }
  return parseManifest(await response.text(),build);
}
async function verify(build,hash,repair=false) {
  const manifest=await getManifest(build,hash,repair);
  const cache=await caches.open(cacheName(build));
  const entries=Object.entries(manifest.files);
  // A small bounded batch saves the per-file latency on phones without racing
  // a rejected install: finish every in-flight operation before reporting failure.
  for(let i=0;i<entries.length;i+=6){
    const results=await Promise.allSettled(entries.slice(i,i+6).map(async([path,expected])=>{
      const url=urlFor(path);
      if(!await matches(await cache.match(url),expected)) {
        if(!repair)throw Error('missing or changed shell file '+path);
        await cache.put(url,await fetchExact(path,expected));
      }
    }));
    if(results.some(result=>result.status==='rejected'))throw results.find(result=>result.status==='rejected').reason;
  }
  return manifest;
}
async function activateRecord(build,hash) {
  const old=await metaRead('activated',build);
  if(!old)await metaWrite('activated',build,{build,hash,time:Date.now()});
}
async function activatedRecords() {
  const meta=await caches.open(metaName);
  const requests=await meta.keys();
  const records=await Promise.all(requests.filter(r=>r.url.startsWith(urlFor('__luna_meta__/activated/'))).map(async r=>{
    try{return await (await meta.match(r)).json()}catch{return null}
  }));
  return records.filter(x=>x&&validBuild(x.build)&&/^[0-9a-f]{64}$/.test(x.hash)&&Number.isFinite(x.time)).sort((a,b)=>b.time-a.time);
}
// Only the known v28 release can be copied into an immutable fallback. An already
// mixed legacy cache is not repaired/guessed. Never delete or rewrite the old cache.
async function captureLegacy() {
  if(!LEGACY || !await caches.has('luna-shell-v28'))return;
  const legacy=await caches.open('luna-shell-v28');
  const raw=JSON.stringify(LEGACY);
  const hash=await digest(new TextEncoder().encode(raw));
  const existing=await metaRead('activated',LEGACY.build);
  if(existing)return;
  const responses=[];
  for(const [path,expected] of Object.entries(LEGACY.files)) {
    const response=await legacy.match(urlFor(path));
    if(!await matches(response,expected))return;
    responses.push([path,response]);
  }
  const cache=await caches.open(cacheName(LEGACY.build));
  for(const [path,response] of responses)await cache.put(urlFor(path),response);
  await cache.put(key('manifest',LEGACY.build),new Response(raw));
  await verify(LEGACY.build,hash);
  await activateRecord(LEGACY.build,hash);
}
// Local source-mode tests retain a snapshot of the local test server only.
// Published SHA builds must have the stamped manifest and cannot enter this path.
async function installDev() {
  const cache=await caches.open(cacheName(BUILD)), files={};
  for(const path of FILES) {
    const r=await fetch(urlFor(path),{cache:'no-store'});
    if(!r.ok)throw Error(path);
    files[path]=await digest(await r.clone().arrayBuffer());
    await cache.put(urlFor(path),r);
  }
  const raw=JSON.stringify({build:BUILD,files});
  const hash=await digest(new TextEncoder().encode(raw));
  await cache.put(key('manifest',BUILD),new Response(raw));
  await metaWrite('dev',BUILD,{hash});
  return hash;
}
async function currentHash() {
  if(dev)return (await metaRead('dev',BUILD))?.hash;
  if(!validBuild(BUILD) || BUILD==='development' || !/^[0-9a-f]{64}$/.test(MANIFEST_HASH)) throw Error('unstamped worker');
  return MANIFEST_HASH;
}
let pendingVerification;
async function currentVerified(repair=true) {
  if(!pendingVerification)pendingVerification=(async()=>{
    const hash=await currentHash();
    if(!hash) throw Error('no manifest');
    await verify(BUILD,hash,repair);
    return {build:BUILD,hash};
  })().finally(()=>{pendingVerification=null});
  return pendingVerification;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  if(dev)await installDev();
  else {
    await captureLegacy();
    await currentVerified(true);
  }
  // No skipWaiting here: existing documents retain their previous controller.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  try {const current=await currentVerified(true);await activateRecord(current.build,current.hash)} catch {
    // All tabs may have closed while a waiting cache was damaged and offline.
    // Fetch will validate a previously activated build instead, or fail closed.
  }
  // No caches.delete and no clients.claim: never adopt an unpinned legacy document.
})()));
async function navigation() {
  try {
    const current=await currentVerified(true);
    await activateRecord(current.build,current.hash);
    return current;
  } catch {
    for(const old of await activatedRecords()) {
      if(old.build===BUILD)continue;
      try{await verify(old.build,old.hash);return old}catch{}
    }
    return null;
  }
}
async function pinnedResource(event,path) {
  if(!event.clientId)return failure();
  const pin=await metaRead('pin',event.clientId);
  if(!pin || !validBuild(pin.build)||!/^[0-9a-f]{64}$/.test(pin.hash))return failure();
  const manifest=await getManifest(pin.build,pin.hash);
  const expected=manifest.files[path];
  if(!expected)return failure();
  const r=await (await caches.open(cacheName(pin.build))).match(urlFor(path));
  if(await matches(r,expected))return r;
  try {const bytes=await fetchExact(path,expected);await (await caches.open(cacheName(pin.build))).put(urlFor(path),bytes.clone());return bytes}catch{return failure()}
}
self.addEventListener('fetch',event=>{
  const request=event.request,u=new URL(request.url);
  if(request.method!=='GET'||!u.href.startsWith(base.href))return;
  const path=u.pathname.slice(base.pathname.length);
  // version.txt is a network-only discovery hint, never a source of shell bytes.
  if(path==='version.txt')return;
  if(request.mode==='navigate' && (path===''||path==='index.html')){
    event.respondWith((async()=>{
      try{
        const selected=await navigation();
        if(!selected||!event.resultingClientId)return failure();
        const manifest=await getManifest(selected.build,selected.hash);
        const response=await (await caches.open(cacheName(selected.build))).match(urlFor('index.html'));
        if(!await matches(response,manifest.files['index.html']))return failure();
        // The known v28 fallback cannot update the new startup marker itself.
        // Mark each legacy navigation durably, so a later repair of an already
        // started SHA cannot bypass protecting the data edited in legacy.
        if(selected.build===LEGACY?.build){
          const epoch=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
          await metaWrite('legacy-fallback',LEGACY.build,{epoch});
        }
        await metaWrite('pin',event.resultingClientId,selected);
        return response;
      }catch{return failure()}
    })());
    return;
  }
  // Ignore cache-busting query parameters, including legacy luna_refresh: shell
  // requests are always pinned. Unexpected requests are never network fallback.
  if(/^(?:index\.html|manifest\.webmanifest|icon-[\w-]+\.png|(?:scripts|styles|assets)\/)/.test(path)){
    event.respondWith(pinnedResource(event,path).catch(()=>failure()));
  }
});
self.addEventListener('message',event=>{
  const msg=event.data, port=event.ports?.[0];
  if(!port||!msg||!['CHECK','ACTIVATE'].includes(msg.type))return;
  if(msg.build!==BUILD){port.postMessage({status:'other-build'});return;}
  event.waitUntil((async()=>{
    try {
      await currentVerified(true);
      if(msg.type==='ACTIVATE'){
        const sourceId=event.source?.id;
        // Never explicitly activate from a legacy or uncontrolled page, or if
        // another page may be editing. Natural activation remains safe.
        const pin=sourceId&&await metaRead('pin',sourceId);
        const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
        if(!pin||windows.length!==1||windows[0].id!==sourceId){port.postMessage({status:'close-tabs'});return;}
        port.postMessage({status:'verified'});
        await self.skipWaiting();
      }else port.postMessage({status:'verified'});
    }catch{port.postMessage({status:'retry'})}
  })());
});

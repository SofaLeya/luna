// The APK sends the capability to the main frame, restricted to Luna's HTTPS origin.
// On production builds all scripts must match the integrity map embedded in this HTML.
// Loading each one before app.js means a partial/mixed deployment cannot start the diary.
const lunaBootScript = document.currentScript;
const lunaBootBuild = document.querySelector('meta[name="luna-build"]')?.content;
async function loadLunaApp() {
  try {
    const hashes = lunaBootBuild==='development' ? {} : JSON.parse(lunaBootScript.dataset.sri);
    if(lunaBootBuild!=='development' && lunaBootPaths.some(path=>!/^sha256-[A-Za-z0-9+/]{43}=$/.test(hashes[path]||''))) throw Error('missing integrity');
    if(lunaBootBuild!=='development' && [...document.querySelectorAll('link[rel=stylesheet]')].some(link=>!link.sheet))throw Error('missing stylesheet');
    for (const path of lunaBootPaths) {
      if(path==='scripts/app.js' && lunaBootBuild!=='development'){
        window.lunaBootEpoch=await storeReadLegacyEpoch();
        const got=storeRawProfile({boot:true,strict:true});
        if(!storeUpdateBootCheck(got)){storeUpdateRecoveryPage();return}
        window.lunaBootProfileRead=true;
        window.lunaBootProfileRaw=got.raw;
      }
      await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=path;
      if(hashes[path]) script.integrity=hashes[path];
      script.onload=resolve;script.onerror=reject;
      document.head.appendChild(script);
      });
    }
  } catch {
    const app=document.getElementById('app');
    app.innerHTML='<div class="card" id="store-shell"><p role="alert">Не удалось загрузить целую версию Луны. Записи не изменены.</p><button class="btn main" id="store-reload" type="button">Повторить</button></div>';
    app.querySelector('button').onclick=()=>location.reload();
  }
}
const lunaBootPaths = ['scripts/screens.js','scripts/calendar.js','scripts/blister.js','scripts/store.js','scripts/app.js'];
function lunaAcceptSession(session) {
  if (!session || !window.AndroidApp || !AndroidApp.validPillSession(session)) return false;
  window.lunaPillSession=session;
  loadLunaApp();
  return true;
}
function lunaNativeFail() {
  const app=document.getElementById('app');
  if(!app)return;
  app.innerHTML='<div class="card" id="store-shell"><p role="alert">Не удалось подключить хранилище Android. Записи не изменены.</p><button class="btn main" id="store-reload" type="button">Повторить</button></div>';
  app.querySelector('button').onclick=()=>location.reload();
}
function lunaWaitForBridge(then) {
  if (window.AndroidApp?.hasPillActions) return then();
  if (!window.LunaNative) return loadLunaApp();
  let n=0;
  const id=setInterval(()=>{
    if (window.AndroidApp?.hasPillActions) { clearInterval(id); then(); }
    else if (++n>500) { clearInterval(id); lunaNativeFail(); }
  }, 20);
}
lunaWaitForBridge(()=>{
  // Real APK injects LunaNative. Mock tests only stub AndroidApp and keep the
  // window-message session. Missing LunaHost on a real APK is fail-closed.
  if (window.LunaNative && !window.LunaHost) { lunaNativeFail(); return; }
  let done=false;
  const fail=()=>{ if(done)return; done=true; if(window.LunaNative) lunaNativeFail(); };
  const accept=session=>{
    if (done) return false;
    if (!lunaAcceptSession(session)) return false;
    done=true;
    return true;
  };
  if (window.LunaHost) {
    window.LunaHost.onmessage=event=>{
      if (accept(typeof event.data==='string'?event.data:'')) window.LunaHost.onmessage=null;
    };
    window.LunaHost.postMessage('session');
  }
  function receiveSession(event) {
    if (typeof event.data!=='string' || !event.data.startsWith('luna-pill/')) return;
    if (!accept(event.data.slice('luna-pill/'.length))) return;
    window.removeEventListener('message',receiveSession);
  }
  window.addEventListener('message',receiveSession);
  if (window.LunaNative) setTimeout(fail, 10000);
});

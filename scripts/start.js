// The APK sends the capability to the main frame, restricted to Luna's HTTPS origin.
// On production builds all scripts must match the integrity map embedded in this HTML.
// Loading each one before app.js means a partial/mixed deployment cannot start the diary.
const lunaBootScript = document.currentScript;
const lunaBootBuild = document.querySelector('meta[name="luna-build"]')?.content;
const lunaBootPaths = ['scripts/screens.js','scripts/calendar.js','scripts/blister.js','scripts/store.js','scripts/app.js'];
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
if (window.AndroidApp?.hasPillActions) {
  function receiveSession(event) {
    if (typeof event.data!=='string' || !event.data.startsWith('luna-pill/')) return;
    const session=event.data.slice('luna-pill/'.length);
    if (!AndroidApp.validPillSession(session)) return;
    window.removeEventListener('message',receiveSession);
    window.lunaPillSession=session;
    loadLunaApp();
  }
  window.addEventListener('message',receiveSession);
} else {
  loadLunaApp();
}

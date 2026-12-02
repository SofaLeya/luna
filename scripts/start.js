// The APK sends the capability to the main frame, restricted to Luna's HTTPS origin.
function loadLunaApp() {
  const script=document.createElement('script');
  script.src='scripts/app.js';
  document.head.appendChild(script);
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

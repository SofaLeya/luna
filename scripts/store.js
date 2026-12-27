/* Локальная сохранность: проверка копий, карантин, снимки, ID списков. */
const STORE_Q = 'luna-v1-quarantine';
const STORE_PRE = 'luna-snap-pre';
const STORE_DAY = 'luna-snap-daily';
const STORE_HOLD = 'luna-sync-hold';

function storeWrite(key, val) {
  try {
    localStorage.setItem(key, val);
    return localStorage.getItem(key) === val;
  } catch (e) { return false; }
}
function storeRead(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storeHold() { return storeRead(STORE_HOLD) === '1'; }
function storeHoldSet(on) {
  try { if (on) localStorage.setItem(STORE_HOLD, '1'); else localStorage.removeItem(STORE_HOLD); } catch (e) {}
}

function storeRawProfile() {
  let raw = null, src = 'local';
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try {
      const st = pillRequest('load').state;
      if (st) { raw = st; src = 'android'; }
    } catch (e) {
      return { raw: storeRead(KEY), src: 'android-error', bridgeError: true };
    }
  }
  if (!raw) { raw = storeRead(KEY); src = 'local'; }
  return { raw, src, bridgeError: false };
}

function storeLooksObject(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

function storeUnwrap(o) {
  if (storeLooksObject(o) && storeLooksObject(o.data) && (o.app === 'luna' || (o.v === 1 && o.data.pill && o.data.days))) return o.data;
  return o;
}

function storeInspect(o, { loose = false } = {}) {
  o = storeUnwrap(o);
  if (!storeLooksObject(o)) return { ok: false, err: 'Это не похоже на копию Луны: нужен объект JSON.' };
  if (o.v != null && o.v !== 1) return { ok: false, err: 'Неизвестная версия копии. Эта Луна читает версию 1.' };
  if (o.app && o.app !== 'luna' && !o.pill) return { ok: false, err: 'Файл не из приложения Луна.' };
  if (!storeLooksObject(o.pill) || !storeLooksObject(o.days)) {
    if (loose && (o.setup === true || o.setup === false || o.mode === 'pill' || o.mode === 'natural')) return { ok: true, data: o, loose: true };
    return { ok: false, err: 'В копии нет дневника или схемы таблеток.' };
  }
  if (!loose) {
    const marked = o.setup === true || o.setup === false || o.v === 1 || o.mode === 'pill' || o.mode === 'natural';
    if (!marked) return { ok: false, err: 'Копия неполная: нет признаков профиля Луны.' };
  }
  if (o.taken != null && !storeLooksObject(o.taken)) return { ok: false, err: 'Поле приёма таблеток повреждено.' };
  if (o.visits != null && !Array.isArray(o.visits)) return { ok: false, err: 'Список визитов повреждён.' };
  if (o.plans != null && !Array.isArray(o.plans)) return { ok: false, err: 'Список важных дат повреждён.' };
  if (Array.isArray(o.pill.packs) === false && o.pill.packs != null) return { ok: false, err: 'Список пачек повреждён.' };
  return { ok: true, data: o };
}

function storeParseText(txt, opts) {
  let o;
  try { o = JSON.parse(txt); } catch (e) { return { ok: false, err: 'Текст не является JSON.' }; }
  return storeInspect(o, opts);
}

function storePreview(o) {
  const days = o.days ? Object.keys(o.days).length : 0;
  const visits = (o.visits || []).length;
  const plans = (o.plans || []).length;
  const taken = o.taken ? Object.keys(o.taken).length : 0;
  const mode = o.mode === 'natural' ? 'без таблеток' : 'КОК';
  return `Режим: ${mode}. Дней в дневнике: ${days}. Отметок приёма: ${taken}. Визитов: ${visits}. Важных дат: ${plans}. Текущие данные на этом устройстве будут заменены.`;
}

function storeNewId() {
  try { return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'); }
  catch (e) { return 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2); }
}
function storeEnsureIds(s) {
  if (!s) return s;
  s.visits = Array.isArray(s.visits) ? s.visits : [];
  s.plans = Array.isArray(s.plans) ? s.plans : [];
  s.gone = storeLooksObject(s.gone) ? s.gone : {};
  s.gone.visits = storeLooksObject(s.gone.visits) ? s.gone.visits : {};
  s.gone.plans = storeLooksObject(s.gone.plans) ? s.gone.plans : {};
  s.visits.forEach(v => { if (v && !v.id) v.id = storeNewId(); });
  s.plans.forEach(p => { if (p && !p.id) p.id = storeNewId(); });
  return s;
}
function storeForget(kind, item) {
  if (!item) return;
  S.gone = S.gone || { visits: {}, plans: {} };
  S.gone[kind] = S.gone[kind] || {};
  const id = item.id || storeNewId();
  item.id = id;
  S.gone[kind][id] = Date.now();
}

function storeItemKey(x) {
  if (!x || typeof x !== 'object') return 'x:' + String(x);
  if (x.id) return 'id:' + x.id;
  if (x.date && x.type) return 'v:' + [x.date, x.type, x.note || ''].join('|');
  if (x.from) return 'p:' + [x.name || '', x.from, x.to || x.from].join('|');
  return 'j:' + JSON.stringify(x);
}
function storeMergeList(b, l, r) {
  const map = arr => {
    const m = {};
    (Array.isArray(arr) ? arr : []).forEach(x => { if (x != null) m[storeItemKey(x)] = x; });
    return m;
  };
  const bm = map(b), lm = map(l), rm = map(r), out = [], seen = {};
  for (const k of new Set([...Object.keys(lm), ...Object.keys(rm), ...Object.keys(bm)])) {
    const bv = bm[k], lv = lm[k], rv = rm[k];
    let keep;
    if (lv && rv) keep = typeof merge3 === 'function' ? merge3(bv, lv, rv) : lv;
    else if (lv && !rv) {
      if (bv && JSON.stringify(lv) === JSON.stringify(bv)) keep = undefined;
      else keep = lv;
    } else if (rv && !lv) {
      if (bv && JSON.stringify(rv) === JSON.stringify(bv)) keep = undefined;
      else keep = rv;
    }
    if (keep && !seen[k]) { seen[k] = 1; out.push(keep); }
  }
  return out;
}

function storeSnapPre() {
  const raw = storeRawProfile().raw || (typeof S !== 'undefined' ? JSON.stringify(S) : '');
  if (!raw) return true;
  return storeWrite(STORE_PRE, JSON.stringify({ at: Date.now(), raw }));
}
function storeSnapDaily() {
  if (typeof S === 'undefined' || !S.setup) return true;
  const day = typeof today === 'function' ? today() : '';
  const prev = storeRead(STORE_DAY);
  try { if (prev && JSON.parse(prev).day === day) return true; } catch (e) {}
  return storeWrite(STORE_DAY, JSON.stringify({ day, at: Date.now(), raw: JSON.stringify(S) }));
}
function storeSnapGet(kind) {
  try { return JSON.parse(storeRead(kind === 'daily' ? STORE_DAY : STORE_PRE) || 'null'); } catch (e) { return null; }
}

let STORE_BROKEN = null;
function storeBroken() { return !!STORE_BROKEN; }

function storeLoadState() {
  STORE_BROKEN = null;
  const { raw, src, bridgeError } = storeRawProfile();
  if (!raw) {
    if (bridgeError && storeRead(KEY) == null) {
      STORE_BROKEN = { raw: '', src, err: 'Не удалось прочитать хранилище Android. Данные не сброшены.' };
      return def();
    }
    return def();
  }
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch (e) {
    storeWrite(STORE_Q, raw);
    STORE_BROKEN = { raw, src, err: 'Локальный профиль повреждён и сохранён в карантине. Автосброса нет.' };
    return def();
  }
  const chk = storeInspect(parsed, { loose: true });
  if (!chk.ok) {
    storeWrite(STORE_Q, raw);
    STORE_BROKEN = { raw, src, err: chk.err + ' Профиль в карантине, автосброса нет.' };
    return def();
  }
  return storeEnsureIds(fixS(chk.data));
}

function storeApplyBackup(data) {
  if (!storeSnapPre()) return { ok: false, err: 'Не удалось записать снимок перед заменой. Данные не изменены.' };
  S = storeEnsureIds(fixS(data));
  STORE_BROKEN = null;
  storeHoldSet(false);
  if (!save()) return { ok: false, err: 'Не удалось сохранить восстановленные данные.' };
  return { ok: true };
}

function storeWipeLocal() {
  if (!storeSnapPre()) return { ok: false, err: 'Не удалось сохранить снимок. Стирание отменено.' };
  S = def();
  STORE_BROKEN = null;
  try { localStorage.removeItem(KEY); } catch (e) {}
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try { pillRequest('clear'); } catch (e) { return { ok: false, err: 'Не удалось очистить хранилище Android.' }; }
  }
  storeHoldSet(true);
  if (typeof nativeSchedule === 'function') try { nativeSchedule(); } catch (e) {}
  return { ok: true };
}

async function storeWipeDisk() {
  if (typeof ydOn !== 'function' || !ydOn()) return { ok: false, err: 'Яндекс Диск не подключён.' };
  try {
    await ydReq('DELETE', YD.api + '?permanently=true&path=' + encodeURIComponent(YD.file)).then(r => { if (r.status !== 404) ydOk(r); });
    const r = await ydReq('GET', YD.api + '?limit=200&fields=_embedded.items.name,_embedded.items.path&path=' + encodeURIComponent(YD.dir));
    if (r.status !== 404) {
      const j = await ydOk(r).json();
      const it = ((j._embedded && j._embedded.items) || []).filter(x => /^luna-\d{4}-\d\d-\d\d\.json$/.test(x.name));
      for (const x of it) {
        await ydReq('DELETE', YD.api + '?permanently=true&path=' + encodeURIComponent(x.path)).then(z => { if (z.status !== 404) ydOk(z); });
      }
    }
    ydSet({ mod: undefined, sent: undefined, daily: undefined });
    try { localStorage.removeItem(YD.bkey); } catch (e) {}
    return { ok: true };
  } catch (e) {
    return { ok: false, err: 'Не получилось стереть данные на Диске. Локальная история не тронута.' };
  }
}

function storeRecoveryView() {
  const q = STORE_BROKEN || {};
  const daily = storeSnapGet('daily'), pre = storeSnapGet('pre');
  return `<header><h1><span>☾</span> Луна</h1></header>
  <div class="card" id="store-recovery">
    <h2 style="margin:0 0 8px">Профиль не открылся</h2>
    <p class="mut" style="margin:0 0 10px">${esc(q.err || 'Данные повреждены.')} Исходные байты не перезаписаны.</p>
    <div class="row">
      <button class="btn small" id="rq-dl">Скачать исходник</button>
      ${pre ? '<button class="btn small" id="rq-pre">Вернуть снимок перед заменой</button>' : ''}
      ${daily ? '<button class="btn small" id="rq-day">Вернуть ежедневный снимок</button>' : ''}
    </div>
    <label class="f" for="rq-txt">Или вставьте копию JSON</label>
    <textarea id="rq-txt" placeholder="вставьте копию Луны"></textarea>
    <button class="btn small" id="rq-imp" style="margin-top:6px">Проверить копию</button>
    <button class="btn danger" id="rq-new" style="margin-top:14px">Начать заново…</button>
  </div>`;
}
function storeBindRecovery() {
  const dl = document.getElementById('rq-dl');
  if (dl) dl.onclick = () => download('luna-quarantine.json', (STORE_BROKEN && STORE_BROKEN.raw) || storeRead(STORE_Q) || '', 'application/json');
  const restoreSnap = kind => {
    const snap = storeSnapGet(kind);
    if (!snap || !snap.raw) { toast('Снимка нет'); return; }
    const chk = storeParseText(snap.raw, { loose: true });
    if (!chk.ok) { toast(chk.err); return; }
    confirmChange('Восстановить снимок?', storePreview(chk.data), () => {
      const r = storeApplyBackup(chk.data);
      if (!r.ok) { toast(r.err); return; }
      render(); toast('Снимок восстановлен');
    });
  };
  const pre = document.getElementById('rq-pre'); if (pre) pre.onclick = () => restoreSnap('pre');
  const day = document.getElementById('rq-day'); if (day) day.onclick = () => restoreSnap('daily');
  const imp = document.getElementById('rq-imp');
  if (imp) imp.onclick = () => {
    const chk = storeParseText(document.getElementById('rq-txt').value);
    if (!chk.ok) { toast(chk.err); return; }
    confirmChange('Восстановить копию?', storePreview(chk.data), () => {
      const r = storeApplyBackup(chk.data);
      if (!r.ok) { toast(r.err); return; }
      render(); toast('Копия загружена');
    });
  };
  const neu = document.getElementById('rq-new');
  if (neu) neu.onclick = () => confirmChange('Начать заново?', 'Карантин сохранится, его можно скачать. Текущий повреждённый профиль не будет использован.', () => {
    STORE_BROKEN = null;
    S = def();
    render();
  });
}

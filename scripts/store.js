/* Локальная сохранность: проверка копий, карантин, снимки, ID списков. */
const STORE_Q = 'luna-v1-quarantine';
const STORE_PRE = 'luna-snap-pre';
const STORE_DAY = 'luna-snap-daily';
const STORE_HOLD = 'luna-sync-hold';
const STORE_GEN = 'luna-sync-gen';
const STORE_DATE = /^\d{4}-\d\d-\d\d$/;

function storeWrite(key, val) {
  try {
    localStorage.setItem(key, val);
    return localStorage.getItem(key) === val;
  } catch (e) { return false; }
}
function storeRead(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storeRemove(key) {
  try { localStorage.removeItem(key); return localStorage.getItem(key) == null; } catch (e) { return false; }
}
function storeHold() { return storeRead(STORE_HOLD) === '1'; }
function storeHoldSet(on) {
  if (on) return storeWrite(STORE_HOLD, '1');
  return storeRemove(STORE_HOLD);
}
function storeGen() { return +(storeRead(STORE_GEN) || 0) || 0; }
function storeAbortSync() {
  if (typeof YD === 'undefined') return;
  YD.again = false;
  try { clearTimeout(YD.t); } catch (e) {}
  try { if (YD.ac) YD.ac.abort(); } catch (e) {}
  YD.ac = null;
}
function storeBump() {
  const n = storeGen() + 1;
  storeWrite(STORE_GEN, String(n));
  storeAbortSync();
  return n;
}
function storeSyncAlive(gen) { return !storeHold() && storeGen() === gen; }

function storeLooksObject(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
function storeDateOk(k) { return typeof k === 'string' && STORE_DATE.test(k); }

function storeRawProfile() {
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try {
      const st = pillRequest('load').state;
      if (st) return { raw: st, src: 'android', bridgeError: false, absent: false };
      const ls = storeRead(KEY);
      return { raw: ls, src: ls ? 'local-migrate' : 'empty', bridgeError: false, absent: true };
    } catch (e) {
      return { raw: null, src: 'android-error', bridgeError: true, absent: false };
    }
  }
  const ls = storeRead(KEY);
  return { raw: ls, src: 'local', bridgeError: false, absent: !ls };
}

function storeUnwrap(o) {
  if (storeLooksObject(o) && storeLooksObject(o.data) && (o.app === 'luna' || (o.v === 1 && o.data.pill && o.data.days))) return o.data;
  return o;
}

function storeDayOk(d) {
  if (!storeLooksObject(d)) return false;
  if (d.flow != null && (typeof d.flow !== 'number' || d.flow < 0 || d.flow > 4)) return false;
  if (d.sym != null && !Array.isArray(d.sym)) return false;
  if (d.note != null && typeof d.note !== 'string') return false;
  return true;
}
function storeVisitOk(v) {
  return storeLooksObject(v) && storeDateOk(v.date) && typeof v.type === 'string' && v.type;
}
function storePlanOk(p) {
  return storeLooksObject(p) && storeDateOk(p.from) && (p.to == null || storeDateOk(p.to));
}
function storeTakenOk(t) {
  if (!storeLooksObject(t)) return false;
  for (const k of Object.keys(t)) {
    if (!storeDateOk(k) || !storeLooksObject(t[k]) || (t[k].at != null && typeof t[k].at !== 'string')) return false;
  }
  return true;
}
function storePillOk(p, { legacy = false } = {}) {
  if (!storeLooksObject(p)) return false;
  if (p.packs != null && (!Array.isArray(p.packs) || p.packs.some(x => !storeDateOk(x)))) return false;
  if (legacy) return true;
  const keys = Object.keys(p);
  if (!keys.length) return false;
  return !!(p.name || p.preset || p.packs || p.active != null || p.time);
}

function storeMigrateLegacy(o) {
  const src = JSON.parse(JSON.stringify(o));
  const base = typeof def === 'function' ? def() : {};
  if (src.v == null) src.v = 1;
  if (!storeLooksObject(src.pill)) src.pill = Object.assign({}, base.pill || {});
  else src.pill = Object.assign({}, base.pill || {}, src.pill);
  if (!storeLooksObject(src.days)) src.days = {};
  if (!storeLooksObject(src.taken)) src.taken = {};
  if (!storeLooksObject(src.ended)) src.ended = {};
  if (!Array.isArray(src.visits)) src.visits = [];
  if (!Array.isArray(src.plans)) src.plans = [];
  if (!storeLooksObject(src.cyc)) src.cyc = Object.assign({}, base.cyc || {});
  if (src.mode !== 'pill' && src.mode !== 'natural') src.mode = src.pill && src.pill.packs && src.pill.packs.length ? 'pill' : (base.mode || 'pill');
  return src;
}

function storeInspect(o, { source = 'import' } = {}) {
  o = storeUnwrap(o);
  if (!storeLooksObject(o)) return { ok: false, err: 'Это не похоже на копию Луны: нужен объект JSON.' };
  if (o.v != null && o.v !== 1) return { ok: false, err: 'Неизвестная версия копии. Эта Луна читает версию 1.' };
  if (o.app && o.app !== 'luna' && !o.pill) return { ok: false, err: 'Файл не из приложения Луна.' };

  const hasSetup = o.setup === true;
  const hasMode = o.mode === 'pill' || o.mode === 'natural';
  const daysOk = () => {
    if (!storeLooksObject(o.days)) return false;
    for (const k of Object.keys(o.days)) {
      if (!storeDateOk(k) || !storeDayOk(o.days[k])) return false;
    }
    return true;
  };
  const listsOk = () => {
    if (o.visits != null && (!Array.isArray(o.visits) || o.visits.some(v => !storeVisitOk(v)))) return false;
    if (o.plans != null && (!Array.isArray(o.plans) || o.plans.some(p => !storePlanOk(p)))) return false;
    if (o.taken != null && !storeTakenOk(o.taken)) return false;
    return true;
  };
  const partialPill = o.pill == null || (storeLooksObject(o.pill) && Object.keys(o.pill).length > 0
    && !storePillOk(o.pill) && !!(o.pill.packs || o.pill.time || o.pill.name || o.pill.preset || o.pill.active != null));
  const legacyLocal = source === 'local' && hasSetup && hasMode && storeLooksObject(o.days) && partialPill;

  if (legacyLocal) {
    if (!daysOk()) return { ok: false, err: 'Дневник повреждён: некорректная запись дня.' };
    if (!listsOk()) return { ok: false, err: 'Профиль повреждён: списки или отметки приёма.' };
    return { ok: true, data: storeEnsureIds(storeMigrateLegacy(o)), migrated: true };
  }

  if (!hasSetup) return { ok: false, err: 'Копия неполная: нет установленного профиля Луны.' };
  if (!hasMode) return { ok: false, err: 'Копия неполная: не указан режим.' };
  if (!storePillOk(o.pill)) return { ok: false, err: 'В копии нет схемы таблеток.' };
  if (!daysOk()) return { ok: false, err: storeLooksObject(o.days) ? 'Дневник повреждён: некорректная запись дня.' : 'В копии нет дневника.' };
  if (!listsOk()) return { ok: false, err: 'Копия повреждена: списки визитов, дат или приёма.' };
  return { ok: true, data: storeEnsureIds(storeMigrateLegacy(o)) };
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
function storeHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
function storeCanon(kind, x) {
  if (kind === 'visits') return ['v', x.date || '', x.type || '', x.note || ''].join('|');
  return ['p', x.name || '', x.from || '', x.to || x.from || ''].join('|');
}
function storeAssignListIds(list, kind) {
  const seen = {};
  (list || []).forEach(item => {
    if (!storeLooksObject(item) || item.id) return;
    const fp = storeCanon(kind, item);
    const n = seen[fp] = (seen[fp] || 0) + 1;
    item.id = 'leg-' + kind[0] + '-' + storeHash(fp) + '-' + n;
  });
}
function storeEnsureIds(s) {
  if (!s) return s;
  s.visits = Array.isArray(s.visits) ? s.visits.filter(storeLooksObject) : [];
  s.plans = Array.isArray(s.plans) ? s.plans.filter(storeLooksObject) : [];
  s.gone = storeLooksObject(s.gone) ? s.gone : {};
  s.gone.visits = storeLooksObject(s.gone.visits) ? s.gone.visits : {};
  s.gone.plans = storeLooksObject(s.gone.plans) ? s.gone.plans : {};
  storeAssignListIds(s.visits, 'visits');
  storeAssignListIds(s.plans, 'plans');
  return s;
}
function storeNormProfile(s) {
  if (!s) return s;
  const c = JSON.parse(JSON.stringify(s));
  return storeEnsureIds(c);
}
function storeApplyGone(s) {
  storeEnsureIds(s);
  s.visits = s.visits.filter(v => v && !s.gone.visits[v.id]);
  s.plans = s.plans.filter(p => p && !s.gone.plans[p.id]);
  return s;
}
function storeForget(kind, item) {
  if (!item) return;
  S.gone = S.gone || { visits: {}, plans: {} };
  S.gone[kind] = S.gone[kind] || {};
  if (!item.id) storeEnsureIds(S);
  S.gone[kind][item.id] = Date.now();
}

function storeItemKey(x) {
  if (!x || typeof x !== 'object') return 'x:' + String(x);
  if (x.id) return 'id:' + x.id;
  if (x.date && x.type) return 'v:' + storeCanon('visits', x);
  if (x.from) return 'p:' + storeCanon('plans', x);
  return 'j:' + JSON.stringify(x);
}
function storeMergeGone(b, l, r) {
  const out = { visits: {}, plans: {} };
  for (const kind of ['visits', 'plans']) {
    const keys = new Set([
      ...Object.keys((b && b[kind]) || {}),
      ...Object.keys((l && l[kind]) || {}),
      ...Object.keys((r && r[kind]) || {}),
    ]);
    keys.forEach(id => {
      out[kind][id] = Math.max(+((b && b[kind] && b[kind][id]) || 0), +((l && l[kind] && l[kind][id]) || 0), +((r && r[kind] && r[kind][id]) || 0));
    });
  }
  return out;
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
  const got = storeRawProfile();
  if (got.bridgeError) return false;
  const raw = got.raw || (typeof S !== 'undefined' && S.setup ? JSON.stringify(S) : '');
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

function storeQuarantine(raw, src, err) {
  if (raw) storeWrite(STORE_Q, raw);
  STORE_BROKEN = { raw: raw || '', src, err };
  return typeof def === 'function' ? def() : {};
}

function storeLoadState() {
  STORE_BROKEN = null;
  const got = storeRawProfile();
  if (got.bridgeError) {
    return storeQuarantine(storeRead(KEY) || '', got.src, 'Не удалось прочитать хранилище Android. Локальная копия не подменялась и не перезаписывалась.');
  }
  if (!got.raw) return typeof def === 'function' ? def() : {};
  let parsed;
  try { parsed = JSON.parse(got.raw); }
  catch (e) {
    return storeQuarantine(got.raw, got.src, 'Локальный профиль повреждён и сохранён в карантине. Автосброса нет.');
  }
  const chk = storeInspect(parsed, { source: 'local' });
  if (!chk.ok) {
    return storeQuarantine(got.raw, got.src, chk.err + ' Профиль в карантине, автосброса нет.');
  }
  return storeApplyGone(chk.data);
}

function storePersistCurrent() {
  const raw = JSON.stringify(S);
  try {
    if (typeof nativeSchedule === 'function') nativeSchedule();
  } catch (e) { return false; }
  if (!storeWrite(KEY, raw)) return false;
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try {
      const back = pillRequest('load').state;
      if (back !== raw) return false;
    } catch (e) { return false; }
  }
  return storeRead(KEY) === raw;
}
function storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ) {
  S = prevS;
  STORE_BROKEN = prevBroken;
  if (prevHold) storeHoldSet(true); else storeHoldSet(false);
  if (prevRaw != null) storeWrite(KEY, prevRaw); else storeRemove(KEY);
  if (prevQ != null) storeWrite(STORE_Q, prevQ); else storeRemove(STORE_Q);
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try {
      if (prevRaw) {
        const keep = STORE_BROKEN;
        STORE_BROKEN = null;
        S = prevS;
        if (typeof nativeSchedule === 'function') nativeSchedule();
        STORE_BROKEN = keep;
      } else pillRequest('clear');
    } catch (e) {}
  } else if (typeof nativeSchedule === 'function') {
    try { nativeSchedule(); } catch (e) {}
  }
}

function storeApplyBackup(data) {
  const prevS = JSON.parse(JSON.stringify(typeof S !== 'undefined' ? S : {}));
  const prevBroken = STORE_BROKEN;
  const prevHold = storeHold();
  const prevRaw = storeRead(KEY);
  const prevQ = storeRead(STORE_Q);
  if (!storeSnapPre()) return { ok: false, err: 'Не удалось записать снимок перед заменой. Данные не изменены.' };
  const next = storeApplyGone(storeEnsureIds(typeof fixS === 'function' ? fixS(data) : data));
  STORE_BROKEN = null;
  S = next;
  if (!storePersistCurrent()) {
    storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ);
    return { ok: false, err: 'Не удалось сохранить восстановленные данные. Прежний профиль, карантин и пауза оставлены.' };
  }
  if (typeof saveIndSet === 'function') saveIndSet('saved');
  return { ok: true };
}

function storeWipeLocal() {
  const prevS = JSON.parse(JSON.stringify(S));
  const prevRaw = storeRead(KEY);
  const prevHold = storeHold();
  const prevBroken = STORE_BROKEN;
  const prevQ = storeRead(STORE_Q);
  if (!storeHoldSet(true)) return { ok: false, err: 'Не удалось поставить паузу синхронизации. Стирание отменено.' };
  storeBump();
  if (!storeSnapPre()) {
    storeHoldSet(prevHold);
    return { ok: false, err: 'Не удалось сохранить снимок. Стирание отменено.' };
  }
  if (prevRaw != null && !storeRemove(KEY)) {
    storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ);
    return { ok: false, err: 'Не удалось очистить локальное хранилище. Профиль оставлен.' };
  }
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try { pillRequest('clear'); }
    catch (e) {
      storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ);
      return { ok: false, err: 'Не удалось очистить хранилище Android. Профиль и расписание оставлены.' };
    }
    try {
      if (pillRequest('load').state) {
        storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ);
        return { ok: false, err: 'Android не подтвердил очистку. Профиль оставлен.' };
      }
    } catch (e) {
      storeRestoreStorage(prevS, prevRaw, prevBroken, prevHold, prevQ);
      return { ok: false, err: 'Не удалось проверить очистку Android. Профиль оставлен.' };
    }
  }
  S = typeof def === 'function' ? def() : {};
  STORE_BROKEN = null;
  if (typeof nativeSchedule === 'function') try { nativeSchedule(); } catch (e) {}
  return { ok: true };
}

async function storeWipeDisk() {
  if (typeof ydOn !== 'function' || !ydOn()) return { ok: false, err: 'Яндекс Диск не подключён.' };
  const prevHold = storeHold();
  if (!storeHoldSet(true)) return { ok: false, err: 'Не удалось поставить паузу синхронизации. Диск не тронут.' };
  storeBump();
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
    const left = await ydMeta();
    if (left) {
      storeHoldSet(true);
      return { ok: false, err: 'Диск не подтвердил удаление. Локальная история не тронута. Пауза сохранена — повторите удаление.' };
    }
    ydSet({ mod: undefined, sent: undefined, daily: undefined });
    storeRemove(YD.bkey);
    storeHoldSet(true);
    return { ok: true };
  } catch (e) {
    storeHoldSet(true);
    return { ok: false, err: 'Не получилось стереть данные на Диске. Локальная история не тронута. Пауза синхронизации сохранена — повторите удаление.' };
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
    const chk = storeParseText(snap.raw, { source: 'local' });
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
    const chk = storeParseText(document.getElementById('rq-txt').value, { source: 'import' });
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

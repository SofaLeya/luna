/* Локальная сохранность: проверка копий, карантин, снимки, ID списков. */
const STORE_Q = 'luna-v1-quarantine';
const STORE_PRE = 'luna-snap-pre';
const STORE_DAY = 'luna-snap-daily';
const STORE_UPDATE = 'luna-snap-update';
const STORE_STARTED_BUILD = 'luna-started-build';
const STORE_STARTED_EPOCH = 'luna-started-legacy-epoch';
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
function storeProbe(key) {
  try { return { readable: true, value: localStorage.getItem(key) }; }
  catch (e) { return { readable: false, value: null }; }
}
function storeRemove(key) {
  try { localStorage.removeItem(key); return localStorage.getItem(key) == null; } catch (e) { return false; }
}
function storeRemoveChecked(key) {
  try { localStorage.removeItem(key); } catch (e) { return false; }
  const got = storeProbe(key);
  return got.readable && got.value == null;
}
function storeHold() { return storeRead(STORE_HOLD) === '1'; }
function storeHoldSet(on) {
  if (on) return storeWrite(STORE_HOLD, '1');
  return storeRemove(STORE_HOLD);
}
function storeGenRead() {
  const got = storeProbe(STORE_GEN);
  if (!got.readable) return { ok: false, gen: null };
  if (got.value == null || got.value === '') return { ok: true, gen: 0 };
  if (!/^\d+$/.test(got.value)) return { ok: false, gen: null };
  const gen = +got.value;
  if (!Number.isSafeInteger(gen)) return { ok: false, gen: null };
  return { ok: true, gen };
}
function storeGen() {
  const got = storeGenRead();
  return got.ok ? got.gen : null;
}
function storeAbortSync() {
  if (typeof YD === 'undefined') return;
  YD.again = false;
  try { clearTimeout(YD.t); } catch (e) {}
  try { if (YD.ac) YD.ac.abort(); } catch (e) {}
  YD.ac = null;
}
async function storeHaltSync() {
  const bumped = storeBump();
  const pending = typeof YD !== 'undefined' && YD.inflight;
  if (pending) { try { await pending; } catch (e) {} }
  return bumped;
}
function storeBump() {
  const cur = storeGenRead();
  if (!cur.ok) { storeAbortSync(); return false; }
  const n = cur.gen + 1;
  if (!storeWrite(STORE_GEN, String(n))) { storeAbortSync(); return false; }
  const back = storeGenRead();
  if (!back.ok || back.gen !== n) { storeAbortSync(); return false; }
  storeAbortSync();
  return storeAdoptGen();
}
let STORE_TAB_GEN = null;
function storeTabGen() { return STORE_TAB_GEN; }
function storeBindTabGen() {
  const got = storeGenRead();
  STORE_TAB_GEN = got.ok ? got.gen : null;
  return got.ok;
}
function storeAdoptGen() {
  const got = storeGenRead();
  if (!got.ok) { STORE_TAB_GEN = null; return false; }
  STORE_TAB_GEN = got.gen;
  return true;
}
function storeTabStale() {
  if (STORE_TAB_GEN == null) return true;
  const got = storeGenRead();
  if (!got.ok) return true;
  return got.gen !== STORE_TAB_GEN;
}
function storeSyncAlive(gen) {
  if (storeHold()) return false;
  const got = storeGenRead();
  return got.ok && got.gen === gen;
}
function storeGenReady() {
  const got = storeGenRead();
  return got.ok && STORE_TAB_GEN != null && got.gen === STORE_TAB_GEN;
}

function storeLooksObject(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
function storeDateOk(k) {
  if (typeof k !== 'string' || !STORE_DATE.test(k)) return false;
  const y = +k.slice(0, 4), m = +k.slice(5, 7), d = +k.slice(8, 10);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const STORE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function storeRawProfile({ boot = false, strict = false } = {}) {
  // Before app.js is evaluated, the bridge session is already validated by start.js.
  // Read the same authoritative bytes that ordinary profile loading will use.
  const readLocal = () => {
    try {
      const raw = strict ? localStorage.getItem('luna-v1') : storeRead('luna-v1');
      return { raw, readError:false };
    } catch { return { raw:null, readError:true }; }
  };
  const nativeReady = boot ? !!window.AndroidApp?.hasPillActions : typeof pillBridge !== 'undefined' && pillBridge;
  if (window.LunaNative && !nativeReady) {
    return { raw:null, src:'android-error', bridgeError:true, absent:false, readError:false };
  }
  if (nativeReady) {
    try {
      const reply = boot ? JSON.parse(AndroidApp.pillStorage(window.lunaPillSession,'load','{}')) : pillRequest('load');
      if(!reply || reply.error || (reply.state != null && typeof reply.state !== 'string')) throw Error('Android storage unavailable');
      const st = reply.state;
      if (st) return { raw: st, src:'android', bridgeError:false, absent:false, readError:false };
      const ls = readLocal();
      return { ...ls, src:ls.raw != null ? 'local-migrate' : 'empty', bridgeError:false, absent:true };
    } catch {
      return { raw:null, src:'android-error', bridgeError:true, absent:false, readError:false };
    }
  }
  const ls = readLocal();
  return { ...ls, src:'local', bridgeError:false, absent:ls.raw == null };
}

function storeUnwrap(o) {
  if (storeLooksObject(o) && storeLooksObject(o.data) && (o.app === 'luna' || (o.v === 1 && o.data.pill && o.data.days))) return o.data;
  return o;
}

function storeDayOk(d) {
  if (!storeLooksObject(d)) return false;
  if (d.flow != null && (typeof d.flow !== 'number' || d.flow < 0 || d.flow > 4)) return false;
  if (d.noFlow != null && typeof d.noFlow !== 'boolean') return false;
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
  const keys = Object.keys(p);
  if (!keys.length) return false;
  if (p.packs !== undefined) {
    if (!Array.isArray(p.packs) || p.packs.some(x => !storeDateOk(x))) return false;
  } else if (!legacy) return false;
  if (p.time !== undefined && p.time !== null) {
    if (typeof p.time !== 'string' || !STORE_TIME.test(p.time)) return false;
  } else if (!legacy) return false;
  if (p.name != null && typeof p.name !== 'string') return false;
  if (p.preset != null && typeof p.preset !== 'string') return false;
  if (p.active != null && (typeof p.active !== 'number' || p.active < 1 || p.active > 120)) return false;
  if (p.inactive != null && (typeof p.inactive !== 'number' || p.inactive < 0 || p.inactive > 14)) return false;
  if (p.type != null && p.type !== 'placebo' && p.type !== 'break') return false;
  if (p.stock != null && (typeof p.stock !== 'number' || p.stock < 0)) return false;
  if (p.skip != null) {
    if (!storeLooksObject(p.skip)) return false;
    for (const k of Object.keys(p.skip)) if (!storeDateOk(k)) return false;
  }
  if (legacy) return !!(p.packs || p.time || p.name || p.preset || p.active != null);
  return !!(p.name || p.preset || (p.packs && p.packs.length) || p.active != null || p.time);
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
  if (o.pill != null && !storePillOk(o.pill, { legacy: source === 'local' })) {
    return { ok: false, err: 'Схема таблеток повреждена.' };
  }
  const partialPill = o.pill == null || (storeLooksObject(o.pill) && !storePillOk(o.pill) && storePillOk(o.pill, { legacy: true }));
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
function storeAssignListIds(list, kind, baseList) {
  const used = new Set();
  (list || []).forEach(item => { if (storeLooksObject(item) && item.id) used.add(item.id); });
  const takenBase = new Set();
  const base = Array.isArray(baseList) ? baseList.filter(storeLooksObject) : [];
  const inherit = (item, pred) => {
    const hit = base.find(b => b.id && !takenBase.has(b.id) && !used.has(b.id) && pred(b, item));
    if (!hit) return false;
    item.id = hit.id;
    used.add(hit.id);
    takenBase.add(hit.id);
    return true;
  };
  (list || []).forEach(item => {
    if (storeLooksObject(item) && item.id) takenBase.add(item.id);
  });
  (list || []).forEach(item => {
    if (!storeLooksObject(item) || item.id) return;
    inherit(item, (b, it) => storeCanon(kind, b) === storeCanon(kind, it));
  });
  (list || []).forEach(item => {
    if (!storeLooksObject(item) || item.id) return;
    inherit(item, (b, it) => kind === 'visits' ? b.date === it.date && b.type === it.type : (b.name || '') === (it.name || '') && b.from === it.from);
  });
  (list || []).forEach(item => {
    if (!storeLooksObject(item) || item.id) return;
    const hash = storeHash(storeCanon(kind, item));
    let n = 1, id;
    do { id = 'leg-' + kind[0] + '-' + hash + '-' + n; n++; } while (used.has(id));
    item.id = id;
    used.add(id);
  });
}
function storeEnsureIds(s, base) {
  if (!s) return s;
  s.visits = Array.isArray(s.visits) ? s.visits.filter(storeLooksObject) : [];
  s.plans = Array.isArray(s.plans) ? s.plans.filter(storeLooksObject) : [];
  s.gone = storeLooksObject(s.gone) ? s.gone : {};
  s.gone.visits = storeLooksObject(s.gone.visits) ? s.gone.visits : {};
  s.gone.plans = storeLooksObject(s.gone.plans) ? s.gone.plans : {};
  s.goneRef = storeLooksObject(s.goneRef) ? s.goneRef : {};
  s.goneRef.visits = storeLooksObject(s.goneRef.visits) ? s.goneRef.visits : {};
  s.goneRef.plans = storeLooksObject(s.goneRef.plans) ? s.goneRef.plans : {};
  storeAssignListIds(s.visits, 'visits', base && base.visits);
  storeAssignListIds(s.plans, 'plans', base && base.plans);
  return s;
}
function storeNormProfile(s, base) {
  if (!s) return s;
  const c = JSON.parse(JSON.stringify(s));
  return storeEnsureIds(c, base);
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
  S.goneRef = S.goneRef || { visits: {}, plans: {} };
  S.goneRef[kind] = S.goneRef[kind] || {};
  if (!item.id) storeEnsureIds(S);
  S.gone[kind][item.id] = Date.now();
  S.goneRef[kind][item.id] = { date: item.date, type: item.type, note: item.note || '', name: item.name, from: item.from, to: item.to };
}
function storeGoneConflict(merged, local, base) {
  const refs = Object.assign({}, (local && local.goneRef && local.goneRef.visits) || {}, (merged && merged.goneRef && merged.goneRef.visits) || {});
  const gone = Object.assign({}, (local && local.gone && local.gone.visits) || {}, (merged && merged.gone && merged.gone.visits) || {});
  const localIds = new Set(((local && local.visits) || []).map(v => v && v.id).filter(Boolean));
  const mergedIds = new Set(((merged && merged.visits) || []).map(v => v && v.id).filter(Boolean));
  const baseVisits = (base && base.visits) || [];
  for (const id of Object.keys(gone)) {
    if (mergedIds.has(id) || localIds.has(id)) continue;
    const ref = refs[id] || baseVisits.find(v => v && v.id === id);
    if (!ref) continue;
    const hit = ((merged && merged.visits) || []).find(v => v && v.date === ref.date && v.type === ref.type && !localIds.has(v.id));
    if (hit) return true;
  }
  return false;
}
function storeResolveGoneConflict(merged, local, base) {
  const out = JSON.parse(JSON.stringify(merged || {}));
  const refs = Object.assign({}, (local && local.goneRef && local.goneRef.visits) || {}, (out.goneRef && out.goneRef.visits) || {});
  const gone = Object.assign({}, (local && local.gone && local.gone.visits) || {}, (out.gone && out.gone.visits) || {});
  const localIds = new Set(((local && local.visits) || []).map(v => v && v.id).filter(Boolean));
  const baseVisits = (base && base.visits) || [];
  const drop = new Set();
  for (const id of Object.keys(gone)) {
    if (localIds.has(id)) continue;
    const ref = refs[id] || baseVisits.find(v => v && v.id === id);
    if (!ref) continue;
    (out.visits || []).forEach(v => {
      if (v && v.date === ref.date && v.type === ref.type && !localIds.has(v.id)) drop.add(v);
    });
  }
  out.visits = (out.visits || []).filter(v => !drop.has(v));
  out.gone = out.gone || { visits: {}, plans: {} };
  out.gone.visits = Object.assign({}, gone, out.gone.visits || {});
  out.goneRef = out.goneRef || { visits: {}, plans: {} };
  out.goneRef.visits = Object.assign({}, refs, out.goneRef.visits || {});
  return out;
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
function storeUpdateSnapshots(strict = false) {
  try {
    const raw = localStorage.getItem(STORE_UPDATE);
    if(raw == null)return [];
    const snapshots = JSON.parse(raw);
    if(!Array.isArray(snapshots) || snapshots.length>3 || snapshots.some(x=>!x || typeof x.raw!=='string' || typeof x.id!=='string' || !/^[0-9a-f]{40}$/.test(x.build) || !Number.isFinite(x.at)))throw Error('bad update backup');
    return snapshots;
  }catch{ return strict ? null : []; }
}
function storeSnapUpdate(build,got = storeRawProfile({strict:true})) {
  if(!/^[0-9a-f]{40}$/.test(build)||got.bridgeError||got.readError)return false;
  // Empty storage is not synthetic data. An actual empty string in storage is
  // raw data and must be preserved too, even if it cannot be parsed as JSON.
  if(got.raw == null)return true;
  const snapshots = storeUpdateSnapshots(true);
  if(!snapshots)return false; // do not silently overwrite damaged backup metadata
  if(snapshots.some(x=>x.build===build && x.raw===got.raw))return true;
  const id=typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const snap={id,build,at:Date.now(),raw:got.raw};
  return storeWrite(STORE_UPDATE,JSON.stringify([snap,...snapshots].slice(0,3)));
}
function storeUpdateBuild(){ return document.querySelector('meta[name="luna-build"]')?.content; }
async function storeReadLegacyEpoch(){
  if(storeUpdateBuild()==='development')return {known:true,value:null};
  try{
    if(!navigator.serviceWorker||!window.caches)return {known:false};
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg)return {known:false};
    const name='lunashell:v2:'+encodeURIComponent(reg.scope)+':metadata';
    if(!await caches.has(name))return {known:!navigator.serviceWorker.controller,value:null};
    const cache=await caches.open(name);
    const legacy='d673a87d6f66375d9c0216c4160588f9b0126ca6';
    const response=await cache.match(new URL('__luna_meta__/legacy-fallback/'+legacy,reg.scope).href);
    if(!response)return {known:true,value:null};
    const obj=await response.json();
    if(!/^[0-9a-f]{32}$/.test(obj.epoch))return {known:false};
    return {known:true,value:obj.epoch};
  }catch{return {known:false}}
}
function storeUpdateBootCheck(got) {
  const build=storeUpdateBuild();
  if(build==='development')return true;
  got=got||storeRawProfile({boot:true,strict:true});
  if(!/^[0-9a-f]{40}$/.test(build)||got.bridgeError||got.readError)return false;
  try {
    const epoch=window.lunaBootEpoch;
    const sameEpoch=epoch?.known && localStorage.getItem(STORE_STARTED_EPOCH)===(epoch.value||null);
    const sameRaw=!window.lunaBootProfileRead || window.lunaBootProfileRaw===got.raw;
    if(localStorage.getItem(STORE_STARTED_BUILD)===build && sameEpoch && sameRaw)return true;
    return storeSnapUpdate(build,got);
  }catch{return false}
}
function storeUpdateBootFinish(){
  const build=storeUpdateBuild();
  if(build==='development'||! /^[0-9a-f]{40}$/.test(build)||storeBroken())return false;
  const epoch=window.lunaBootEpoch;
  // Consume the epoch only after the new screen starts. Any failed write leaves
  // a mismatch (and therefore another verified snapshot check) next time.
  if(epoch?.known){
    if(epoch.value ? !storeWrite(STORE_STARTED_EPOCH,epoch.value) : !storeRemove(STORE_STARTED_EPOCH))return false;
  }
  return storeWrite(STORE_STARTED_BUILD,build);
}
function storeUpdateRecoveryMarkup(){
  return '<header><h1><span>☾</span> Луна</h1></header><div class="card" id="store-update-recovery"><h2>Не удалось подготовить копию перед обновлением</h2><p class="mut">Записи не перезаписаны. Проверь свободное место и доступ к хранилищу. Луна не будет изменять профиль, пока копия не сохранится.</p><button class="btn main" type="button" id="store-update-retry">Повторить</button></div>';
}
function storeUpdateRecoveryPage(){
  const app=document.getElementById('app');app.innerHTML=storeUpdateRecoveryMarkup();
  document.querySelector('nav.tabs')?.classList.add('hide');
  document.getElementById('store-update-retry').onclick=()=>location.reload();
}
function storeUpdateSnapshotButtons(){
  return storeUpdateSnapshots().map(snap=>`<button class="btn small" type="button" data-update-snap="${esc(snap.id)}">Перед обновлением · ${esc(new Date(snap.at).toLocaleString('ru-RU'))}</button>`).join('');
}
function storeSnapGet(kind) {
  if(typeof kind==='string' && kind.startsWith('update:'))return storeUpdateSnapshots().find(x=>x.id===kind.slice(7))||null;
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
  const got = storeRawProfile({strict:storeUpdateBuild()!=='development'});
  // Recheck synchronously at the point where app.js reads the profile: the
  // native service or another tab may have changed it while app.js downloaded.
  const ready=storeUpdateBootCheck(got);
  delete window.lunaBootProfileRead;delete window.lunaBootProfileRaw;
  if(!ready){
    STORE_BROKEN={raw:got.raw||'',src:got.src,lock:true,update:true,err:'Снимок обновления не сохранён'};
    return typeof def==='function'?def():{};
  }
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

function storeNativeState() {
  if (typeof pillBridge === 'undefined' || !pillBridge) return { state: null, error: false };
  try { return { state: pillRequest('load').state, error: false }; }
  catch (e) { return { state: null, error: true }; }
}
function storeCapturePrev() {
  const native = storeNativeState();
  return {
    S: JSON.parse(JSON.stringify(typeof S !== 'undefined' ? S : {})),
    broken: STORE_BROKEN,
    hold: storeHold(),
    ls: storeRead(KEY),
    native: native.state,
    nativeErr: native.error,
    q: storeRead(STORE_Q),
    draft: storeRead('luna-draft'),
  };
}
function storeWritesBlocked() { return !!(STORE_BROKEN && STORE_BROKEN.lock); }
function storePersistCurrent() {
  if (storeWritesBlocked()) return false;
  if (storeTabStale()) return false;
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
function storeRestoreStorage(prev) {
  const prevS = prev.S, prevBroken = prev.broken, prevHold = prev.hold, prevQ = prev.q;
  S = prevS;
  STORE_BROKEN = prevBroken;
  if (prevHold) storeHoldSet(true); else storeHoldSet(false);
  if (prev.ls != null) storeWrite(KEY, prev.ls); else storeRemove(KEY);
  if (prevQ != null) storeWrite(STORE_Q, prevQ); else storeRemove(STORE_Q);
  if (prev.draft != null) storeWrite('luna-draft', prev.draft); else storeRemove('luna-draft');
  let nativeOk = true;
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try {
      if (prev.native) {
        const keep = STORE_BROKEN;
        STORE_BROKEN = null;
        try {
          S = JSON.parse(prev.native);
        } catch (e) { S = prevS; }
        if (typeof nativeSchedule === 'function') nativeSchedule();
        const back = pillRequest('load').state;
        nativeOk = !!back && JSON.stringify(JSON.parse(back)) === JSON.stringify(JSON.parse(prev.native));
        S = prevS;
        STORE_BROKEN = keep;
      } else if (!prev.nativeErr) {
        pillRequest('clear');
        nativeOk = !pillRequest('load').state;
      }
    } catch (e) { nativeOk = false; }
  } else if (typeof nativeSchedule === 'function') {
    try { nativeSchedule(); } catch (e) {}
  }
  const lsOk = prev.ls != null ? storeRead(KEY) === prev.ls : storeRead(KEY) == null;
  const holdOk = storeHold() === !!prevHold;
  const qOk = (prevQ == null && storeRead(STORE_Q) == null) || storeRead(STORE_Q) === prevQ;
  const draftOk = (prev.draft == null && storeRead('luna-draft') == null) || storeRead('luna-draft') === prev.draft;
  if (!nativeOk || !lsOk || !holdOk || !qOk || !draftOk) {
    STORE_BROKEN = {
      raw: prev.native || prev.ls || '',
      src: 'rollback',
      lock: true,
      err: 'Не удалось вернуть прежние данные после ошибки записи. Запись заблокирована. Восстановите снимок перед заменой.',
    };
    return false;
  }
  return true;
}

async function storeApplyBackup(data) {
  if (typeof storeHaltSync === 'function') {
    const halted = await storeHaltSync();
    if (!halted) return { ok: false, err: 'Не удалось подтвердить поколение профиля. Данные не изменены.' };
  }
  const prev = storeCapturePrev();
  if (prev.nativeErr) return { ok: false, err: 'Не удалось прочитать хранилище Android. Данные не изменены.' };
  if (!storeSnapPre()) return { ok: false, err: 'Не удалось записать снимок перед заменой. Данные не изменены.' };
  const next = storeApplyGone(storeEnsureIds(typeof fixS === 'function' ? fixS(data) : data));
  STORE_BROKEN = null;
  S = next;
  if (!storePersistCurrent()) {
    const rolled = storeRestoreStorage(prev);
    if (!rolled) return { ok: false, err: 'Не удалось сохранить и откатить данные. Запись заблокирована. Восстановите снимок перед заменой.' };
    return { ok: false, err: 'Не удалось сохранить восстановленные данные. Прежний профиль, карантин и пауза оставлены.' };
  }
  try { localStorage.removeItem('luna-draft'); } catch (e) {}
  if (typeof saveIndSet === 'function') saveIndSet('saved');
  return { ok: true };
}

async function storeWipeLocal() {
  const gen0 = storeGenRead();
  if (!gen0.ok) return { ok: false, err: 'Не удалось прочитать поколение профиля. Стирание отменено.' };
  if (typeof storeHaltSync === 'function') {
    const halted = await storeHaltSync();
    if (!halted) return { ok: false, err: 'Не удалось подтвердить поколение профиля. Стирание отменено.' };
  }
  const prev = storeCapturePrev();
  if (!storeHoldSet(true)) return { ok: false, err: 'Не удалось поставить паузу синхронизации. Стирание отменено.' };
  if (!storeGenReady()) {
    storeHoldSet(prev.hold);
    return { ok: false, err: 'Не удалось подтвердить поколение профиля. Стирание отменено.' };
  }
  if (!storeSnapPre()) {
    storeHoldSet(prev.hold);
    return { ok: false, err: 'Не удалось сохранить снимок. Стирание отменено.' };
  }
  if (prev.ls != null && !storeRemove(KEY)) {
    storeRestoreStorage(prev);
    return { ok: false, err: 'Не удалось очистить локальное хранилище. Профиль оставлен.' };
  }
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try { pillRequest('clear'); }
    catch (e) {
      storeRestoreStorage(prev);
      return { ok: false, err: 'Не удалось очистить хранилище Android. Профиль и расписание оставлены.' };
    }
    try {
      if (pillRequest('load').state) {
        storeRestoreStorage(prev);
        return { ok: false, err: 'Android не подтвердил очистку. Профиль оставлен.' };
      }
    } catch (e) {
      storeRestoreStorage(prev);
      return { ok: false, err: 'Не удалось проверить очистку Android. Профиль оставлен.' };
    }
  }
  try { localStorage.removeItem('luna-yd-oauth'); localStorage.removeItem('luna-yd-pending'); localStorage.removeItem('luna-draft'); } catch (e) {}
  S = typeof def === 'function' ? def() : {};
  STORE_BROKEN = null;
  if (typeof nativeSchedule === 'function') try { nativeSchedule(); } catch (e) {}
  return { ok: true };
}

const STORE_FULL_WIPE_KEYS = [
  [typeof KEY === 'undefined' ? 'luna-v1' : KEY, 'дневник'],
  [STORE_PRE, 'снимок перед заменой'],
  [STORE_DAY, 'ежедневный снимок'],
  [STORE_UPDATE, 'снимки обновления'],
  [STORE_Q, 'карантин'],
  ['luna-yd-base', 'облачная база'],
  ['luna-yd', 'токен и метаданные Диска'],
  ['luna-yd-oauth', 'ожидающий вход Яндекса'],
  ['luna-yd-pending', 'неподтверждённый вход Яндекса'],
  ['luna-draft', 'черновики'],
  ['luna-pin', 'PIN'],
];

function storeNativeDiary() {
  if (typeof pillBridge === 'undefined' || !pillBridge) return { state: null, error: false };
  try { return { state: pillRequest('load').state, error: false }; }
  catch (e) { return { state: null, error: true }; }
}
function storeShareCacheClear() {
  if (typeof pillBridge === 'undefined' || !pillBridge) return { ok: true, skipped: true };
  if (typeof AndroidApp === 'undefined' || typeof AndroidApp.clearShareCache !== 'function') {
    return { ok: false, unavailable: true };
  }
  try { return { ok: AndroidApp.clearShareCache() === true }; }
  catch (e) { return { ok: false }; }
}
function storeLocalStatus() {
  const left = [], unverified = [];
  for (const [key, label] of STORE_FULL_WIPE_KEYS) {
    const got = storeProbe(key);
    if (!got.readable) unverified.push(label);
    else if (got.value != null) left.push(label);
  }
  const native = storeNativeDiary();
  if (native.error) unverified.push('хранилище Android');
  else if (native.state) left.push('данные и очередь Android');
  return { left, unverified };
}
function storeLocalLeft() { return storeLocalStatus().left; }
function storeWipeMessage(status) {
  const left = status.left || [], unverified = status.unverified || [];
  const parts = [];
  if (unverified.length) parts.push('Не удалось проверить: ' + unverified.join(', '));
  if (left.length) parts.push('Осталось: ' + left.join(', '));
  return 'Удаление неполное. ' + parts.join('. ') + '. Можно повторить.';
}
function storeShareWipeHint() {
  if (typeof pillBridge === 'undefined' || !pillBridge) return '';
  if (typeof AndroidApp !== 'undefined' && typeof AndroidApp.clearShareCache === 'function') return '';
  return ' На этой версии приложения полное удаление файлов экспорта недоступно: нужна новая версия Луны или очистка хранилища Android.';
}

async function storeWipeAllLocal() {
  const gen0 = storeGenRead();
  if (!gen0.ok) return { ok: false, left: storeLocalLeft(), unverified: ['поколение профиля'], err: 'Не удалось прочитать поколение профиля. Удаление не начато.' };
  if (typeof storeHaltSync === 'function') {
    const halted = await storeHaltSync();
    if (!halted) return { ok: false, left: storeLocalLeft(), unverified: ['поколение профиля'], err: 'Не удалось подтвердить поколение профиля. Удаление не начато.' };
  }
  if (!storeHoldSet(true)) return { ok: false, left: storeLocalLeft(), unverified: [], err: 'Не удалось поставить паузу синхронизации. Удаление не начато.' };
  if (!storeGenReady()) return { ok: false, left: storeLocalLeft(), unverified: ['поколение профиля'], err: 'Не удалось подтвердить поколение профиля. Удаление не начато.' };
  if (typeof YD !== 'undefined') { YD.st = ''; YD.msg = ''; YD.needConfirm = false; YD.busy = false; }
  if (typeof pillBridge !== 'undefined' && pillBridge) {
    try { pillRequest('clear'); }
    catch (e) {
      const status = storeLocalStatus();
      if (!status.left.includes('данные и очередь Android') && !status.unverified.includes('хранилище Android')) {
        status.unverified.push('хранилище Android');
      }
      return { ok: false, left: status.left, unverified: status.unverified, err: storeWipeMessage(status) };
    }
    try {
      const state = pillRequest('load').state;
      if (state) {
        const status = storeLocalStatus();
        if (!status.left.includes('данные и очередь Android')) status.left.push('данные и очередь Android');
        return { ok: false, left: status.left, unverified: status.unverified, err: storeWipeMessage(status) };
      }
    } catch (e) {
      const status = storeLocalStatus();
      if (!status.unverified.includes('хранилище Android')) status.unverified.push('хранилище Android');
      return { ok: false, left: status.left, unverified: status.unverified, err: storeWipeMessage(status) };
    }
  }
  for (const [key] of STORE_FULL_WIPE_KEYS) storeRemoveChecked(key);
  const share = storeShareCacheClear();
  S = typeof def === 'function' ? def() : {};
  STORE_BROKEN = null;
  const status = storeLocalStatus();
  if (!share.ok) status.left.push(share.unavailable ? 'файлы экспорта приложения: нужна новая версия или очистка хранилища Android' : 'файлы экспорта приложения');
  if (status.left.length || status.unverified.length) {
    return { ok: false, left: status.left, unverified: status.unverified, err: storeWipeMessage(status) };
  }
  return { ok: true, left: [], unverified: [] };
}

function storeBindTabs() {
  if (typeof window === 'undefined' || window.__lunaStoreTabs) return;
  window.__lunaStoreTabs = 1;
  storeBindTabGen();
  window.addEventListener('storage', event => {
    if (event.key === STORE_GEN && (!storeGenRead().ok || storeTabStale())) location.reload();
    if (event.key === 'luna-v1' && event.newValue == null && typeof S !== 'undefined' && S.setup) location.reload();
  });
}
storeBindTabs();

async function storeWipeDisk() {
  if (typeof ydOn !== 'function' || !ydOn()) return { ok: false, err: 'Яндекс Диск не подключён.' };
  const prevHold = storeHold();
  if (!storeHoldSet(true)) return { ok: false, err: 'Не удалось поставить паузу синхронизации. Диск не тронут.' };
  const halted = await storeHaltSync();
  if (!halted) return { ok: false, err: 'Не удалось подтвердить поколение профиля. Диск не тронут.' };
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
  if(q.update)return storeUpdateRecoveryMarkup();
  const daily = storeSnapGet('daily'), pre = storeSnapGet('pre');
  return `<header><h1><span>☾</span> Луна</h1></header>
  <div class="card" id="store-recovery">
    <h2 style="margin:0 0 8px">Профиль не открылся</h2>
    <p class="mut" style="margin:0 0 10px">${esc(q.err || 'Данные повреждены.')} Исходные байты не перезаписаны.</p>
    <div class="row">
      <button class="btn small" id="rq-dl">Скачать исходник</button>
      ${pre ? '<button class="btn small" id="rq-pre">Вернуть снимок перед заменой</button>' : ''}
      ${daily ? '<button class="btn small" id="rq-day">Вернуть ежедневный снимок</button>' : ''}
      ${storeUpdateSnapshotButtons()}
    </div>
    <label class="f" for="rq-txt">Или вставьте копию JSON</label>
    <textarea id="rq-txt" placeholder="вставьте копию Луны"></textarea>
    <button class="btn small" id="rq-imp" style="margin-top:6px">Проверить копию</button>
    <button class="btn danger" id="rq-new" style="margin-top:14px">Начать заново…</button>
  </div>`;
}
function storeBindRecovery() {
  if(STORE_BROKEN?.update){document.getElementById('store-update-retry').onclick=()=>location.reload();return}
  const dl = document.getElementById('rq-dl');
  if (dl) dl.onclick = () => download('luna-quarantine.json', (STORE_BROKEN && STORE_BROKEN.raw) || storeRead(STORE_Q) || '', 'application/json');
  const restoreSnap = kind => {
    const snap = storeSnapGet(kind);
    if (!snap || !snap.raw) { toast('Снимка нет'); return; }
    const chk = storeParseText(snap.raw, { source: 'local' });
    if (!chk.ok) { toast(chk.err); return; }
    confirmChange('Восстановить снимок?', storePreview(chk.data), async () => {
      const r = await storeApplyBackup(chk.data);
      if (!r.ok) { toast(r.err); render(); return; }
      render(); toast('Снимок восстановлен');
    });
  };
  const pre = document.getElementById('rq-pre'); if (pre) pre.onclick = () => restoreSnap('pre');
  const day = document.getElementById('rq-day'); if (day) day.onclick = () => restoreSnap('daily');
  document.querySelectorAll('[data-update-snap]').forEach(b=>b.onclick=()=>restoreSnap('update:'+b.dataset.updateSnap));
  const imp = document.getElementById('rq-imp');
  if (imp) imp.onclick = () => {
    const chk = storeParseText(document.getElementById('rq-txt').value, { source: 'import' });
    if (!chk.ok) { toast(chk.err); return; }
    confirmChange('Восстановить копию?', storePreview(chk.data), async () => {
      const r = await storeApplyBackup(chk.data);
      if (!r.ok) { toast(r.err); render(); return; }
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

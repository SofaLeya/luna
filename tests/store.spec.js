// Сохранность данных: синтетика, без реальных медицинских записей.
const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');

const NOW = new Date('2026-11-20T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page) {
  await page.goto('/index.html');
  await finishPill(page, { day: 7 });
  await expect(page.locator('.hero')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

async function openSync(page) {
  await page.click('#set');
  const card = page.locator('.set-card[data-sec="sync"]');
  await card.locator(':scope > summary').click();
  await expect(card).toHaveAttribute('open', '');
}

test('пустая и чужая копия не затирают дневник', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={flow:3,sym:[],note:'синтетика'};save()`);
  await openSync(page);
  await page.click('.set-nested > summary');
  await page.fill('#imt', '{"pill":{},"days":{}}');
  await page.click('#imtb');
  await expect(page.locator('.toast')).toContainText(/неполная|не похоже|признак|схема|поврежд/i);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');
  await page.fill('#imt', '{"foo":1}');
  await page.click('#imtb');
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');
  await page.fill('#imt', '{нет');
  await page.click('#imtb');
  expect(await ev(page, `S.setup`)).toBeTruthy();
});

test('восстановление копии только после предпросмотра', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={flow:1,sym:[],note:'старое'};save()`);
  const copy = await ev(page, `JSON.stringify({...S, days:{...S.days, '2026-11-11':{flow:2,sym:[],note:'новое'}}})`);
  await openSync(page);
  await page.click('.set-nested > summary');
  await page.fill('#imt', copy);
  await page.click('#imtb');
  await expect(page.locator('#cy')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-11']`)).toBeFalsy();
  await page.click('#cn');
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('старое');
  await page.click('#imtb');
  await page.click('#cy');
  expect(await ev(page, `S.days['2026-11-11'].note`)).toBe('новое');
});

test('повреждённый профиль в карантине, Начать не затирает байты', async ({ page }) => {
  await page.goto('/index.html');
  await page.evaluate(() => localStorage.setItem('luna-v1', '{broken-synth'));
  await page.reload();
  await expect(page.locator('#store-recovery')).toBeVisible();
  await expect(page.locator('#setup-start')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe('{broken-synth');
  expect(await page.evaluate(() => localStorage.getItem('luna-v1-quarantine'))).toBe('{broken-synth');
  await page.click('#rq-new');
  await page.click('#cy');
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe('{broken-synth');
});

test('старый профиль без id открывается и получает id', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('luna-v1', JSON.stringify({
      v: 1, setup: true, mode: 'pill', since: '2026-11-01',
      pill: { name: 'Тест', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-11-14'], stock: null, skip: {} },
      taken: {}, days: { '2026-11-10': { flow: 0, sym: [], note: 'старый' } }, ended: {},
      visits: [{ date: '2026-10-01', type: 'УЗИ', note: 'архив' }],
      plans: [{ name: 'поездка', from: '2026-12-01', to: '2026-12-03' }],
    }));
  });
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  const ids = await ev(page, `({v:S.visits[0].id,p:S.plans[0].id,n:S.days['2026-11-10'].note})`);
  expect(ids.n).toBe('старый');
  expect(ids.v).toBeTruthy();
  expect(ids.p).toBeTruthy();
});

test('merge3 сохраняет независимые визиты и удаления', async ({ page }) => {
  await setup(page);
  const both = await ev(page, `merge3([], [{id:'a',date:'2026-01-01',type:'УЗИ',note:'A'}], [{id:'b',date:'2026-02-02',type:'Анализы',note:'B'}])`);
  expect(both.map(x => x.id).sort()).toEqual(['a', 'b']);
  const deleted = await ev(page, `merge3(
    [{id:'a',date:'2026-01-01',type:'УЗИ',note:'A'}],
    [],
    [{id:'a',date:'2026-01-01',type:'УЗИ',note:'A'}]
  )`);
  expect(deleted).toEqual([]);
  const edited = await ev(page, `merge3(
    [{id:'a',date:'2026-01-01',type:'УЗИ',note:'A'}],
    [{id:'a',date:'2026-01-01',type:'УЗИ',note:'правка'}],
    [{id:'a',date:'2026-01-01',type:'УЗИ',note:'A'}]
  )`);
  expect(edited[0].note).toBe('правка');
});

test('снимки пишутся и проверяются; quota не даёт ложный успех замены', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={flow:2,sym:[],note:'до'};save()`);
  expect(await ev(page, `!!storeSnapGet('daily')`)).toBeTruthy();
  await page.evaluate(() => {
    const orig = localStorage.setItem.bind(localStorage);
    localStorage.setItem = (k, v) => { if (k === 'luna-snap-pre') throw new DOMException('quota', 'QuotaExceededError'); return orig(k, v); };
  });
  const copy = await ev(page, `JSON.stringify({...S, days:{'2026-11-12':{note:'чужое'}}})`);
  const before = await ev(page, `S.days['2026-11-10'].note`);
  await ev(page, `loadText(${JSON.stringify(copy)})`);
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText(/снимок|не изменены/i);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe(before);
});

test('стирание устройства не чистит Диск; стирание Диска не чистит телефон', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={flow:3,sym:[],note:'локально'};save()`);
  await page.click('#set');
  await page.locator('.set-card[data-sec="security"] > summary').click();
  await page.click('#rs-local');
  await page.click('#cy');
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(await ev(page, `S.days['2026-11-10']`)).toBeFalsy();

  await page.evaluate(() => {
    localStorage.setItem('luna-v1', JSON.stringify({
      v: 1, setup: true, mode: 'natural', since: '2026-11-01',
      pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: [], stock: null, skip: {} },
      days: { '2026-11-10': { note: 'на месте' } }, taken: {}, visits: [], plans: [],
    }));
    storeHoldSet(false);
  });
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  await page.click('#set');
  await page.locator('.set-card[data-sec="security"] > summary').click();
  await page.click('#rs-disk');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText(/не подключён|Диск/i);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('на месте');
});

test('копирование предупреждает и не советует Telegram', async ({ page }) => {
  await setup(page);
  await openSync(page);
  await page.click('#exc');
  await expect(page.locator('.sheet').last()).toContainText('Не вставляйте его в мессенджеры');
  await expect(page.locator('body')).not.toContainText('телеграм');
  await page.click('#cn');
});

test('два устройства: визиты склеиваются через Диск', async ({ browser }) => {
  const disk = { file: null, mod: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  async function fake(route) {
    const u = route.request().url(), m = route.request().method();
    if (/localhost|127\.0\.0\.1/.test(new URL(u).hostname)) return route.continue();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.includes('/upload?')) return route.fulfill({ json: { href: 'https://up.test/x' }, headers: cors });
    if (u.includes('/download?')) return route.fulfill({ json: { href: 'https://down.test/x' }, headers: cors });
    if (u.includes('cloud-api') && m === 'GET' && u.includes('luna.json')) return disk.file === null ? route.fulfill({ status: 404, json: {}, headers: cors }) : route.fulfill({ json: { modified: String(disk.mod) }, headers: cors });
    if (u.includes('cloud-api')) return route.fulfill({ status: 201, json: { _embedded: { items: [] } }, headers: cors });
    if (u.includes('up.test')) { disk.file = route.request().postData(); disk.mod++; return route.fulfill({ status: 201, headers: cors }); }
    if (u.includes('down.test')) return route.fulfill({ body: disk.file, headers: cors });
    return route.abort();
  }
  const mk = async () => { const c = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', timezoneId: 'Europe/Moscow' }); await c.clock.setFixedTime(NOW); await c.route('**/*', fake); return c; };
  const ca = await mk(), cb = await mk();
  const A = await ca.newPage(); await A.goto('/index.html'); await finishPill(A, { day: 3 });
  await A.evaluate(`YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  const B = await cb.newPage(); await B.goto('/index.html');
  await B.evaluate(`YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => B.evaluate('S.setup')).toBeTruthy();
  await A.evaluate(`S.visits.push({id:'va',date:'2026-11-01',type:'УЗИ',note:'A'});ydSet({chg:Date.now()});ydSync()`);
  await expect.poll(() => disk.mod).toBeGreaterThan(1);
  await B.evaluate(`S.visits.push({id:'vb',date:'2026-11-02',type:'Анализы',note:'B'});ydSet({chg:Date.now()});ydSync()`);
  await expect.poll(() => B.evaluate(`(S.visits||[]).map(v=>v.id).sort().join(',')`)).toBe('va,vb');
  await A.evaluate(`ydSync()`);
  await expect.poll(() => A.evaluate(`(S.visits||[]).map(v=>v.id).sort().join(',')`)).toBe('va,vb');
  await ca.close(); await cb.close();
});

test('офлайн: ошибка Диска не трогает локальный дневник', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'офлайн'};save();YD.cid='x';ydSet({tok:'t'})`);
  await ev(page, `ydSync()`);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('офлайн');
});

const FULL_PILL = { name: 'Тест', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-11-14'], stock: null, skip: {} };

function fakeDisk() {
  const disk = { file: null, mod: 0, copies: {}, failDelete: false, delayDown: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  async function fake(route) {
    const req = route.request(), u = req.url(), m = req.method();
    if (/localhost|127\.0\.0\.1/.test(new URL(u).hostname)) return route.continue();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.includes('/upload?')) return route.fulfill({ json: { href: 'https://up.test/x' }, headers: cors });
    if (u.includes('/download?')) return route.fulfill({ json: { href: 'https://down.test/x' }, headers: cors });
    if (u.includes('cloud-api') && m === 'DELETE') {
      if (disk.failDelete) return route.fulfill({ status: 500, json: {}, headers: cors });
      if (u.includes('luna.json') || decodeURIComponent(u).includes('luna.json')) { disk.file = null; disk.mod = 0; }
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.includes('cloud-api') && m === 'GET' && (u.includes('luna.json') || decodeURIComponent(u).includes('luna.json')) && !u.includes('/download') && !u.includes('limit=')) {
      return disk.file == null ? route.fulfill({ status: 404, json: {}, headers: cors }) : route.fulfill({ json: { modified: String(disk.mod) }, headers: cors });
    }
    if (u.includes('cloud-api')) return route.fulfill({ status: 201, json: { _embedded: { items: [] } }, headers: cors });
    if (u.includes('up.test')) { disk.file = req.postData(); disk.mod++; return route.fulfill({ status: 201, headers: cors }); }
    if (u.includes('down.test')) {
      if (disk.delayDown) await new Promise(r => setTimeout(r, disk.delayDown));
      return route.fulfill({ body: disk.file || '', headers: cors });
    }
    return route.abort();
  }
  return { disk, fake };
}

async function mockYandex(browser, fake) {
  const c = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', timezoneId: 'Europe/Moscow' });
  await c.clock.setFixedTime(NOW);
  await c.route('**/*', fake);
  return c;
}

test('P1.1: неполная копия, pill:{}, nested null не принимаются; байты в карантине', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={flow:3,sym:[],note:'синтетика'};save()`);
  const before = await ev(page, `localStorage.getItem('luna-v1')`);
  await openSync(page);
  await page.click('.set-nested > summary');
  for (const bad of ['{"v":1,"pill":{},"days":{}}', '{"v":1,"setup":true,"mode":"pill","pill":{},"days":{}}']) {
    await page.fill('#imt', bad);
    await page.click('#imtb');
    await expect(page.locator('.toast')).toContainText(/неполная|нет схемы|не похоже|поврежд/i);
    expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');
  }
  expect(await ev(page, `storeInspect({v:1,setup:true,mode:'pill',pill:${JSON.stringify(FULL_PILL)},days:{'2026-11-10':null}},{source:'import'}).ok`)).toBeFalsy();
  expect(await ev(page, `storeInspect({v:1,setup:true,mode:'pill',pill:${JSON.stringify(FULL_PILL)},days:{},plans:[null]},{source:'import'}).ok`)).toBeFalsy();
  expect(await ev(page, `storeInspect({setup:true,mode:'natural',days:{'2026-11-10':{flow:3}}},{source:'local'}).ok`)).toBeTruthy();
  expect(await ev(page, `storeInspect({v:1,pill:{},days:{}},{source:'local'}).ok`)).toBeFalsy();
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBe(before);

  const broken = JSON.stringify({ v: 1, setup: true, mode: 'pill', pill: FULL_PILL, days: { '2026-11-10': null }, taken: {}, visits: [], plans: [] });
  await page.evaluate(raw => localStorage.setItem('luna-v1', raw), broken);
  await page.reload();
  await expect(page.locator('#store-recovery')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(broken);
  expect(await page.evaluate(() => localStorage.getItem('luna-v1-quarantine'))).toBe(broken);
});

test('P1.2: одинаковые legacy ID на двух загрузках и две одинаковые записи', async ({ browser }) => {
  const seed = {
    v: 1, setup: true, mode: 'pill', since: '2026-11-01', pill: FULL_PILL,
    taken: {}, days: { '2026-11-10': { flow: 0, sym: [], note: 'старый' } }, ended: {},
    visits: [{ date: '2026-10-01', type: 'УЗИ', note: 'архив' }, { date: '2026-10-01', type: 'УЗИ', note: 'архив' }],
    plans: [{ name: 'поездка', from: '2026-12-01', to: '2026-12-03' }],
  };
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const c = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', timezoneId: 'Europe/Moscow' });
    await c.addInitScript(s => localStorage.setItem('luna-v1', JSON.stringify(s)), seed);
    const p = await c.newPage();
    await p.goto('/index.html');
    await expect(p.locator('.hero')).toBeVisible();
    ids.push(await p.evaluate(() => ({ v: S.visits.map(x => x.id), p: S.plans[0].id })));
    await c.close();
  }
  expect(ids[0].v).toEqual(ids[1].v);
  expect(ids[0].p).toBe(ids[1].p);
  expect(ids[0].v[0]).not.toBe(ids[0].v[1]);
  expect(ids[0].v[0]).toMatch(/^leg-v-/);
});

test('P1.2: tombstone не даёт воскреснуть записи при delete-vs-edit, без base и повторном sync', async ({ browser }) => {
  const { disk, fake } = fakeDisk();
  const ca = await mockYandex(browser, fake), cb = await mockYandex(browser, fake);
  const A = await ca.newPage(); await A.goto('/index.html'); await finishPill(A, { day: 3 });
  await A.evaluate(`S.visits=[{id:'vx',date:'2026-11-01',type:'УЗИ',note:'A'}];save();YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  const B = await cb.newPage(); await B.goto('/index.html');
  await B.evaluate(`YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => B.evaluate(`(S.visits||[]).some(v=>v.id==='vx')`)).toBeTruthy();

  await A.evaluate(`storeForget('visits',S.visits[0]);S.visits=[];save();ydSet({chg:Date.now()});ydSync()`);
  await expect.poll(() => A.evaluate(`(S.visits||[]).length`)).toBe(0);
  await B.evaluate(`S.visits[0].note='правка';ydSet({chg:Date.now()});ydSync()`);
  await B.evaluate(`ydSync()`);
  expect(await B.evaluate(`(S.visits||[]).some(v=>v.id==='vx')`)).toBeFalsy();
  await A.evaluate(`ydSync()`);
  expect(await A.evaluate(`(S.visits||[]).some(v=>v.id==='vx')`)).toBeFalsy();

  await B.evaluate(`localStorage.removeItem('luna-yd-base');S.visits=[{id:'vx',date:'2026-11-01',type:'УЗИ',note:'старая'}];ydSet({mod:'old',chg:0,sent:0});ydSync()`);
  await expect.poll(() => B.evaluate(`(S.visits||[]).some(v=>v.id==='vx')`)).toBeFalsy();
  await ca.close(); await cb.close();
});

test('P1.3: wipe Диска ставит hold до I/O и не выгружает дневник при meta=null', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'локально'};save();YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  const uploaded = disk.file;
  await ev(page, `storeWipeDisk()`);
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(disk.file).toBeNull();
  await ev(page, `ydSet({mod:undefined,sent:undefined});ydSync()`);
  expect(disk.file).toBeNull();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('локально');
  disk.failDelete = true;
  disk.file = uploaded; disk.mod = 2;
  await ev(page, `storeHoldSet(false);storeWipeDisk()`);
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('локально');
});

test('P1.3: wipe устройства во время sync не даёт pull/push вернуть профиль', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'локально'};save();YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  disk.delayDown = 800;
  await ev(page, `ydSet({mod:'stale'});`);
  const syncing = page.evaluate(`ydSync()`);
  await page.waitForTimeout(100);
  await ev(page, `storeWipeLocal()`);
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(await ev(page, `S.setup`)).toBeFalsy();
  await syncing;
  expect(await ev(page, `S.setup`)).toBeFalsy();
  expect(await ev(page, `S.days['2026-11-10']`)).toBeFalsy();
  expect(await ev(page, `storeHold()`)).toBeTruthy();
});

test('P1.4: ошибка записи apply и очистки wipe откатывает профиль, карантин и hold', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'живой'};save();storeHoldSet(true)`);
  const before = await ev(page, `JSON.stringify(S)`);
  await page.evaluate(() => {
    const orig = localStorage.setItem.bind(localStorage);
    window.__setItem = orig;
    localStorage.setItem = (k, v) => { if (k === 'luna-v1' && String(v).includes('чужое')) throw new DOMException('quota', 'QuotaExceededError'); return orig(k, v); };
  });
  const copy = await ev(page, `JSON.stringify({...S, days:{'2026-11-12':{note:'чужое'}}})`);
  const applied = await ev(page, `storeApplyBackup(${copy})`);
  expect(applied.ok).toBeFalsy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('живой');
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(await ev(page, `JSON.parse(localStorage.getItem('luna-v1')).days['2026-11-10'].note`)).toBe('живой');

  await page.evaluate(() => {
    localStorage.setItem = window.__setItem;
    const orig = localStorage.removeItem.bind(localStorage);
    localStorage.removeItem = k => { if (k === 'luna-v1') throw new DOMException('fail', 'QuotaExceededError'); return orig(k); };
  });
  const wiped = await ev(page, `storeWipeLocal()`);
  expect(wiped.ok).toBeFalsy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('живой');
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(JSON.parse(before).days['2026-11-10'].note).toBe('живой');
});

test('P1.4: ошибка Android bridge не подменяет LS и не перезаписывает state', async ({ page }) => {
  const profile = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01', pill: FULL_PILL,
    taken: {}, days: { '2026-11-10': { note: 'native' } }, ended: {}, visits: [], plans: [],
  });
  await page.addInitScript(raw => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    localStorage.setItem('luna-v1', raw);
    localStorage.setItem('mock-native', raw);
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op) {
        if (op === 'load') throw new Error('bridge-down');
        if (op === 'outstanding') return '{"dates":[]}';
        return '{}';
      },
    };
  }, profile);
  await page.goto('/index.html');
  await expect(page.locator('#store-recovery')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(profile);
  expect(await page.evaluate(() => localStorage.getItem('mock-native'))).toBe(profile);
  expect(await page.evaluate(() => storeBroken())).toBeTruthy();
});

test('P1.4: отсутствие bridge читает LS; ошибка clear на Android откатывает', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('luna-v1', JSON.stringify({
      v: 1, setup: true, mode: 'natural', since: '2026-11-01',
      pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: [], stock: null, skip: {} },
      days: { '2026-11-10': { note: 'ls-only' } }, taken: {}, visits: [], plans: [],
    }));
  });
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('ls-only');

  const raw = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01', pill: FULL_PILL,
    taken: {}, days: { '2026-11-10': { note: 'keep' } }, ended: {}, visits: [], plans: [],
  });
  const p2 = await page.context().browser().newPage();
  await p2.addInitScript(state => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    localStorage.setItem('luna-v1', state);
    localStorage.setItem('mock-native', state);
    window.__clears = 0;
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op, data) {
        if (op === 'load') return JSON.stringify({ state: localStorage.getItem('mock-native') });
        if (op === 'outstanding') return '{"dates":[]}';
        if (op === 'clear') { window.__clears++; throw new Error('clear-fail'); }
        const req = JSON.parse(data);
        localStorage.setItem('mock-native', req.state);
        return '{}';
      },
    };
  }, raw);
  await p2.goto('/index.html');
  await expect(p2.locator('.hero')).toBeVisible();
  await p2.evaluate(() => localStorage.setItem('luna-draft', JSON.stringify({ v: 2, drafts: { 'day:2026-11-10': { kind: 'day', id: '2026-11-10', dd: { note: 'keep-draft' } } } })));
  const wipe = await p2.evaluate(() => storeWipeLocal());
  expect(wipe.ok).toBeFalsy();
  expect(await p2.evaluate(() => S.days['2026-11-10'].note)).toBe('keep');
  expect(await p2.evaluate(() => localStorage.getItem('luna-v1'))).toContain('keep');
  expect(await p2.evaluate(() => localStorage.getItem('mock-native'))).toContain('keep');
  expect(await p2.evaluate(() => localStorage.getItem('luna-draft') || '')).toContain('keep-draft');
  await p2.close();
});

test('P1 mixed shell: старый SW + old index/new app без store.js не стирает дневник', async ({ browser }) => {
  test.setTimeout(60000);
  const fs = require('fs');
  const http = require('http');
  const path = require('path');
  const old = f => fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/d673a87', f));
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
  let mode = 'old';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = url.pathname.replace(/^\//, '') || 'index.html';
    if (mode === 'mixed' && (file === 'index.html' || file === 'sw.js' || file === 'scripts/store.js')) { req.destroy(); return; }
    const send = buf => { res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(buf); };
    try {
      if (mode === 'old' && ['index.html', 'sw.js', 'scripts/start.js', 'scripts/app.js', 'scripts/screens.js', 'scripts/calendar.js', 'scripts/blister.js'].includes(file)) return send(old(file));
      send(fs.readFileSync(path.join(process.cwd(), file)));
    } catch (e) { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(8777, '127.0.0.1', r));
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:8777', serviceWorkers: 'allow', timezoneId: 'Europe/Moscow' });
  await ctx.clock.setFixedTime(NOW);
  const page = await ctx.newPage();
  await page.goto('/index.html');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))), { timeout: 15000 }).toBeTruthy();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBeTruthy();
  const profile = {
    v: 1, setup: true, mode: 'natural', since: '2026-11-01',
    pill: FULL_PILL, days: { '2026-11-10': { note: 'keep-shell' } }, taken: {}, visits: [], plans: [],
  };
  await page.evaluate(p => localStorage.setItem('luna-v1', JSON.stringify(p)), profile);
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  mode = 'mixed';
  await page.reload();
  await expect(page.locator('#store-shell')).toBeVisible();
  await expect(page.locator('#setup-start')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('luna-v1')).days['2026-11-10'].note)).toBe('keep-shell');
  await page.evaluate(() => { try { save(); } catch (e) {} });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('luna-v1')).days['2026-11-10'].note)).toBe('keep-shell');
  mode = 'new';
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => S.days['2026-11-10'].note)).toBe('keep-shell');
  await ctx.close();
  await new Promise(r => server.close(r));
});

test('P1 sync: поздний meta/download после wipe сбрасывает busy; restore стопает sync', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  disk.delayMeta = 0; disk.delayDown = 0; disk.delayPut = 0;
  const wrap = async route => {
    const u = route.request().url(), m = route.request().method();
    if (disk.delayMeta && m === 'GET' && u.includes('cloud-api') && u.includes('fields=modified')) await new Promise(r => setTimeout(r, disk.delayMeta));
    if (disk.delayPut && u.includes('up.test')) await new Promise(r => setTimeout(r, disk.delayPut));
    return fake(route);
  };
  await page.route('**/*', wrap);
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'local'};save();YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  disk.delayMeta = 700;
  const syncing = page.evaluate(`ydSync()`);
  await page.waitForTimeout(80);
  await ev(page, `storeWipeDisk()`);
  await syncing;
  expect(await ev(page, `YD.busy`)).toBeFalsy();
  expect(disk.file).toBeNull();
  await ev(page, `storeHoldSet(false)`);
  disk.delayMeta = 0;
  await ev(page, `ydSync()`);
  expect(await ev(page, `YD.busy`)).toBeFalsy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('local');

  disk.delayDown = 700;
  await ev(page, `ydSet({mod:'stale'})`);
  const pulling = page.evaluate(`ydSync()`);
  await page.waitForTimeout(80);
  const copy = await ev(page, `JSON.stringify({...S, days:{...S.days, '2026-11-10':{note:'restored'}}})`);
  await ev(page, `storeApplyBackup(${copy})`);
  await pulling;
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('restored');
  expect(await ev(page, `YD.busy`)).toBeFalsy();
});

test('P1 IDs: занятый leg-id не дублируется; правка без ID не воскрешает удаление', async ({ page }) => {
  await setup(page);
  const ids = await ev(page, `(()=>{
    const a={date:'2026-10-01',type:'УЗИ',note:'архив'};
    const h=storeHash(storeCanon('visits',a));
    S.visits=[{...a,id:'leg-v-'+h+'-1'},{...a}];
    storeEnsureIds(S);
    return S.visits.map(v=>v.id);
  })()`);
  expect(ids[0]).not.toBe(ids[1]);
  expect(new Set(ids).size).toBe(2);

  const kept = await ev(page, `(()=>{
    const base={visits:[{id:'vx',date:'2026-10-01',type:'УЗИ',note:'архив'}],plans:[],gone:{visits:{},plans:{}}};
    const local={visits:[],plans:[],gone:{visits:{vx:1},plans:{}},goneRef:{visits:{vx:{date:'2026-10-01',type:'УЗИ',note:'архив'}},plans:{}}};
    const remote={visits:[{date:'2026-10-01',type:'УЗИ',note:'правка'}],plans:[]};
    const r=storeNormProfile(remote, base);
    const merged=storeApplyGone(merge3(base, local, r));
    return {id:r.visits[0].id, n:merged.visits.length, conflict:storeGoneConflict(merged, local, base)};
  })()`);
  expect(kept.id).toBe('vx');
  expect(kept.n).toBe(0);

  const noBase = await ev(page, `(()=>{
    const local={visits:[],plans:[],gone:{visits:{vx:1},plans:{}},goneRef:{visits:{vx:{date:'2026-10-01',type:'УЗИ',note:'архив'}},plans:{}}};
    const remote=storeNormProfile({visits:[{date:'2026-10-01',type:'УЗИ',note:'правка'}],plans:[]});
    const merged=storeApplyGone(merge3(undefined, local, remote));
    return {n:merged.visits.length, conflict:storeGoneConflict(merged, local)};
  })()`);
  expect(noBase.conflict).toBeTruthy();
});

test('P1 conflict: правка удалённого визита без ID не должна стирать независимый remote day', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await setup(page);
  await ev(page, `S.visits=[{id:'vx',date:'2026-10-01',type:'УЗИ',note:'архив'}];save();YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  await ev(page, `storeForget('visits',S.visits[0]);S.visits=[];save()`);
  const uploaded = JSON.parse(disk.file);
  uploaded.data.visits = [{ date: '2026-10-01', type: 'УЗИ', note: 'правка' }];
  uploaded.data.days = { ...(uploaded.data.days || {}), '2026-10-11': { note: 'независимый' } };
  uploaded.savedAt = Date.now();
  disk.file = JSON.stringify(uploaded);
  disk.mod++;
  await ev(page, `localStorage.removeItem('luna-yd-base');ydSet({mod:'old'});ydSync()`);
  await expect.poll(() => page.evaluate(() => YD.st)).not.toBe('wait');
  const localDay = await ev(page, `S.days['2026-10-11'] && S.days['2026-10-11'].note`);
  const localVisit = await ev(page, `(S.visits||[]).length`);
  const remoteNow = JSON.parse(disk.file);
  const remoteDay = remoteNow.data && remoteNow.data.days && remoteNow.data.days['2026-10-11'] && remoteNow.data.days['2026-10-11'].note;
  expect(localVisit).toBe(0);
  expect(await ev(page, `!!S.gone.visits.vx`)).toBeTruthy();
  expect(localDay).toBe('независимый');
  expect(remoteDay).toBe('независимый');
  await ev(page, `ydSync()`);
  expect(await ev(page, `S.days['2026-10-11'].note`)).toBe('независимый');
  expect(await ev(page, `(S.visits||[]).length`)).toBe(0);
});

test('P1 валидация: packs:null, packs строкой, невозможная дата и time:123 в карантине; старые профили открываются', async ({ page }) => {
  await page.goto('/index.html');
  const bad = [
    { setup: true, mode: 'pill', pill: { ...FULL_PILL, packs: null }, days: {} },
    { setup: true, mode: 'pill', pill: { name: 'Тест', time: '21:00', packs: '2026-11-01' }, days: {} },
    { setup: true, mode: 'pill', pill: { ...FULL_PILL, packs: ['2026-99-99'] }, days: {} },
    { setup: true, mode: 'pill', pill: { ...FULL_PILL, time: 123 }, days: {} },
  ];
  for (const o of bad) {
    expect(await ev(page, `storeInspect(${JSON.stringify(o)},{source:'local'}).ok`)).toBeFalsy();
    expect(await ev(page, `storeInspect(${JSON.stringify(o)},{source:'import'}).ok`)).toBeFalsy();
  }
  expect(await ev(page, `storeInspect({setup:true,mode:'natural',days:{'2026-11-10':{flow:3}}},{source:'local'}).ok`)).toBeTruthy();
  expect(await ev(page, `storeInspect({setup:true,mode:'pill',pill:{packs:['2025-11-21'],time:'21:00'},days:{'2025-11-21':{flow:3}}},{source:'local'}).ok`)).toBeTruthy();
  expect(await ev(page, `storeInspect({setup:true,mode:'pill',pill:{name:'Тест',time:'19:00',type:'placebo',packs:['2026-09-01']},days:{}},{source:'local'}).ok`)).toBeTruthy();

  const broken = JSON.stringify({ v: 1, setup: true, mode: 'pill', pill: { ...FULL_PILL, time: 123 }, days: { '2026-11-10': { note: 'x' } }, taken: {}, visits: [], plans: [] });
  await page.evaluate(raw => localStorage.setItem('luna-v1', raw), broken);
  await page.reload();
  await expect(page.locator('#store-recovery')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(broken);
});

test('P1 native rollback: native-only и stale LS; отказ после native write; rollback failure блокирует запись', async ({ page }) => {
  const keep = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01', pill: FULL_PILL,
    taken: {}, days: { '2026-11-10': { note: 'KEEP' } }, ended: {}, visits: [], plans: [], gone: { visits: {}, plans: {} },
  });
  const stale = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01', pill: FULL_PILL,
    taken: {}, days: { '2026-11-10': { note: 'STALE' } }, ended: {}, visits: [], plans: [],
  });
  await page.addInitScript(({ keep, stale }) => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    localStorage.removeItem('luna-v1');
    if (!localStorage.getItem('mock-native')) localStorage.setItem('mock-native', keep);
    window.__stale = stale;
    window.__failNativeRestore = false;
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op, data) {
        if (op === 'load') return JSON.stringify({ state: localStorage.getItem('mock-native') });
        if (op === 'outstanding') return '{"dates":[]}';
        if (op === 'clear') { localStorage.removeItem('mock-native'); return '{}'; }
        const req = JSON.parse(data);
        if (window.__failNativeRestore && String(req.state).includes('KEEP')) throw new Error('rollback-native');
        localStorage.setItem('mock-native', req.state);
        return '{}';
      },
    };
  }, { keep, stale });
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('KEEP');
  await page.evaluate(() => {
    const orig = localStorage.setItem.bind(localStorage);
    window.__setItem = orig;
    localStorage.setItem = (k, v) => { if (k === 'luna-v1') throw new DOMException('quota', 'QuotaExceededError'); return orig(k, v); };
  });
  const copy = await ev(page, `JSON.stringify({...S, days:{'2026-11-12':{note:'NEW'}}})`);
  const applied = await ev(page, `storeApplyBackup(${copy})`);
  expect(applied.ok).toBeFalsy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('KEEP');
  expect(await page.evaluate(() => localStorage.getItem('mock-native'))).toContain('KEEP');
  expect(await page.evaluate(() => localStorage.getItem('mock-native'))).not.toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBeNull();

  await page.evaluate(s => { localStorage.setItem = window.__setItem || localStorage.setItem.bind(localStorage); localStorage.setItem('luna-v1', s); }, stale);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('KEEP');

  await page.evaluate(() => {
    window.__failNativeRestore = true;
    const orig = window.__setItem;
    localStorage.setItem = (k, v) => { if (k === 'luna-v1') throw new DOMException('quota', 'QuotaExceededError'); return orig(k, v); };
  });
  const applied2 = await ev(page, `storeApplyBackup(${copy})`);
  expect(applied2.ok).toBeFalsy();
  expect(await ev(page, `storeBroken()`)).toBeTruthy();
  expect(await ev(page, `saveLocal()`)).toBeFalsy();
  await ev(page, `render()`);
  await expect(page.locator('#store-recovery')).toBeVisible();
  await expect(page.locator('#rq-pre')).toBeVisible();
});

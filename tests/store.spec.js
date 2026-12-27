// Сохранность данных: синтетика, без реальных медицинских записей.
const { test, expect } = require('@playwright/test');

const NOW = new Date('2026-11-20T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page) {
  await page.goto('/index.html');
  await page.fill('#pd', '7');
  await page.click('#go');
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
  await expect(page.locator('.toast')).toContainText(/неполная|не похоже|признак/i);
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
  await expect(page.locator('#go')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe('{broken-synth');
  expect(await page.evaluate(() => localStorage.getItem('luna-v1-quarantine'))).toBe('{broken-synth');
  await page.click('#rq-new');
  await page.click('#cy');
  await expect(page.locator('#go')).toBeVisible();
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
  await expect(page.locator('#go')).toBeVisible();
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
  const A = await ca.newPage(); await A.goto('/index.html'); await A.fill('#pd', '3'); await A.click('#go');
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
    await expect(page.locator('.toast')).toContainText(/неполная|нет схемы|не похоже/i);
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
  const A = await ca.newPage(); await A.goto('/index.html'); await A.fill('#pd', '3'); await A.click('#go');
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
  const wipe = await p2.evaluate(() => storeWipeLocal());
  expect(wipe.ok).toBeFalsy();
  expect(await p2.evaluate(() => S.days['2026-11-10'].note)).toBe('keep');
  expect(await p2.evaluate(() => localStorage.getItem('luna-v1'))).toContain('keep');
  expect(await p2.evaluate(() => localStorage.getItem('mock-native'))).toContain('keep');
  await p2.close();
});

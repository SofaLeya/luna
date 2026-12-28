// Удаление локальных данных: синтетика, проверка ключей, не только toast.
const { test, expect } = require('@playwright/test');
const { finishPill, finishNatural } = require('./luna-setup');

const NOW = new Date('2026-11-20T12:00:00Z');
const WIPE_KEYS = [
  'luna-v1', 'luna-snap-pre', 'luna-snap-daily', 'luna-snap-update', 'luna-v1-quarantine',
  'luna-yd-base', 'luna-yd', 'luna-yd-oauth', 'luna-yd-pending', 'luna-draft', 'luna-pin',
];

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page, mode = 'pill') {
  await page.goto('/index.html');
  if (mode === 'pill') await finishPill(page, { day: 7 });
  else await finishNatural(page, { unknown: true });
  await expect(page.locator('.hero')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

async function openSecurity(page) {
  await page.click('#set');
  await page.locator('.set-card[data-sec="security"] > summary').click();
}

async function seedCopies(page) {
  await ev(page, `(() => {
    const raw = JSON.stringify(S);
    localStorage.setItem('luna-snap-pre', JSON.stringify({ at: Date.now(), raw }));
    localStorage.setItem('luna-snap-daily', JSON.stringify({ day: '2026-11-20', at: Date.now(), raw }));
    localStorage.setItem('luna-snap-update', JSON.stringify([{ id: 'u1', build: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', at: Date.now(), raw }]));
    localStorage.setItem('luna-v1-quarantine', raw);
    localStorage.setItem('luna-yd-base', raw);
    localStorage.setItem('luna-yd', JSON.stringify({ tok: 'mock-token', mod: '1', sent: 1 }));
    localStorage.setItem('luna-yd-oauth', JSON.stringify({ state: 'ab', at: Date.now() }));
    localStorage.setItem('luna-yd-pending', JSON.stringify({ tok: 'pending-mock', exp: Date.now() + 60000 }));
    localStorage.setItem('luna-draft', JSON.stringify({ v: 2, drafts: { 'day:2026-11-10': { kind: 'day', id: '2026-11-10', dd: { note: 'черновик' } } } }));
    localStorage.setItem('luna-pin', 'pin-hash');
    S.days['2026-11-10'] = { note: 'синтетика', flow: 3 };
    save();
  })()`);
}

function fakeDisk() {
  const disk = { file: '{"keep":true}', mod: 1, deletes: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  async function fake(route) {
    const req = route.request(), u = req.url(), m = req.method();
    if (/localhost|127\.0\.0\.1/.test(new URL(u).hostname)) return route.continue();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.includes('/upload?')) return route.fulfill({ json: { href: 'https://up.test/x' }, headers: cors });
    if (u.includes('/download?')) return route.fulfill({ json: { href: 'https://down.test/x' }, headers: cors });
    if (u.includes('cloud-api') && m === 'DELETE') { disk.deletes++; return route.fulfill({ status: 204, headers: cors }); }
    if (u.includes('cloud-api') && m === 'GET' && decodeURIComponent(u).includes('luna.json') && !u.includes('/download') && !u.includes('limit=')) {
      return disk.file == null ? route.fulfill({ status: 404, json: {}, headers: cors }) : route.fulfill({ json: { modified: String(disk.mod) }, headers: cors });
    }
    if (u.includes('cloud-api')) return route.fulfill({ status: 201, json: { _embedded: { items: [] } }, headers: cors });
    if (u.includes('up.test')) { disk.file = req.postData(); disk.mod++; return route.fulfill({ status: 201, headers: cors }); }
    if (u.includes('down.test')) return route.fulfill({ body: disk.file || '', headers: cors });
    return route.abort();
  }
  return { disk, fake };
}

async function keysLeft(page) {
  return page.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), WIPE_KEYS);
}

test('recoverable wipe предупреждает про снимки и PIN и оставляет их', async ({ page }) => {
  await setup(page);
  await seedCopies(page);
  const preBefore = await ev(page, `localStorage.getItem('luna-snap-pre')`);
  await openSecurity(page);
  await expect(page.locator('#rs-local')).toBeVisible();
  await page.click('#rs-local');
  await expect(page.locator('.sheet').last()).toContainText('Локальные снимки, карантин и PIN останутся');
  await expect(page.locator('.sheet').last()).toContainText('Яндекс Диск не удаляется');
  await page.click('#cn');
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');
  await page.click('#rs-local');
  await page.click('#cy');
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `S.setup`)).toBeFalsy();
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
  expect(await ev(page, `!!localStorage.getItem('luna-snap-pre')`)).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
  expect(await ev(page, `!!localStorage.getItem('luna-snap-daily')`)).toBeTruthy();
  expect(preBefore).toBeTruthy();
});

for (const mode of ['pill', 'natural']) {
  test(`полное локальное удаление (${mode}) снимает ключи и не трогает Диск`, async ({ page }) => {
    const { disk, fake } = fakeDisk();
    await page.route('**/*', fake);
    await setup(page, mode);
    await seedCopies(page);
    await ev(page, `YD.cid='x';ydSet({tok:'mock-token'})`);
    const diskBefore = disk.file;
    await openSecurity(page);
    await page.click('#rs-all');
    await expect(page.locator('.sheet').last()).toContainText('необратимо');
    await expect(page.locator('.sheet').last()).toContainText('Скачанные вами файлы');
    await page.click('#cn');
    expect((await keysLeft(page))['luna-v1']).toBeTruthy();
    await page.click('#rs-all');
    await page.click('#cy');
    await expect(page.locator('#setup-start')).toBeVisible();
    const left = await keysLeft(page);
    for (const key of WIPE_KEYS) expect(left[key], key).toBeNull();
    expect(await ev(page, `S.setup`)).toBeFalsy();
    expect(await ev(page, `Object.keys(S.days||{}).length`)).toBe(0);
    expect(await ev(page, `storeHold()`)).toBeTruthy();
    expect(disk.file).toBe(diskBefore);
    expect(disk.deletes).toBe(0);
    await page.reload();
    await expect(page.locator('#setup-start')).toBeVisible();
    expect(await ev(page, `S.setup`)).toBeFalsy();
    expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
    expect(await ev(page, `storeHold()`)).toBeTruthy();
    await ev(page, `ydSync()`);
    expect(await ev(page, `S.setup`)).toBeFalsy();
    expect(disk.file).toBe(diskBefore);
    expect(disk.deletes).toBe(0);
  });
}

test('полное удаление не создаёт новый pre-снимок и переживает offline/reload', async ({ page }) => {
  await setup(page);
  await seedCopies(page);
  await page.evaluate(() => localStorage.removeItem('luna-snap-pre'));
  await page.context().setOffline(true);
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-snap-pre')`)).toBeNull();
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-10']`)).toBeFalsy();
});

test('частичный отказ показывает оставшиеся ключи и позволяет повтор', async ({ page }) => {
  await setup(page);
  await seedCopies(page);
  await page.evaluate(() => {
    const orig = localStorage.removeItem.bind(localStorage);
    localStorage.removeItem = k => { if (k === 'luna-pin') throw new DOMException('quota', 'QuotaExceededError'); return orig(k); };
  });
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeFalsy();
  expect(wiped.left).toContain('PIN');
  expect(wiped.err).toMatch(/Осталось:.*PIN.*Можно повторить/);
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
  await page.reload();
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
  const retry = await ev(page, `storeWipeAllLocal()`);
  expect(retry.ok).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBeNull();
});

test('поздний sync после полного удаления не возвращает историю и не шлёт DELETE', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await setup(page);
  await seedCopies(page);
  await ev(page, `YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file && disk.file !== '{"keep":true}').toBeTruthy();
  const uploaded = disk.file;
  disk.delayDown = 0;
  const syncing = page.evaluate(`ydSet({mod:'stale'});ydSync()`);
  await ev(page, `storeWipeAllLocal()`);
  await syncing;
  expect(await ev(page, `S.setup`)).toBeFalsy();
  expect(await ev(page, `localStorage.getItem('luna-yd')`)).toBeNull();
  expect(disk.file).toBe(uploaded);
  expect(disk.deletes).toBe(0);
});

test('две вкладки: полное удаление перезагружает вторую и не даёт сохранить старый профиль', async ({ page }) => {
  await setup(page);
  await seedCopies(page);
  const other = await page.context().newPage();
  await other.goto('/index.html');
  await expect(other.locator('.hero')).toBeVisible();
  await ev(page, `storeWipeAllLocal()`);
  await other.waitForLoadState('load');
  await expect(other.locator('#setup-start')).toBeVisible();
  expect(await other.evaluate(() => localStorage.getItem('luna-v1'))).toBeNull();
  expect(await other.evaluate(() => S.setup)).toBeFalsy();
  await other.close();
});

test('legacy-профиль без новых ключей полностью удаляется', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('luna-wipe-seeded')) return;
    sessionStorage.setItem('luna-wipe-seeded', '1');
    localStorage.setItem('luna-v1', JSON.stringify({
      setup: true, mode: 'natural', since: '2026-11-01',
      days: { '2026-11-10': { note: 'legacy' } }, taken: {},
    }));
    localStorage.setItem('luna-pin', 'legacy-pin');
  });
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBeNull();
  await page.reload();
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-10']`)).toBeFalsy();
});

test('native bridge: полное удаление чистит Android и cache/share, recoverable wipe сохраняет снимок', async ({ page }) => {
  const raw = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01',
    pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-11-01'], stock: null, skip: {} },
    taken: {}, days: { '2026-11-10': { note: 'native' } }, ended: {}, visits: [], plans: [],
  });
  await page.addInitScript(state => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    if (!sessionStorage.getItem('luna-wipe-seeded')) {
      sessionStorage.setItem('luna-wipe-seeded', '1');
      localStorage.setItem('luna-v1', state);
      localStorage.setItem('mock-native', state);
      localStorage.setItem('luna-pin', 'native-pin');
      localStorage.setItem('luna-snap-pre', JSON.stringify({ at: 1, raw: state }));
    }
    window.__share = window.__share || ['luna-export.json'];
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op, data) {
        if (op === 'load') return JSON.stringify({ state: localStorage.getItem('mock-native') });
        if (op === 'outstanding') return '{"dates":[]}';
        if (op === 'clear') { localStorage.removeItem('mock-native'); return '{}'; }
        const req = JSON.parse(data);
        localStorage.setItem('mock-native', req.state);
        return '{}';
      },
      clearShareCache() { window.__share = []; return true; },
    };
  }, raw);
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  const recovered = await ev(page, `storeWipeLocal()`);
  expect(recovered.ok).toBeTruthy();
  expect(await ev(page, `!!localStorage.getItem('luna-snap-pre')`)).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('native-pin');

  await page.evaluate(state => {
    localStorage.setItem('luna-v1', state);
    localStorage.setItem('mock-native', state);
    storeHoldSet(false);
  }, raw);
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('mock-native')`)).toBeNull();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBeNull();
  expect(await ev(page, `window.__share.length`)).toBe(0);
  await page.reload();
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await ev(page, `S.setup`)).toBeFalsy();
});

test('native clear failure не обещает полного удаления', async ({ page }) => {
  const raw = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01',
    pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-11-01'], stock: null, skip: {} },
    taken: {}, days: { '2026-11-10': { note: 'keep-native' } }, ended: {}, visits: [], plans: [],
  });
  await page.addInitScript(state => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    localStorage.setItem('luna-v1', state);
    localStorage.setItem('mock-native', state);
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op) {
        if (op === 'load') return JSON.stringify({ state: localStorage.getItem('mock-native') });
        if (op === 'outstanding') return '{"dates":[]}';
        if (op === 'clear') throw new Error('clear-fail');
        return '{}';
      },
      clearShareCache() { return true; },
    };
  }, raw);
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeFalsy();
  expect(wiped.err).toMatch(/неполное|повторить/);
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('keep-native');
  expect(await ev(page, `localStorage.getItem('mock-native')`)).toContain('keep-native');
});

async function wipeViaUi(page, kind) {
  await openSecurity(page);
  await page.click(kind === 'all' ? '#rs-all' : '#rs-local');
  await page.click('#cy');
  await expect(page.locator('#setup-start')).toBeVisible();
}

async function writeDay(page, note) {
  await page.evaluate(text => {
    S.days[today()] = { ...(S.days[today()] || {}), note: text, flow: 2, sym: [] };
    save();
  }, note);
}

for (const wipe of ['local', 'all']) {
  for (const mode of ['pill', 'natural']) {
    test(`новый мастер ${mode} после wipe ${wipe} пишет день и переживает reload`, async ({ page }) => {
      await setup(page, mode);
      await ev(page, `S.days['2026-11-10']={note:'старое'};save()`);
      const genBefore = await ev(page, `storeGen()`);
      await wipeViaUi(page, wipe);
      expect(await ev(page, `storeHold()`)).toBeTruthy();
      expect(await ev(page, `storeGen()`)).toBeGreaterThan(genBefore);
      expect(await ev(page, `storeTabGen()`)).toBe(await ev(page, `storeGen()`));
      expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
      if (mode === 'pill') await finishPill(page, { day: 3, prev: false });
      else await finishNatural(page, { unknown: true });
      await expect(page.locator('.hero')).toBeVisible();
      expect(await ev(page, `S.setup`)).toBeTruthy();
      expect(await ev(page, `!!localStorage.getItem('luna-v1')`)).toBeTruthy();
      expect(await ev(page, `storeHold()`)).toBeTruthy();
      await writeDay(page, 'после-' + wipe);
      await page.reload();
      await expect(page.locator('.hero')).toBeVisible();
      expect(await ev(page, `S.days[today()].note`)).toBe('после-' + wipe);
      expect(await ev(page, `S.days['2026-11-10']`)).toBeFalsy();
      expect(await ev(page, `storeHold()`)).toBeTruthy();
    });
  }
}

test('после полного удаления импорт копии сохраняется при hold', async ({ page }) => {
  await setup(page);
  await wipeViaUi(page, 'all');
  const copy = JSON.stringify({
    v: 1, setup: true, mode: 'natural', since: '2026-11-01',
    pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: [], stock: null, skip: {} },
    days: { '2026-11-10': { note: 'импорт', flow: 2, sym: [] } }, taken: {}, visits: [], plans: [],
  });
  const chooser = page.waitForEvent('filechooser');
  await page.click('[data-setup="restore"]');
  await (await chooser).setFiles({ name: 'luna.json', mimeType: 'application/json', buffer: Buffer.from(copy) });
  await page.click('#cy');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('импорт');
  expect(await ev(page, `storeHold()`)).toBeTruthy();
  expect(JSON.parse(await ev(page, `localStorage.getItem('luna-v1')`)).days['2026-11-10'].note).toBe('импорт');
});

test('после recoverable wipe снимок восстанавливается при hold', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'снимок'};save()`);
  await wipeViaUi(page, 'local');
  const snap = await ev(page, `storeSnapGet('pre')`);
  expect(snap && snap.raw).toBeTruthy();
  const restored = await ev(page, `storeApplyBackup(JSON.parse(storeSnapGet('pre').raw))`);
  expect(restored.ok).toBeTruthy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('снимок');
  expect(await ev(page, `storeHold()`)).toBeTruthy();
});

test('устаревшая вкладка с редактором не возвращает историю после нового профиля', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'старое'};save()`);
  const stale = await page.context().newPage();
  await stale.goto('/index.html');
  await expect(stale.locator('.hero')).toBeVisible();
  await stale.evaluate(() => { tab = 'cal'; render(); openDay('2026-11-10'); });
  await stale.fill('#nt', 'черновик-старый');
  await wipeViaUi(page, 'all');
  await finishPill(page, { day: 2, prev: false });
  await writeDay(page, 'новый-профиль');
  const staleState = await stale.evaluate(() => ({
    stale: typeof storeTabStale === 'function' ? storeTabStale() : true,
    setup: typeof S === 'object' ? S.setup : false,
    note: typeof S === 'object' ? S.days?.['2026-11-10']?.note : null,
    key: localStorage.getItem('luna-v1'),
    draft: localStorage.getItem('luna-draft'),
  }));
  if (!staleState.stale && staleState.setup) {
    await stale.evaluate(() => { S.days['2026-11-10'] = { note: 'воскресло' }; save(); draftWrite({ kind: 'day', id: '2026-11-10', dd: { note: 'воскресло' } }); });
  }
  const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('luna-v1')));
  expect(saved.days[await page.evaluate(() => today())].note).toBe('новый-профиль');
  expect(saved.days['2026-11-10']).toBeFalsy();
  expect(await page.evaluate(() => localStorage.getItem('luna-draft') || '')).not.toContain('воскресло');
  expect(await page.evaluate(() => localStorage.getItem('luna-draft') || '')).not.toContain('черновик-старый');
  await stale.close();
});

test('ошибка чтения PIN не считается успешным удалением', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await setup(page);
  await seedCopies(page);
  await ev(page, `YD.cid='x';ydSet({tok:'t'})`);
  const wiped = await page.evaluate(async () => {
    const origRemove = localStorage.removeItem.bind(localStorage);
    const origGet = localStorage.getItem.bind(localStorage);
    localStorage.removeItem = k => { if (k === 'luna-pin') throw new DOMException('quota', 'QuotaExceededError'); return origRemove(k); };
    localStorage.getItem = k => { if (k === 'luna-pin') throw new DOMException('denied', 'SecurityError'); return origGet(k); };
    return storeWipeAllLocal();
  });
  expect(wiped.ok).toBeFalsy();
  expect(wiped.unverified).toContain('PIN');
  expect(wiped.err).toMatch(/Не удалось проверить:.*PIN.*Можно повторить/);
  expect(disk.deletes).toBe(0);
  await page.reload();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
  const retry = await ev(page, `storeWipeAllLocal()`);
  expect(retry.ok).toBeTruthy();
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBeNull();
  expect(disk.deletes).toBe(0);
});

test('старая APK без clearShareCache заранее предупреждает и не обещает полное удаление', async ({ page }) => {
  const raw = JSON.stringify({
    v: 1, setup: true, mode: 'pill', since: '2026-11-01',
    pill: { name: 'КОК', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-11-01'], stock: null, skip: {} },
    taken: {}, days: { '2026-11-10': { note: 'old-apk' } }, ended: {}, visits: [], plans: [],
  });
  await page.addInitScript(state => {
    window.addEventListener('load', () => window.postMessage('luna-pill/session', '*'));
    if (!sessionStorage.getItem('luna-wipe-seeded')) {
      sessionStorage.setItem('luna-wipe-seeded', '1');
      localStorage.setItem('luna-v1', state);
      localStorage.setItem('mock-native', state);
    }
    window.AndroidApp = {
      validPillSession: s => s === 'session', hasPillActions: () => true, setSchedule() {}, notificationsAllowed: () => true, setBars() {},
      pillStorage(session, op, data) {
        if (op === 'load') return JSON.stringify({ state: localStorage.getItem('mock-native') });
        if (op === 'outstanding') return '{"dates":[]}';
        if (op === 'clear') { localStorage.removeItem('mock-native'); return '{}'; }
        const req = JSON.parse(data);
        localStorage.setItem('mock-native', req.state);
        return '{}';
      },
    };
  }, raw);
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  await openSecurity(page);
  await expect(page.locator('.set-card[data-sec="security"]')).toContainText('полное удаление файлов экспорта недоступно');
  await page.click('#rs-all');
  await expect(page.locator('.sheet').last()).toContainText('нужна новая версия Луны или очистка хранилища Android');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText(/неполное|экспорта/);
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeFalsy();
  expect((wiped.left || []).join(' ')).toMatch(/экспорта/);
});

async function blockGenWrite(page, next) {
  await page.evaluate(n => {
    const orig = localStorage.setItem.bind(localStorage);
    window.__origSetItem = orig;
    localStorage.setItem = (k, v) => {
      if (k === 'luna-sync-gen' && (n == null || String(v) === String(n))) throw new DOMException('quota', 'QuotaExceededError');
      return orig(k, v);
    };
  }, next);
}
async function unblockGenWrite(page) {
  await page.evaluate(() => { if (window.__origSetItem) localStorage.setItem = window.__origSetItem; });
}

for (const kind of ['local', 'all']) {
  test(`отказ записи поколения отменяет wipe ${kind} и оставляет профиль`, async ({ page }) => {
    const { disk, fake } = fakeDisk();
    await page.route('**/*', fake);
    await setup(page);
    await seedCopies(page);
    await ev(page, `YD.cid='x';ydSet({tok:'t'});localStorage.setItem('luna-sync-hold','1');localStorage.setItem('luna-sync-gen','9');storeBindTabGen()`);
    const before = await keysLeft(page);
    await blockGenWrite(page, 10);
    await openSecurity(page);
    await page.click(kind === 'all' ? '#rs-all' : '#rs-local');
    await page.click('#cy');
    await expect(page.locator('.toast')).toContainText(/поколен/);
    await expect(page.locator('.hero')).toBeVisible();
    expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');
    expect(await ev(page, `localStorage.getItem('luna-sync-gen')`)).toBe('9');
    expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeTruthy();
    expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
    expect(await ev(page, `!!localStorage.getItem('luna-snap-pre')`)).toBeTruthy();
    const left = await keysLeft(page);
    for (const key of WIPE_KEYS) expect(left[key], key).toBe(before[key]);
    expect(disk.deletes).toBe(0);
    await unblockGenWrite(page);
    const retry = await ev(page, kind === 'all' ? `storeWipeAllLocal()` : `storeWipeLocal()`);
    expect(retry.ok).toBeTruthy();
    expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeNull();
    expect(+await ev(page, `localStorage.getItem('luna-sync-gen')`)).toBeGreaterThan(9);
    expect(disk.deletes).toBe(0);
  });
}

test('ошибка чтения поколения не считается нулём и отменяет оба wipe', async ({ page }) => {
  await setup(page);
  await seedCopies(page);
  await ev(page, `localStorage.setItem('luna-sync-gen','9');storeBindTabGen()`);
  const probe = await page.evaluate(() => {
    const origGet = localStorage.getItem.bind(localStorage);
    localStorage.getItem = k => { if (k === 'luna-sync-gen') throw new DOMException('denied', 'SecurityError'); return origGet(k); };
    const out = { gen: storeGen(), read: storeGenRead(), stale: storeTabStale(), missingWouldBeZero: +(null || 0) || 0 };
    localStorage.getItem = origGet;
    localStorage.removeItem('luna-sync-gen');
    out.legacy = storeGenRead();
    localStorage.setItem('luna-sync-gen', '9');
    storeBindTabGen();
    return out;
  });
  expect(probe.gen).toBeNull();
  expect(probe.read.ok).toBeFalsy();
  expect(probe.stale).toBeTruthy();
  expect(probe.missingWouldBeZero).toBe(0);
  expect(probe.legacy).toEqual({ ok: true, gen: 0 });

  const wipedLocal = await page.evaluate(async () => {
    const origGet = localStorage.getItem.bind(localStorage);
    localStorage.getItem = k => { if (k === 'luna-sync-gen') throw new DOMException('denied', 'SecurityError'); return origGet(k); };
    const r = await storeWipeLocal();
    localStorage.getItem = origGet;
    return r;
  });
  expect(wipedLocal.ok).toBeFalsy();
  expect(wipedLocal.err).toMatch(/прочитать поколение|подтвердить поколение/);
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toBeTruthy();
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('синтетика');

  const wipedAll = await page.evaluate(async () => {
    const origGet = localStorage.getItem.bind(localStorage);
    localStorage.getItem = k => { if (k === 'luna-sync-gen') throw new DOMException('denied', 'SecurityError'); return origGet(k); };
    const r = await storeWipeAllLocal();
    localStorage.getItem = origGet;
    return r;
  });
  expect(wipedAll.ok).toBeFalsy();
  expect(wipedAll.unverified).toContain('поколение профиля');
  expect(await ev(page, `localStorage.getItem('luna-pin')`)).toBe('pin-hash');
  expect(await ev(page, `!!localStorage.getItem('luna-snap-pre')`)).toBeTruthy();
});

test('две вкладки с новым профилем: старая не пишет OLD даже при задержанных storage events', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'OLD'};save();localStorage.setItem('luna-sync-hold','1');localStorage.setItem('luna-sync-gen','9');storeBindTabGen()`);
  const stale = await page.context().newPage();
  await stale.addInitScript(() => {
    window.addEventListener('storage', e => { e.stopImmediatePropagation(); }, true);
  });
  await stale.goto('/index.html');
  await expect(stale.locator('.hero')).toBeVisible();
  await stale.evaluate(() => { storeBindTabGen(); });
  expect(await stale.evaluate(() => storeTabGen())).toBe(9);
  await wipeViaUi(page, 'all');
  expect(+await ev(page, `localStorage.getItem('luna-sync-gen')`)).toBeGreaterThan(9);
  if (await page.evaluate(() => document.querySelector('#setup-start'))) {
    await finishPill(page, { day: 2, prev: false });
  }
  await writeDay(page, 'NEW');
  const staleWrite = await stale.evaluate(() => {
    const before = { tab: storeTabGen(), gen: storeGen(), stale: storeTabStale() };
    S.days['2026-11-10'] = { note: 'OLD-OVERWRITE', flow: 3 };
    const saved = save();
    draftWrite({ kind: 'day', id: '2026-11-10', dd: { note: 'OLD-DRAFT' } });
    return { before, saved, draft: localStorage.getItem('luna-draft'), key: localStorage.getItem('luna-v1') };
  });
  expect(staleWrite.before.stale).toBeTruthy();
  expect(staleWrite.saved).toBeFalsy();
  const saved = JSON.parse(await ev(page, `localStorage.getItem('luna-v1')`));
  expect(saved.days[await ev(page, `today()`)].note).toBe('NEW');
  expect(saved.days['2026-11-10']).toBeFalsy();
  expect(staleWrite.draft || '').not.toContain('OLD-DRAFT');
  await stale.close();
});

test('после отказа записи поколения старая вкладка не затирает новый профиль', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-10']={note:'OLD'};save();localStorage.setItem('luna-sync-hold','1');localStorage.setItem('luna-sync-gen','9');storeBindTabGen()`);
  const stale = await page.context().newPage();
  await stale.addInitScript(() => {
    window.addEventListener('storage', e => { e.stopImmediatePropagation(); }, true);
  });
  await stale.goto('/index.html');
  await expect(stale.locator('.hero')).toBeVisible();
  await blockGenWrite(page, 10);
  const wiped = await ev(page, `storeWipeAllLocal()`);
  expect(wiped.ok).toBeFalsy();
  expect(await ev(page, `localStorage.getItem('luna-v1')`)).toContain('OLD');
  expect(await ev(page, `localStorage.getItem('luna-sync-gen')`)).toBe('9');
  await unblockGenWrite(page);
  const retry = await ev(page, `storeWipeAllLocal()`);
  expect(retry.ok).toBeTruthy();
  await page.reload();
  await finishPill(page, { day: 2, prev: false });
  await writeDay(page, 'NEW');
  const staleWrite = await stale.evaluate(() => {
    S.days['2026-11-10'] = { note: 'OLD-OVERWRITE', flow: 3 };
    return { saved: save(), stale: storeTabStale(), gen: localStorage.getItem('luna-sync-gen') };
  });
  expect(staleWrite.saved).toBeFalsy();
  const saved = JSON.parse(await ev(page, `localStorage.getItem('luna-v1')`));
  expect(saved.days[await ev(page, `today()`)].note).toBe('NEW');
  expect(saved.days['2026-11-10']).toBeFalsy();
  await stale.close();
});

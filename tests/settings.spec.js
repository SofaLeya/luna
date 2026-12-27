// Настройки: accordion, автосохранение, запас пачек, защита календаря.
const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');

const NOW = new Date('2026-11-20T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page, { day = 3 } = {}) {
  await page.goto('/index.html');
  await finishPill(page, { day });
  await expect(page.locator('.hero')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

async function openSection(page, sec) {
  await page.click('#set');
  const sheet = page.locator('.settings-sheet');
  await expect(sheet).toBeVisible();
  const card = page.locator(`.set-card[data-sec="${sec}"]`);
  await card.locator(':scope > summary').click();
  await expect(card).toHaveAttribute('open', '');
  return { sheet, card };
}

test('настройки: секции свёрнуты, открывается только одна', async ({ page }) => {
  await setup(page);
  await page.click('#set');
  const cards = page.locator('.set-card');
  await expect(cards).toHaveCount(7);
  await expect(page.locator('.set-card[open]')).toHaveCount(0);
  await expect(page.locator('.settings-sheet #ok')).toHaveCount(0);
  await expect(page.locator('#saveind')).toContainText('Сохранено');

  await page.locator('.set-card[data-sec="cycle"] > summary').click();
  await expect(page.locator('.set-card[data-sec="cycle"]')).toHaveAttribute('open', '');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('.set-card[data-sec="sync"]')).toHaveAttribute('open', '');
  await expect(page.locator('.set-card[open]')).toHaveCount(1);
});

test('запас пачек: 1→3, 0 и отключение учёта сохраняются после закрытия и перезапуска', async ({ page }) => {
  await setup(page);
  await ev(page, 'P().stock=1;save();');
  await openSection(page, 'cycle');

  await page.click('[data-stock="1"]');
  await page.click('[data-stock="1"]');
  await expect(page.locator('#pk')).toHaveValue('3');
  await expect(page.locator('#saveind')).toHaveAttribute('data-st', 'saved');
  expect(await ev(page, 'P().stock')).toBe(3);

  await page.locator('.sheet-close').click();
  await expect(page.locator('.settings-sheet')).toHaveCount(0);
  expect(await ev(page, 'P().stock')).toBe(3);

  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, 'P().stock')).toBe(3);

  await openSection(page, 'cycle');
  await page.fill('#pk', '0');
  await page.locator('#pk').blur();
  expect(await ev(page, 'P().stock')).toBe(0);
  await expect(page.locator('[data-hint="cycle"]')).toContainText('запас 0');

  await page.click('#stock-off');
  expect(await ev(page, 'P().stock')).toBeNull();
  await expect(page.locator('#stock-on')).toBeVisible();

  await page.locator('.sheet-close').click();
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, 'P().stock')).toBeNull();
});

test('имя препарата и длительность не двигают пачку и календарь', async ({ page }) => {
  await setup(page, { day: 5 });
  const before = await ev(page, `({
    packs: [...P().packs],
    taken: JSON.stringify(S.taken),
    days: JSON.stringify(S.days),
    next: nextBleedStart(today()),
    day: packInfo(today()).day
  })`);

  await openSection(page, 'cycle');
  await page.fill('#pn', 'Джес Плюс');
  await page.locator('#pn').blur();
  await page.click('.step[data-id="dur"] [data-d="1"]');
  await expect(page.locator('#saveind')).toHaveAttribute('data-st', 'saved');
  await page.locator('.sheet-close').click();

  const after = await ev(page, `({
    packs: [...P().packs],
    taken: JSON.stringify(S.taken),
    days: JSON.stringify(S.days),
    next: nextBleedStart(today()),
    day: packInfo(today()).day,
    name: P().name,
    dur: C().dur
  })`);
  expect(after.packs).toEqual(before.packs);
  expect(after.taken).toBe(before.taken);
  expect(after.days).toBe(before.days);
  expect(after.next).toBe(before.next);
  expect(after.day).toBe(before.day);
  expect(after.name).toBe('Джес Плюс');
  expect(after.dur).toBe(6);
});

test('смена номера таблетки требует подтверждения и только тогда двигает пачку', async ({ page }) => {
  await setup(page, { day: 5 });
  const start = await ev(page, 'packInfo(today()).start');
  await openSection(page, 'cycle');
  await page.locator('#pd').fill('8');
  await page.locator('#pd').press('Tab');
  const confirm = page.locator('.sheet-bg').last();
  await expect(confirm.locator('h2')).toHaveText('Пересчитать пачку?');
  await confirm.locator('#cn').click();
  expect(await ev(page, 'packInfo(today()).day')).toBe(5);
  expect(await ev(page, 'packInfo(today()).start')).toBe(start);
  await expect(page.locator('#pd')).toHaveValue('5');

  await page.locator('#pd').fill('8');
  await page.locator('#pd').press('Tab');
  await expect(page.locator('.sheet-bg').last().locator('h2')).toHaveText('Пересчитать пачку?');
  await page.locator('.sheet-bg').last().locator('#cy').click();
  expect(await ev(page, 'packInfo(today()).day')).toBe(8);
  expect(await ev(page, 'packInfo(today()).start')).not.toBe(start);
});

test('локальный запас не затирается устаревшим облаком при синхронизации', async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  let disk = null, mod = 0;
  await page.route('**/*', async route => {
    const u = route.request().url(), m = route.request().method();
    if (/localhost|127\.0\.0\.1/.test(new URL(u).hostname)) return route.continue();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.includes('/upload?')) return route.fulfill({ json: { href: 'https://up.test/x' }, headers: cors });
    if (u.includes('/download?')) return route.fulfill({ json: { href: 'https://down.test/x' }, headers: cors });
    if (u.includes('cloud-api') && m === 'GET' && u.includes('luna.json')) {
      return disk ? route.fulfill({ json: { modified: String(mod) }, headers: cors }) : route.fulfill({ status: 404, json: {}, headers: cors });
    }
    if (u.includes('cloud-api')) return route.fulfill({ status: 201, json: { _embedded: { items: [] } }, headers: cors });
    if (u.includes('up.test')) { disk = route.request().postData(); mod++; return route.fulfill({ status: 201, headers: cors }); }
    if (u.includes('down.test')) return route.fulfill({ body: disk, headers: cors });
    return route.abort();
  });

  await setup(page);
  await ev(page, `YD.cid='x';ydSet({tok:'t'});P().stock=1;save();`);
  await ev(page, `ydSync()`);
  await expect.poll(() => page.evaluate('!!ydGet().mod')).toBeTruthy();

  // Устаревший облачный снимок со stock=1, локально уже 3 и chg новее savedAt.
  await ev(page, `
    const remote = JSON.parse(JSON.stringify({v:1,app:'luna',savedAt:Date.now()-60000,data:Object.assign(JSON.parse(JSON.stringify(S)),{pill:Object.assign({},P(),{stock:1})})}));
    window.__disk = JSON.stringify(remote);
    ydSet({chg:Date.now(),mod:'old-mod',sent:0});
  `);
  disk = await ev(page, 'window.__disk');
  mod++;

  await ev(page, 'P().stock=3;saveLocal();ydSet({chg:Date.now()})');
  await ev(page, 'ydSync()');
  await expect.poll(() => page.evaluate('P().stock')).toBe(3);
});

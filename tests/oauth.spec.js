// OAuth: state, очистка fragment, подтверждение до синхронизации. Только mock-токены.
const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');

const NOW = new Date('2026-11-20T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page) {
  await page.goto('/index.html');
  await finishPill(page, { day: 3 });
  await expect(page.locator('.hero')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

test('ydLogin передаёт одноразовый state', async ({ page }) => {
  await setup(page);
  let authorize = '';
  await page.route('https://oauth.yandex.ru/**', r => { authorize = r.request().url(); return r.abort(); });
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.click('#ydin');
  await expect.poll(() => authorize).toContain('state=');
  const url = new URL(authorize);
  const state = url.searchParams.get('state');
  expect(state).toMatch(/^[0-9a-f]{32}$/);
  await page.goto('/index.html');
  expect(await ev(page, `JSON.parse(localStorage.getItem('luna-yd-oauth')).state`)).toBe(state);
});

test('callback без state не включает синхронизацию и чистит fragment', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-20']={note:'keep'};save()`);
  await page.goto('/index.html?oauth=stolen#access_token=stolen-mock&expires_in=3600');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, 'location.hash')).toBe('');
  expect(await ev(page, 'ydOn()')).toBe(false);
  expect(await ev(page, `ydGet().tok||''`)).toBe('');
  expect(await ev(page, `S.days['2026-11-20'].note`)).toBe('keep');
  await expect(page.locator('#ydok')).toHaveCount(0);
});

test('верный callback ждёт подтверждения, переживает перезапуск и не синкает до него', async ({ page }) => {
  await setup(page);
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'ab'.repeat(16),at:Date.now()}))`);
  await page.goto('/index.html?oauth=ok#access_token=mock-token&state='+'ab'.repeat(16)+'&expires_in=3600');
  await expect(page.locator('#ydok')).toBeVisible();
  expect(await ev(page, 'location.hash')).toBe('');
  expect(await ev(page, `localStorage.getItem('luna-yd-oauth')`)).toBe(null);
  expect(await ev(page, 'ydOn()')).toBe(false);
  await page.reload();
  await expect(page.locator('#ydok')).toBeVisible();
  expect(await ev(page, 'ydOn()')).toBe(false);
  await page.click('#ydok');
  await expect(page.locator('#ydok')).toHaveCount(0);
  expect(await ev(page, `ydGet().tok`)).toBe('mock-token');
  expect(await ev(page, 'ydOn()')).toBe(true);
});

test('отмена и чужой callback сохраняют прежнее подключение и профиль', async ({ page }) => {
  await setup(page);
  await ev(page, `S.days['2026-11-19']={note:'keep'};save();ydSet({tok:'old-mock',exp:Date.now()+60000})`);
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'cd'.repeat(16),at:Date.now()}))`);
  await page.goto('/index.html?oauth=deny#access_token=&error=access_denied&state='+'cd'.repeat(16));
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, `ydGet().tok`)).toBe('old-mock');
  expect(await ev(page, `S.days['2026-11-19'].note`)).toBe('keep');
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'ef'.repeat(16),at:Date.now()}))`);
  await page.goto('/index.html?oauth=new#access_token=new-mock&state='+'ef'.repeat(16)+'&expires_in=3600');
  await expect(page.locator('#ydok')).toBeVisible();
  await page.click('#ydno');
  expect(await ev(page, `ydGet().tok`)).toBe('old-mock');
  expect(await ev(page, 'ydOn()')).toBe(true);
  await page.goto('/index.html?oauth=bad#access_token=stolen-mock&state=deadbeef');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, `ydGet().tok`)).toBe('old-mock');
  expect(await ev(page, `S.days['2026-11-19'].note`)).toBe('keep');
});

test('повторный callback с тем же state не принимается', async ({ page }) => {
  await setup(page);
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'11'.repeat(16),at:Date.now()}))`);
  await page.goto('/index.html?oauth=once#access_token=mock-token&state='+'11'.repeat(16)+'&expires_in=3600');
  await expect(page.locator('#ydok')).toBeVisible();
  await page.click('#ydno');
  await page.goto('/index.html?oauth=replay#access_token=mock-token-2&state='+'11'.repeat(16)+'&expires_in=3600');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page, 'ydOn()')).toBe(false);
  expect(await ev(page, `ydPending()`)).toBe(null);
});

test('hashchange без полной перезагрузки тоже требует state и чистит fragment', async ({ page }) => {
  await setup(page);
  await ev(page, `ydSet({tok:'old-mock',exp:Date.now()+60000});location.hash='access_token=stolen-mock&state=deadbeef'`);
  await expect.poll(() => ev(page, 'location.hash')).toBe('');
  expect(await ev(page, `ydGet().tok`)).toBe('old-mock');
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'33'.repeat(16),at:Date.now()}));location.hash='access_token=mock-token&state='+'33'.repeat(16)+'&expires_in=3600'`);
  await expect(page.locator('#ydok')).toBeVisible();
  expect(await ev(page, 'ydOn()')).toBe(true);
  expect(await ev(page, `ydGet().tok`)).toBe('old-mock');
});

test('APK без capability не подменяет native-данные localStorage', async ({ page }) => {
  test.setTimeout(20000);
  await page.addInitScript(() => { window.LunaNative = { hasPillActions() { return false; } }; });
  await page.goto('/index.html');
  await expect(page.locator('#store-shell')).toContainText('хранилище Android', { timeout: 15000 });
  await expect(page.locator('.hero')).toHaveCount(0);
});

test('стирание #26 снимает незавершённый OAuth и не трогает паузу hold', async ({ page }) => {
  await setup(page);
  await ev(page, `localStorage.setItem('luna-yd-oauth', JSON.stringify({state:'22'.repeat(16),at:Date.now()}));localStorage.setItem('luna-yd-pending', JSON.stringify({tok:'mock-token',exp:Date.now()+60000}))`);
  const wiped = await ev(page, `storeWipeLocal()`);
  expect(wiped.ok).toBe(true);
  expect(await ev(page, `localStorage.getItem('luna-yd-oauth')`)).toBe(null);
  expect(await ev(page, `localStorage.getItem('luna-yd-pending')`)).toBe(null);
  expect(await ev(page, 'storeHold()')).toBe(true);
});

test('подтверждение смены аккаунта ждёт живой документ после перезагрузки и сохраняет день до полуночи', async ({page})=>{
  await setup(page);
  await ev(page, "S.days['2026-11-20']={note:'keep'};save();ydSet({tok:'old-mock',exp:Date.now()+60000});localStorage.setItem('luna-yd-oauth',JSON.stringify({state:'ab'.repeat(16),at:Date.now()}))");
  await page.goto('/index.html?oauth=resume#access_token=mock-token&state='+'ab'.repeat(16)+'&expires_in=3600');
  await expect(page.locator('#ydok')).toBeVisible();
  expect(await ev(page,"ydGet().tok")).toBe('old-mock');
  expect(await ev(page,"ydPending().tok")).toBe('mock-token');
  // Simulate document replacement in the gap between finding the button and dispatching click.
  let resume;const gate=new Promise(r=>resume=r);
  await page.route('**/scripts/app.js',async route=>{await gate;await route.continue()});
  await page.reload({waitUntil:'commit'});
  await expect.poll(()=>ev(page,"typeof ydPending==='function' && !!document.getElementById('ydok')")).toBe(false);
  expect(await ev(page,"(function(){const button=document.getElementById('ydok');if(!button)return 'not ready';button.click();return 'clicked'})()")).toBe('not ready');
  await page.clock.setFixedTime(new Date('2026-11-21T12:00:00Z'));
  resume();
  await expect(page.locator('#ydok')).toBeVisible();
  expect(await ev(page,"[ydGet().tok,ydPending().tok,S.days['2026-11-20'].note,today()]")).toEqual(['old-mock','mock-token','keep','2026-11-21']);
  await expect.poll(()=>ev(page,"typeof ydPending==='function' && (()=>{const btn=document.getElementById('ydok');if(!btn||ydGet().tok!=='old-mock'||ydPending()?.tok!=='mock-token')return false;btn.click();return ydGet().tok==='mock-token'&&!ydPending()})()")).toBe(true);
  await expect(page.locator('#ydok')).toHaveCount(0);
  expect(await ev(page,"[ydGet().tok,ydOn(),ydPending(),S.days['2026-11-20'].note]")).toEqual(['mock-token',true,null,'keep']);
});

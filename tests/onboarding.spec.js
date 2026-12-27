const { test, expect } = require('@playwright/test');
const path = require('path');
const { finishPill, finishNatural } = require('./luna-setup');

const NOW = new Date('2026-12-27T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

test('мастер: чистый natural и неизвестная история без выдуманных месячных', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('[data-m]')).toHaveCount(0);
  await finishNatural(page, { unknown: true });
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => S.mode)).toBe('natural');
  expect(await page.evaluate(() => Object.keys(S.days).length)).toBe(0);
  await page.click('#set');
  await page.locator('.set-card[data-sec="about"] > summary').click();
  await page.click('#settings-help');
  await expect(page.locator('.help')).not.toContainText('Выпила');
  await expect(page.locator('.help')).not.toContainText('плацебо');
});

test('мастер: режим и КОК не выбраны заранее', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('#setup-start');
  await expect(page.locator('[data-m].on')).toHaveCount(0);
  await expect(page.locator('#setup-next')).toBeDisabled();
  await page.click('[data-m="pill"]');
  await page.click('#setup-next');
  await expect(page.locator('#pn')).toHaveValue('');
  await expect(page.locator('#ps')).toHaveValue('');
  await page.fill('#pn', 'Тестовый КОК');
  await page.selectOption('#ps', '21p7');
  await page.click('#setup-next');
  await expect(page.locator('#pt')).toHaveValue('');
  await expect(page.locator('#pd')).toHaveValue('');
  await expect(page.locator('#prev')).not.toBeChecked();
});

test('мастер: дата без подтверждения не пишет месячные', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('#setup-start');
  await page.click('[data-m="natural"]');
  await page.click('#setup-next');
  await expect(page.locator('#ls-mark')).not.toBeChecked();
  await page.fill('#ls', '2026-12-20');
  await page.click('#go');
  await expect(page.locator('.toast')).toContainText('подтверди отметку');
  expect(await page.evaluate(() => S.setup)).toBe(false);
  expect(await page.evaluate(() => Object.keys(S.days).length)).toBe(0);
});

test('мастер: КОК без автоотметки, прошлые приёмы без точного времени', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 3, prev: true });
  const taken = await page.evaluate(() => S.taken);
  expect(Object.keys(taken).sort()).toEqual(['2026-12-25', '2026-12-26']);
  expect(taken['2026-12-25'].at).toBe(null);
  expect(await page.evaluate(() => lateH('2026-12-25'))).toBe(null);
  expect(await page.evaluate(() => S.pill.name)).toBe('Ярина Плюс');
});

test('мастер: назад сохраняет ввод, импорт не меняет дневник до подтверждения', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('[data-setup="fresh"]');
  await page.click('[data-m="pill"]');
  await page.click('#setup-next');
  await page.fill('#pn', 'Тестовый КОК');
  await page.selectOption('#ps', '24p4');
  await page.click('#setup-back');
  await page.click('#setup-next');
  await expect(page.locator('#pn')).toHaveValue('Тестовый КОК');
  await expect(page.locator('#ps')).toHaveValue('24p4');
  await page.goto('/index.html');
  await page.click('[data-setup="import"]');
  await page.setInputFiles('#pcf-setup', path.join(__dirname, 'fixtures', 'sample.pc'));
  await expect(page.locator('#cy')).toBeVisible();
  expect(await page.evaluate(() => S.setup)).toBe(false);
  await page.click('#cn');
  expect(await page.evaluate(() => Object.keys(S.days).length)).toBe(0);
});

test('будущий приём остаётся планом на календаре, в редакторе, блистере и главной', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 1, prev: false });
  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-29'); });
  await expect(page.locator('#day-plan')).toBeVisible();
  await expect(page.locator('#pt')).toHaveCount(0);
  await page.fill('#nt', 'план');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.taken['2026-12-29'])).toBeFalsy();
  expect(await page.evaluate(() => S.days['2026-12-29'].note)).toBe('план');
  await page.evaluate(() => markPill('2026-12-29'));
  expect(await page.evaluate(() => S.taken['2026-12-29'])).toBeFalsy();
  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-29"]');
  await expect(page.locator('.calendar-detail')).toContainText('По плану');
  await page.click('[data-tab=today]');
  const details = page.locator('[data-disclosure="pill-details"]');
  if (!(await details.evaluate(el => el.open))) await details.locator('summary').first().click();
  await page.click('#blister-setup');
  await page.click('[data-bw="quick"]');
  await page.click('#bsave');
  if (!(await details.evaluate(el => el.open))) await details.locator('summary').first().click();
  await page.locator('#blister-panel > summary').click();
  await page.locator('[data-blister-date="2026-12-29"]').click({ force: true });
  expect(await page.evaluate(() => S.taken['2026-12-29'])).toBeFalsy();
  await page.click('[data-mark]');
  expect(await page.evaluate(() => !!S.taken[today()])).toBe(true);
  await page.clock.setFixedTime(new Date('2026-12-29T00:30:00+03:00'));
  await page.evaluate(() => { render(); openDay('2026-12-29'); });
  await expect(page.locator('#pt')).toBeVisible();
  await page.click('#pt');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => !!S.taken['2026-12-29'])).toBe(true);
});

test('черновик заметки переживает закрытие и перезапуск, отказ не пишет дневник', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 1, prev: false });
  await page.click('#quick-entry');
  await page.fill('#nt', 'черновик');
  await page.locator('.sheet-close').first().click();
  await expect(page.locator('#draft-keep')).toBeVisible();
  await page.click('#draft-keep');
  await expect(page.locator('#nt')).toHaveValue('черновик');
  await page.locator('.sheet-close').first().click();
  await page.click('#draft-drop');
  expect(await page.evaluate(() => S.days[today()]?.note || '')).toBe('');
  await page.click('#quick-entry');
  await page.fill('#nt', 'после перезапуска');
  expect(await page.evaluate(() => localStorage.getItem('luna-v1') || '')).not.toContain('после перезапуска');
  await page.reload();
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).toHaveValue('после перезапуска');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.days[today()].note)).toBe('после перезапуска');
  expect(await page.evaluate(() => localStorage.getItem('luna-draft'))).toBe(null);
  await page.click('#quick-entry');
  await page.locator('.sheet-close').first().click();
  await expect(page.locator('#draft-keep')).toHaveCount(0);
});

test('визит и важные даты спрашивают перед закрытием и не плодят дубли', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('[data-tab=care]');
  await page.click('[data-vadd]');
  await page.fill('#vn', 'визит');
  await page.keyboard.press('Escape');
  await page.click('#draft-drop');
  expect(await page.evaluate(() => (S.visits || []).length)).toBe(0);
  await page.click('[data-vadd]');
  await page.fill('#vn', 'визит');
  await page.click('.sheet #ok');
  await page.evaluate(() => document.querySelector('.sheet #ok')?.click());
  expect(await page.evaluate(() => S.visits.length)).toBe(1);
  await page.click('[data-plan-add]');
  await page.fill('#pln', 'отпуск');
  await page.locator('.sheet-bg').last().click({ position: { x: 4, y: 4 } });
  await page.click('#draft-keep');
  await expect(page.locator('#pln')).toHaveValue('отпуск');
  await page.evaluate(() => changeTab('today'));
  await expect(page.locator('#draft-keep')).toBeVisible();
  await page.click('#draft-drop');
  await page.evaluate(() => changeTab('today'));
  await expect(page.locator('.hero')).toBeVisible();
});

for (const width of [320, 390]) {
  test(`мастер помещается на ${width}px и CTA доступен`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto('/index.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const start = await page.locator('#setup-start').boundingBox();
    expect(start.y + start.height).toBeLessThan(640);
    await page.click('#setup-start');
    await page.click('[data-m="natural"]');
    await page.click('#setup-next');
    const go = await page.locator('#go').boundingBox();
    expect(go.y + go.height).toBeLessThanOrEqual(640);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('старый профиль с временем приёма и прошлые отметки сохраняются', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('luna-v1', JSON.stringify({
      v: 1, setup: true, mode: 'pill', since: '2026-12-20',
      pill: { name: 'Старый', preset: '21p7', active: 21, inactive: 7, type: 'placebo', time: '21:00', packs: ['2026-12-20'], skip: {} },
      taken: { '2026-12-26': { at: '2026-12-26T18:10:00.000Z' } },
      days: {}, visits: [], plans: [],
    }));
  });
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => S.taken['2026-12-26'].at)).toBe('2026-12-26T18:10:00.000Z');
  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-26"]');
  await page.click('#calendar-edit');
  await page.click('#pt');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.taken['2026-12-26'])).toBeFalsy();
});

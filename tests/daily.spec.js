const { test, expect } = require('@playwright/test');
const { finishPill, finishNatural } = require('./luna-setup');

const NOW = new Date('2026-12-27T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function shot(page, name) {
  await page.screenshot({ path: `test-results/daily-${name}.png`, fullPage: true });
}

test('главная natural не показывает блок таблетки', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await expect(page.locator('.pill-card')).toHaveCount(0);
  await expect(page.locator('#miss-check')).toHaveCount(0);
});

test('несколько неотмеченных дней не считаются пропуском и не получают чужое время', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 4, prev: false });
  await page.evaluate(() => { S.since = '2026-12-20'; save(); render(); });
  await expect(page.locator('#miss-check')).toHaveText('Проверить 3 даты');
  await page.click('#miss-check');
  await expect(page.locator('.miss-day')).toHaveCount(3);
  await expect(page.locator('.sheet')).toContainText('не доказанный пропуск');
  await page.locator('.miss-day').first().click();
  await page.click('#pt');
  await page.click('.sheet #ok');
  const taken = await page.evaluate(() => S.taken['2026-12-24']);
  expect(taken).toBeTruthy();
  expect(taken.at).toBe(null);
});

test('уведомления: браузер не изображает Android, запрет не пишет «включено 4 из 4»', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('#set');
  await page.locator('.set-card[data-sec="notif"] > summary').click();
  await expect(page.locator('[data-hint="notif"]')).toHaveText('в браузере нет Android-напоминаний');
  await expect(page.locator('.sheet')).toContainText('В браузере Луна не будит телефон');
  await shot(page, 'browser-notif');

  const p2 = await page.context().browser().newPage();
  await p2.addInitScript(() => {
    window.AndroidApp = {
      setSchedule() {}, setBars() {}, askNotifications: () => false, versionCode: () => 1,
      notificationsAllowed: () => false, notificationsPermissionAllowed: () => false,
      notificationChannelAllowed: () => true, exactAlarmsAllowed: () => false,
    };
  });
  await p2.clock.setFixedTime(NOW);
  await p2.goto('/index.html');
  await finishPill(p2, { day: 1, prev: false });
  await p2.click('#set');
  await p2.locator('.set-card[data-sec="notif"] > summary').click();
  await expect(p2.locator('[data-hint="notif"]')).toHaveText('нет разрешения Android');
  await expect(p2.locator('[data-hint="notif"]')).not.toContainText('включено 4 из 4');
  await expect(p2.locator('#nfask')).toBeVisible();
  await expect(p2.locator('[data-nf="pill"]')).toBeVisible();
  await shot(p2, 'android-denied');

  const p3 = await page.context().browser().newPage();
  await p3.addInitScript(() => {
    window.AndroidApp = {
      setSchedule() {}, setBars() {}, askNotifications: () => true, versionCode: () => 1,
      notificationsAllowed: () => true, notificationsPermissionAllowed: () => true,
      notificationChannelAllowed: () => true, exactAlarmsAllowed: () => false,
    };
  });
  await p3.clock.setFixedTime(NOW);
  await p3.goto('/index.html');
  await finishNatural(p3, { unknown: true });
  await p3.click('#set');
  await p3.locator('.set-card[data-sec="notif"] > summary').click();
  await expect(p3.locator('[data-hint="notif"]')).toHaveText('месячные · время может сдвинуться');
  await expect(p3.locator('[data-nf="pill"]')).toHaveCount(0);
  await expect(p3.locator('#nfexact')).toBeVisible();
  await p3.close();
  await p2.close();
});

test('запись дня отличает неизвестное, черновик и будущий план', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-25', mark: true });
  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-26"]');
  await expect(page.locator('.calendar-detail')).toContainText('Автоотметка месячных');
  await page.click('#calendar-edit');
  await expect(page.locator('#day-flow-state')).toHaveText('Автоотметка, интенсивность не указана');
  await expect(page.locator('#fl .chip.on')).toHaveCount(0);
  await page.fill('#nt', 'черновик дня');
  await page.reload();
  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-26'); });
  await expect(page.locator('#nt')).toHaveValue('черновик дня');
  await page.click('.sheet #ok');
  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-29'); });
  await expect(page.locator('#day-plan')).toBeVisible();
  await expect(page.locator('#fl')).toHaveCount(0);
  await page.fill('#nt', 'план');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.days['2026-12-29'])).toEqual({ note: 'план' });
});

test('начало месячных на 5 дней остаётся одним действием', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('[data-start]');
  expect(await page.evaluate(() => Object.keys(S.autoPeriodDays || {}).sort())).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
  await page.click('[data-tab=cal]');
  await page.locator('[data-disclosure="calendar-legend"] summary').click();
  await expect(page.locator('.legend')).toContainText('Автоотметка, интенсивность не указана');
  await expect(page.locator('[data-cal-day="2026-12-27"]')).toHaveClass(/auto/);
  await shot(page, 'calendar-auto');
});

test('визит и важные даты редактируются с тем же ID и черновиком', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('[data-tab=care]');
  await page.click('[data-vadd]');
  await page.fill('#vn', 'первый визит');
  await page.click('.sheet #ok');
  const visitId = await page.evaluate(() => S.visits[0].id);
  await page.click('[data-vedit]');
  await page.fill('#vn', 'правка визита');
  await page.locator('.sheet-close').first().click();
  await page.click('#draft-keep');
  await expect(page.locator('#vn')).toHaveValue('правка визита');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.visits[0].id)).toBe(visitId);
  expect(await page.evaluate(() => S.visits[0].note)).toBe('правка визита');

  await page.click('[data-plan-add]');
  await page.fill('#pln', 'отпуск');
  await page.click('.sheet #ok');
  const planId = await page.evaluate(() => S.plans[0].id);
  await page.click('[data-pedit]');
  await page.fill('#pln', 'поездка');
  await page.fill('#plf', '2026-12-28');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.plans[0].id)).toBe(planId);
  expect(await page.evaluate(() => S.plans[0].name)).toBe('поездка');

  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'luna-v1') throw new Error('quota');
      return orig.call(this, key, value);
    };
  });
  await page.click('[data-vedit]');
  await page.fill('#vn', 'не записалось');
  await page.click('.sheet #ok');
  await expect(page.locator('#vn')).toBeVisible();
  expect(await page.evaluate(() => S.visits[0].note)).toBe('правка визита');
  expect(await page.evaluate(() => localStorage.getItem('luna-draft') || '')).toContain('не записалось');
  await page.evaluate(() => window.__restoreSetItem());
  await page.click('.sheet #ok');

  await page.click('[data-vdel]');
  await expect(page.locator('#cy')).toBeVisible();
  await page.click('#cn');
  expect(await page.evaluate(() => S.visits.length)).toBe(1);

  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-27"]');
  await expect(page.locator('[data-open-visit]')).toBeVisible();
  await page.click('[data-open-visit]');
  await expect(page.locator('#vn')).toHaveValue('не записалось');
  await shot(page, 'visit-edit');
});

test('natural пересечение дат объясняется без схемы приёма', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-01', mark: true });
  await page.evaluate(() => { S.plans = [{ id: 'p1', name: 'Отпуск', from: '2026-12-28', to: '2026-12-30' }]; save(); });
  await page.click('[data-tab=care]');
  await expect(page.locator('.plan-it')).toContainText('Это примерный прогноз, не факт.');
  await expect(page.locator('.plan-it')).not.toContainText('схема');
});

for (const width of [320, 390]) {
  test(`ежедневные экраны помещаются на ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/index.html');
    await finishPill(page, { day: 3, prev: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const mark = await page.locator('.pill-card [data-mark], .pill-card [data-unmark]').first().boundingBox();
    expect(mark.height).toBeGreaterThanOrEqual(44);
    await shot(page, `home-${width}`);
    await page.click('[data-tab=cal]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.click('[data-tab=care]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

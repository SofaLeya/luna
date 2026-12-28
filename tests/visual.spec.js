const { test, expect, devices } = require('@playwright/test');

const NOW = new Date('2025-11-21T12:00:00+03:00');
const DAYS = {
  '2025-10-22': { flow: 3 },
  '2025-10-23': { flow: 2 },
  '2025-11-19': { flow: 3 },
  '2025-11-20': { flow: 3 },
  '2025-11-21': { flow: 3, note: 'Тестовая запись' },
};

async function openLuna(page, mode = 'natural') {
  await page.clock.setFixedTime(NOW);
  await page.route('**/version.txt*', route => route.fulfill({ status: 404 }));
  await page.addInitScript(({days, mode}) => {
    if (localStorage.getItem('luna-v1')) return;
    localStorage.setItem('luna-v1', JSON.stringify({
      setup: true, mode, since: mode==='pill'?'2025-11-21':'2025-10-22', pet: 'unicorn',
      pill: { packs: ['2025-11-21'], time: '21:00' },
      compact: mode==='natural'?false:true, cyc: { dur: 6 }, days, taken: { '2025-10-21': { at: '2025-10-21T21:00:00+03:00' } },
    }));
    window.AndroidApp = {
      setSchedule() {}, setBars() {}, notificationsAllowed: () => true, versionCode: () => 1,
    };
    localStorage.setItem('luna-apkchk', String(Date.now()));
  }, {days:DAYS, mode});
  await page.goto('/index.html');
}

async function snapshot(page, name) {
  await page.evaluate(() => Promise.all([document.fonts.ready, ...Array.from(document.images, img => img.decode())]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
  await expect(page).toHaveScreenshot(name, { maxDiffPixelRatio: 0.015 });
}

for (const [label, viewport] of [
  ['android', { width: 393, height: 700 }],
  ['android-narrow', { width: 320, height: 640 }],
]) {
  test.describe(label, () => {
    const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
    test.use({ ...pixel, viewport, deviceScaleFactor: 1, reducedMotion: 'reduce' });

    test('основные экраны и оформление', async ({ page }) => {
      await openLuna(page);
      await expect(page.locator('.cycle-dial')).toHaveText('3');
      // The home layout now includes a hygiene counter: check its structure and width instead of an obsolete screenshot.
      await expect(page.locator('.hygiene-home')).toBeVisible();
      await expect(page.locator('.hygiene-home [data-home-pads-count]')).toHaveText('0');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);

      await page.getByRole('button', { name: 'Календарь', exact: true }).click();
      await expect(page.locator('.calendar-detail')).toContainText('День цикла 3');
      await snapshot(page, `${label}-calendar.png`);

      await page.getByRole('button', { name: 'Анализ', exact: true }).click();
      // Analysis was redesigned: validate its new visual structure rather than compare to an obsolete screenshot.
      await expect(page.locator('.cycle-summary')).toBeVisible();
      const forecast = page.locator('[data-disclosure="stats-forecast"]');
      if (!(await forecast.evaluate(el => el.open))) await forecast.locator(':scope > summary').click();
      const history = page.locator('[data-disclosure="stats-history"]');
      if (!(await history.evaluate(el => el.open))) await history.locator(':scope > summary').click();
      const analysisWeeks = history.locator('.analysis-week-days');
      await expect(analysisWeeks.first()).toBeVisible();
      await expect(analysisWeeks.first().locator('.analysis-week-day')).toHaveCount(7);
      await expect(analysisWeeks.first().locator('.analysis-week-day.is-selected')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
      await page.getByRole('button', { name: 'Уход', exact: true }).click();
      await snapshot(page, `${label}-care.png`);
      await page.getByRole('button', { name: 'Питомец', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Единорог', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.locator('.extended-pets summary').click();
      await expect(page.locator('.pet-gallery [data-pet]')).toHaveCount(18);
      await expect(page.locator('.pet-gallery img.pixel-pet-art')).toHaveCount(0);
      await page.locator('.extended-pets summary').click();
      await snapshot(page, `${label}-pets.png`);
      await page.getByRole('button', { name: 'Пиксельные', exact: true }).click();
      await expect(page.locator('.pet-tile img.pixel-pet-art')).toHaveCount(8);
      await page.locator('[data-pet="pixel_mooncat"]').click();
      await expect(page.locator('.pet-feature img.pixel-pet-art')).toHaveAttribute('src', 'assets/pets/pixel_mooncat.webp');
      await snapshot(page, `${label}-pixel-pets.png`);

      await page.getByRole('button', { name: 'Назад', exact: true }).click();
      await page.getByRole('button', { name: 'Оформление', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Лавандовые облака', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await snapshot(page, `${label}-appearance.png`);
    });

    test('главная с КОК и редактор записи', async ({ page }) => {
      await openLuna(page,'pill');
      await expect(page.locator('.pill-today')).toContainText('Активная');
      // Home layout changed for pill mode as well; assert the counter and responsive width.
      await expect(page.locator('.hygiene-home')).toBeVisible();
      await expect(page.locator('.hygiene-home [data-home-pads-count]')).toHaveText('0');
      expect(await page.locator('.pill-card, .hygiene-home').evaluateAll(els => els.map(el => el.classList.contains('hygiene-home') ? 'hygiene' : 'pill'))).toEqual(['pill','hygiene']);
      const hygieneHeight=await page.locator('.hygiene-home').evaluate(el=>el.getBoundingClientRect().height);
      expect(hygieneHeight).toBeLessThan(90);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);
      await page.getByRole('button', { name: 'Запись за сегодня' }).click();
      await expect(page.getByRole('dialog', { name: /Запись · 21 ноября/ })).toBeVisible();
      await snapshot(page, `${label}-editor.png`);
    });
  });
}

test('оформление сохраняется вместе с прежними записями', async ({ page }) => {
  await openLuna(page);
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('luna-v1')));
  const previous = await read();
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.locator('.set-card[data-sec="look"] > summary').click();
  await page.getByRole('button', { name: 'Оформление', exact: true }).click();
  await page.getByRole('button', { name: 'Розовый', exact: true }).click();
  await page.getByRole('button', { name: 'Звёздное небо', exact: true }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'stars');
  expect(await read()).toMatchObject({ ...previous, appearance: { accent: 'rose', background: 'stars' } });
});

test.describe('офлайн', () => {
  test.use({ serviceWorkers: 'allow' });

  test('загружает оформление, календарь и иллюстрации без сети', async ({ page, context }) => {
    await openLuna(page);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    // The safe worker does not claim an already-open document. A navigation pins it.
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.cycle-dial')).toHaveText('3');
    expect(await page.locator('#petb img').evaluate(img => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Календарь', exact: true }).click();
    await expect(page.locator('.calendar-detail')).toContainText('День цикла 3');
    await page.getByRole('button', { name: 'Уход', exact: true }).click();
    await page.getByRole('button', { name: 'Питомец', exact: true }).click();
    await page.getByRole('button', { name: 'Пиксельные', exact: true }).click();
    const images = page.locator('.pet-tile img.pixel-pet-art');
    await expect(images).toHaveCount(8);
    const transparent = await images.evaluateAll(async sprites => {
      const canvas = Object.assign(document.createElement('canvas'), { width:100, height:100 });
      const context = canvas.getContext('2d', { willReadFrequently:true });
      return Promise.all(sprites.map(async sprite => {
        await sprite.decode();
        context.clearRect(0, 0, 100, 100);
        context.drawImage(sprite, 0, 0);
        const pixels = context.getImageData(0, 0, 100, 100).data;
        return pixels.some((alpha,index)=>index%4===3&&alpha===0) &&
          pixels.some((alpha,index)=>index%4===3&&alpha===255);
      }));
    });
    expect(transparent).toEqual(Array(8).fill(true));
    await page.locator('[data-pet="pixel_dragon"]').click();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await page.reload();
    const mascot = page.locator('#petb img.pixel-pet-art');
    await expect(mascot).toHaveAttribute('src', 'assets/pets/pixel_dragon.webp');
    expect(await mascot.evaluate(img => img.decode().then(() => img.naturalWidth))).toBe(100);
  });
});


test('главная: нет пустой прокрутки при компактных карточках, длинное содержимое доступно', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1000 });
  await openLuna(page, 'pill');
  await expect(page.locator('.dashboard')).toBeVisible();
  const compact = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: document.documentElement.clientHeight,
    bottom: document.querySelector('.dashboard').getBoundingClientRect().bottom,
    nav: document.querySelector('nav.tabs').getBoundingClientRect().top,
  }));
  expect(compact.height).toBeLessThanOrEqual(compact.viewport + 2);
  expect(compact.bottom).toBeLessThanOrEqual(compact.nav);
  await page.setViewportSize({ width: 393, height: 480 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(480);
  await page.locator('.feeling-card').scrollIntoViewIfNeeded();
  await expect(page.locator('.feeling-card')).toBeVisible();
});

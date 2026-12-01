// Виртуальный блистер: шаблон, приём через S.taken, фото-разметка без автозаписи.
const { test, expect } = require('@playwright/test');

const NOW = new Date('2026-11-20T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page, day = 11) {
  await page.goto('/index.html');
  await page.fill('#pd', String(day));
  await page.click('#go');
  await expect(page.locator('.pill-today')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

async function openPillDetails(page) {
  const det = page.locator('[data-disclosure="pill-details"]');
  if (!(await det.evaluate(el => el.open))) {
    await det.locator('summary').first().click();
  }
  await expect.poll(async () => det.evaluate(el => el.open)).toBe(true);
}

test('свёрнутая главная не растёт из‑за блистера до раскрытия «О пачке»', async ({ page }) => {
  await setup(page, 3);
  const before = await page.locator('.pill-card').evaluate(el => el.getBoundingClientRect().height);
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="tpl"]');
  await page.click('[data-tpl="21p7"]');
  // После сохранения disclosure может закрыться при render — проверяем карточку без открытия
  await expect(page.locator('[data-disclosure="pill-details"]')).toBeVisible();
  const closed = page.locator('[data-disclosure="pill-details"]:not([open])');
  if (await closed.count()) {
    const after = await page.locator('.pill-card').evaluate(el => el.getBoundingClientRect().height);
    expect(after).toBeLessThan(before + 50);
  }
  expect(await ev(page, '!!blisterGet() && blisterGet().slots.length')).toBe(28);
});

test('шаблон 28: отметка и отмена идут только в S.taken', async ({ page }) => {
  await setup(page, 5);
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="tpl"]');
  await page.click('[data-tpl="28"]');
  // схема 28 может потребовать подтверждения
  const confirm = page.locator('.sheet-bg').last();
  if (await confirm.locator('#cy').count()) await confirm.locator('#cy').click();

  await openPillDetails(page);
  await page.locator('#blister-panel > summary').click();
  await expect(page.locator('.blister-grid .blister-cell')).toHaveCount(28);

  const packsBefore = await ev(page, 'JSON.stringify(P().packs)');
  await page.click('.blister-cell.is-action');
  await expect.poll(() => ev(page, '!!S.taken[today()]')).toBeTruthy();
  expect(await ev(page, 'JSON.stringify(P().packs)')).toBe(packsBefore);

  // Отмена через ту же историю S.taken (кнопка на карточке), без двойного учёта.
  await page.click('.pill-undo');
  await expect.poll(() => ev(page, '!!S.taken[today()]')).toBeFalsy();
  expect(await ev(page, 'JSON.stringify(P().packs)')).toBe(packsBefore);
});

test('частично использованный блистер: пропуск не становится приёмом', async ({ page }) => {
  await setup(page, 11);
  await ev(page, `
    S.taken = {};
    S.blister = blisterFromScheme(21, 7, 'placebo', 'template');
    // дни 1..10 пачки без taken — пропуски визуально, не приём
    save(); render();
  `);
  await openPillDetails(page);
  await page.locator('#blister-panel > summary').click();
  expect(await page.locator('.blister-cell.is-taken').count()).toBe(0);
  expect(await page.locator('.blister-cell.is-missed').count()).toBeGreaterThan(0);
  expect(await ev(page, 'Object.keys(S.taken).length')).toBe(0);
});

test('фото: пустые ячейки без галочки не пишутся в историю', async ({ page }) => {
  await setup(page, 1);
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="photo"]');
  // Минимальный png 1x1 — редактор всё равно позволит разметить сетку
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#bfile', { name: 'pack.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.bphoto-cell')).toHaveCount(28);
  await page.click('.bphoto-cell >> nth=0');
  await page.click('.bphoto-cell >> nth=1');
  await page.click('#bapply');
  expect(await ev(page, 'Object.keys(S.taken).length')).toBe(0);
  expect(await ev(page, 'blisterGet() && blisterGet().source')).toBe('photo');
});

test('смена схемы архивирует старый блистер и сохраняет taken', async ({ page }) => {
  await setup(page, 3);
  await ev(page, `
    S.taken[today()] = { at: new Date().toISOString() };
    S.blister = blisterFromScheme(21, 7, 'placebo', 'template');
    save();
  `);
  await page.click('#set');
  await page.locator('.set-card[data-sec="cycle"] > summary').click();
  await page.selectOption('#ps', '24p4');
  await page.locator('.sheet-bg').last().locator('#cy').click();
  expect(await ev(page, '!!S.taken[today()]')).toBeTruthy();
  expect(await ev(page, 'P().active')).toBe(24);
  expect(await ev(page, 'blisterGet().slots.length')).toBe(28);
  expect(await ev(page, '(blisterGet().archive||[]).length')).toBeGreaterThan(0);
});

test('restore: blister в JSON переживает перезагрузку вместе со старыми полями', async ({ page }) => {
  await setup(page, 2);
  await ev(page, `
    S.blister = blisterFromScheme(21, 7, 'placebo', 'template');
    S.days['2026-11-01'] = { flow: 2, sym: [], note: 'старое' };
    save();
  `);
  await page.reload();
  await expect(page.locator('.pill-today')).toBeVisible();
  expect(await ev(page, 'S.days["2026-11-01"].note')).toBe('старое');
  expect(await ev(page, 'blisterGet().slots.length')).toBe(28);
  expect(await ev(page, 'P().preset')).toBe('21p7');
});

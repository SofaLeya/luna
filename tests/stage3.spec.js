const { test, expect } = require('@playwright/test');
const { finishPill, finishNatural } = require('./luna-setup');

const NOW = new Date('2026-12-27T12:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function shot(page, name) {
  await page.screenshot({ path: `test-results/stage3-${name}.png` });
}

async function openDiary(page) {
  const diary = page.locator('[data-disclosure="stats-notes"]');
  if (!(await diary.evaluate(el => el.open))) await diary.locator(':scope > summary').click();
}

test('анализ: оба режима, пустая история и поиск без заметки', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('[data-tab=stats]');
  await expect(page.locator('.forecast-summary')).toContainText('Пока нет прогноза');
  await expect(page.locator('[data-disclosure="stats-history"]')).toContainText('Отметьте месячные');
  await expect(page.locator('[data-disclosure="stats-forecast"]')).not.toHaveAttribute('open', '');

  await page.evaluate(() => {
    S.days['2026-12-26'] = { flow: 0, mood: '😌 спокойное', sym: ['Голова'] };
    for (let i = 1; i <= 12; i++) S.days[`2026-11-${String(i).padStart(2, '0')}`] = { mood: '😐 обычное', sym: ['Спина'] };
    save();
    render();
  });
  await openDiary(page);
  await page.fill('#nsearch', 'голова');
  await expect(page.locator('.nt:visible')).toHaveCount(1);
  await expect(page.locator('.nt:visible')).toContainText('Голова');
  await page.fill('#nsearch', 'спокойное');
  await expect(page.locator('.nt:visible')).toHaveCount(1);
  await page.fill('#nsearch', 'спина');
  await expect(page.locator('.nt:visible')).toHaveCount(12);

  await page.click('[data-tab=today]');
  await page.evaluate(() => {
    S.mode = 'pill';
    S.pill = { name: 'Тест', time: '21:00', type: 'placebo', packs: ['2026-12-20'], active: 21, inactive: 7, preset: '21p7' };
    S.since = '2026-12-20';
    save();
    render();
  });
  await page.click('[data-tab=stats]');
  await expect(page.locator('[data-disclosure="stats-history"]')).toContainText('Отметьте кровотечение');
});

test('отчёт: предпросмотр, без личных заметок, отмена ничего не меняет', async ({ page }) => {
  await page.addInitScript(() => {
    window.__share = null;
    navigator.share = data => { window.__share = data; return Promise.resolve(); };
  });
  await page.goto('/index.html');
  await finishPill(page, { day: 3, prev: true });
  await page.evaluate(() => {
    S.days['2026-12-26'] = { flow: 2, note: 'секрет врачу не сразу', mood: '😐 обычное', sym: ['Голова'] };
    S.taken['2026-12-25'] = { at: null };
    save();
  });
  const before = await page.evaluate(() => localStorage.getItem('luna-v1'));
  await page.click('[data-tab=stats]');
  await page.click('#exp2');
  await expect(page.locator('#rep-preview')).toContainText('максимум "слабо"');
  await expect(page.locator('#rep-preview')).not.toContainText('секрет врачу не сразу');
  await expect(page.locator('#rep-preview')).toContainText('время не указано');
  await expect(page.locator('#rep-preview')).toContainText('Отметок приёма');
  await page.check('[data-rep="notes"]');
  await expect(page.locator('#rep-preview')).toContainText('секрет врачу не сразу');
  await page.selectOption('#rep-months', '3');
  await expect(page.locator('#rep-preview')).toContainText('3 мес.');
  await page.click('#rep-cancel');
  expect(await page.evaluate(() => localStorage.getItem('luna-v1'))).toBe(before);
  expect(await page.evaluate(() => window.__share)).toBe(null);

  await page.click('#exp2');
  await page.click('#rep-export');
  const text = await page.evaluate(() => window.__share && window.__share.text);
  expect(text).toContain('голова');
  expect(text).not.toContain('секрет врачу не сразу');
});

test('синхронизация: пауза, ошибка, снимки и отказ восстановления', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-20', mark: true });
  await page.evaluate(() => {
    YD.cid = 'x';
    ydSet({ tok: 't' });
    YD.st = 'err';
    YD.msg = 'нет связи с Яндексом';
    storeSnapDaily();
    storeHoldSet(true);
  });
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('#ydbox')).toContainText('пауза');
  await expect(page.locator('#ydbox')).toContainText('Последняя успешная синхронизация');
  await expect(page.locator('#ydbox')).not.toContainText('облачная копия есть');
  await expect(page.locator('[data-snap="daily"]')).toContainText('Ежедневный');
  await page.evaluate(() => {
    localStorage.setItem('luna-snap-update', JSON.stringify([{ id: 'upd1', build: 'a'.repeat(40), at: Date.now(), raw: JSON.stringify(S) }]));
  });
  await page.locator('.sheet-close').first().click();
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('[data-update-snap="upd1"]')).toContainText('Перед обновлением');
  await page.locator('.sync-tech summary').click();
  await expect(page.locator('.sync-tech')).toContainText('Приложения/Луна');

  await page.evaluate(() => { storeHoldSet(false); YD.st = 'ok'; YD.msg = ''; ydBadge(); });
  await expect(page.locator('#ydnow')).toHaveText('Синхронизировать сейчас');
  await page.context().setOffline(true);
  await page.click('#ydnow');
  await expect(page.locator('#ydbox')).toContainText('ошибка');
  await page.context().setOffline(false);

  const before = await page.evaluate(() => JSON.stringify(S.days));
  await page.click('[data-snap="daily"]');
  await expect(page.locator('#cy')).toBeVisible();
  await expect(page.getByRole('dialog').last()).toContainText('Текущие данные на этом устройстве будут заменены');
  await page.click('#cn');
  expect(await page.evaluate(() => JSON.stringify(S.days))).toBe(before);

  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'luna-v1') throw new Error('quota');
      return orig.call(this, key, value);
    };
  });
  await page.click('[data-snap="daily"]');
  await page.click('#cy');
  expect(await page.evaluate(() => JSON.stringify(S.days))).toBe(before);
  await page.evaluate(() => window.__restoreSetItem());
});

test('редактирование дневника видно после reload', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-20', mark: true });
  await page.click('#quick-entry');
  await page.click('[data-s="Голова"]');
  await page.click('.sheet #ok');
  await page.reload();
  await page.click('[data-tab=stats]');
  await openDiary(page);
  await page.fill('#nsearch', 'голова');
  await expect(page.locator('.nt:visible')).toHaveCount(1);
});

for (const width of [320, 390]) {
  test(`анализ, отчёт и синхронизация помещаются на ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/index.html');
    await finishPill(page, { day: 4, prev: true });
    await page.evaluate(() => {
      S.days['2026-12-20'] = { flow: 3, mood: '😊 хорошее', note: 'длинная личная заметка для проверки ширины экрана' };
      S.days['2026-11-22'] = { flow: 3 };
      S.days['2026-10-25'] = { flow: 2 };
      save();
    });
    await page.click('[data-tab=stats]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await shot(page, `analysis-${width}`);
    await page.click('#exp2');
    await expect(page.locator('#rep-preview')).toBeVisible();
    await expect.poll(() => page.locator('.sheet').evaluate(el => getComputedStyle(el).opacity)).toBe('1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await shot(page, `report-${width}`);
    await page.locator('#rep-cancel').scrollIntoViewIfNeeded();
    await expect(page.locator('#rep-cancel')).toBeVisible();
    await page.click('#rep-cancel');
    await page.click('#set');
    await page.locator('.set-card[data-sec="sync"] > summary').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await shot(page, `sync-${width}`);
    await page.locator('#snap-list').scrollIntoViewIfNeeded();
    await shot(page, `sync-snaps-${width}`);
    await page.evaluate(() => { S.appearance = { accent: 'violet', background: 'cloudbank' }; save(); applyAppearance(); });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.locator('.sheet-close').first().click();
    await page.click('[data-tab=stats]');
    await shot(page, `analysis-cloudbank-${width}`);
  });
}

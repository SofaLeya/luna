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
    window.__copied = null;
    window.__downloads = [];
    navigator.share = data => { window.__share = data; return Promise.resolve(); };
    navigator.clipboard.writeText = async text => { window.__copied = text; };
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
  const preview = await page.locator('#rep-preview').textContent();
  await page.click('#rep-export');
  const text = await page.evaluate(() => window.__copied);
  expect(text).toBe(preview);
  expect(text).toContain('голова');
  expect(text).not.toContain('секрет врачу не сразу');
  expect(await page.evaluate(() => window.__share)).toBe(null);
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

function fakeDisk() {
  const disk = { file: null, mod: 0, copies: {}, failDelete: false };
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
    if (u.includes('down.test')) return route.fulfill({ body: disk.file || '', headers: cors });
    return route.abort();
  }
  return { disk, fake };
}

test('отчёт: заметки визита, диапазон, снимок предпросмотра и копирование', async ({ page }) => {
  await page.addInitScript(() => {
    window.__share = null;
    window.__copied = null;
    window.__shareMode = 'ok';
    navigator.share = data => {
      window.__share = data;
      if (window.__shareMode === 'abort') return Promise.reject(Object.assign(new Error('cancel'), { name: 'AbortError' }));
      if (window.__shareMode === 'fail') return Promise.reject(new Error('share failed'));
      return Promise.resolve();
    };
    navigator.clipboard.writeText = async text => {
      if (window.__copyFail) throw new Error('copy failed');
      window.__copied = text;
    };
  });
  await page.goto('/index.html');
  await finishPill(page, { day: 3, prev: true });
  const from6 = await page.evaluate(() => add(today(), -Math.round(6 * 30.5)));
  await page.evaluate(from => {
    S.days['2026-12-26'] = { flow: 2, note: 'личная заметка', mood: '😐 обычное', sym: ['Голова'], meds: [{ n: 'Нурофен' }] };
    S.days['2026-12-28'] = { note: 'будущая заметка', flow: 3, mood: '😢 грустное', sym: ['Тошнота'] };
    S.days[from] = { ...(S.days[from] || {}), flow: 2 };
    S.days[add(from, -1)] = { flow: 3, note: 'до периода' };
    S.taken[today()] = { at: null };
    S.visits = [
      { id: 'v1', date: '2026-12-20', type: 'УЗИ', note: 'секрет визита' },
      { id: 'v2', date: today(), type: 'Осмотр', note: 'сегодняшний комментарий' },
      { id: 'v3', date: '2027-01-10', type: 'Будущий визит', note: 'будущий комментарий' },
      { id: 'v4', date: add(from, -1), type: 'Старый визит', note: 'старый комментарий' },
    ];
    save();
  }, from6);
  await page.click('[data-tab=stats]');
  await page.click('#exp2');
  const preview = page.locator('#rep-preview');
  await expect(preview).toContainText('УЗИ');
  await expect(preview).toContainText('Осмотр');
  await expect(preview).not.toContainText('секрет визита');
  await expect(preview).not.toContainText('сегодняшний комментарий');
  await expect(preview).not.toContainText('Будущий визит');
  await expect(preview).not.toContainText('Старый визит');
  await expect(preview).not.toContainText('будущая заметка');
  await expect(preview).not.toContainText('до периода');
  await expect(preview).not.toContainText('28.12');
  await expect(preview).toContainText('время не указано');
  await page.check('[data-rep="notes"]');
  await expect(preview).toContainText('секрет визита');
  await expect(preview).toContainText('сегодняшний комментарий');
  await expect(preview).toContainText('личная заметка');
  await page.uncheck('[data-rep="notes"]');

  for (const months of ['3', '6', '12']) {
    await page.selectOption('#rep-months', months);
    await expect(preview).toContainText(`${months} мес.`);
    const bounds = await page.evaluate(m => {
      const to = today();
      const from = add(to, -Math.round(m * 30.5));
      return { from, to, text: document.getElementById('rep-preview').textContent };
    }, +months);
    expect(bounds.text).toContain(await page.evaluate(k => fmt(k), bounds.from));
    expect(bounds.text).toContain(await page.evaluate(k => fmt(k), bounds.to));
    expect(bounds.text.includes('Будущий визит')).toBeFalsy();
  }

  await page.selectOption('#rep-months', '6');
  const shown = await preview.textContent();
  await page.evaluate(() => { S.days['2026-12-24'] = { note: 'новая после открытия', sym: ['Спина'] }; save(); });
  await page.click('#rep-export');
  expect(await page.evaluate(() => window.__copied)).toBe(shown);
  expect(await page.evaluate(() => window.__copied)).not.toContain('спина');
  expect(await page.evaluate(() => window.__share)).toBe(null);

  await page.click('#exp2');
  const again = await page.locator('#rep-preview').textContent();
  await page.click('#rep-share');
  expect(await page.evaluate(() => window.__share && window.__share.text)).toBe(again);
  await page.evaluate(() => { window.__share = null; window.__copied = null; window.__shareMode = 'abort'; });
  await page.click('#rep-share');
  expect(await page.evaluate(() => window.__copied)).toBe(null);
  await page.evaluate(() => { window.__shareMode = 'fail'; });
  await page.click('#rep-share');
  expect(await page.evaluate(() => window.__copied)).toBe(null);
  await expect(page.locator('#rep-download')).toBeHidden();

  await page.evaluate(() => { window.__copyFail = true; window.__copied = null; });
  await page.click('#rep-export');
  await expect(page.locator('#rep-copy-err')).toBeVisible();
  await expect(page.locator('#rep-download')).toBeVisible();
  expect(await page.evaluate(() => window.__copied)).toBe(null);
  await page.click('#rep-cancel');
  expect(await page.evaluate(() => window.__copied)).toBe(null);
});

test('синхронизация: нет копии до сверки, пауза после удаления, чужой last не наследуется', async ({ page }) => {
  const { disk, fake } = fakeDisk();
  await page.route('**/*', fake);
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-20', mark: true });
  await page.evaluate(() => { ydSet({ tok: 't' }); YD.st = ''; });
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('#ydbox')).toContainText('ещё не было');
  await expect(page.locator('#ydbox')).toContainText('не подтверждено');
  expect(await page.locator('#ydbox .yd-status').innerHTML()).not.toContain('var(--ok)');

  await page.evaluate(() => ydSync(true));
  await expect.poll(() => page.evaluate(() => YD.st)).toBe('ok');
  await expect(page.locator('#ydbox')).toContainText('Последняя успешная синхронизация');
  expect(await page.locator('#ydbox .yd-status').innerHTML()).toContain('var(--ok)');
  expect(disk.file).toBeTruthy();

  await page.locator('.set-card[data-sec="security"] > summary').click();
  await page.click('#rs-disk');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Диске стёрты');
  expect(await page.evaluate(() => storeHold())).toBe(true);
  await expect(page.locator('[data-hint="sync"]')).toContainText('паузе');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('#ydbox')).toContainText('пауза');
  await expect(page.locator('#ydnow')).toHaveText('Снять паузу');
  expect(await page.locator('#ydbox .yd-status').innerHTML()).not.toContain('var(--ok)');
  await expect(page.locator('#ydbox')).toContainText('Последняя успешная синхронизация');

  await page.click('#ydnow');
  await expect(page.getByRole('dialog').last()).toContainText('Снять паузу синхронизации?');
  await page.click('#cn');
  expect(await page.evaluate(() => storeHold())).toBe(true);
  await page.click('#ydnow');
  await page.click('#cy');
  await expect.poll(() => page.evaluate(() => storeHold())).toBe(false);
  await expect.poll(() => page.evaluate(() => YD.st)).toBe('ok');
  await expect(page.locator('#ydnow')).toHaveText('Синхронизировать сейчас');

  disk.failDelete = true;
  disk.file = '{"v":1}';
  disk.mod = 3;
  await page.locator('.set-card[data-sec="security"] > summary').click();
  await page.click('#rs-disk');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText(/Пауза|пауза|удален/i);
  expect(await page.evaluate(() => storeHold())).toBe(true);
  await expect(page.locator('[data-hint="sync"]')).toContainText('паузе');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('#ydnow')).toHaveText('Снять паузу');
  expect(await page.locator('#ydbox .yd-status').innerHTML()).not.toContain('var(--ok)');

  await page.evaluate(() => {
    storeHoldSet(false);
    ydSet({ tok: 'old', last: Date.now(), mod: '9' });
    YD.st = 'ok';
    localStorage.setItem('luna-yd-pending', JSON.stringify({ tok: 'new-account', exp: Date.now() + 60000 }));
    ydAskConfirm();
  });
  await page.click('#ydok');
  expect(await page.evaluate(() => ydGet().tok)).toBe('new-account');
  expect(await page.evaluate(() => ydGet().last)).toBeFalsy();
  await page.locator('.sheet-close').first().click();
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await expect(page.locator('#ydbox')).toContainText('ещё не было');
  expect(await page.locator('#ydbox .yd-status').innerHTML()).not.toContain('var(--ok)');

  await page.evaluate(() => { ydSet({ last: Date.now(), mod: undefined }); YD.st = 'ok'; ydBadge(); });
  expect(await page.locator('#ydbox .yd-status').innerHTML()).not.toContain('var(--ok)');
  await page.context().setOffline(true);
  await page.evaluate(() => { storeHoldSet(false); });
  await page.click('#ydnow');
  await expect(page.locator('#ydbox')).toContainText('ошибка');
  await page.context().setOffline(false);
});

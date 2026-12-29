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
  if (!(await page.locator('#blister-panel').evaluate(el => el.open))) await page.locator('#blister-panel > summary').click();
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

test('мастер: «Не помню» не пишет прежнюю дату ни с галочкой, ни без неё', async ({ page }) => {
  for (const mark of [false, true]) {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.click('#setup-start');
    await page.click('[data-m="natural"]');
    await page.click('#setup-next');
    await page.fill('#ls', '2026-12-25');
    if (mark) await page.check('#ls-mark');
    await page.click('#ls-unknown');
    await expect(page.locator('.hero')).toBeVisible();
    expect(await page.evaluate(() => S.mode)).toBe('natural');
    expect(await page.evaluate(() => Object.keys(S.days).length)).toBe(0);
    await expect(page.locator('.hero .hb')).toContainText('Нет прогноза');
  }
});

test('мастер: подтверждение даты сообщает число дней без чужой интенсивности', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('#setup-start');
  await page.click('[data-m="natural"]');
  await page.click('#setup-next');
  await page.fill('#ls', '2026-12-25');
  await page.check('#ls-mark');
  await expect(page.locator('#ls-hint')).toContainText('Отметим 3');
  await page.click('#go');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(S.days).sort())).toEqual(['2026-12-25', '2026-12-26', '2026-12-27']);
  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-25"]');
  await expect(page.locator('.calendar-detail')).toContainText('интенсивность не указана');
});

test('импорт на чистом профиле спрашивает режим и не теряет историю', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('[data-setup="import"]');
  await page.setInputFiles('#pcf-setup', path.join(__dirname, 'fixtures', 'sample.pc'));
  await page.click('#cy');
  await expect(page.locator('[data-m="natural"]')).toBeVisible();
  await expect(page.locator('.hero')).toHaveCount(0);
  expect(await page.evaluate(() => S.setup)).toBe(false);
  expect(await page.evaluate(() => Object.keys(S.days).length)).toBeGreaterThan(0);
  const days = await page.evaluate(() => JSON.stringify(S.days));
  await page.click('#setup-back');
  await expect(page.locator('#setup-start')).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(S.days))).toBe(days);
  await page.click('#setup-start');
  await page.click('[data-m="natural"]');
  await page.click('#setup-next');
  await page.fill('#ls', '2026-12-25');
  await page.check('#ls-mark');
  await page.click('#ls-unknown');
  await expect(page.locator('.hero')).toBeVisible();
  expect(await page.evaluate(() => S.mode)).toBe('natural');
  expect(await page.evaluate(() => S.setup)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(S.days))).toBe(days);
  await expect(page.locator('body')).not.toContainText('Ярина');
});

test('отказ сохранения не закрывает редактор и не стирает черновик', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('#quick-entry');
  await page.fill('#nt', 'не записалось');
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'luna-v1') throw new Error('quota');
      return orig.call(this, key, value);
    };
  });
  await page.click('.sheet #ok');
  await expect(page.locator('#nt')).toBeVisible();
  await expect(page.locator('.toast')).toContainText('Не получилось сохранить');
  expect(await page.evaluate(() => S.days[today()]?.note || '')).toBe('');
  expect(await page.evaluate(() => localStorage.getItem('luna-v1') || '')).not.toContain('не записалось');
  expect(await page.evaluate(() => localStorage.getItem('luna-draft') || '')).toContain('не записалось');
  await page.evaluate(() => window.__restoreSetItem());
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.days[today()].note)).toBe('не записалось');
  expect(await page.evaluate(() => Object.values(S.days).filter(d => d.note === 'не записалось').length)).toBe(1);
});

test('черновики дня и визита не затирают друг друга', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('#quick-entry');
  await page.fill('#nt', 'день A');
  await page.reload();
  await page.click('[data-tab=care]');
  await page.click('[data-vadd]');
  await page.fill('#vn', 'визит B');
  await page.reload();
  await page.click('[data-tab=care]');
  await page.click('[data-vadd]');
  await expect(page.locator('#vn')).toHaveValue('визит B');
  await page.keyboard.press('Escape');
  await page.click('#draft-drop');
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).toHaveValue('день A');
});

test('будущий день хранит заметку и не пишет факты в анализ', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-29'); });
  await expect(page.locator('#fl')).toHaveCount(0);
  await expect(page.locator('[data-s="Голова"]')).toHaveCount(0);
  await page.fill('#nt', 'план на потом');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.days['2026-12-29'])).toEqual({ note: 'план на потом' });
  await page.click('[data-tab=stats]');
  await expect(page.locator('.analysis-week-event')).toHaveCount(0);
});

test('ретроспективный приём не получает выдуманное время', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 3, prev: false });
  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-26'); });
  await page.click('#pt');
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => S.taken['2026-12-26'].at)).toBe(null);
  await page.click('[data-tab=today]');
  await page.evaluate(() => markPill('2026-12-25'));
  expect(await page.evaluate(() => S.taken['2026-12-25'].at)).toBe(null);
  expect(await page.evaluate(() => lateH('2026-12-26'))).toBe(null);
});

test('номер таблетки и будущая дата проверяются без потери ввода', async ({ page }) => {
  await page.goto('/index.html');
  await page.click('#setup-start');
  await page.click('[data-m="pill"]');
  await page.click('#setup-next');
  await page.fill('#pn', 'Тестовый КОК');
  await page.selectOption('#ps', '21p7');
  await page.click('#setup-next');
  await page.fill('#pt', '21:00');
  await page.fill('#pd', '2.5');
  await page.click('#go');
  await expect(page.locator('.toast')).toContainText('целый номер');
  expect(await page.evaluate(() => S.setup)).toBe(false);
  await page.click('#setup-back');
  await expect(page.locator('#pn')).toHaveValue('Тестовый КОК');
  await page.click('#setup-next');
  await expect(page.locator('#pd')).toHaveValue('2.5');
  await page.goto('/index.html');
  await page.click('#setup-start');
  await page.click('[data-m="natural"]');
  await page.click('#setup-next');
  await page.fill('#ls', '2026-12-25');
  await page.locator('#ls').evaluate(el => { el.removeAttribute('max'); el.value = '2026-12-28'; });
  await page.check('#ls-mark');
  await page.click('#go');
  await expect(page.locator('.toast')).toContainText('не позже сегодня');
  expect(await page.evaluate(() => S.setup)).toBe(false);
});

test('восстановление копии не подмешивает старый черновик, отказ его сохраняет', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 1, prev: false, name: 'Первый' });
  await page.click('#quick-entry');
  await page.fill('#nt', 'старый черновик');
  await page.reload();
  const copy = await page.evaluate(() => JSON.stringify(S));
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.locator('.set-nested > summary').click();
  await page.fill('#imt', 'не копия');
  await page.click('#imtb');
  await expect(page.locator('.toast')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luna-draft') || '')).toContain('старый черновик');
  await page.fill('#imt', copy.replace('Первый', 'Второй'));
  await page.click('#imtb');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Копия загружена');
  expect(await page.evaluate(() => localStorage.getItem('luna-draft'))).toBe(null);
  await page.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(el => el.remove()));
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).toHaveValue('');
  expect(await page.evaluate(() => S.pill.name)).toBe('Второй');
});

test('незавершённое название лекарства остаётся в черновике', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('#quick-entry');
  await page.locator('[data-disclosure="day-extra"] summary').click();
  await page.fill('#mdn', 'нурофен');
  await page.reload();
  await page.click('#quick-entry');
  await page.locator('[data-disclosure="day-extra"] summary').click();
  await expect(page.locator('#mdn')).toHaveValue('нурофен');
});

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

async function keepAllDrafts(page) {
  await page.click('#quick-entry');
  await page.fill('#nt', 'stale note');
  await page.reload();
  await page.click('[data-tab=care]');
  await page.click('[data-vadd]');
  await page.fill('#vn', 'визит черновик');
  await page.reload();
  await page.click('[data-tab=care]');
  await page.click('[data-plan-add]');
  await page.fill('#pln', 'даты черновик');
  await page.reload();
}

async function expectDraftBag(page, present) {
  const raw = await page.evaluate(() => localStorage.getItem('luna-draft') || '');
  if (present) {
    expect(raw).toContain('stale note');
    expect(raw).toContain('визит черновик');
    expect(raw).toContain('даты черновик');
  } else expect(raw).toBe('');
}

function otherProfile(copy) {
  const data = JSON.parse(copy);
  data.pill = data.pill || {};
  data.pill.name = 'Другой';
  data.days = data.days || {};
  data.days['2026-12-27'] = { note: 'NEW profile', sym: [] };
  return JSON.stringify(data);
}

test('черновики снимаются общим восстановлением и остаются при отмене или отказе', async ({ page }) => {
  await page.goto('/index.html');
  await finishPill(page, { day: 1, prev: false, name: 'Первый' });
  await keepAllDrafts(page);
  const copy = otherProfile(await page.evaluate(() => JSON.stringify(S)));
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.locator('.set-nested > summary').click();
  await page.fill('#imt', copy);
  await page.click('#imtb');
  await page.click('#cn');
  await expectDraftBag(page, true);
  expect(await page.evaluate(() => S.pill.name)).toBe('Первый');

  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'luna-v1' && String(value).includes('Другой')) throw new Error('quota');
      return orig.call(this, key, value);
    };
  });
  await page.fill('#imt', copy);
  await page.click('#imtb');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText(/не удалось|оставлены/i);
  await page.evaluate(() => window.__restoreSetItem());
  await expectDraftBag(page, true);
  expect(await page.evaluate(() => S.pill.name)).toBe('Первый');

  const applied = await page.evaluate(raw => storeApplyBackup(JSON.parse(raw)), copy);
  expect(applied.ok).toBeTruthy();
  await expectDraftBag(page, false);
  await page.reload();
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).toHaveValue('NEW profile');
  expect(await page.evaluate(() => S.pill.name)).toBe('Другой');
  await page.locator('.sheet-close').first().click();

  await keepAllDrafts(page);
  await page.evaluate(() => { document.querySelectorAll('.sheet-bg').forEach(el => el.remove()); });
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.click('#snap-pre');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Снимок восстановлен');
  await expectDraftBag(page, false);
  await page.reload();
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).not.toHaveValue('stale note');
  expect(await page.evaluate(() => S.pill.name)).toBe('Первый');
  await page.locator('.sheet-close').first().click();

  await keepAllDrafts(page);
  const recoveryCopy = otherProfile(await page.evaluate(() => JSON.stringify(S)));
  await page.evaluate(() => localStorage.setItem('luna-v1', '{broken-synth'));
  await page.reload();
  await expect(page.locator('#store-recovery')).toBeVisible();
  await page.fill('#rq-txt', recoveryCopy);
  await page.click('#rq-imp');
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Копия загружена');
  await expectDraftBag(page, false);
  await page.reload();
  await page.click('#quick-entry');
  await expect(page.locator('#nt')).toHaveValue('NEW profile');
});

test('сводка и отображения не выдают служебную интенсивность за факт', async ({ page }) => {
  await page.addInitScript(() => {
    window.__share = null;
    window.__copied = null;
    navigator.share = data => { window.__share = data; return Promise.resolve(); };
    navigator.clipboard.writeText = async text => { window.__copied = text; };
  });
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-12-25', mark: true });
  expect(await page.evaluate(() => Object.keys(S.autoPeriodDays || {}).sort())).toEqual(['2026-12-25', '2026-12-26', '2026-12-27']);
  await page.click('[data-tab=stats]');
  await page.click('#exp2');
  await expect(page.locator('#rep-preview')).toContainText('интенсивность не указана');
  await page.click('#rep-export');
  const unknown = await page.evaluate(() => window.__copied);
  expect(unknown).toContain('25.12-27.12: 3 дн., интенсивность не указана');
  expect(unknown).not.toContain('максимум');

  await page.evaluate(() => { tab = 'cal'; render(); openDay('2026-12-26'); });
  await page.click('#fl [data-f="2"]');
  await page.locator('.sheet-close').first().click();
  await page.click('#draft-drop');
  expect(await page.evaluate(() => !!S.autoPeriodDays['2026-12-26'])).toBeTruthy();

  await page.evaluate(() => openDay('2026-12-26'));
  await page.click('#fl [data-f="2"]');
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'luna-v1') throw new Error('quota');
      return orig.call(this, key, value);
    };
  });
  await page.click('.sheet #ok');
  await expect(page.locator('.toast')).toContainText('Не получилось сохранить');
  expect(await page.evaluate(() => !!S.autoPeriodDays['2026-12-26'])).toBeTruthy();
  await page.evaluate(() => window.__restoreSetItem());
  await page.click('.sheet #ok');
  expect(await page.evaluate(() => !!S.autoPeriodDays['2026-12-26'])).toBeFalsy();
  expect(await page.evaluate(() => S.days['2026-12-26'].flow)).toBe(2);

  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-12-26"]');
  await expect(page.locator('.calendar-detail')).toContainText('Кровотечение: слабо');
  await page.click('[data-cal-day="2026-12-25"]');
  await expect(page.locator('.calendar-detail')).toContainText('интенсивность не указана');

  await page.click('[data-tab=stats]');
  await page.click('#exp2');
  await page.click('#rep-export');
  const mixed = await page.evaluate(() => window.__copied);
  expect(mixed).toContain('25.12-27.12: 3 дн., максимум "слабо"');
  expect(mixed).not.toContain('максимум "средне"');
});

test('импорт Мой календарь маркирует только новые дни без интенсивности', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { unknown: true });
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.setInputFiles('#pcf', path.join(__dirname, 'fixtures', 'sample.pc'));
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Перенесено');
  const imported = await page.evaluate(() => ({
    days: Object.keys(S.days).filter(k => S.days[k].flow).sort(),
    auto: Object.keys(S.autoPeriodDays || {}).sort(),
  }));
  expect(imported.days.length).toBeGreaterThan(0);
  expect(imported.auto).toEqual(imported.days);

  const keep = imported.days[0];
  await page.evaluate(k => { S.days[k].flow = 4; delete S.autoPeriodDays[k]; save(); }, keep);
  await page.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(el => el.remove()));
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.setInputFiles('#pcf', path.join(__dirname, 'fixtures', 'sample.pc'));
  await page.click('#cy');
  expect(await page.evaluate(k => S.days[k].flow, keep)).toBe(4);
  expect(await page.evaluate(k => !!(S.autoPeriodDays || {})[k], keep)).toBeFalsy();
});

for(const state of ['grant','deny','already','channel','browser']){
  test('разрешение на шаге времени КОК: '+state, async({page})=>{
    if(state!=='browser')await page.addInitScript(state=>{
      window.AndroidApp={
        setSchedule(){},setBars(){},
        notificationsPermissionAllowed:()=>state==='already'||state==='channel'||sessionStorage.getItem('granted')==='1',
        notificationChannelAllowed:()=>state!=='channel',
        notificationsAllowed:()=>AndroidApp.notificationsPermissionAllowed()&&AndroidApp.notificationChannelAllowed(),
        askNotifications(){
          sessionStorage.setItem('calls',String(1+Number(sessionStorage.getItem('calls'))));
          if(state==='grant')sessionStorage.setItem('granted','1');
          return false; // native result describes permission before the OS dialog
        }
      };
    },state);
    await page.goto('/index.html');
    await page.click('#setup-start');await page.click('[data-m="pill"]');await page.click('#setup-next');
    await page.fill('#pn','Тест');await page.selectOption('#ps','21p7');await page.click('#setup-next');
    await page.fill('#pt','19:00');await page.fill('#pt','20:00');
    await page.click('#go'); // incomplete form, do not request permission
    expect(await page.evaluate(()=>sessionStorage.getItem('calls'))).toBe(null);
    const hint=page.locator('#setup-reminder-hint');
    if(state==='grant'||state==='deny')await expect(hint).toContainText('Можно отказаться');
    if(state==='browser')await expect(hint).toContainText('для Android');
    if(state==='channel')await expect(hint).toContainText('выключены');
    await page.fill('#pd','2');await page.click('#go');
    const expected=['grant','deny'].includes(state)?1:0;
    expect(await page.evaluate(()=>Number(sessionStorage.getItem('calls')))).toBe(expected);
    await page.reload();
    await expect(page.locator('.hero')).toBeVisible();
    expect(await page.evaluate(()=>[S.setup,P().time,Number(sessionStorage.getItem('calls'))])).toEqual([true,'20:00',expected]);
  });
}

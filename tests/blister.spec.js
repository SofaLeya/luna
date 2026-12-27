// Виртуальный блистер: схема не меняется, история через S.taken, фото локально.
const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');
const path = require('path');

const NOW = new Date('2026-11-20T12:00:00Z');
const FIX = path.join(__dirname, 'fixtures', 'yarina-plus-blister.jpg');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setup(page, day = 11) {
  await page.goto('/index.html');
  await finishPill(page, { day });
  await expect(page.locator('.pill-today')).toBeVisible();
}
const ev = (page, js) => page.evaluate(js);

async function openPillDetails(page) {
  const det = page.locator('[data-disclosure="pill-details"]');
  if (!(await det.evaluate(el => el.open))) await det.locator('summary').first().click();
  await expect.poll(async () => det.evaluate(el => el.open)).toBe(true);
}

async function saveBlisterHistory(page) {
  await expect(page.getByRole('heading', { name: 'Какие таблетки уже приняты?' })).toBeVisible();
  await page.click('#bsave');
  await expect(page.getByRole('heading', { name: 'Какие таблетки уже приняты?' })).toHaveCount(0);
}

test('создание блистера не меняет схему и дату последней активной', async ({ page }) => {
  await setup(page, 1);
  const before = await ev(page, `({
    active:P().active, inactive:P().inactive, type:P().type, preset:P().preset,
    packs:JSON.stringify(P().packs),
    lastActive: add(packInfo(today()).start, P().active-1),
    nextBleed: nextBleedStart(today()),
    taken: JSON.stringify(S.taken)
  })`);
  expect(before.lastActive).toBe('2026-12-10');

  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="custom"]');
  await page.click('#bok');
  await saveBlisterHistory(page);

  const after = await ev(page, `({
    active:P().active, inactive:P().inactive, type:P().type, preset:P().preset,
    packs:JSON.stringify(P().packs),
    lastActive: add(packInfo(today()).start, P().active-1),
    nextBleed: nextBleedStart(today()),
    taken: JSON.stringify(S.taken),
    slots: blisterGet().slots.length
  })`);
  expect(after.active).toBe(before.active);
  expect(after.inactive).toBe(before.inactive);
  expect(after.type).toBe(before.type);
  expect(after.preset).toBe(before.preset);
  expect(after.packs).toBe(before.packs);
  expect(after.lastActive).toBe(before.lastActive);
  expect(after.nextBleed).toBe(before.nextBleed);
  expect(after.taken).toBe(before.taken);
  expect(after.slots).toBe(28);
});

test('быстрое создание из схемы и отсутствие кругового индикатора', async ({ page }) => {
  await setup(page, 3);
  await openPillDetails(page);
  await expect(page.locator('.ring-box .ring')).toBeVisible();
  await page.click('#blister-setup');
  await page.click('[data-bw="quick"]');
  await saveBlisterHistory(page);
  await openPillDetails(page);
  await expect(page.locator('.ring-box .ring')).toHaveCount(0);
  await expect(page.locator('#blister-panel')).toBeVisible();
  if (!(await page.locator('#blister-panel').evaluate(el => el.open))) await page.locator('#blister-panel > summary').click();
  await expect(page.locator('.blister-wd')).toHaveCount(7);
  await expect(page.locator('.blister-pack')).toBeVisible();
});

test('отмена создания не меняет данные', async ({ page }) => {
  await setup(page, 2);
  const snap = await ev(page, 'JSON.stringify({b:S.blister,t:S.taken,p:P().packs,a:P().active})');
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="quick"]');
  await page.click('#bcancel');
  expect(await ev(page, 'JSON.stringify({b:S.blister,t:S.taken,p:P().packs,a:P().active})')).toBe(snap);
});

test('восстановление истории: массовая отметка без дублей и без будущего', async ({ page }) => {
  await setup(page, 11);
  const existingAt = await ev(page, `
    S.taken = {};
    const k = add(packInfo(today()).start, 0);
    S.taken[k] = { at: '2026-11-10T18:30:00.000Z' };
    save();
    k
  `);
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="quick"]');
  await expect(page.getByRole('heading', { name: 'Какие таблетки уже приняты?' })).toBeVisible();
  // День 1 уже в истории — клик снимает черновик; сразу жмём «по выбранную» на дне 5.
  await page.locator('[data-blister-day="5"]').click();
  await page.click('#bmark-upto');
  await expect.poll(async () => Number(await page.locator('#bnewcount b').textContent())).toBeGreaterThan(0);
  await page.click('#bsave');
  expect(await ev(page, `S.taken['${existingAt}'].at`)).toBe('2026-11-10T18:30:00.000Z');
  expect(await ev(page, `!!S.taken[add(today(),1)]`)).toBeFalsy();
  expect(await ev(page, `['2026-11-10','2026-11-11','2026-11-12','2026-11-13','2026-11-14'].every(k=>!!S.taken[k])`)).toBeTruthy();
});

test('пропуски не считаются приёмом; снятие отметки осознанное', async ({ page }) => {
  await setup(page, 11);
  await ev(page, `
    S.taken = {};
    S.blister = blisterFromCurrentScheme('template');
    save(); render();
  `);
  await openPillDetails(page);
  const panel = page.locator('#blister-panel');
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();
  expect(await page.locator('.blister-cell.is-taken').count()).toBe(0);
  expect(await page.locator('.blister-cell.is-missed').count()).toBeGreaterThan(0);

  await page.locator('.blister-cell.is-today').click();
  await expect.poll(() => ev(page, '!!S.taken[today()]')).toBeTruthy();
  // Осознанное снятие через кнопку карточки + проверка календаря/истории.
  await page.click('.pill-undo');
  await expect.poll(() => ev(page, '!!S.taken[today()]')).toBeFalsy();

  // Снятие прошлой отметки с блистера — только через подтверждение.
  await ev(page, `
    const k = add(packInfo(today()).start, 0);
    S.taken[k] = { at: '2026-11-10T12:00:00.000Z' };
    save(); render();
  `);
  await openPillDetails(page);
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();
  await page.locator('.blister-cell.is-untake').first().click();
  await page.locator('.sheet-bg').last().locator('#cy').click();
  await expect.poll(() => ev(page, 'Object.keys(S.taken).length')).toBe(0);
});

test('фото Ярины: локальный анализ или ручная сетка, схема не трогается', async ({ page }) => {
  await setup(page, 11);
  const before = await ev(page, `({a:P().active,i:P().inactive,packs:JSON.stringify(P().packs),last:add(packInfo(today()).start,P().active-1)})`);
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="photo"]');
  await page.setInputFiles('#bfile', FIX);

  const status = page.locator('.bphoto-status');
  await expect(status).toBeVisible({ timeout: 15000 });
  await expect(status).toHaveAttribute('data-st', /^(ok|err)$/, { timeout: 20000 });
  const st = await status.getAttribute('data-st');
  if (st === 'ok') {
    await page.click('#bgo');
  } else {
    await page.click('#bmanual');
    await expect(page.locator('.bphoto-cell').first()).toBeVisible();
    await page.click('#bapply');
  }
  await saveBlisterHistory(page);
  const after = await ev(page, `({a:P().active,i:P().inactive,packs:JSON.stringify(P().packs),last:add(packInfo(today()).start,P().active-1),src:blisterGet().source})`);
  expect(after.a).toBe(before.a);
  expect(after.i).toBe(before.i);
  expect(after.packs).toBe(before.packs);
  expect(after.last).toBe(before.last);
  expect(after.src).toBe('photo');
});

test('новая упаковка требует подтверждения и сохраняет шаблон', async ({ page }) => {
  await setup(page, 28);
  await ev(page, `
    S.blister = blisterFromCurrentScheme('template');
    S.taken[today()] = { at: new Date().toISOString() };
    save(); render();
  `);
  await openPillDetails(page);
  if (!(await page.locator('#blister-panel').evaluate(el => el.open))) await page.locator('#blister-panel > summary').click();
  await page.click('#blister-newpack');
  await expect(page.getByRole('heading', { name: 'Начать новую упаковку?' })).toBeVisible();
  await page.locator('.sheet-bg').last().locator('#cn').click();
  expect(await ev(page, 'packInfo(today()).start')).toBe('2026-10-24');

  await page.click('#blister-newpack');
  await page.locator('.sheet-bg').last().locator('#cy').click();
  expect(await ev(page, 'packInfo(today()).start')).toBe('2026-11-20');
  expect(await ev(page, '!!blisterGet() && blisterGet().slots.length===28')).toBeTruthy();
});

test('backup/restore и совместимость со старым blister', async ({ page }) => {
  await setup(page, 2);
  await ev(page, `
    S.blister = { on:true, cols:7, source:'template', slots: blisterFromScheme(21,7,'placebo').slots, archive:[] };
    S.days['2026-11-01'] = { flow:2, sym:[], note:'старое' };
    save();
  `);
  const copy = await ev(page, 'JSON.stringify(S)');
  await page.evaluate(c => { localStorage.setItem('luna-v1', c); }, copy);
  await page.reload();
  await expect(page.locator('.pill-today')).toBeVisible();
  expect(await ev(page, 'S.days["2026-11-01"].note')).toBe('старое');
  expect(await ev(page, 'blisterGet().slots.length')).toBe(28);
});

test('маленький экран: блистер без горизонтального переполнения', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await setup(page, 5);
  await ev(page, `S.blister = blisterFromCurrentScheme('template'); save(); render();`);
  await openPillDetails(page);
  if (!(await page.locator('#blister-panel').evaluate(el => el.open))) await page.locator('#blister-panel > summary').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('.blister-pack')).toBeVisible();
  const wd = await page.locator('.blister-wd').first().boundingBox();
  expect(wd.height).toBeGreaterThanOrEqual(20);
  const fs = await page.locator('.blister-wd').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(fs).toBeGreaterThanOrEqual(10.5);
});

test('карточка препарата: компактная строка и явное время приёма', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await setup(page, 10);
  await expect(page.locator('.pill-line > small')).toHaveText('Таблетка 10 из 28 · Активная');
  await expect(page.locator('.pill-time')).toContainText('По плану в');
  await page.getByRole('button', { name: 'Выпила сегодня', exact: true }).click();
  await expect(page.locator('.pill-undo')).toBeVisible();
  await expect(page.locator('.pill-time')).toContainText('принято в');
});

test('принятые таблетки тёмно-зелёные; отмена месячных видна без прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await setup(page, 5);
  await ev(page, `
    S.taken = {};
    const start = packInfo(today()).start;
    for (let i = 0; i < 3; i++) S.taken[add(start, i)] = { at: '2026-11-10T12:00:00.000Z' };
    S.blister = blisterFromCurrentScheme('template');
    save(); render();
  `);

  expect(await page.locator('[data-disclosure="pill-details"]').evaluate(el => el.open)).toBeFalsy();
  await expect(page.locator('.pack-skip-chip')).toBeHidden();
  await openPillDetails(page);
  const skip = page.locator('.pack-skip-chip');
  await expect(skip).toBeVisible();
  await expect(skip).toBeInViewport();
  const skipBox = await skip.boundingBox();
  expect(skipBox.height).toBeGreaterThanOrEqual(44);

  await openPillDetails(page);
  const panel = page.locator('#blister-panel');
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();

  await expect(page.locator('.blister-cell.is-taken')).toHaveCount(3);
  const green = await page.locator('.blister-cell.is-taken .blister-well').first().evaluate(el => {
    const bg = getComputedStyle(el).backgroundImage;
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  });
  expect(green).toBeTruthy();
  expect(green[1]).toBeGreaterThan(green[0]);
  expect(green[1]).toBeGreaterThan(green[2]);

  await expect(page.locator('.blister-cell:not(.is-taken) .blister-pill').first()).toBeVisible();
  await expect(page.locator('.blister-cell.is-today:not(.is-taken)')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

async function applyScheme(page, presetId) {
  await ev(page, `
    const x = PRESETS.find(z => z.id === '${presetId}');
    Object.assign(P(), { preset: x.id, active: x.active, inactive: x.inactive, type: x.type });
    S.blister = blisterFromCurrentScheme('template');
    save(); render();
  `);
}

test('отмена перерыва 21+7: счётчик, excluded, без taken и новая пачка', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await setup(page, 10);
  await applyScheme(page, '21p7');
  const takenSnap = await ev(page, 'JSON.stringify(S.taken)');
  await openPillDetails(page);
  await page.click('[data-skip]'); await page.click('[data-skip]');
  await openPillDetails(page);
  await expect(page.locator('.pack-skip-bar.is-on .pack-skip-status')).toContainText('Пачка без плацебо');
  await expect(page.locator('.pack-skip-undo')).toBeVisible();
  expect(await ev(page, 'packInfo(today()).len')).toBe(21);
  expect(await ev(page, 'packInfo(today()).skipped')).toBeTruthy();

  await openPillDetails(page);
  const panel = page.locator('#blister-panel');
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();
  await expect(page.locator('.blister-summary-sub')).toContainText('/21');
  await expect(page.locator('.blister-cell.is-excluded')).toHaveCount(7);
  await expect(page.locator('.blister-cell.is-excluded.is-action')).toHaveCount(0);
  await expect(page.locator('.blister-cell.is-excluded.is-missed')).toHaveCount(0);

  // Клики по excluded не пишут S.taken
  await page.locator('.blister-cell.is-excluded').first().click({ force: true });
  expect(await ev(page, 'JSON.stringify(S.taken)')).toBe(takenSnap);

  // После последней активной — новая пачка
  expect(await ev(page, `
    const st = packInfo(today()).start;
    const next = add(st, P().active);
    const q = packInfo(next);
    !!(q && q.day === 1 && q.start === next)
  `)).toBeTruthy();

  await openPillDetails(page);
  await page.click('[data-unskip]');
  await openPillDetails(page);
  await expect(page.locator('.pack-skip-chip')).toBeVisible();
  expect(await ev(page, 'packInfo(today()).skipped')).toBeFalsy();
  expect(await ev(page, 'packInfo(today()).len')).toBe(28);
  expect(await ev(page, 'JSON.stringify(S.taken)')).toBe(takenSnap);
  await openPillDetails(page);
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();
  await expect(page.locator('.blister-cell.is-excluded')).toHaveCount(0);
  await expect(page.locator('.blister-summary-sub')).toContainText('/28');
});

test('отмена перерыва 24+4: excluded и счётчик активной части', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await setup(page, 8);
  await applyScheme(page, '24p4');
  await openPillDetails(page);
  await page.click('[data-skip]'); await page.click('[data-skip]');
  await openPillDetails(page);
  await expect(page.locator('.pack-skip-bar.is-on')).toBeInViewport();
  expect(await ev(page, 'P().active')).toBe(24);
  expect(await ev(page, 'packInfo(today()).len')).toBe(24);

  await openPillDetails(page);
  const panel = page.locator('#blister-panel');
  if (!(await panel.evaluate(el => el.open))) await panel.locator('summary').click();
  await expect(page.locator('.blister-summary-sub')).toContainText('/24');
  await expect(page.locator('.blister-cell.is-excluded')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  // Неактивные даты после active не в текущей пачке и не помечаются пропуском в блистере
  expect(await ev(page, `
    const st = packInfo(today()).start;
    const k = add(st, 24);
    const q = packInfo(k);
    q && q.day === 1 && q.start === k
  `)).toBeTruthy();
});

async function openCustomEditor(page) {
  await openPillDetails(page);
  await page.click('#blister-setup');
  await page.click('[data-bw="custom"]');
  await expect(page.locator('#bcustom .blister-grid .blister-cell')).toHaveCount(28);
}

async function assertCustomGridLayout(page, cols = 7) {
  const grid = page.locator('#bcustom .blister-grid');
  await expect(grid).toBeVisible();
  const cells = page.locator('#bcustom .blister-grid .blister-cell');
  await expect(cells).toHaveCount(28);
  const metrics = await cells.evaluateAll((els, expectedCols) => {
    const boxes = els.map(el => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, x: r.x, y: r.y, top: r.top, left: r.left };
    });
    const first = boxes[0];
    const second = boxes[1];
    const last = boxes[boxes.length - 1];
    const minW = Math.min(...boxes.map(b => b.w));
    const minH = Math.min(...boxes.map(b => b.h));
    const rows = new Set(boxes.map(b => Math.round(b.y))).size;
    const sameRow = boxes.filter(b => Math.abs(b.y - first.y) < 2).length;
    return {
      minW, minH,
      firstW: first.w, firstH: first.h,
      lastW: last.w, lastH: last.h,
      gapX: second ? second.x - first.x : 0,
      rows, sameRow,
      expectedCols,
      collapsed: boxes.every(b => Math.abs(b.x - first.x) < 1 && Math.abs(b.y - first.y) < 1),
    };
  }, cols);
  expect(metrics.collapsed).toBeFalsy();
  expect(metrics.minW).toBeGreaterThan(18);
  expect(metrics.minH).toBeGreaterThan(18);
  expect(metrics.firstW).toBeGreaterThan(18);
  expect(metrics.lastW).toBeGreaterThan(18);
  expect(Math.abs(metrics.firstW - metrics.firstH)).toBeLessThan(4);
  expect(metrics.sameRow).toBe(cols);
  expect(metrics.rows).toBeGreaterThanOrEqual(Math.ceil(28 / cols));
  expect(metrics.gapX).toBeGreaterThan(metrics.firstW * 0.7);
  return metrics;
}

for (const width of [320, 360, 393, 430]) {
  test(`цвета и сетка: полноценное превью на ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await setup(page, 5);
    const medical = await ev(page, 'blisterSnapMedical()');
    await openCustomEditor(page);
    await assertCustomGridLayout(page, 7);

    // Смена столбцов перестраивает сетку
    await page.locator('#bcustom .step[data-id="bcols"] [data-d="1"]').click();
    await expect(page.locator('#bcustom .step[data-id="bcols"] b')).toHaveText('8');
    await assertCustomGridLayout(page, 8);

    // Смена цвета не меняет роль и схему
    const beforeColor = await page.locator('#bcustom [data-i="0"]').evaluate(el => getComputedStyle(el).getPropertyValue('--pill').trim());
    const beforeRole = await page.locator('#bcustom [data-i="0"]').getAttribute('class');
    await page.locator('#bcustom [data-i="0"]').click();
    const afterColor = await page.locator('#bcustom [data-i="0"]').evaluate(el => getComputedStyle(el).getPropertyValue('--pill').trim());
    const afterRole = await page.locator('#bcustom [data-i="0"]').getAttribute('class');
    expect(afterColor).not.toBe(beforeColor);
    expect(afterRole).toBe(beforeRole);
    expect(await ev(page, 'blisterSnapMedical()')).toBe(medical);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

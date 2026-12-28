// Основные сценарии Луны. Запуск: npm test
// Все тесты идут на "20 ноября 2026, 15:00 по Москве", чтобы прогнозы не зависели от реальной даты.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { finishPill, finishNatural } = require('./luna-setup');

const NOW = new Date('2026-11-20T12:00:00Z'); // 15:00 МСК

test.beforeEach(async ({ page }) => {
  // внешний интернет тестам не нужен
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(NOW);
});

// первый запуск: КОК, сегодня таблетка №day
async function setup(page, { day = 1, prev = true } = {}) {
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto('/index.html');
  await finishPill(page, { day, prev });
  await expect(page.locator('.hero')).toBeVisible();
  return errs;
}
const ev = (page, js) => page.evaluate(js);
async function openSettings(page) { await page.click('#set'); await expect(page.locator('.sheet')).toBeVisible(); }
async function openSettingsSection(page, sec) {
  await openSettings(page);
  const card = page.locator(`.set-card[data-sec="${sec}"]`);
  await card.locator(':scope > summary').click();
  await expect(card).toHaveAttribute('open', '');
}

test('открывается без ошибок, первый запуск', async ({ page }) => {
  const errs = await setup(page, { day: 1 });
  await expect(page.locator('.pill-today')).toContainText('Таблетка 1 из');
  await expect(page.locator('.hero .hb')).toContainText('через');
  await expect(page.locator('#petb')).toBeVisible();
  expect(errs).toEqual([]);
});

test('прогноз: месячные через 2 дня после последней активной', async ({ page }) => {
  await setup(page, { day: 1 });
  // пачка с 20.11: последняя активная 10.12, месячные с 12.12
  expect(await ev(page, 'nextBleedStart(today())')).toBe('2026-12-12');
  await expect(page.locator('.hero .hs')).toContainText('12 декабря');
});

test('отметка таблетки и отмена отметки', async ({ page }) => {
  await setup(page, { day: 3 });
  await page.click('[data-mark]');
  await expect(page.locator('[data-unmark]')).toContainText('✓');
  await page.click('[data-unmark]');
  await expect(page.locator('[data-mark]').first()).toBeVisible();
});

test('отсутствие отметки на 1-й неделе и интимная запись: нейтральное предупреждение', async ({ page }) => {
  await setup(page, { day: 5, prev: false });
  await ev(page, `S.since=add(today(),-10);const y=add(today(),-6);S.days[y]={sym:[],note:'',sx:true};save();render()`);
  await expect(page.locator('#miss-check')).toContainText('Проверить');
  await expect(page.locator('.alert.bad')).toHaveCount(0);
  await page.click('#miss-check');
  const sheet = page.locator('.sheet');
  await expect(sheet).toContainText('19 ноября');
  await expect(sheet).toContainText('не доказанный пропуск');
  await expect(sheet).not.toContainText('близость');
  await expect(sheet).not.toContainText('есть риск');
  await expect(sheet).not.toContainText('7 дней нужна');
  await sheet.locator('[data-help="miss"]').click();
  await expect(page.locator('.sheet')).toContainText('инструкцией именно своего препарата');
  await expect(page.locator('.sheet')).not.toContainText('Защита сохраняется');
  await expect(page.locator('.sheet')).not.toContainText('выпей последнюю');
  expect(await ev(page, 'S.days[add(today(),-6)].sx')).toBe(true);
});

test('ручная отметка пачки без плацебо: прогноз сдвигается и возвращается', async ({ page }) => {
  await setup(page, { day: 5 });
  const before = await ev(page, 'nextBleedStart(today())');
  await page.locator('[data-disclosure="pill-details"] summary').click();
  await expect(page.locator('.pack-skip-chip[data-skip]')).toBeVisible();
  await page.click('[data-skip]'); await page.click('[data-skip]');
  const details = page.locator('[data-disclosure="pill-details"]');
  if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
  await expect(page.locator('.pack-skip-bar.is-on')).toBeVisible();
  await expect(page.locator('.pack-skip-status')).toContainText('Пачка без плацебо');
  const after = await ev(page, 'nextBleedStart(today())');
  expect(after > before).toBeTruthy();
  expect(await ev(page, 'packInfo(today()).len')).toBe(21);
  if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
  await page.click('[data-unskip]');
  expect(await ev(page, 'nextBleedStart(today())')).toBe(before);
});

test('на плацебо: вручную отметить начало новой пачки сегодня', async ({ page }) => {
  await setup(page, { day: 24 });
  await page.locator('[data-disclosure="pill-details"] summary').click();
  await expect(page.locator('.pack-skip-chip[data-skipnow]')).toBeVisible();
  await page.click('[data-skipnow]'); await page.click('[data-skipnow]');
  expect(await ev(page, 'packInfo(today()).day')).toBe(1);
  await expect(page.locator('.ring .big')).toHaveText('1');
});

test('месячные: выбор даты, авторазметка по длительности, ручное переключение и окончание', async ({ page }) => {
  await setup(page, { day: 26 });
  await ev(page, 'S.cyc.dur=5;save();render()');
  await page.click('[data-start-other]');
  await expect(page.locator('.period-pick-hint')).toContainText('Выберите первый день');
  await page.click('[data-cal-day="2026-11-19"]');
  expect(await ev(page, "['2026-11-19','2026-11-20','2026-11-21','2026-11-22','2026-11-23'].map(k=>S.days[k]?.flow>0)")).toEqual([true,true,true,true,true]);
  await page.click('[data-cal-day="2026-11-20"]');
  expect(await ev(page, "S.days['2026-11-20']?.flow||0")).toBe(2);
  await page.click('[data-cal-day="2026-11-20"]');
  expect(await ev(page, "S.days['2026-11-20']?.flow||0")).toBe(2);
  await page.click('#calendar-edit');
  await expect(page.locator('.sheet')).toBeVisible();
  await page.locator('.sheet-bg').click({ position: { x: 5, y: 5 } });
  await page.reload();
  expect(await ev(page, "S.days['2026-11-23']?.flow>0")).toBe(true);
  await page.click('[data-tab="today"]');
  await page.click('[data-end]');
  await expect(page.locator('.period-pick-hint')).toContainText('Выберите последний день');
  await page.click('[data-cal-day="2026-11-20"]');
  expect(await ev(page, "S.days['2026-11-21']?.flow||0")).toBe(0);
  expect(await ev(page, "S.days['2026-11-23']?.flow||0")).toBe(0);
});

test('авторазметка использует настройку 3 дня и сохраняет дневник', async ({ page }) => {
  await setup(page, { day: 26 });
  await ev(page, "S.cyc.dur=3;S.days['2026-11-20']={flow:0,note:'Сохранить заметку',sym:['боль']};save();render()");
  await page.click('[data-start-other]');
  await page.click('[data-cal-day="2026-11-20"]');
  expect(await ev(page, "['2026-11-20','2026-11-21','2026-11-22','2026-11-23'].map(k=>S.days[k]?.flow||0)")).toEqual([3,2,2,0]);
  await page.click('[data-cal-day="2026-11-20"]');
  expect(await ev(page, "S.days['2026-11-20'].flow")).toBe(3);
  expect(await ev(page, "S.days['2026-11-20'].note")).toBe('Сохранить заметку');
  expect(await ev(page, "S.days['2026-11-20'].sym")).toEqual(['боль']);
});

test('календарь: отметить и стереть диапазон, свайп месяца', async ({ page }) => {
  await setup(page);
  await page.click('[data-tab=cal]');
  await page.click('#calendar-tools');
  await page.click('[data-rng=add]');
  await page.click('[data-cal-day="2026-11-03"]'); await page.click('[data-cal-day="2026-11-07"]');
  expect(await ev(page, `['2026-11-03','2026-11-07','2026-11-08'].map(k=>(S.days[k]||{}).flow||0)`)).toEqual([3, 2, 0]);
  await page.click('#calendar-tools');
  await page.click('[data-rng=del]');
  await page.click('[data-cal-day="2026-11-04"]'); await page.click('[data-cal-day="2026-11-05"]');
  expect(await ev(page, `['2026-11-03','2026-11-04','2026-11-06'].map(k=>(S.days[k]||{}).flow||0)`)).toEqual([3, 0, 2]);
  await ev(page, `(()=>{const c=document.getElementById('calcard');const t=x=>new Touch({identifier:1,target:c,clientX:x,clientY:300});c.dispatchEvent(new TouchEvent('touchstart',{touches:[t(300)],changedTouches:[t(300)]}));c.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[t(100)]}))})()`);
  await expect(page.locator('.cal-head b')).toHaveText('декабрь 2026');
});

test('важные даты только показывают пересечение; прогноз пересчитывается после ручной отметки схемы', async ({ page }) => {
  await setup(page, { day: 1 });
  await ev(page, `S.plans=[{name:'Отпуск',from:'2026-12-11',to:'2026-12-15'}];save()`);
  const before = await ev(page,'JSON.stringify({pill:S.pill,taken:S.taken,days:S.days,plans:S.plans})');
  await page.click('[data-tab=care]');
  await expect(page.locator('.plan-it')).toContainText('Возможное пересечение с месячными');
  await expect(page.locator('[data-plan-fix]')).toHaveCount(0);
  await expect(page.locator('.plan-it')).toContainText('Это примерный прогноз, не факт.');
  expect(await ev(page,'JSON.stringify({pill:S.pill,taken:S.taken,days:S.days,plans:S.plans})')).toBe(before);
  await page.click('[data-tab=today]');
  await page.locator('[data-disclosure="pill-details"] summary').click();
  await page.click('[data-skip]');
  expect(await ev(page,'JSON.stringify({pill:S.pill,taken:S.taken,days:S.days,plans:S.plans})')).toBe(before);
  await expect(page.locator('[data-skip]')).toContainText('Меняем календарь и напоминания');
  await page.click('[data-skip]');
  await page.click('[data-tab=care]');
  await expect(page.locator('.plan-it')).toContainText('По прогнозу пересечения нет');
  expect(await ev(page,'JSON.stringify({taken:S.taken,days:S.days})')).toBe(JSON.stringify({taken:JSON.parse(before).taken,days:JSON.parse(before).days}));
});

test('перенос из "Мой календарь"', async ({ page }) => {
  await setup(page);
  await openSettingsSection(page, 'sync');
  await page.setInputFiles('#pcf', path.join(__dirname, 'fixtures', 'sample.pc'));
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Перенесено: 5 месячных, 1 заметка');
  expect(await ev(page, `S.days['2026-09-24'].w`)).toBe(60);
  await page.click('[data-tab=stats]');
  await expect(page.locator('.stat').first()).toContainText('28 дней');
});

test('копия данных текстом: выгрузка и загрузка', async ({ page }) => {
  await setup(page, { day: 7 });
  await ev(page, `S.days['2026-11-10']={flow:3,sym:[],note:'проверка'};save()`);
  const copy = await ev(page, 'JSON.stringify(S)');
  await ev(page, `localStorage.clear()`); await page.reload();
  await expect(page.locator('#setup-start')).toBeVisible();
  await finishPill(page, { day: 1, prev: false });
  await openSettingsSection(page, 'sync');
  await page.click('.set-nested > summary');
  await page.fill('#imt', copy);
  await page.click('#imtb');
  await page.click('#cy');
  expect(await ev(page, `S.days['2026-11-10'].note`)).toBe('проверка');
});

test('код-пароль: поставить, неверный, верный', async ({ page }) => {
  await setup(page);
  await openSettingsSection(page, 'security');
  await page.click('#pinon');
  for (const d of '1234') await page.click(`.lock [data-k="${d}"]`);
  await expect(page.locator('.lock .ls')).toHaveText('повтори код');
  for (const d of '1234') await page.click(`.lock [data-k="${d}"]`);
  await expect(page.locator('.lock')).toHaveCount(0);
  await page.reload();
  for (const d of '1111') await page.click(`.lock [data-k="${d}"]`);
  await expect(page.locator('.lock .ls')).toHaveText('неверный код');
  for (const d of '1234') await page.click(`.lock [data-k="${d}"]`);
  await expect(page.locator('.lock')).toHaveCount(0);
});

test('ярлык с иконки "Выпила" отмечает таблетку', async ({ page }) => {
  await setup(page, { day: 2 });
  await page.goto('/index.html?a=pill');
  await expect(page.locator('.toast')).toContainText('выпила');
  expect(await ev(page, '!!S.taken[today()]')).toBeTruthy();
});

test('режим без таблеток: своя длина цикла', async ({ page }) => {
  await page.goto('/index.html');
  await finishNatural(page, { last: '2026-11-01', mark: true, len: 29 });
  await expect(page.locator('.hero .hb')).toHaveText('через 10 дней');
});

test('окно дня: средства, обезболивающее, свой симптом, поиск заметок', async ({ page }) => {
  await setup(page);
  await openSettingsSection(page, 'feel');
  await page.fill('#sya', 'Спина'); await page.click('#syb');
  await page.locator('.sheet-bg').click({ position: { x: 5, y: 5 } });
  await page.click('[data-tab=cal]');
  await page.click('[data-cal-day="2026-11-18"]');
  await page.click('#calendar-edit');
  await page.click('[data-disclosure=day-extra] summary');
  await page.click('[data-pd="1"]'); await page.click('[data-pd="1"]');
  await page.fill('#mdn', 'Нурофен'); await page.click('#mda');
  await page.click('[data-s="Спина"]');
  await page.fill('#nt', 'болела спина');
  await page.click('.sheet #ok');
  expect(await ev(page, `[S.days['2026-11-18'].pads,S.days['2026-11-18'].meds[0].n,S.days['2026-11-18'].sym[0]]`)).toEqual([2, 'Нурофен', 'Спина']);
  await page.click('[data-tab=stats]');
  const diary = page.locator('[data-disclosure="stats-notes"]');
  if (!(await diary.evaluate(el => el.open))) await diary.locator(':scope > summary').click();
  await page.fill('#nsearch', 'спина');
  await expect(page.locator('.ep.nt:not(.hide)')).toHaveCount(1);
});

test('восемь WebP в плитках, большой карточке и на главной, выбор переживает перезагрузку', async ({ page }) => {
  await setup(page);
  const pets = ['pixel_kitty','pixel_bunny','pixel_fox','pixel_ghost',
    'pixel_mooncat','pixel_hedgehog','pixel_owl','pixel_dragon'];
  const mascot = page.locator('#petb');
  const dialog = page.getByRole('dialog', { name: 'Питомец' });
  const pixelFilter = dialog.getByRole('button', { name: 'Пиксельные', exact: true });
  const back = dialog.getByRole('button', { name: 'Назад', exact: true });

  async function checkImage(locator, pet) {
    await expect(locator).toBeVisible();
    await expect(locator).toHaveAttribute('src', `assets/pets/${pet}.webp`);
    expect(await locator.evaluate(async img => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight, getComputedStyle(img).objectFit];
    })).toEqual([100, 100, 'contain']);
  }

  for (const pet of pets) {
    await mascot.click();
    await pixelFilter.click();
    const tile = dialog.locator(`[data-pet="${pet}"]`);
    await checkImage(tile.locator('img.pixel-pet-art'), pet);
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await checkImage(dialog.locator('.pet-feature img.pixel-pet-art'), pet);
    await back.click();
    await checkImage(mascot.locator('img.pixel-pet-art'), pet);
  }

  await page.reload();
  await checkImage(mascot.locator('img.pixel-pet-art'), pets.at(-1));
  expect(await ev(page, "JSON.parse(localStorage.getItem('luna-v1')).pet")).toBe(pets.at(-1));
  await mascot.click();
  await pixelFilter.click();
  await expect(dialog.locator(`[data-pet="${pets.at(-1)}"]`)).toHaveAttribute('aria-pressed', 'true');
  await dialog.locator('[data-pet="none"]').click();
  await back.click();
  await expect(mascot).toHaveCount(0);
});

test('синхронизация: второе устройство получает данные и правки склеиваются', async ({ browser }) => {
  const disk = { file: null, mod: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  async function fake(route) {
    const u = route.request().url(), m = route.request().method();
    if (/localhost|127\.0\.0\.1/.test(new URL(u).hostname)) return route.continue();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.includes('/upload?')) return route.fulfill({ json: { href: 'https://up.test/x' }, headers: cors });
    if (u.includes('/download?')) return route.fulfill({ json: { href: 'https://down.test/x' }, headers: cors });
    if (u.includes('cloud-api') && m === 'GET' && u.includes('luna.json')) return disk.file === null ? route.fulfill({ status: 404, json: {}, headers: cors }) : route.fulfill({ json: { modified: String(disk.mod) }, headers: cors });
    if (u.includes('cloud-api')) return route.fulfill({ status: 201, json: { _embedded: { items: [] } }, headers: cors });
    if (u.includes('up.test')) { disk.file = route.request().postData(); disk.mod++; return route.fulfill({ status: 201, headers: cors }); }
    if (u.includes('down.test')) return route.fulfill({ body: disk.file, headers: cors });
    return route.abort();
  }
  const mk = async () => { const c = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block', timezoneId: 'Europe/Moscow' }); await c.clock.setFixedTime(NOW); await c.route('**/*', fake); return c; };
  const ca = await mk(), cb = await mk();
  const A = await ca.newPage(); await A.goto('/index.html'); await finishPill(A, { day: 3 });
  await A.evaluate(`YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => disk.file !== null).toBeTruthy();
  const B = await cb.newPage(); await B.goto('/index.html');
  await B.evaluate(`YD.cid='x';ydSet({tok:'t'});ydSync()`);
  await expect.poll(() => B.evaluate('S.setup')).toBeTruthy();
  await B.evaluate(`S.days['2026-11-15']={flow:0,sym:[],note:'с телефона B'};ydSet({chg:Date.now()});ydSync()`);
  await expect.poll(() => disk.mod).toBeGreaterThan(1);
  await A.evaluate(`S.days['2026-11-16']={flow:2,sym:[],note:''};ydSet({chg:Date.now()});ydSync()`);
  await expect.poll(() => A.evaluate(`(S.days['2026-11-15']||{}).note`)).toBe('с телефона B');
  expect(await A.evaluate(`S.days['2026-11-16'].flow`)).toBe(2);
  await ca.close(); await cb.close();
});

test('apk: расписание уведомлений уходит в Android', async ({ page }) => {
  await page.addInitScript(() => {
    window.__sched = [];
    window.AndroidApp = { setSchedule: j => { window.__sched = JSON.parse(j) }, notificationsAllowed: () => true, askNotifications: () => true, setBars: () => {} };
  });
  await setup(page, { day: 20 });
  const ids = await ev(page, 'window.__sched.map(x=>x.id)');
  expect(ids).toContain('p2026-11-20');      // таблетка сегодня в 21:00
  expect(ids).toContain('p22026-11-20');     // повтор через 2 часа
  expect(ids).toContain('l2026-11-21');      // завтра последняя активная
  expect(await ev(page,"window.__sched.find(x=>x.id==='l2026-11-21').text")).toBe('Проверь календарное расписание в Луне.');
  expect(await ev(page,"window.__sched.find(x=>x.id==='b2026-11-22').title")).toContain('могут начаться завтра');
  expect(ids).toContain('b2026-11-22');      // за день до месячных (с 23.11)
  await page.click('[data-mark]');
  expect(await ev(page, 'window.__sched.map(x=>x.id)')).not.toContain('p2026-11-20');
  await openSettingsSection(page, 'notif');
  await page.uncheck('[data-nf=period]');
  expect(await ev(page, `window.__sched.some(x=>x.id[0]==='b')`)).toBeFalsy();
});

test('apk: проверка обновления не опирается на GitHub Releases', async ({ page }) => {
  await page.addInitScript(() => {
    window.AndroidApp = { setSchedule: () => {}, notificationsAllowed: () => true, askNotifications: () => true, setBars: () => {}, versionCode: () => 3 };
    localStorage.setItem('luna-apklast', '99');
  });
  let githubHits = 0;
  await page.route('https://api.github.com/**', r => { githubHits++; return r.fulfill({ json: { body: 'Скачать...\nСборка №5' }, headers: { 'access-control-allow-origin': '*' } }); });
  await setup(page);
  await expect(page.locator('text=Есть новая версия Луны')).toHaveCount(0);
  await expect(page.locator('text=У тебя последняя версия')).toHaveCount(0);
  await page.click('#notifications');
  await expect(page.locator('#apkchk')).toBeVisible();
  await page.click('#apkchk');
  await expect(page.locator('text=Проверьте обновление Луны в RuStore')).toBeVisible();
  await expect(page.locator('a[href*="github.com/sofaleya/luna/releases"]')).toHaveCount(0);
  expect(githubHits).toBe(0);
});

test('APK merges the captured dose after midnight and preserves unrelated edits', async ({page}) => {
  await page.addInitScript(() => {
    window.addEventListener('load',()=>window.postMessage('luna-pill/session','*'));
    window.AndroidApp={
      validPillSession:s=>s==='session',hasPillActions:()=>true, setSchedule(){}, notificationsAllowed:()=>true, setBars(){},
      pillStorage(session, op, data){
        if (op==='load') return JSON.stringify({state:localStorage.getItem('mock-native')});
        if (op==='outstanding') return '{"dates":[]}';
        const req=JSON.parse(data);
        if (window.pending && !req.acknowledged.includes(window.pending.token)) {
          return JSON.stringify({events:[window.pending]});
        }
        window.pending=null;
        window.plan=req;
        localStorage.setItem('mock-native',req.state);
        return '{}';
      }
    };
  });
  await setup(page,{day:21,prev:false});
  const date='2026-11-20';
  await ev(page,"blisterSyncToPillScheme('test');save()");
  const target=await ev(page,"doseTarget(today())");
  await page.clock.setFixedTime(new Date('2026-11-20T21:05:00Z'));
  await page.evaluate(({date,target})=>{
    window.pending={date,target,at:Date.now(),token:'first'};
    S.days[date]={note:'сохранить'};
    save();
  },{date,target});
  await page.reload();
  await expect(page.locator('.hero')).toBeVisible();
  expect(await ev(page,"S.taken['2026-11-20'].at")).toBe('2026-11-20T21:05:00.000Z');
  expect(await ev(page,'S.taken[today()]')).toBeUndefined();
  expect(await ev(page,"S.days['2026-11-20'].note")).toBe('сохранить');
  expect(await ev(page,'blisterStats(packInfo(today())).taken')).toBe(1);
});

test('notification targets follow custom schemes, omitted cells and replacement packs', async ({page}) => {
  await setup(page,{day:1});
  await ev(page,"Object.assign(P(),{active:2,inactive:1,type:'placebo'});blisterSyncToPillScheme('test')");
  const placebo=await ev(page,'doseTarget(add(today(),2))');
  expect(placebo).toMatch(/\/3\/.*placebo$/);
  await ev(page,"S.blister.slots[2].role='break'");
  expect(await ev(page,'doseTarget(add(today(),2))')).toBeNull();
  await ev(page,'P().skip[today()]=true');
  expect(await ev(page,'doseTarget(add(today(),2))')).not.toBe(placebo);
  const old=await ev(page,'doseTarget(today())');
  await ev(page,'startPack(today())');
  expect(await ev(page,'doseTarget(today())')).not.toBe(old);
});

for (const width of [320, 393]) {
  test('понятные действия месячных и пачки на ширине '+width, async ({page}) => {
    await page.setViewportSize({width,height:700});
    await setup(page,{day:8});
    await ev(page, "Object.assign(P(),{preset:'24p4',active:24,inactive:4,type:'placebo'});S.cyc.dur=5;save();render()");
    const before = await ev(page, 'JSON.stringify({pill:S.pill,taken:S.taken,days:S.days})');
    const start = page.getByRole('button',{name:'Начало месячных',exact:true});
    const date = page.getByRole('button',{name:'Выбрать дату',exact:true});
    const skip = page.getByRole('button',{name:'Пропустить плацебо',exact:true});
    await expect(start).toBeVisible();
    await expect(date).toBeVisible();
    await page.locator('[data-disclosure="pill-details"] summary').click();
    await expect(skip).toBeVisible();
    await expect(page.locator('#period-start-hint')).toHaveText('Отметим сегодня и ещё 4 дня');
    await expect(page.locator('.hero [data-skip]')).toHaveCount(0);
    await expect(page.locator('.pill-card [data-cancel]')).toHaveCount(0);
    await expect(page.locator('.hero [data-cancel]')).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    for(const action of [start,date]) expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await date.click();
    await expect(page.locator('.period-pick-hint')).toContainText('Выберите первый день');
    expect(await ev(page, 'JSON.stringify({pill:S.pill,taken:S.taken,days:S.days})')).toBe(before);
    await page.click('[data-tab="today"]');
    await start.click();
    await expect(page.locator('.hero [data-cancel]')).toBeVisible();
    const {pill,taken}=JSON.parse(before);
    expect(await ev(page, 'JSON.stringify({pill:S.pill,taken:S.taken})')).toBe(JSON.stringify({pill,taken}));
    expect(await ev(page, 'Array.from({length:5},(_,i)=>periodFlow(add(today(),i)))')).toEqual([3,2,2,2,2]);
    const days=await ev(page,'JSON.stringify(S.days)');
    const details = page.locator('[data-disclosure="pill-details"]');
    if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
    await skip.click();
    await page.click('[data-skip]');
    if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
    await expect(page.locator('.pack-skip-status')).toHaveText('Пачка без плацебо');
    expect(await ev(page,'JSON.stringify(S.days)')).toBe(days);
    await page.click('[data-unskip]');
    expect(await ev(page, 'JSON.stringify({pill:S.pill,taken:S.taken})')).toBe(JSON.stringify({pill,taken}));
    await page.click('[data-cancel]');
    expect(await ev(page,'JSON.stringify(S.days)')).toBe(days);
    await page.click('[data-cancel]');
    await expect(start).toBeVisible();
    expect(await ev(page, 'Array.from({length:5},(_,i)=>periodFlow(add(today(),i)))')).toEqual([0,0,0,0,0]);
    expect(await ev(page, 'JSON.stringify({pill:S.pill,taken:S.taken})')).toBe(JSON.stringify({pill,taken}));
  });
}

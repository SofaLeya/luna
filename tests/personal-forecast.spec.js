const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00Z'));
  await page.goto('/index.html');
  await page.click('#go');
  await expect(page.locator('.hero')).toBeVisible();
});

async function history(page, offsets, day=24) {
  return page.evaluate(({ offsets, day }) => {
    const t=today(), current=add(t,1-day);
    S.pill.packs=[add(current,-28*offsets.length)];
    S.pill.skip={};
    S.days={}; S.ended={}; S.autoPeriodDays={};
    for(let i=0;i<offsets.length;i++){
      const start=add(current,-28*(offsets.length-i));
      const onset=add(start,20+offsets[i]);
      S.days[onset]={flow:3};
      S.ended[onset]=true;
    }
    S.cyc.after=2;
    save();render();
  }, {offsets,day});
}
const estimate = page => page.evaluate(() => {
  const {after,min,max,count,personal}=pillBleedEstimate();
  return {after,min,max,count,personal};
});

test('three withdrawal episodes give a median, actual date and observed range', async ({page}) => {
  await history(page,[2,3,4]);
  expect(await estimate(page)).toEqual({after:3,min:2,max:4,count:3,personal:true});
  await expect(page.locator('.hero .hb')).toHaveText('сегодня');
  await expect(page.locator('.hero .hs')).toContainText('20 ноября');
  await expect(page.locator('.hero .hs')).toContainText('19.11–21.11');
  await expect(page.locator('.hero .hs')).toContainText('по истории');
  expect(await page.evaluate(() => nextBleedStart(today()))).toBe('2026-11-20');
  expect(await page.evaluate(() => forecast(1).find(x=>x.t==='p').k)).toBe('2026-11-20');
  expect(await page.evaluate(() => predBleed(today()))).toBe(true);
});

test('fewer than three records use settings; elapsed date does not jump to next pack', async ({page}) => {
  await history(page,[4,4]);
  expect(await estimate(page)).toEqual({after:2,min:2,max:2,count:2,personal:false});
  await expect(page.locator('.hero .hb')).toHaveText('на 1 день позже');
  await expect(page.locator('.hero .hs')).toContainText('19 ноября');
  await expect(page.locator('.hero .hs')).toContainText('по настройкам');
});

test('only latest six distinct real withdrawal episodes; no spotting, breakthrough or future starts', async ({page}) => {
  await history(page,[7,2,2,3,3,4,4],20);
  await page.evaluate(() => {
    const current=packInfo(today()).start;
    S.days[add(current,9)]={flow:3}; // mid-active breakthrough
    S.days[add(current,23)]={flow:3}; // future withdrawal onset
    const older=add(current,-28);
    S.days[add(older,25)]={flow:1}; // spotting after an actual episode
    S.days[add(older,27)]={flow:3}; // second episode in same pack
    save();render();
  });
  expect(await estimate(page)).toEqual({after:3,min:2,max:4,count:6,personal:true});
});

test('skip current hormone-free interval and restore it without changing records', async ({page}) => {
  await history(page,[2,3,4],1);
  const old=await page.evaluate(() => JSON.stringify(S.days));
  const before=await page.evaluate(() => nextBleedStart(today()));
  await page.evaluate(() => {P().skip[packInfo(today()).start]=true;save();render()});
  expect(await page.evaluate(() => nextBleedStart(today()))).toBe(await page.evaluate(date=>add(date,21),before));
  await expect(page.locator('.hero .hs')).toContainText('в этой пачке отменены');
  await page.evaluate(() => {delete P().skip[packInfo(today()).start];save();render()});
  expect(await page.evaluate(() => nextBleedStart(today()))).toBe(before);
  expect(await page.evaluate(() => JSON.stringify(S.days))).toBe(old);
});

test('after an actual early onset was logged and closed, no repeat forecast for that pack', async ({page}) => {
  await history(page,[3,3,3],25);
  await page.evaluate(() => {
    const onset=add(today(),-2);
    S.days[onset]={flow:3}; S.ended[onset]=true;
    save();render();
  });
  await expect(page.locator('.hero .hb')).toContainText('через');
  expect(await page.evaluate(() => nextBleedStart(today()))).toBe(await page.evaluate(()=>add(today(),27)));
});

test('learn onset on first days of the next active pack only after a real break', async ({page}) => {
  await history(page,[8,9,8],1);
  // Current day 1 is itself an onset candidate for the previous pack.
  // Seed the fourth, older pack so all three examples are strictly in the past.
  await page.evaluate(() => {
    const current=packInfo(today()).start;
    S.pill.packs=[add(current,-112)];
    S.days={}; S.ended={};
    [8,9,8].forEach((offset,i)=>{
      const onset=add(current,-112+28*i+20+offset);
      S.days[onset]={flow:3}; S.ended[onset]=true;
    });
    save();render();
  });
  expect(await estimate(page)).toEqual({after:8,min:8,max:9,count:3,personal:true});
  await expect(page.locator('.hero .hb')).toHaveText('сегодня');
  expect(await page.evaluate(() => nextBleedStart(today()))).toBe('2026-11-20');
});

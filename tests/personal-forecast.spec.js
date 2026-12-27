const { test, expect } = require('@playwright/test');
const { finishPill } = require('./luna-setup');

test.beforeEach(async ({ page }) => {
  await page.route(u => !/^(localhost|127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00Z'));
  await page.goto('/index.html');
  await finishPill(page, { day: 1, prev: false });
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

test('two actual onsets personalize immediately; elapsed date does not jump to next pack', async ({page}) => {
  await history(page,[4,4]);
  expect(await estimate(page)).toEqual({after:4,min:4,max:4,count:2,personal:true});
  await expect(page.locator('.hero .hb')).toHaveText('завтра');
  await expect(page.locator('.hero .hs')).toContainText('21 ноября');
  await expect(page.locator('.hero .hs')).toContainText('по истории');
  await history(page,[4],26);
  expect(await estimate(page)).toEqual({after:4,min:3,max:5,count:1,personal:true});
  await expect(page.locator('.hero .hb')).toHaveText('на 1 день позже');
});

test('no recorded data uses configured offset and keeps an overdue current forecast', async ({page}) => {
  await history(page,[],24);
  expect(await estimate(page)).toEqual({after:2,min:2,max:2,count:0,personal:false});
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
  await expect(page.locator('.hero .hs')).toContainText('пачка без плацебо');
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

// A small synthetic My Calendar ZIP, four starts spaced exactly 28 days.
// It deliberately contains no pill pack history, as real imported backups do.
const pcFixture=Buffer.from('UEsDBBQAAAAIAPY6kF1UWdzulgAAAJUAAAAIAAAAMS5wZXJpb2QFwUELgjAYAFDpEJUGQaCF2eGj40ZziNG6iETDm0ElUjiM7aAXZe4W/vfes39cro0jdsaFFgqSxFdS4NdJI9572upsqCKM9uDWgSLDSmvGaUoFFueMSshgovzGkjcmx+yXy5lZCM8ACEjIO07DB/5SjvLe0dPOgjbaoDksa19dhoPmLKclLfEzHMMPVLBVQWNLze7j8Q9QSwECFAMUAAAACAD2OpBdVFnc7pYAAACVAAAACAAAAAAAAAAAAAAAgAEAAAAAMS5wZXJpb2RQSwUGAAAAAAEAAQA2AAAAvAAAAAAA','base64');

for(const width of [320,390])test('real My Calendar import uses history with current pack, reload and calendar '+width,async({page})=>{
  await page.setViewportSize({width,height:740});
  await page.clock.setFixedTime(new Date('2026-12-16T05:00:00Z'));
  await page.evaluate(()=>localStorage.clear());
  await page.addInitScript(()=>{
    window.AndroidApp={setSchedule(s){window.scheduled=JSON.parse(s)},setBars(){},notificationsAllowed:()=>true,versionCode:()=>1};
    localStorage.setItem('luna-apkchk',String(Date.now()));
  });
  await page.reload();
  await finishPill(page, { day: 25 });
  await expect(page.locator('.hero .hs')).toContainText('14 декабря');
  const before=await page.evaluate(()=>JSON.stringify({pill:S.pill,taken:S.taken}));
  await page.click('#set');
  await page.locator('.set-card[data-sec="sync"] > summary').click();
  await page.setInputFiles('#pcf',{name:'history.pc',mimeType:'application/octet-stream',buffer:pcFixture});
  await page.click('#cy');
  await expect(page.locator('.toast')).toContainText('Перенесено: 4');
  await expect(page.locator('.hero .hb')).toHaveText('завтра');
  await expect(page.locator('.hero .hs')).toContainText('17 декабря');
  await expect(page.locator('.hero .hs')).toContainText('16.12–18.12');
  await expect(page.locator('.hero .hs')).toContainText('по истории цикла');
  expect(await page.evaluate(()=>nextBleedStart(today()))).toBe('2026-12-17');
  expect(await page.evaluate(()=>scheduled.some(x=>x.id==='b2026-12-16'))).toBe(true);
  expect(await page.evaluate(()=>JSON.stringify({pill:S.pill,taken:S.taken}))).toBe(before);
  const days=await page.evaluate(()=>JSON.stringify(S.days));
  await page.reload();
  await expect(page.locator('.hero .hb')).toHaveText('завтра');
  expect(await page.evaluate(()=>JSON.stringify(S.days))).toBe(days);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await page.locator('[data-tab=cal]').click();
  await expect(page.locator('[data-cal-day="2026-12-17"]')).toHaveClass(/\bpred\b/);
  await expect(page.locator('[data-cal-day="2026-12-16"]')).not.toHaveClass(/\bpred\b/);
  await page.locator('[data-tab=stats]').click();
  await expect(page.locator('.analysis-week-event').filter({hasText:'Прогноз месячных'}).first()).toContainText('17 декабря');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  await page.locator('[data-tab=today]').click();
  await page.screenshot({path:'test-results/imported-forecast-'+width+'.png'});
});

test('historical projection respects selected average and falls back outside the pill window',async({page})=>{
  await history(page,[],1);
  await page.evaluate(()=>{
    const first=packInfo(today()).start;
    // Last start four days before first pack (typical cycle after import).
    const last=add(first,-4);
    S.days={};
    [last,add(last,-30),add(last,-58),add(last,-84),add(last,-118)].forEach(k=>S.days[k]={flow:3});
    save();render();
  });
  expect(await page.evaluate(()=>pillBleedEstimate().source)).toBe('cycle');
  expect(await page.evaluate(()=>pillBleedEstimate().after)).toBe(4);
  await page.click('#set');
  await page.locator('.set-card[data-sec="cycle"] > summary').click();
  await page.selectOption('#history-window','1');
  await page.locator('.sheet-close').click();
  expect(await page.evaluate(()=>pillBleedEstimate().after)).toBe(6);
  await page.reload();
  expect(await page.evaluate(()=>C().historyWindow)).toBe('1');
  await page.evaluate(()=>{
    const first=packInfo(today()).start;
    S.days={[add(first,-17)]:{flow:3},[add(first,-45)]:{flow:3}};
    save();render();
  });
  expect(await estimate(page)).toEqual({after:2,min:2,max:2,count:0,personal:false});
});

test('import history never creates a bleed forecast in a skipped interval or continuous mode',async({page})=>{
  await history(page,[],1);
  await page.evaluate(()=>{
    const first=packInfo(today()).start,last=add(first,-3);
    S.days={[last]:{flow:3},[add(last,-28)]:{flow:3},[add(last,-56)]:{flow:3}};
    save();render();
  });
  const first=await page.evaluate(()=>packInfo(today()).start);
  const before=await page.evaluate(()=>nextBleedStart(today()));
  await page.evaluate(first=>{P().skip[first]=true;save();render()},first);
  expect(await page.evaluate(()=>nextBleedStart(today()))).toBe(await page.evaluate(date=>add(date,21),before));
  await page.evaluate(()=>{P().active=28;P().inactive=0;P().skip={};save();render()});
  expect(await page.evaluate(()=>nextBleedStart(today()))).toBe(null);
  await expect(page.locator('.hero .hb')).toHaveText('Нет календарного прогноза');
});


test('one tap confirms today, fills five days and immediately forecasts the following months (24+4)', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-17T10:00:00+03:00'));
  await page.evaluate(() => {
    Object.assign(P(), {active:24,inactive:4,packs:['2026-11-22'],skip:{}});
    S.days={}; S.ended={}; S.autoPeriodDays={};
    C().dur=5; C().after=2;
    S.days['2026-12-17']={note:'Моя заметка',sym:['Боль']};
    save();render();
  });
  const future = ['2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21'];
  const checkPred = async (days) => {
    for(const k of days) await expect(page.locator('[data-cal-day="'+k+'"]')).toHaveClass(/\bpred\b/);
  };
  await expect(page.locator('.hero .hb')).toHaveText('сегодня');
  await page.click('[data-tab=cal]');
  await checkPred(future);
  await page.click('#nm');
  await checkPred(['2027-01-14','2027-01-15','2027-01-16','2027-01-17','2027-01-18']);
  await page.click('#nm');
  await checkPred(['2027-02-11','2027-02-12','2027-02-13','2027-02-14','2027-02-15']);
  expect(await page.evaluate(()=>Object.values(S.days).filter(x=>x.flow>0).length)).toBe(0);
  await page.click('[data-tab=today]');
  await page.click('[data-start]');
  await expect(page.locator('.hero .hb')).toHaveText('1-й день');
  await expect(page.locator('.cycle-dial')).toHaveText('1');
  expect(await page.evaluate(()=>nextBleedStart(today()))).toBe('2027-01-14');
  await expect(page.locator('.hero .hs')).toContainText('след. менст.');
  expect(await page.evaluate(dates=>dates.map(k=>S.days[k]?.flow),future)).toEqual([3,2,2,2,2]);
  expect(await page.evaluate(()=>S.days['2026-12-17'].note)).toBe('Моя заметка');
  expect(await page.evaluate(()=>Object.keys(S.autoPeriodDays).length)).toBe(5);
  await page.reload();
  await expect(page.locator('.hero .hb')).toHaveText('1-й день');
  await page.click('[data-tab=cal]');
  await page.click('#calendar-today');
  for(const k of future) {
    await expect(page.locator('[data-cal-day="'+k+'"]')).toHaveClass(/\bf[23]\b/);
    await expect(page.locator('[data-cal-day="'+k+'"]')).not.toHaveClass(/\bpred\b/);
  }
  await page.click('#nm');
  await checkPred(['2027-01-14','2027-01-15','2027-01-16','2027-01-17','2027-01-18']);
});

test('natural cycle forecasts stay visible beyond 15 cycles without writing future records', async ({page})=>{
  await page.evaluate(()=>{
    S.mode='natural'; S.days={'2026-11-20':{flow:3}};
    S.ended={'2026-11-20':true}; C().auto=false; C().len=28; C().dur=5;
    save();render();
  });
  expect(await page.evaluate(()=>predBleed(add(natural().next,28*16)))).toBe(true);
  expect(await page.evaluate(()=>predBleed(add(natural().next,28*16+5)))).toBe(false);
  expect(await page.evaluate(()=>Object.keys(S.days))).toEqual(['2026-11-20']);
});

test('old natural history never rolls an unconfirmed cycle into a new forecast across screens',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00+03:00'));
  await page.setViewportSize({width:320,height:780});
  await page.evaluate(()=>{
    S.mode='natural';S.days={'2026-03-01':{flow:3,note:'synthetic old start'}};
    S.ended={'2026-03-01':true};S.plans=[{id:'p',name:'Отпуск',from:'2027-01-03',to:'2027-01-10'}];
    C().auto=true;C().len=28;C().dur=5;save();render();
  });
  const raw=await page.evaluate(()=>localStorage.getItem('luna-v1'));
  expect(await page.evaluate(()=>({expected:natural().expected,next:natural().next,stale:natural().stale,forecast:forecast(6)}))).toEqual({expected:'2026-03-29',next:null,stale:true,forecast:[]});
  await expect(page.locator('.hero .hb')).toHaveText('Уточни даты');
  await expect(page.locator('.hero .hs')).toContainText('Расчётная дата 29 марта уже прошла');
  await expect(page.locator('.cycle-dial')).toHaveText('—');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('#metric-calendar')).toContainText('Календарь цикла');
  await page.locator('[data-tab=stats]').click();
  await expect(page.locator('.forecast-summary')).toContainText('Пока нет прогноза');
  await expect(page.locator('[data-disclosure=stats-forecast]')).toContainText('Уточните отметки');
  await page.locator('[data-tab=cal]').click();
  await expect(page.locator('.calendar-detail')).not.toContainText('День цикла 302');
  await page.click('#nm');
  await expect(page.locator('[data-cal-day="2027-01-03"]')).not.toHaveClass(/\bpred\b/);
  await expect(page.locator('.d.fertile')).toHaveCount(0);
  await page.locator('[data-tab=care]').click();
  await expect(page.locator('.plan-it')).toContainText('Пока нет прогноза для сравнения дат');
  expect(await page.evaluate(()=>localStorage.getItem('luna-v1'))).toBe(raw);
  // A real user action restores the anchor and today's accepted 5-day marks.
  await page.locator('[data-tab=today]').click();await page.locator('[data-start]').click();
  expect(await page.evaluate(()=>natural().next)).toBe('2027-01-24');
  expect(await page.evaluate(()=>Array.from({length:5},(_,i)=>S.days[add(today(),i)]?.flow>0))).toEqual([true,true,true,true,true]);
  expect(await page.evaluate(()=>S.days['2026-03-01'].note)).toBe('synthetic old start');
});
test('recent single start uses settings as estimate without inventing fertile days; expired window stays fixed',async({page})=>{
  await page.evaluate(()=>{
    S.mode='natural';S.days={'2026-11-01':{flow:3}};S.ended={'2026-11-01':true};C().auto=true;C().len=28;C().dur=5;save();render();
  });
  await expect(page.locator('.hero .hs')).toContainText('по настройкам · мало истории');
  await expect(page.locator('#metric-calendar')).toContainText('Календарь цикла');
  expect(await page.evaluate(()=>natural().next)).toBe('2026-11-29');
  await page.clock.setFixedTime(new Date('2026-11-30T12:00:00+03:00'));
  await page.evaluate(()=>render());
  expect(await page.evaluate(()=>({next:natural().next,pending:natural().pending,first:forecast(1)[0].k}))).toEqual({next:'2026-11-29',pending:true,first:'2026-11-29'});
  await expect(page.locator('.hero .hs')).toContainText('окно до 3 декабря');
  await page.locator('[data-tab=stats]').click();
  await expect(page.locator('.forecast-summary')).toContainText('Месячные около 29 ноября');
  await page.clock.setFixedTime(new Date('2026-12-04T12:00:00+03:00'));
  await page.evaluate(()=>render());
  await expect(page.locator('.forecast-summary')).toContainText('Пока нет прогноза');
  expect(await page.evaluate(()=>predBleed('2026-12-27'))).toBe(false);
});
test('compatible observed natural history retains the same anchored calendar and analysis estimate',async({page})=>{
  await page.evaluate(()=>{
    S.mode='natural';S.days={'2026-09-10':{flow:3},'2026-10-08':{flow:3},'2026-11-05':{flow:3}};
    S.ended={'2026-09-10':true,'2026-10-08':true,'2026-11-05':true};C().auto=true;C().len=30;C().dur=5;save();render();
  });
  await expect(page.locator('.hero .hs')).toContainText('3 декабря');
  await expect(page.locator('.hero .hs')).toContainText('по истории цикла');
  await expect(page.locator('#metric-calendar')).toContainText('Прогноз фертильных дней');
  await expect(page.locator('#metric-calendar')).toContainText('Не для контрацепции');
  await page.locator('[data-tab=stats]').click();
  await expect(page.locator('.forecast-summary')).toContainText('Месячные около 3 декабря');
  await page.locator('[data-tab=cal]').click();
  await page.locator('.d.fertile:not(.out)').first().click();
  await expect(page.locator('.calendar-detail')).toContainText('не для контрацепции');
  await page.click('#nm');
  await expect(page.locator('[data-cal-day="2026-12-03"]')).toHaveClass(/\bpred\b/);
  expect(await page.evaluate(()=>predBleed('2026-12-31'))).toBe(true);
});

test('observed range keeps an elapsed natural estimate while in its window; spotting is not a new start',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00+03:00'));
  await page.evaluate(()=>{
    S.mode='natural';S.days={'2026-09-10':{flow:3},'2026-09-30':{flow:3},'2026-11-09':{flow:3}};
    S.ended={'2026-09-10':true,'2026-09-30':true,'2026-11-09':true};C().auto=true;C().len=28;C().dur=5;save();render();
  });
  // Average 30, observed longest 40. December 9 estimate; window December 19.
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00+03:00'));await page.evaluate(()=>render());
  expect(await page.evaluate(()=>({next:natural().next,windowEnd:natural().windowEnd,pending:natural().pending}))).toEqual({next:'2026-12-09',windowEnd:'2026-12-19',pending:true});
  await expect(page.locator('.hero .hs')).toContainText('окно до 19 декабря');
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00+03:00'));
  await page.evaluate(()=>{S.days[today()]={flow:1};save();render()});
  expect(await page.evaluate(()=>({stale:natural().stale,next:natural().next,day:shownCycleDay(today())}))).toEqual({stale:true,next:null,day:null});
});

test('a later recorded start preserves the day number of a longer historical cycle',async({page})=>{
  await page.evaluate(()=>{
    S.mode='natural';S.days={'2026-09-01':{flow:3},'2026-10-06':{flow:3},'2026-11-03':{flow:3}};
    S.ended={'2026-09-01':true,'2026-10-06':true,'2026-11-03':true};C().auto=true;save();render();
  });
  expect(await page.evaluate(()=>({avg:natural().avg,day:shownCycleDay('2026-10-05')}))).toEqual({avg:32,day:35});
  await page.locator('[data-tab=cal]').click();await page.click('#pm');
  await page.locator('[data-cal-day="2026-10-05"]').click();
  await expect(page.locator('.calendar-detail')).toContainText('День цикла 35');
});

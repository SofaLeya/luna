const {test, expect}=require('@playwright/test');
const T='2026-12-27';
async function open(page,{mode='pill',active=24,inactive=4,type='placebo',day=10,taken=false,blister=true}={}){
  await page.route(u=>!['localhost','127.0.0.1'].includes(u.hostname),r=>r.abort());
  await page.clock.setFixedTime(new Date(T+'T15:00:00Z'));
  const d=new Date(T+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-day+1);
  const start=d.toISOString().slice(0,10);
  const state={setup:true,mode,since:start,pet:'unicorn',pill:{name:'Ярина Плюс',active,inactive,time:'21:00',type,packs:[start]},taken: taken?{[T]:{at:null}}:{},days:{},blister:blister?{on:true,cols:7,slots:Array.from({length:active+inactive},(_,i)=>({role:i<active?'active':type,color:i<active?'#e8b4a0':'#f0ebe6'}))}:undefined};
  await page.addInitScript(s=>{if(!localStorage.getItem('luna-v1'))localStorage.setItem('luna-v1',JSON.stringify(s));},state);
  await page.goto('/index.html');
  await expect(page.locator('.hero')).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
}
for (const [width,height] of [[320,700],[390,844]]) {
 for(const [active,inactive,type] of [[24,4,'placebo'],[21,0,'placebo'],[21,7,'break'],[26,2,'placebo']]){
  test(`${width}×${height}, ${active}+${inactive} ${type}: целый блистер без раскрытия и перекрытия`,async({page})=>{
    await page.setViewportSize({width,height});await open(page,{active,inactive,type});
    await expect(page.locator('#blister-panel')).toHaveAttribute('open','');
    await expect(page.locator('[data-disclosure="pill-details"]')).not.toHaveAttribute('open','');
    await expect(page.locator('.blister-cell')).toHaveCount(active+inactive);
    const metrics=await page.evaluate(()=>{const g=[...document.querySelectorAll('.blister-cell')].map(e=>e.getBoundingClientRect());const nav=document.querySelector('nav.tabs').getBoundingClientRect();return {minW:Math.min(...g.map(x=>x.width)),minH:Math.min(...g.map(x=>x.height)),maxY:Math.max(...g.map(x=>x.bottom)),minX:Math.min(...g.map(x=>x.left)),maxX:Math.max(...g.map(x=>x.right)),overlap:g.some((a,i)=>g.some((b,j)=>i!==j&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)),navY:nav.top,scrollW:document.documentElement.scrollWidth};});
    expect(metrics.minW).toBeGreaterThanOrEqual(34);expect(metrics.minH).toBeGreaterThanOrEqual(40);
    expect(metrics.maxY).toBeLessThan(metrics.navY);expect(metrics.overlap).toBe(false);expect(metrics.scrollW).toBe(width);
    expect(metrics.minX).toBeGreaterThanOrEqual(0);expect(metrics.maxX).toBeLessThanOrEqual(width);
  });
 }
}
test('принятая таблетка, неотмеченный день, подтверждение снятия и настройки',async({page})=>{
 await page.setViewportSize({width:390,height:844});await open(page,{taken:true});
 const todays=page.locator('.blister-cell.is-today');await expect(todays).toHaveClass(/is-taken/);
 await todays.click();await expect(page.getByRole('heading',{name:'Снять отметку?'})).toBeVisible();await page.locator('.sheet #cn').click();await expect(todays).toHaveClass(/is-taken/);
 const missed=page.locator('.blister-cell.is-missed').first(),date=await missed.getAttribute('data-blister-date');await missed.click();await expect.poll(()=>page.evaluate(k=>S.taken[k]?.at===null,date)).toBe(true);
 await page.locator('[data-disclosure="pill-details"] > summary').click();await page.locator('#blister-edit').click();await expect(page.locator('.sheet')).toBeVisible();await page.locator('.sheet-close').click();await expect(page.locator('#blister-panel')).toBeVisible();
});
test('день без таблетки и обычный режим',async({page})=>{
 await open(page,{active:21,inactive:7,type:'break',day:24});
 await expect(page.locator('.pill-state')).toHaveText('Без таблетки');await expect(page.locator('.blister-cell.role-break')).toHaveCount(7);
 await expect(page.locator('.blister-cell.role-break.is-action')).toHaveCount(0);
 await page.evaluate(()=>{S.mode='natural';save();render();});await expect(page.locator('#blister-panel')).toHaveCount(0);await expect(page.locator('[data-start]')).toBeVisible();
});

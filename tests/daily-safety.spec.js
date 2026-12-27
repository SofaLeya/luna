const {test,expect}=require('@playwright/test');
const {finishNatural,finishPill}=require('./luna-setup');
test.beforeEach(async({page})=>{await page.clock.setFixedTime(new Date('2026-12-27T15:00:00Z'));await page.route(u=>!['localhost','127.0.0.1'].includes(u.hostname),r=>r.abort())});
async function failure(page){await page.evaluate(()=>{const orig=Storage.prototype.setItem;window.restoreSetItem=()=>Storage.prototype.setItem=orig;Storage.prototype.setItem=function(k,v){if(k==='luna-v1')throw Error('quota');return orig.call(this,k,v)}})}
test('failed delete preserves visit and plan and tombstones; retry deletes exactly correct ID',async({page})=>{
  await page.goto('/index.html');await finishNatural(page,{unknown:true});await page.click('[data-tab=care]');
  await page.click('[data-vadd]');await page.fill('#vn','keep');await page.click('.sheet #ok');
  await page.click('[data-plan-add]');await page.fill('#pln','keep plan');await page.click('.sheet #ok');
  const ids=await page.evaluate(()=>[S.visits[0].id,S.plans[0].id]);
  await failure(page);
  for(const [kind,sel,id] of [['visits','[data-vdel]',ids[0]],['plans','[data-plan-del]',ids[1]]]){
    await page.click(sel);await page.click('#cy');
    expect(await page.evaluate(({kind,id})=>[S[kind].length,!!S.gone[kind][id],!!S.goneRef?.[kind]?.[id]],{kind,id})).toEqual([1,false,false]);
  }
  await page.evaluate(()=>window.restoreSetItem());
  for(const [kind,sel,id] of [['visits','[data-vdel]',ids[0]],['plans','[data-plan-del]',ids[1]]]){
    await page.click(sel);await page.click('#cy');
    expect(await page.evaluate(({kind,id})=>[S[kind].length,!!S.gone[kind][id]],{kind,id})).toEqual([0,true]);
  }
});
test('explicit no bleeding persists distinct from unknown without creating episode',async({page})=>{
  await page.goto('/index.html');await finishNatural(page,{unknown:true});
  await page.evaluate(()=>openDay('2026-12-26'));
  await expect(page.locator('#day-flow-state')).toHaveText('Интенсивность не указана');
  await page.click('[data-f="0"]');await expect(page.locator('#day-flow-state')).toHaveText('Выбрано: нет');
  await failure(page);await page.click('#ok');expect(await page.evaluate(()=>!!S.days['2026-12-26'])).toBeFalsy();
  await page.evaluate(()=>window.restoreSetItem());await page.click('#ok');await page.reload();
  await page.evaluate(()=>openDay('2026-12-26'));
  await expect(page.locator('#day-flow-state')).toHaveText('Уже записано: нет');
  await expect(page.locator('[data-f="0"]')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>[S.days['2026-12-26'].noFlow,periodFlow('2026-12-26'),episodes().length])).toEqual([true,0,0]);
  await page.click('[data-f="2"]');await page.click('#ok');
  expect(await page.evaluate(()=>[!!S.days['2026-12-26'].noFlow,periodFlow('2026-12-26')])).toEqual([false,2]);
});
test('notification panel refreshes categories and status after returning, also survives WebView reload',async({page})=>{
  await page.addInitScript(()=>{window.AndroidApp={setSchedule(){},setBars(){},askNotifications(){},versionCode:()=>1,notificationsAllowed:()=>sessionStorage.getItem('mock-channel')==='yes',notificationsPermissionAllowed:()=>true,notificationChannelAllowed:()=>sessionStorage.getItem('mock-channel')==='yes',exactAlarmsAllowed:()=>sessionStorage.getItem('mock-exact')==='yes',openNotificationSettings(){sessionStorage.setItem('mock-channel','yes')},openExactAlarmSettings(){sessionStorage.setItem('mock-exact','yes')}}});
  await page.goto('/index.html');await finishPill(page,{day:1,prev:false});
  await page.click('#set');await page.locator('.set-card[data-sec="notif"] > summary').click();
  await expect(page.locator('#nfchan')).toBeVisible();await page.click('#nfchan');
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#nfexact')).toBeVisible();await expect(page.locator('#nfchan')).toHaveCount(0);
  await page.click('#nfexact');await page.reload();
  await expect(page.locator('.settings-sheet .set-card[data-sec="notif"]')).toHaveAttribute('open','');
  await expect(page.locator('.notif-status')).toContainText('Разрешение, канал и точное время доступны.');
  expect(await page.evaluate(()=>sessionStorage.getItem('luna-notif-return'))).toBeNull();
});
test('bell reminders refresh and restore the bell view without replacing apk block',async({page})=>{
  await page.addInitScript(()=>{window.AndroidApp={setSchedule(){},setBars(){},askNotifications(){},versionCode:()=>1,notificationsAllowed:()=>sessionStorage.getItem('mock-channel')==='yes',notificationsPermissionAllowed:()=>true,notificationChannelAllowed:()=>sessionStorage.getItem('mock-channel')==='yes',exactAlarmsAllowed:()=>sessionStorage.getItem('mock-exact')==='yes',openNotificationSettings(){sessionStorage.setItem('mock-channel','yes')},openExactAlarmSettings(){sessionStorage.setItem('mock-exact','yes')}}});
  await page.goto('/index.html');await finishPill(page,{day:1,prev:false});
  await page.click('#notifications');
  await expect(page.locator('.notif-sheet #nfchan')).toBeVisible();
  await page.evaluate(()=>window.apkButton=document.querySelector('#apkchk'));
  await page.click('#nfchan');
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.notif-sheet #nfexact')).toBeVisible();
  await expect(page.locator('#nfchan')).toHaveCount(0);
  expect(await page.evaluate(()=>window.apkButton===document.querySelector('#apkchk'))).toBe(true);
  await page.click('#nfexact');await page.reload();
  await expect(page.locator('.notif-sheet h2')).toHaveText('Напоминания');
  await expect(page.locator('.settings-sheet')).toHaveCount(0);
  await expect(page.locator('.notif-sheet .notif-status')).toContainText('Разрешение, канал и точное время доступны.');
  await page.click('#apkchk');await expect(page.locator('.toast')).toContainText('RuStore');
  expect(await page.evaluate(()=>sessionStorage.getItem('luna-notif-return'))).toBeNull();
});

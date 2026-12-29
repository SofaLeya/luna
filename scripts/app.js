/* ---------- данные ---------- */
const KEY='luna-v1';
const FLOW=['нет','мажется','слабо','средне','обильно'];
const MOOD=['😊 хорошее','😌 спокойное','😐 обычное','😴 вялое','😢 грустное','😠 злое','😰 тревожное'];
const SYM=['Боль внизу живота','Голова','Грудь','Вздутие','Тошнота','Раздражительность','Усталость','Акне','Отёки','Тяга к сладкому'];
const PRESETS=[
  {id:'21p7',name:'21 + 7 плацебо',active:21,inactive:7,type:'placebo',hint:'21 активная + 7 неактивных'},
  {id:'21b7',name:'21 + 7 перерыв',active:21,inactive:7,type:'break',hint:'21 активная + 7 дней без таблеток'},
  {id:'24p4',name:'24 + 4 плацебо',active:24,inactive:4,type:'placebo',hint:'24 активные + 4 неактивные'},
  {id:'26p2',name:'26 + 2 плацебо',active:26,inactive:2,type:'placebo',hint:'26 активных + 2 неактивные'},
  {id:'cont',name:'Без перерыва',active:28,inactive:0,type:'placebo',hint:'пью активные подряд'}
];
// Only the APK advertises the origin-checked, synchronous WebView bridge.
const pillBridge=!!window.AndroidApp?.hasPillActions;
const pillSession=window.lunaPillSession;
function pillRequest(operation, payload) {
  const reply=JSON.parse(AndroidApp.pillStorage(pillSession, operation, JSON.stringify(payload || {})));
  if (!reply || reply.error) throw new Error('Android storage unavailable');
  return reply;
}
function def(){return{v:1,setup:false,since:null,mode:'pill',pill:{name:'Ярина Плюс',preset:'21p7',active:21,inactive:7,type:'placebo',time:'21:00',packs:[],stock:null,skip:{}},taken:{},days:{},ended:{},plans:[],brk:{},compact:true,visits:[],dism:{},gone:{visits:{},plans:{}},pet:'kitty',notif:{pill:true,again:true,period:true,last:true},cyc:{len:28,auto:true,dur:5,after:2}}}
function storeShellMissing(){return typeof storeLoadState!=='function'}
function load(){return storeShellMissing()?def():storeLoadState()}
function fixS(o){return Object.assign(def(),o,{pill:Object.assign(def().pill,o.pill||{}),cyc:Object.assign(def().cyc,o.cyc||{}),notif:Object.assign(def().notif,o.notif||{}),gone:Object.assign({visits:{},plans:{}},o.gone||{}),blister:typeof blisterNormalize==='function'?blisterNormalize(o.blister):o.blister||null})}
let S=load();
let saveInd={st:'saved',msg:''};
function saveIndPaint(){
  const el=document.getElementById('saveind');if(!el)return;
  el.dataset.st=saveInd.st;
  if(saveInd.st==='saving')el.innerHTML='Сохранение…';
  else if(saveInd.st==='err')el.innerHTML=esc(saveInd.msg||'Ошибка сохранения');
  else el.innerHTML=`${icon('check')} Сохранено`;
}
function saveIndSet(st,msg){saveInd={st,msg:msg||''};saveIndPaint()}
function saveLocal(){
  if(storeShellMissing()){
    saveIndSet('err','Приложение загружено не полностью');
    return false;
  }
  if(typeof storeBroken==='function'&&storeBroken()){
    saveIndSet('err','Профиль в карантине');
    return false;
  }
  if(typeof storeTabStale==='function'&&storeTabStale()){
    toast('Эта вкладка устарела после удаления данных. Обновите страницу.');
    return false;
  }
  try{
    nativeSchedule();
    const raw=JSON.stringify(S);
    localStorage.setItem(KEY,raw);
    if(localStorage.getItem(KEY)!==raw)throw new Error('verify');
    if(pillBridge){const back=pillRequest('load').state;if(back!==raw)throw new Error('android-verify')}
    if(typeof storeSnapDaily==='function'&&!storeSnapDaily()){
      toast('Данные записаны, но ежедневный снимок не сохранился');
    }
    return true;
  }catch(e){
    toast('Не получилось сохранить в браузере - сделай копию в настройках');
    saveIndSet('err','Не сохранилось');
    return false;
  }
}
function save(opts){
  saveIndSet('saving');
  const ok=saveLocal();
  if(!ok)return false;
  if(typeof ydOn==='function'&&ydOn()){ydSet({chg:Date.now()});clearTimeout(YD.t);YD.t=setTimeout(ydSync,2500)}
  saveIndSet('saved');
  if(opts&&opts.undo)toast(opts.msg||'Сохранено',opts.undo);
  return true;
}

/* ---------- даты ---------- */
const pad=n=>String(n).padStart(2,'0');
const key=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=k=>{const[y,m,d]=k.split('-').map(Number);return new Date(y,m-1,d)};
const add=(k,n)=>{const d=parse(k);d.setDate(d.getDate()+n);return key(d)};
const diff=(a,b)=>Math.round((parse(b)-parse(a))/864e5);
const today=()=>key(new Date());
const MON=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MONN=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const WD=['вс','пн','вт','ср','чт','пт','сб'];
const fmt=k=>{const d=parse(k);return d.getDate()+' '+MON[d.getMonth()]};
const fmtW=k=>fmt(k)+', '+WD[parse(k).getDay()];
const fmtShort=k=>{const d=parse(k);return d.getDate()+'.'+pad(d.getMonth()+1)};
function plural(n,a,b,c){n=Math.abs(n)%100;const m=n%10;if(n>10&&n<20)return c;if(m>1&&m<5)return b;if(m==1)return a;return c}

/* ---------- логика пачки ---------- */
const P=()=>S.pill;
const C=()=>S.cyc;
const L=()=>P().active+P().inactive;
function packLen(st){return (P().skip&&P().skip[st])?P().active:L()}
function packInfo(k){
  if(S.mode!=='pill'||!P().packs.length)return null;
  const ps=[...P().packs].sort();
  let st=null;for(const p of ps)if(p<=k)st=p;
  if(!st)return null;
  let s=st,virt=false;
  for(let g=0;g<600;g++){
    const len=packLen(s),nx=add(s,len);
    if(nx>k){const day=diff(s,k)+1;return{day,len,start:s,end:add(s,len-1),active:day<=P().active,inIdx:day-P().active,virtual:virt,skipped:len<L()}}
    s=nx;virt=true;
  }
  return null;
}
function schedAt(k){const[h,m]=P().time.split(':').map(Number);const d=parse(k);d.setHours(h,m,0,0);return d}
function takenAt(t){return t&&typeof t.at==='string'&&t.at?t.at:null}
function takenClock(t){const at=takenAt(t);return at?new Date(at).toTimeString().slice(0,5):''}
function lateH(k){const t=S.taken[k],at=takenAt(t);if(!at)return null;return (new Date(at)-schedAt(k))/36e5}
const DRAFT_KEY='luna-draft';
function draftBag(){
  try{
    const raw=JSON.parse(localStorage.getItem(DRAFT_KEY)||'null');
    if(!raw)return {};
    if(raw.drafts&&typeof raw.drafts==='object'&&!Array.isArray(raw.drafts))return raw.drafts;
    if(raw.kind)return {[raw.kind+':'+(raw.id==null?'':raw.id)]:raw};
    return {};
  }catch(e){return {}}
}
function draftSlot(kind,id){return kind+':'+(id==null?'':id)}
function draftRead(kind,id){
  const bag=draftBag();
  if(kind==null)return Object.keys(bag).length?bag:null;
  return bag[draftSlot(kind,id)]||null;
}
function draftStore(bag){
  try{
    if(!bag||!Object.keys(bag).length)localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY,JSON.stringify({v:2,drafts:bag}));
  }catch(e){}
}
function draftWrite(val){
  if(typeof storeTabStale==='function'&&storeTabStale())return;
  if(!val){draftStore(null);return}
  const bag=draftBag();
  bag[draftSlot(val.kind,val.id)]=val;
  draftStore(bag);
}
function draftClear(kind,id){
  if(!kind){draftStore(null);return}
  const bag=draftBag();
  delete bag[draftSlot(kind,id)];
  draftStore(bag);
}
function snapS(){return JSON.stringify(S)}
function restoreS(raw){S=fixS(JSON.parse(raw));if(typeof storeApplyGone==='function')storeApplyGone(S)}
function commitS(apply){
  const prev=snapS();
  apply();
  if(save())return true;
  restoreS(prev);
  return false;
}
// Learn only from recorded withdrawal episodes, one onset per real hormone-free interval.
function withdrawalOwner(k){
  const pi=packInfo(k);
  if(!pi||P().inactive<1)return null;
  if(!pi.active&&!pi.skipped)return pi;
  if(pi.day>5)return null;
  const prev=packInfo(add(pi.start,-1));
  return prev&&!prev.active&&!prev.skipped?prev:null;
}
// Historical period starts are also available after a My Calendar import, even
// when Luna has no recorded pill packs for those months. Only use consecutive
// plausible intervals, so an old gap cannot masquerade as a normal cycle.
function cycleHistory(starts, windowSize=C().historyWindow){
  const intervals=[];
  for(let i=1;i<starts.length;i++){
    const days=diff(starts[i-1],starts[i]);
    if(days>=15&&days<=60)intervals.push(days);
    else intervals.length=0;
  }
  const last=windowSize==='all'?intervals:intervals.slice(-(windowSize==='1'?1:3));
  if(!last.length)return null;
  const avg=Math.round(last.reduce((a,b)=>a+b,0)/last.length);
  return {avg,min:Math.min(...last),max:Math.max(...last),count:last.length};
}
function importedBleedEstimate(owners){
  const first=[...P().packs].sort()[0];
  if(!first||!P().inactive)return null;
  const starts=episodes().filter(e=>e.max>=2&&e.start<first&&e.start<=today()).map(e=>e.start);
  const h=cycleHistory(starts);
  if(!h)return null;
  const last=starts[starts.length-1],activeEnd=add(first,P().active-1);
  // Project the next onset once from the previous period, not from today.
  // Transfer the inferred offset only if it fits the known pill schedule.
  const after=diff(activeEnd,add(last,h.avg)),limit=P().inactive+5;
  if(after<1||after>limit)return null;
  return {after,min:Math.max(1,Math.min(after-1,diff(activeEnd,add(last,h.min)))),
    max:Math.min(limit,Math.max(after+1,diff(activeEnd,add(last,h.max)))),
    count:h.count,personal:true,source:'cycle',owners};
}
function pillBleedEstimate(){
  const owners=new Map();
  if(S.mode==='pill'&&P().inactive>0){
    for(const e of episodes()){
      if(e.start>today()||e.max<2)continue;
      const q=withdrawalOwner(e.start);
      if(!q||owners.has(q.start))continue;
      const offset=diff(add(q.start,P().active-1),e.start);
      if(offset>=1&&offset<=P().inactive+5)owners.set(q.start,offset);
    }
  }
  const offsets=[...owners.values()].slice(-6).sort((a,b)=>a-b);
  const fallback=Math.max(1,Math.min(6,Number(C().after)||2));
  if(!offsets.length)return importedBleedEstimate(owners)||
    {after:fallback,min:fallback,max:fallback,count:0,personal:false,owners};
  const m=Math.floor(offsets.length/2);
  const after=offsets.length%2?offsets[m]:Math.round((offsets[m-1]+offsets[m])/2);
  // Even one known withdrawal onset is more relevant than the generic setting.
  // A single observation is not a precise prediction: show a small range.
  const min=offsets.length===1?Math.max(1,after-1):offsets[0];
  const max=offsets.length===1?Math.min(P().inactive+5,after+1):offsets[offsets.length-1];
  return {after,min,max,count:offsets.length,personal:true,source:'withdrawal',owners};
}
function pillBleedDates(q,estimate){
  if(!q||q.skipped||P().inactive<1)return null;
  const rest=packInfo(add(q.start,P().active));
  if(!rest||rest.start!==q.start||rest.active)return null;
  const last=add(q.start,P().active-1);
  return {owner:q.start,date:add(last,estimate.after),from:add(last,estimate.min),to:add(last,estimate.max),end:q.end};
}
function pillBleedCandidates(k,estimate){
  const pi=packInfo(k);
  if(!pi)return [];
  return [pi,packInfo(add(pi.start,-1))].map(q=>pillBleedDates(q,estimate)).filter(Boolean);
}
function pillBleedWindow(k,estimate=pillBleedEstimate()){
  return pillBleedCandidates(k,estimate).find(x=>{
    const d=diff(x.date,k);
    return !estimate.owners.has(x.owner)&&d>=0&&d<C().dur;
  })||null;
}
function predBleed(k,estimate){
  if(S.mode==='pill')return !!pillBleedWindow(k,estimate);

  const n=natural();if(!n.next)return false;
  const d=diff(n.next,k);
  return d>=0&&n.avg>0&&d%n.avg<n.len;
}
function nextPack(k){const pi=packInfo(k);return pi?add(pi.end,1):null}
function nextBleedStart(k,estimate){
  if(S.mode!=='pill'){
    const n=natural();
    if(!n.next)return null;
    return k<=n.next||(n.pending&&k<=n.windowEnd)?n.next:add(n.next,Math.ceil(diff(n.next,k)/n.avg)*n.avg);
  }
  estimate=estimate||pillBleedEstimate();
  for(let i=0;i<70;i++){
    const x=add(k,i);
    const match=pillBleedCandidates(x,estimate).find(q=>q.date===x&&!estimate.owners.has(q.owner));
    if(match)return x;
  }
  return null;
}
function pillHeroForecast(t){
  if(P().inactive<1)return null;
  const estimate=pillBleedEstimate();
  const candidates=pillBleedCandidates(t,estimate).filter(x=>!estimate.owners.has(x.owner));
  // Do not jump to the next pack just because the estimated onset has passed.
  const current=candidates.filter(x=>x.from<=t&&(t<=x.to||t<=x.end||t<=add(x.date,Math.max(0,C().dur-1))))
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
  const next=nextBleedStart(t,estimate);
  const forecast=current||(next&&pillBleedCandidates(next,estimate).find(x=>x.date===next&&!estimate.owners.has(x.owner)));
  return forecast?{...forecast,estimate}:null;
}
function missedActive(){
  // пропущенные активные таблетки в текущей и прошлой пачке (до вчера), не раньше первой пачки
  const t=today(),out=[];
  for(let i=1;i<=35;i++){const k=add(t,-i);if(S.since&&k<S.since)break;const pi=packInfo(k);if(!pi)break;if(pi.active&&!S.taken[k])out.push(k)}
  return out.reverse();
}

/* ---------- эпизоды кровотечений ---------- */
function episodes(){
  const ks=Object.keys(S.days).filter(k=>(S.days[k].flow||0)>0).sort();
  const eps=[];let cur=null;
  for(const k of ks){
    if(cur&&diff(cur.end,k)<=1){cur.end=k;cur.max=Math.max(cur.max,S.days[k].flow);cur.n++}
    else{cur={start:k,end:k,max:S.days[k].flow,n:1};eps.push(cur)}
  }
  eps.forEach(e=>{
    if(S.mode==='pill'){const pi=packInfo(e.start);
      if(!pi)e.kind='';
      else if(!pi.active||pi.day<=5)e.kind='отмены';
      else e.kind='прорывное';
    }
  });
  return eps;
}
function natural(){
  const st=episodes().filter(e=>e.max>=2&&e.start<=today()).map(e=>e.start);
  const h=cycleHistory(st),hist=h?.avg??null;
  const personal=!!(C().auto&&h);
  const avg=personal?hist:C().len;
  const lastStart=st[st.length-1]||null;
  const expected=lastStart?add(lastStart,avg):null;
  // A calendar estimate is anchored to the last recorded start. Once that
  // date has passed without a new recorded start, do not invent missed
  // cycles or roll the anchor forward just to produce a future date.
  // The estimate can still be within its existing predicted duration or
  // observed range. Only invalidate it once that window is over.
  const windowEnd=expected?add(lastStart,Math.max(avg+C().dur-1,personal?h.max:avg)):null;
  const stale=!!windowEnd&&windowEnd<today();
  const pending=!!expected&&expected<today()&&!stale;
  return{avg,len:C().dur,next:stale?null:expected,expected,windowEnd,stale,pending,lastStart,count:h?.count||0,hist,personal};
}
function starts(){return episodes().filter(e=>e.max>=2).map(e=>e.start)}
let _st=null;
function cycleDay(k,st){st=st||starts();let s=null;for(const x of st){if(x<=k)s=x;else break}return s?diff(s,k)+1:null}
function shownCycleDay(k,st){
  const day=cycleDay(k,st);
  if(S.mode!=='natural'||!day)return day;
  // A later observed start bounds a historical cycle, even if it was longer
  // than the current average. Only suppress unbounded days past the estimate.
  const bounded=(st||starts()).some(start=>start>k&&start<=today());
  return bounded||day<=natural().avg||episodes().some(e=>e.max>=2&&e.start<=k&&e.end>=k)?day:null;
}
function naturalNotice(n=natural()){
  if(n.stale)return 'Расчётная дата '+fmt(n.expected)+' уже прошла. Последнее начало: '+fmt(n.lastStart)+' '+parse(n.lastStart).getFullYear()+'. Уточните отметки.';
  if(n.pending)return 'Расчётная дата '+fmt(n.expected)+' прошла, окно до '+fmt(n.windowEnd)+'. Отметьте фактическое начало.';
  return 'Отметьте начало месячных, чтобы появился прогноз.';
}
function naturalBasis(n){return n.personal?'по истории цикла':n.count?'по настройкам':'по настройкам · мало истории'}
function curPeriod(t){
  const eps=episodes();const e=eps[eps.length-1];
  if(!e||S.ended[e.start])return e&&e.start<=t&&e.end>=t?{e,today:true,day:diff(e.start,t)+1,closed:true}:null;
  if(e.start<=t&&e.end>=t)return{e,today:true,day:diff(e.start,t)+1};
  if(e.end===add(t,-1)&&diff(e.start,t)<C().dur+4)return{e,today:false,day:diff(e.start,t)+1};
  return null;
}

function hero(t){
  const cp=curPeriod(t),D=(n)=>n+' '+plural(n,'день','дня','дней');
  const day=shownCycleDay(t);
  let h=`<div class="hero"><div class="hero-cycle">День цикла <b class="cycle-dial">${day||'—'}</b></div><div class="hk">Месячные</div>`;
  if(cp&&cp.today){
    const next=nextBleedStart(add(cp.e.end,1));
    const left=C().dur-cp.day;
    h+=`<div class="hb">${cp.day}-й день</div><div class="hs">${cp.closed?'Сегодня последний день':next&&next>t?shortDate(next)+' · след. менст.':left>0?'по плану ещё ~'+D(left):'по плану уже должны заканчиваться'}</div>`;
    h+=cp.closed?`<div class="row hbtn"><button class="btn" data-reopen>Нет, ещё идут</button></div>`:`<div class="row hbtn"><button class="btn main" data-end>Завершить месячные</button></div>`;
    h+=`<button type="button" class="btn period-remove" data-cancel>Убрать отметки месячных</button>`;
  }else if(cp){
    h+=`<div class="hb">${cp.day}-й день?</div><div class="hs">Вчера были. Сегодня ещё идут?</div><div class="row hbtn"><button class="btn main sm2" data-cont>Да, идут</button><button class="btn" data-end>Нет, закончились</button></div><button type="button" class="btn period-remove" data-cancel>Убрать отметки месячных</button>`;
  }else{
    const n=S.mode==='natural'?natural():null;
    const ns=nextBleedStart(t);
    const pf=S.mode==='pill'?pillHeroForecast(t):null;
    if(n?.stale||n?.pending)h+=`<div class="hb">Уточни даты</div><div class="hs">${naturalNotice(n)}</div>`;
    else if(pf){
      const d=diff(t,pf.date),pi=packInfo(t);
      const status=d===0?'сегодня':d===1?'завтра':d>1?'через '+D(d):'на '+D(-d)+' позже';
      const range=pf.from!==pf.to?' · '+fmtShort(pf.from)+'–'+fmtShort(pf.to):'';
      const basis=pf.estimate.source==='cycle'?'по истории цикла':pf.estimate.personal?'по истории':'по настройкам';
      h+=`<div class="hb">${status}</div><div class="hs">~ ${fmtW(pf.date)}${range}<br>${basis}${pi&&pi.skipped?' · пачка без '+(P().type==='placebo'?'плацебо':'перерыва'):''}</div>`;
    }
    else if(S.mode!=='pill'&&predBleed(t))h+=`<div class="hb">сегодня</div><div class="hs">~ ${fmtW(n.next)}${'<br>'+naturalBasis(n)}</div>`;
    else if(ns){const d=diff(t,ns);const pi=S.mode==='pill'?packInfo(t):null;h+=`<div class="hb">${d===1?'завтра':'через '+D(d)}</div><div class="hs">~ ${fmtW(ns)}${n?'<br>'+naturalBasis(n):''}${pi&&pi.skipped?' · пачка без '+(P().type==='placebo'?'плацебо':'перерыва'):''}</div>`}
    else if(S.mode==='pill'&&P().inactive<1)h+=`<div class="hb">Нет календарного прогноза</div><div class="hs">расписание без перерыва</div>`;
    else h+=`<div class="hb">Нет прогноза</div><div class="hs">Отметьте начало, когда начнутся месячные</div>`;
    h+=`<div class="period-start-actions"><button type="button" class="btn main sm2" data-start aria-describedby="period-start-hint">Начало месячных</button><p id="period-start-hint">${periodLength()===1?'Отметим только сегодня':'Отметим сегодня и ещё '+D(periodLength()-1)}</p><button type="button" class="btn period-date" data-start-other>${icon('calendar')} Выбрать дату</button></div>`;
  }
  return h+'</div>';
}

/* ---------- рендер ---------- */
let tab='today';
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function ringSVG(pi){
  const len=pi.len,R=104,cx=120,cy=120,gap=len>30?0.6:1.6;
  let s='';const per=360/len;
  for(let i=0;i<len;i++){
    const k=add(pi.start,i),d=i+1,act=d<=P().active;
    const a0=(i*per+gap/2-90)*Math.PI/180,a1=((i+1)*per-gap/2-90)*Math.PI/180;
    const x0=cx+R*Math.cos(a0),y0=cy+R*Math.sin(a0),x1=cx+R*Math.cos(a1),y1=cy+R*Math.sin(a1);
    let col;const t=today();
    if(!act)col=S.taken[k]?'#7a6575':'#3a2f3a';
    else if(S.taken[k])col='url(#g)';
    else if(k<t&&!(S.since&&k<S.since))col='#ff5a6a';
    else col='#4a2c44';
    const w=k===t?20:14;
    s+=`<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="butt"/>`;
    if(k===t)s+=`<circle cx="${(cx+(R+18)*Math.cos((a0+a1)/2)).toFixed(1)}" cy="${(cy+(R+18)*Math.sin((a0+a1)/2)).toFixed(1)}" r="3.5" fill="#fff"/>`;
  }
  return `<svg viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ff6fa8"/><stop offset="1" stop-color="#8e4fd6"/></linearGradient></defs>${s}</svg>`;
}

function todayView(){
  const t=today();let h='';
  // The dashboard starts with the cycle overview; alerts remain visible below.
  if(S.mode==='pill'){
    const pi=packInfo(t);
    if(!pi)return dashboard(t,`<div class="card pill-today"><div><strong>${esc(P().name)}</strong><small>Пачка ещё не начата</small></div><button class="btn" id="newpack">Начала пачку сегодня</button></div>`,apkNote()+softAlerts(t));
    const miss=missedActive();
    if(miss.length)h+=`<button type="button" class="btn miss-check" id="miss-check">Проверить ${miss.length} ${plural(miss.length,'дату','даты','дат')}</button>`;
    const hrs=(new Date()-schedAt(t))/36e5;
    if(pi.active&&!S.taken[t]){
      if(hrs>=12)h+=`<div class="alert bad"><b>Приём не отмечен (прошло 12 ч или больше)</b>Сверяйся с инструкцией своего препарата, при необходимости обратись к врачу или фармацевту.<div class="row"><button class="btn small" data-help="miss">Что делать</button></div></div>`;
      else if(hrs>=0)h+=`<div class="alert warn"><b>Напоминание о приёме 💊</b>Время приёма было в ${P().time}. Отметь приём по факту.</div>`;
    }
    if(P().stock!==null&&P().stock<=0&&diff(t,pi.end)<=7)h+=`<div class="alert info"><b>Запас пачек закончился</b>Новая пачка нужна ${fmt(add(pi.end,1))}. Пора докупить ${esc(P().name)}.</div>`;
    const breakChoice=pi.active&&!pi.skipped&&P().inactive>0&&pi.day>=P().active-1&&!(S.brk||{})[pi.start];
    if(breakChoice){
      const nxt=P().type==='placebo'?'плацебо':'перерыв';
      h+=`<div class="alert info"><b>${pi.day===P().active?'Сегодня':'Завтра'} последняя активная таблетка</b>Дальше: ${nxt}. Отрази уже выбранную схему. Меняются календарь и напоминания.<div class="row"><button class="btn small" data-brk="${pi.start}">По обычной схеме</button><button class="btn small" data-skip="${pi.start}">Пропустить ${nxt}</button></div></div>`;
    }
    return dashboard(t,pillToday(pi,t,breakChoice),h+(typeof blisterMaybeOfferNewPack==='function'?blisterMaybeOfferNewPack(pi,t):'')+apkNote()+softAlerts(t));
  }
  return dashboard(t,'',apkNote()+softAlerts(t));
}

function pillToday(pi,t,breakChoice){
  const taken=S.taken[t];
  const rest=!pi.active&&P().type==='break';
  const phase=pi.active?'Активная':rest?'Перерыв':'Плацебо';
  const line=`${rest?'День схемы':'Таблетка'} ${pi.day} из ${pi.len} · ${phase}`;
  const state=rest?'Без таблетки':taken?'Принята':'Приём не отмечен';
  const timeLine=rest?'Сегодня без таблетки':`По плану в ${P().time}`;
  const hasBlister=typeof blisterGet==='function'&&!!blisterGet();
  return `<section class="card pill-card${hasBlister?' has-blister':''}" aria-label="Таблетка сегодня">
    <div class="pill-today"><div class="pill-today-main">${icon('pill')} <strong>${esc(P().name)}</strong>
      <div class="pill-line"><small>${esc(line)}</small></div>
      <small class="pill-time">${esc(timeLine)}${taken&&!rest?` · ${takenClock(taken)?'принято в '+takenClock(taken):'принято, время неизвестно'}`:''}</small>
      <b class="pill-state">${esc(state)}</b>
    </div>${rest?'':taken?`<button class="btn pill-undo" data-unmark="${t}">✓ Снять отметку</button>`:`<button class="btn main" data-mark="${t}">Выпила сегодня</button>`}</div>
    ${hasBlister?blisterBlock(pi,t):''}
    ${disclosure('pill-details','О пачке',`
      ${breakChoice?'':packSkipCtrl(pi,t)}
      ${hasBlister?blisterActions():typeof blisterBlock==='function'?blisterBlock(pi,t):''}
      ${typeof blisterGet==='function'&&blisterGet()?'':`<div class="ring-box">
      <div class="ring">${ringSVG(pi)}<div class="c"><div class="big">${pi.day}</div><div class="of">день из ${pi.len}</div></div></div>`}
      <div class="minis">
        <div><span>Последняя активная</span><b>${fmtShort(add(pi.start,P().active-1))}</b></div>
        <div><span>Следующая пачка</span><b>${fmtShort(add(pi.end,1))}</b></div>
        ${P().stock!==null?`<div><span>В запасе</span><b>${P().stock}</b></div>`:''}
      </div>`, {open:S.compact===false,inline:true})}
  </section>`;
}

function openMissedCheck(){
  const miss=missedActive();
  if(!miss.length)return;
  sheet(`<h2>Проверить даты</h2><p class="mut sm">За эти дни нет отметки. Это не доказанный пропуск. Если таблетка была, открой день и отметь по факту. Время прошлого приёма само не подставляется.</p>
    ${miss.map(k=>`<button type="button" class="btn miss-day" data-day="${k}">${fmt(k)} · день ${packInfo(k).day}</button>`).join('')}
    <button class="btn small" data-help="miss" style="margin-top:10px">Что делать, если приём пропущен</button>`,(sh,close)=>{
    sh.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{close();openDay(b.dataset.day)});
    const help=sh.querySelector('[data-help="miss"]');if(help)help.onclick=()=>{close();openHelp('miss')};
  });
}

function cycStats(){
  const eps=episodes().filter(e=>e.max>=2);
  const rows=eps.map((e,i)=>({e,cyc:i+1<eps.length?diff(e.start,eps[i+1].start):null}));
  const last=rows.filter(r=>r.cyc&&r.cyc>=15&&r.cyc<=60).slice(-6);
  const done=rows.filter(r=>r.e.end<today()||S.ended[r.e.start]).slice(-6);
  return{rows,avgC:last.length?Math.round(last.reduce((a,r)=>a+r.cyc,0)/last.length):null,avgP:done.length?Math.round(done.reduce((a,r)=>a+r.e.n,0)/done.length):null,nC:last.length};
}
function statsView(){
  const cs=cycStats(), current=S.mode==='pill'&&!curPeriod(today())?pillHeroForecast(today()):null,n=S.mode==='natural'?natural():null;
  const next=n?(n.next?{k:n.next}:null):current?{k:current.date}:forecast(1).find(event=>event.t==='p');
  const duration=n=>n+' '+plural(n,'день','дня','дней');
  const emptyHint=S.mode==='natural'
    ?(n?.next||n?.stale||n?.pending?'':'Отметьте начало месячных, чтобы появились прогноз и средние.')
    :(!cs.avgC&&!cs.avgP?'Отметьте кровотечение в перерыве, чтобы появились средние.':'');
  return `<section class="card cycle-summary"><h2>Мой цикл</h2>
    <div class="stat">
      <div><span>Средняя длина цикла</span><b>${cs.avgC?duration(cs.avgC):'Мало данных'}</b></div>
      <div><span>Средняя длительность месячных</span><b>${cs.avgP?duration(cs.avgP):'Мало данных'}</b></div>
    </div>
    <div class="forecast-summary"><span>Ближайший прогноз</span><strong>${next?`Месячные около ${fmt(next.k)}`:'Пока нет прогноза'}</strong>${(n?.stale||n?.pending)?`<small>${naturalNotice(n)}</small>`:n?.next?`<small>${naturalBasis(n)}</small>`:emptyHint?`<small>${emptyHint}</small>`:''}</div>
    <button class="btn full" id="exp2">Отчёт для врача</button>
  </section>`+forecastCard()+chronologyCard(cs.rows)+notesCard()+
    disclosure('stats-extra','Дополнительная аналитика',analysisDetails());
}
function analysisWeek(date,kind='period'){
  const d=parse(date);
  const monday=add(date,-((d.getDay()+6)%7));
  const week=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const cells=week.map((day,i)=>{
    const k=add(monday,i),selected=k===date;
    const number=Number(k.slice(8,10));
    const month=k.slice(5,7)!==date.slice(5,7);
    return `<button type="button" class="analysis-week-day${selected?' is-selected':''}${month?' other-month':''}" data-week-day="${k}" aria-label="${day}, ${fmt(k)}${selected?', дата события':''}" aria-current="${selected?'date':'false'}"><span class="analysis-week-label">${day}</span><strong>${number}</strong></button>`;
  }).join('');
  return `<div class="analysis-week ${kind==='pill'?'analysis-week-pill':'analysis-week-period'}" role="group" aria-label="Неделя события: ${fmt(date)}"><div class="analysis-week-days">${cells}</div><span class="analysis-week-month">${fmt(date)} ${parse(date).getFullYear()}</span></div>`;
}
function openAnalysisWeekDay(k){
  periodPick=null;
  calSel=null;
  calFocus=k;
  calM=k.slice(0,7);
  changeTab('cal');
  if(tab==='cal')renderCalendar();
}
function chronologyCard(records){
  const rows=records.slice().reverse();
  const items=rows.map(({e,cyc})=>{
    const pads=padsOf(e);
    return `<div class="analysis-week-event"><div class="analysis-week-event-head"><b>${fmt(e.start)} ${parse(e.start).getFullYear()}</b><span class="mut">${cyc?cyc+' д. цикл':e.end>=today()&&!S.ended[e.start]?'Текущий':''}</span></div>
      ${analysisWeek(e.start,'period')}
      <div class="analysis-week-caption">${e.kind==='прорывное'?'<span class="tag br">вне перерыва</span>':''}${e.n} ${plural(e.n,'день','дня','дней')}${pads?' · '+pads+' шт.':''}</div></div>`;
  });
  const empty=S.mode==='natural'?'Отметьте месячные, чтобы здесь появилась история циклов.':'Отметьте кровотечение, чтобы здесь появилась история.';
  return disclosure('stats-history','Хронология', items.length?previewList('history',items,3):`<p class="empty-note">${empty}</p>`);
}
function diaryLabel(d){
  if(d.note)return d.note;
  return [...(d.sym||[]),d.mood].filter(Boolean).join(' · ');
}
function notesCard(){
  const notes=Object.entries(S.days).filter(([,d])=>d.note||d.mood||(d.sym&&d.sym.length)).sort().reverse();
  const items=notes.map(([k,d],i)=>`<button class="ep nt" data-i="${i}" data-q="${esc(((d.note||'')+' '+(d.sym||[]).join(' ')+' '+(d.mood||'')).toLowerCase())}" data-day="${k}"><b>${fmt(k)} ${parse(k).getFullYear()}</b><span>${esc(diaryLabel(d))}</span></button>`);
  const empty=S.mode==='natural'?'Пока нет записей. Добавьте месячные, симптомы или настроение.':'Пока нет записей. Добавьте симптомы, настроение или заметку.';
  return disclosure('stats-notes','Дневник',items.length?`<label class="note-search">Поиск по дневнику<input id="nsearch" type="search" value="${esc(notesQuery)}" placeholder="Заметка, симптом или настроение"></label>
    ${items.length>3?`<button class="btn small" id="more-notes" aria-controls="note-results" aria-expanded="${notesExpanded}">${notesExpanded?'Свернуть список':'Все записи ('+items.length+')'}</button>`:''}
    <div class="notes-list" id="note-results">${items.join('')}</div>
    <p id="nnone" class="empty-note" role="status" hidden>Записей не найдено.</p>`
    :`<p class="empty-note">${empty}</p>`);
}
let notesQuery='';
let notesExpanded=false;

function analysisDetails(){
  let h='';
  if(S.mode==='pill'){
    const t=today();let exp=0,ok=0,late=0;
    const from=add(t,-L()*3);
    for(let k=from;k<t;k=add(k,1)){if(S.since&&k<S.since)continue;const pi=packInfo(k);if(!pi||!pi.active)continue;exp++;if(S.taken[k]){ok++;if(lateH(k)>=12)late++}}
    const br=episodes().filter(e=>e.kind==='прорывное'&&e.start>=add(t,-120));
    if(exp)h+=`<div class="card"><h3>Таблетки · последние 3 пачки</h3><div class="stat">
      <div><b>${Math.round(ok/exp*100)}%</b><span>активных с отметкой</span></div>
      <div><b>${exp-ok}</b><span>без отметки приёма</span></div>
      <div><b>${late}</b><span>отметок позже плана на 12 ч и более</span></div>
      <div><b>${br.length}</b><span>эпизодов вне перерыва за 4 мес</span></div></div></div>`;
  }
  h+=symMap()+medsCard();
  // вес
  const ws=Object.entries(S.days).filter(([k,d])=>d.w>0).sort();
  if(ws.length){const [lk,ld]=ws[ws.length-1];const prev=ws.length>1?ws[ws.length-2][1].w:null;
    h+=`<div class="card"><h3>Вес</h3><div class="row" style="justify-content:space-between"><div><b style="font-size:26px">${ld.w} кг</b><div class="mut sm">${fmt(lk)} ${parse(lk).getFullYear()}</div></div>${prev!==null?`<div class="mut">${ld.w-prev>0?'+':''}${(Math.round((ld.w-prev)*10)/10)} кг к прошлому</div>`:''}</div>${ws.length>2?spark(ws.slice(-20).map(x=>x[1].w)):''}</div>`}
  const cnt={};Object.values(S.days).forEach(d=>(d.sym||[]).forEach(s=>cnt[s]=(cnt[s]||0)+1));
  const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,6);
  if(top.length)h+=`<div class="card"><h3>Чаще всего</h3>${top.map(([s,c])=>`<div class="kv"><span class="k">${esc(s)}</span><span class="v">${c} ${plural(c,'раз','раза','раз')}</span></div>`).join('')}</div>`;
  if(!h)h=`<p class="empty-note">${S.mode==='pill'?'Когда появятся записи о самочувствии или приёме таблеток, здесь будут дополнительные показатели.':'Когда появятся симптомы или другие записи дня, здесь будут дополнительные показатели.'}</p>`;
  return h;
}
function softAlerts(t){
  let h='';const D=S.dism||{};
  // за 1-2 дня до месячных
  if(!curPeriod(t)){const ns=nextBleedStart(t);if(ns){const d=diff(t,ns);if(d>=1&&d<=2&&!D['pre'+ns])h+=`<div class="alert info"><b>${d===1?'Завтра':'Через 2 дня'} могут начаться месячные 🩸</b>Проверь запас средств гигиены.<div class="row"><button class="btn small" data-dism="pre${ns}">Ок</button></div></div>`}}
  // прорывные повторяются
  if(S.mode==='pill'){const from=add(t,-L()*3);const packs=new Set(episodes().filter(e=>e.kind==='прорывное'&&e.start>=from).map(e=>(packInfo(e.start)||{}).start));
    const kk='br'+t.slice(0,7);if(packs.size>=2&&!D[kk])h+=`<div class="alert warn"><b>Повторяются отметки кровотечения вне перерыва</b>Отметки кровотечения вне перерыва были в ${packs.size} из 3 последних пачек. Можно обсудить записи с гинекологом — сводка в «Анализе».<div class="row"><button class="btn small" data-dism="${kk}">Понятно</button></div></div>`}
  // год без гинеколога
  const gv=(S.visits||[]).filter(v=>v.type==='Гинеколог').map(v=>v.date).sort().pop();
  const vk='vis'+t.slice(0,7);if(gv&&diff(gv,t)>=365&&!D[vk])h+=`<div class="alert info"><b>Год с последнего визита к гинекологу</b>Последний раз - ${fmt(gv)} ${parse(gv).getFullYear()}. Пора записаться 🩺 (по ДМС, если есть).<div class="row"><button class="btn small" data-dism="${vk}">Напомнить в следующем месяце</button></div></div>`;
  return h;
}
function symMap(){
  const st=starts();if(st.length<2)return '';
  const rows={},N=35;
  for(const [k,d] of Object.entries(S.days)){const cd=cycleDay(k,st);if(!cd||cd>N)continue;
    const items=[...(d.sym||[]),...((d.meds||[]).length?['💊 обезболивающее']:[]),...(d.mood&&/грус|зло|трев/.test(d.mood)?[d.mood]:[])];
    items.forEach(x=>{rows[x]=rows[x]||new Array(N).fill(0);rows[x][cd-1]++})}
  const list=Object.entries(rows).filter(([,a])=>a.reduce((x,y)=>x+y,0)>=2).sort((a,b)=>b[1].reduce((x,y)=>x+y,0)-a[1].reduce((x,y)=>x+y,0)).slice(0,8);
  if(!list.length)return `<div class="card"><h3>🗺️ Карта самочувствия по дням цикла</h3><div class="dim sm">Появится, когда симптомы будут отмечены хотя бы пару раз.</div></div>`;
  const mx=Math.max(...list.flatMap(([,a])=>a));
  let h=`<div class="card"><h3>🗺️ Карта самочувствия по дням цикла</h3><div class="hm">`;
  list.forEach(([n,a])=>{h+=`<div class="hml">${esc(n)}</div><div class="hmr">${a.map((v,i)=>`<i style="opacity:${v?0.25+0.75*v/mx:1};background:${v?'var(--rose)':'#ffffff0d'}" title="день ${i+1}: ${v}"></i>`).join('')}</div>`});
  h+=`<div></div><div class="hmx"><span>1</span><span>7</span><span>14</span><span>21</span><span>28</span><span>35</span></div></div><div class="dim sm" style="margin-top:6px">Чем ярче клетка, тем чаще это было в этот день цикла. День 1 - первый день месячных.</div></div>`;
  return h;
}
function medsCard(){
  const from=add(today(),-92),list=[];
  for(const [k,d] of Object.entries(S.days))if(k>=from)(d.meds||[]).forEach(m=>list.push({k,...m}));
  const pads=episodes().filter(e=>e.start>=add(today(),-200)).map(e=>{let tot=0,mx=0;for(let x=e.start;x<=e.end;x=add(x,1)){const p=(S.days[x]||{}).pads||0;tot+=p;mx=Math.max(mx,p)}return{e,tot,mx}}).filter(x=>x.tot);
  if(!list.length&&!pads.length)return '';
  let h=`<div class="card"><h3>💊 Обезболивающее и средства</h3>`;
  if(list.length){const c={};list.forEach(m=>c[m.n]=(c[m.n]||0)+1);h+=`<div class="kv"><span class="k">обезболивающее за 3 мес</span><span class="v">${list.length} ${plural(list.length,'раз','раза','раз')}</span></div>`+Object.entries(c).map(([n,v])=>`<div class="kv"><span class="k">· ${esc(n)}</span><span class="v">${v}</span></div>`).join('')}
  if(pads.length)h+=pads.slice(-4).reverse().map(x=>`<div class="kv"><span class="k">месячные с ${fmtShort(x.e.start)}</span><span class="v">${x.tot} шт., до ${x.mx} в день</span></div>`).join('');
  return h+`</div>`;
}
const VTYPES=['Гинеколог','УЗИ','Анализы','Маммолог','Другое'];
function visitsCard(){
  const vs=(S.visits||[]).map((v,i)=>({v,i})).sort((a,b)=>a.v.date<b.v.date?1:-1);
  let h=`<div class="card care-card"><h3>${icon('care')} Врачи и анализы</h3>`;
  if(!vs.length)h+=`<div class="dim sm">Добавь последний визит к гинекологу - через год Луна напомнит записаться.</div>`;
  h+=previewList('visits',vs.map(({v,i})=>`<div class="ep"><button type="button" class="care-open" data-vedit="${esc(v.id||'')}">${`<b>${fmtShort(v.date)}.${String(parse(v.date).getFullYear()).slice(2)}</b> ${esc(v.type)}${v.note?`<div class="mut sm">${esc(v.note)}</div>`:''}`}</button><button class="linkbtn" style="margin:0" data-vdel="${i}" aria-label="Удалить визит">✕</button></div>`),3);
  return h+`<button class="btn small full" data-vadd style="margin-top:10px">+ Добавить визит</button></div>`;
}
function openVisit(id){
  const existing=id?(S.visits||[]).find(v=>v&&v.id===id):null;
  const slot=existing?existing.id:'new';
  const draft=draftRead('visit',slot);
  const start=draft||(existing?{type:existing.type,date:existing.date,note:existing.note||''}:{type:VTYPES[0],date:today(),note:''});
  const baseline=JSON.stringify(existing?{type:existing.type||VTYPES[0],date:existing.date||today(),note:existing.note||''}:{type:VTYPES[0],date:today(),note:''});
  const read=sh=>({type:sh.dataset.vt||start.type,date:sh.querySelector('#vd').value,note:sh.querySelector('#vn').value});
  let persist=()=>{}, onHide=()=>{};
  sheet(`<h2>${existing?'Визит':'Визит или анализ'}</h2><div class="chips" id="vt">${VTYPES.map(x=>`<button class="chip ${start.type===x?'on':''}" data-vt="${x}">${x}</button>`).join('')}</div>
  <label class="f" for="vd">Дата визита</label><input id="vd" type="date" value="${esc(start.date||today())}">
  <label class="f" for="vn">Заметка</label><textarea id="vn" placeholder="что сказали, назначения, результаты">${esc(start.note||'')}</textarea>
  <button class="btn main" id="ok" style="margin-top:16px">${existing?'Сохранить':'Добавить'}</button>
  ${existing?'<button class="btn full" id="vdel" style="margin-top:8px">Удалить визит</button>':''}`,(sh,close)=>{
    let tp=start.type||VTYPES[0], saved=false;
    sh.dataset.vt=tp;
    persist=()=>draftWrite({kind:'visit',id:slot,...read(sh)});
    sh.querySelectorAll('[data-vt]').forEach(b=>b.onclick=()=>{tp=b.dataset.vt;sh.dataset.vt=tp;sh.querySelectorAll('[data-vt]').forEach(x=>x.classList.toggle('on',x===b));persist()});
    sh.querySelector('#vd').oninput=persist;sh.querySelector('#vn').oninput=persist;
    onHide=()=>{if(document.hidden)persist()};
    document.addEventListener('visibilitychange',onHide);window.addEventListener('pagehide',persist);
    sh.querySelector('#ok').onclick=()=>{
      if(saved)return;
      const d=sh.querySelector('#vd').value;if(!d){toast('Выбери дату');return}
      saved=true;
      const note=sh.querySelector('#vn').value.trim();
      if(!commitS(()=>{
        S.visits=S.visits||[];
        if(existing){const cur=S.visits.find(v=>v&&v.id===existing.id);if(cur){cur.date=d;cur.type=tp;cur.note=note}}
        else S.visits.push({id:storeNewId(),date:d,type:tp,note});
      })){saved=false;return}
      draftClear('visit',slot);close(true);toast(existing?'Сохранено':'Добавлено');
    };
    const del=sh.querySelector('#vdel');
    if(del)del.onclick=()=>confirmChange('Удалить визит?','Запись исчезнет из дневника. Это можно отменить, пока не закроешь сообщение.',()=>{
      if(!commitS(()=>{const i=S.visits.findIndex(v=>v&&v.id===existing.id);if(i>=0){storeForget('visits',S.visits[i]);S.visits.splice(i,1)}}))return;
      draftClear('visit',slot);close(true);toast('Визит удалён');
    });
  },{isDirty:()=>{
    const sh=document.querySelector('.sheet-bg .sheet');
    if(!sh||!sh.querySelector('#vn'))return false;
    return JSON.stringify(read(sh))!==baseline;
  },onDiscard:()=>draftClear('visit',slot),onClose:()=>{
    document.removeEventListener('visibilitychange',onHide);window.removeEventListener('pagehide',persist);
  }});
}

function bleedOwner(k){
  return S.mode==='pill'?pillBleedWindow(k)?.owner||null:null;
}
function forecast(n){
  if(S.mode==='natural'){
    const cycle=natural();
    if(!cycle.next)return [];
    return Array.from({length:n},(_,i)=>({t:'p',k:add(cycle.next,i*cycle.avg)})).filter(e=>e.k<=add(today(),300));
  }
  const out=[],t=today(),end=add(t,300),estimate=S.mode==='pill'?pillBleedEstimate():null;let prev=predBleed(add(t,-1),estimate),cnt=0;
  for(let k=t;k<=end&&cnt<n;k=add(k,1)){
    const pb=predBleed(k,estimate);
    const start=estimate?pillBleedCandidates(k,estimate).some(x=>x.date===k&&!estimate.owners.has(x.owner)):pb&&!prev;
    if(start){out.push({t:'p',k});cnt++}prev=pb;
    if(S.mode==='pill'&&k>t){const pi=packInfo(k);if(pi&&pi.day===1)out.push({t:'n',k,sk:pi.skipped})}
  }
  return out;
}
function forecastCard(){
  const events=forecast(6).map(event=>`<div class="analysis-week-event"><div class="analysis-week-event-head"><b>${event.t==='p'?'Прогноз месячных':'Начало пачки'}</b><span class="mut">${fmtW(event.k)}</span></div>
    ${analysisWeek(event.k,event.t==='p'?'period':'pill')}
    <div class="analysis-week-caption">${event.t==='p'?`Около ${C().dur} д.`:`Начало новой пачки${event.sk?' без перерыва':''}`}</div></div>`);
  return disclosure('stats-forecast','Вперёд',events.length
    ?previewList('forecast',events,3)
    :`<p class="empty-note">${S.mode==='natural'?naturalNotice():'Пока мало данных для прогноза.'}</p>`);
}
function planHits(pl){const d=[];for(let k=pl.from;k<=pl.to;k=add(k,1))if(predBleed(k)||((S.days[k]||{}).flow>1))d.push(k);return d}
function plansCard(){
  const pls=(S.plans||[]).map((p,i)=>({p,i})).filter(x=>x.p.to>=today()).sort((a,b)=>a.p.from<b.p.from?-1:1);
  let h=`<div class="card care-card"><h3>${icon('calendar')} Важные даты</h3>`;
  if(!pls.length)h+=`<div class="dim sm">Добавьте даты, чтобы сравнить их с прогнозом месячных.</div>`;
  pls.forEach(({p,i})=>{
    const hits=planHits(p);
    h+=`<div class="plan-it"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><button type="button" class="care-open" data-pedit="${esc(p.id||'')}"><b>${esc(p.name||'Важные даты')}</b><div class="mut sm">${fmt(p.from)}${p.to!==p.from?' - '+fmt(p.to):''}</div></button><button class="linkbtn" style="margin:0" data-plan-del="${i}">удалить</button></div>`;
    if(!hits.length)h+=S.mode==='natural'&&!natural().next?`<div class="dim sm">Пока нет прогноза для сравнения дат.</div>`:`<div class="sm" style="color:var(--ok);margin-top:6px">По прогнозу пересечения нет</div>`;
    else{
      h+=`<div class="sm" style="color:var(--warn);margin-top:6px">Возможное пересечение с месячными: ${fmtShort(hits[0])}${hits.length>1?' - '+fmtShort(hits[hits.length-1]):''}</div><div class="dim sm">Это примерный прогноз, не факт.${S.mode==='pill'?' Расписание таблеток само не меняется.':''}</div>`;
    }
    h+=`</div>`;
  });
  return h+`<button class="btn small full" data-plan-add style="margin-top:10px">+ Добавить даты</button></div>`;
}
function openPlan(id){
  const t=today();
  const existing=id?(S.plans||[]).find(p=>p&&p.id===id):null;
  const slot=existing?existing.id:'new';
  const draft=draftRead('plan',slot);
  const start=draft||(existing?{name:existing.name||'',from:existing.from,to:existing.to}:{name:'',from:t,to:add(t,6)});
  const baseline=JSON.stringify(existing?{name:existing.name||'',from:existing.from,to:existing.to}:{name:'',from:t,to:add(t,6)});
  const read=sh=>({name:sh.querySelector('#pln').value,from:sh.querySelector('#plf').value,to:sh.querySelector('#plt').value});
  let persist=()=>{}, onHide=()=>{};
  sheet(`<h2>${existing?'Важные даты':'Новые важные даты'}</h2><label class="f" for="pln">Название события</label><input id="pln" placeholder="например: отпуск в Сочи" value="${esc(start.name||'')}">
  <div class="row" style="flex-wrap:nowrap"><div style="flex:1"><label class="f" for="plf">Начало</label><input id="plf" type="date" value="${esc(start.from||t)}"></div><div style="flex:1"><label class="f" for="plt">Конец</label><input id="plt" type="date" value="${esc(start.to||add(t,6))}"></div></div>
  <button class="btn main" id="ok" style="margin-top:16px">${existing?'Сохранить':'Добавить'}</button>
  ${existing?'<button class="btn full" id="pdel" style="margin-top:8px">Удалить даты</button>':''}`,(sh,close)=>{
    let saved=false;
    persist=()=>draftWrite({kind:'plan',id:slot,...read(sh)});
    sh.querySelector('#pln').oninput=persist;sh.querySelector('#plf').oninput=persist;sh.querySelector('#plt').oninput=persist;
    onHide=()=>{if(document.hidden)persist()};
    document.addEventListener('visibilitychange',onHide);window.addEventListener('pagehide',persist);
    sh.querySelector('#ok').onclick=()=>{
      if(saved)return;
      let f=sh.querySelector('#plf').value,to=sh.querySelector('#plt').value||f;if(!f){toast('Выбери даты');return}if(to<f)[f,to]=[to,f];
      saved=true;
      const name=sh.querySelector('#pln').value.trim();
      if(!commitS(()=>{
        S.plans=S.plans||[];
        if(existing){const cur=S.plans.find(p=>p&&p.id===existing.id);if(cur){cur.name=name;cur.from=f;cur.to=to}}
        else S.plans.push({id:storeNewId(),name,from:f,to});
      })){saved=false;return}
      draftClear('plan',slot);close(true);toast(existing?'Сохранено':'Добавлено');
    };
    const del=sh.querySelector('#pdel');
    if(del)del.onclick=()=>confirmChange('Удалить важные даты?','Запись исчезнет из дневника. Это можно отменить, пока не закроешь сообщение.',()=>{
      if(!commitS(()=>{const i=S.plans.findIndex(p=>p&&p.id===existing.id);if(i>=0){storeForget('plans',S.plans[i]);S.plans.splice(i,1)}}))return;
      draftClear('plan',slot);close(true);toast('Даты удалены');
    });
  },{isDirty:()=>{
    const sh=document.querySelector('.sheet-bg .sheet');
    if(!sh||!sh.querySelector('#pln'))return false;
    return JSON.stringify(read(sh))!==baseline;
  },onDiscard:()=>draftClear('plan',slot),onClose:()=>{
    document.removeEventListener('visibilitychange',onHide);window.removeEventListener('pagehide',persist);
  }});
}
function spark(v){const mn=Math.min(...v),mx=Math.max(...v),r=mx-mn||1,W=300,H=50;const pts=v.map((x,i)=>`${(i/(v.length-1)*W).toFixed(1)},${(H-4-(x-mn)/r*(H-8)).toFixed(1)}`).join(' ');return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:50px;margin-top:10px"><polyline points="${pts}" fill="none" stroke="#ff6fa8" stroke-width="2.5" stroke-linejoin="round"/></svg>`}

/* ---------- обработчики ---------- */

/* Period selection is a calendar-first flow. Auto-filled days remain individually editable. */
let periodPick=null;
function periodLength(){return Math.max(1,Math.min(15,Number(C().dur)||5))}
function periodFlow(k){return S.days[k]?.flow||0}
function periodSet(k,flow){
  S.days[k]=S.days[k]||{sym:[],note:''};
  S.days[k].flow=flow;
  if(flow)delete S.days[k].noFlow;
  if(!flow&&typeof clean==='function')clean(k);
}
function periodStartAt(start){
  if(start>today()){toast('Начало месячных можно отметить только за сегодня или раньше');return false}
  S.autoPeriodDays=S.autoPeriodDays||{};
  const count=periodLength();
  for(let i=0;i<count;i++){
    const k=add(start,i);
    if(periodFlow(k)||(k!==start&&S.days[k]?.noFlow===true))continue; // keep manually marked days
    periodSet(k,i===0?3:2);
    S.autoPeriodDays[k]=start;
  }
  delete S.ended[start];
  if(!save())return false;
  toast('Отмечено '+count+' '+plural(count,'день','дня','дней')+' с '+fmt(start));
  return true;
}
function periodEndAt(end){
  const ep=episodes().filter(e=>e.start<=end&&e.end>=end).pop()
    ||episodes().filter(e=>e.start<=end).pop();
  if(!ep){toast('Сначала отметьте начало месячных');return false}
  S.autoPeriodDays=S.autoPeriodDays||{};
  for(const [k,owner] of Object.entries(S.autoPeriodDays)){
    if(owner===ep.start&&k>end){periodSet(k,0);delete S.autoPeriodDays[k]}
  }
  S.ended[ep.start]=true;
  save();
  toast('Последний день: '+fmt(end));
  return true;
}
function periodCalendarMode(mode){
  periodPick=mode;
  calSel=null;
  calFocus=today();
  calM=calFocus.slice(0,7);
  changeTab('cal');
  if(tab==='cal')render();
}

function bindView(){
  const actions = {
    'metric-calendar':()=>changeTab('cal'),
    'metric-care':()=>changeTab('care'),
    'care-pets':()=>openDesign('pets'),
    'care-appearance':()=>openDesign('appearance'),
  };
  for(const [id, action] of Object.entries(actions)){const b=document.getElementById(id);if(b)b.onclick=action;}
  const missCheck=document.getElementById('miss-check');if(missCheck)missCheck.onclick=openMissedCheck;
  document.querySelectorAll('[data-mark]').forEach(b=>b.onclick=()=>markPill(b.dataset.mark));
  document.querySelectorAll('[data-unmark]').forEach(b=>b.onclick=()=>{const k=b.dataset.unmark,old=S.taken[k];delete S.taken[k];save();render();toast('Отметка снята',()=>{S.taken[k]=old;save();render()})});
  if(typeof bindBlister==='function')bindBlister(document);
  const blisterNext=document.getElementById('blister-next');
  if(blisterNext)blisterNext.onclick=()=>confirmBlisterNewPack();
  document.querySelectorAll('[data-help]').forEach(b=>b.onclick=()=>openHelp(b.dataset.help));
  document.querySelectorAll('[data-home-pads]').forEach(b=>b.onclick=()=>{const k=today(),record=S.days[k]||{},before=record.pads||0,next=Math.max(0,Math.min(30,before+Number(b.dataset.homePads)));if(next===before)return;S.days[k]=record;record.pads=next;clean(k);save();document.querySelectorAll('[data-home-pads-count]').forEach(el=>el.textContent=String(next));});
  document.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>openDay(b.dataset.day));
  document.querySelectorAll('[data-week-day]').forEach(b=>b.onclick=()=>openAnalysisWeekDay(b.dataset.weekDay));
  document.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>{if(periodStartAt(today()))render()});
  document.querySelectorAll('[data-start-other]').forEach(b=>b.onclick=()=>periodCalendarMode('start'));
  document.querySelectorAll('[data-cont]').forEach(b=>b.onclick=()=>{const t=today(),y=S.days[add(t,-1)];S.days[t]=S.days[t]||{};S.days[t].flow=y&&y.flow?y.flow:2;save();render()});
  document.querySelectorAll('[data-end]').forEach(b=>b.onclick=()=>periodCalendarMode('end'));
  document.querySelectorAll('[data-reopen]').forEach(b=>b.onclick=()=>{const cp=curPeriod(today());if(cp){delete S.ended[cp.e.start];save();render()}});
  document.querySelectorAll('[data-cancel]').forEach(b=>{let arm=false;b.onclick=()=>{
    const cp=curPeriod(today());if(!cp)return;
    if(!arm){arm=true;b.textContent='Убрать отметки за весь период? Нажмите ещё раз';setTimeout(()=>{arm=false;b.textContent='Убрать отметки месячных'},4000);return}
    const e=cp.e,saved={};
    for(let k=e.start;k<=e.end;k=add(k,1))if(S.days[k]){saved[k]=S.days[k].flow;S.days[k].flow=0;clean(k)}
    const wasEnded=S.ended[e.start];delete S.ended[e.start];save();render();
    toast('Отметки убраны',()=>{for(const k in saved){S.days[k]=S.days[k]||{sym:[],note:''};S.days[k].flow=saved[k]}if(wasEnded)S.ended[e.start]=true;save();render()});
  }});
  document.querySelectorAll('[data-skip]').forEach(b=>armed(b,()=>{P().skip=P().skip||{};P().skip[b.dataset.skip]=true;save();render();toast('Пачка без '+(P().type==='placebo'?'плацебо':'перерыва'),()=>{delete P().skip[b.dataset.skip];save();render()})},'Меняем календарь и напоминания. Подтверди ещё раз.'));
  document.querySelectorAll('[data-unskip]').forEach(b=>b.onclick=()=>{delete P().skip[b.dataset.unskip];save();render();toast('Перерыв вернулся')});
  document.querySelectorAll('[data-skipnow]').forEach(b=>armed(b,()=>{const t=today(),old=[...P().packs],st=P().stock;startPack(t);toast('Новая пачка с сегодня',()=>{P().packs=old;P().stock=st;save();render()})},'Меняем календарь и напоминания. Подтверди ещё раз.'));
  const pb=$('#petb');if(pb)pb.onclick=()=>openDesign('pets');apkBind();
  document.querySelectorAll('[data-brk]').forEach(b=>b.onclick=()=>{S.brk=S.brk||{};S.brk[b.dataset.brk]=true;save();render();toast('Хорошо, перерыв как обычно')});
  document.querySelectorAll('[data-dism]').forEach(b=>b.onclick=()=>{S.dism=S.dism||{};S.dism[b.dataset.dism]=1;save();render()});
  document.querySelectorAll('[data-vadd]').forEach(b=>b.onclick=()=>openVisit());
  document.querySelectorAll('[data-vedit]').forEach(b=>b.onclick=()=>openVisit(b.dataset.vedit));
  document.querySelectorAll('[data-vdel]').forEach(b=>b.onclick=()=>{
    const i=+b.dataset.vdel,item=S.visits[i];
    confirmChange('Удалить визит?','Запись исчезнет из дневника.',()=>{
      if(!item)return;
      if(!commitS(()=>{const idx=S.visits.findIndex(v=>v.id===item.id);if(idx>=0){storeForget('visits',S.visits[idx]);S.visits.splice(idx,1)}}))return;
      draftClear('visit',item.id);render();
    });
  });
  document.querySelectorAll('[data-plan-add]').forEach(b=>b.onclick=()=>openPlan());
  document.querySelectorAll('[data-pedit]').forEach(b=>b.onclick=()=>openPlan(b.dataset.pedit));
  document.querySelectorAll('[data-plan-del]').forEach(b=>b.onclick=()=>{
    const i=+b.dataset.planDel,item=S.plans[i];
    confirmChange('Удалить важные даты?','Запись исчезнет из дневника.',()=>{
      if(!item)return;
      if(!commitS(()=>{const idx=S.plans.findIndex(p=>p.id===item.id);if(idx>=0){storeForget('plans',S.plans[idx]);S.plans.splice(idx,1)}}))return;
      draftClear('plan',item.id);render();
    });
  });
  document.querySelectorAll('[data-open-visit]').forEach(b=>b.onclick=()=>{changeTab('care');openVisit(b.dataset.openVisit)});
  document.querySelectorAll('[data-open-plan]').forEach(b=>b.onclick=()=>{changeTab('care');openPlan(b.dataset.openPlan)});
  const np=$('#newpack');if(np)np.onclick=()=>startPack(today());
  const search=$('#nsearch');
  if(search){
    const more=$('#more-notes'), entries=[...document.querySelectorAll('.notes-list .nt')];
    const update=()=>{
      const query=notesQuery.trim().toLowerCase();
      for(const entry of entries){
        const show=query?entry.dataset.q.includes(query):notesExpanded||+entry.dataset.i<3;
        entry.hidden=!show;
        entry.classList.toggle('hide',!show);
      }
      $('#nnone').hidden=entries.some(entry=>!entry.hidden);
      if(more){
        more.hidden=!!query;
        more.textContent=notesExpanded?'Свернуть список':`Все записи (${entries.length})`;
        more.setAttribute('aria-expanded',String(notesExpanded));
      }
    };
    search.oninput=()=>{notesQuery=search.value;update()};
    if(more)more.onclick=()=>{notesExpanded=!notesExpanded;update()};
    update();
  }
  const e2=$('#exp2');if(e2)e2.onclick=doctorSummary;
}
function armed(b,fn,prompt='Точно? Нажми ещё раз'){let arm=false;const txt=b.innerHTML;b.onclick=()=>{if(!arm){arm=true;b.textContent=prompt;setTimeout(()=>{arm=false;b.innerHTML=txt},4000);return}fn()}}
function padsOf(e){let t=0;for(let x=e.start;x<=e.end;x=add(x,1))t+=(S.days[x]||{}).pads||0;return t}
function knownFlow(k){return (S.autoPeriodDays||{})[k]?0:((S.days[k]||{}).flow||0)}
function episodeKnownMax(e){let mx=0;for(let x=e.start;x<=e.end;x=add(x,1))mx=Math.max(mx,knownFlow(x));return mx}
function flowFactText(mx){return mx?FLOW[mx]:'интенсивность не указана'}
function frequentSyms(all,selected){
  const cnt={};Object.values(S.days).forEach(d=>(d.sym||[]).forEach(s=>cnt[s]=(cnt[s]||0)+1));
  const top=[...all].sort((a,b)=>(cnt[b]||0)-(cnt[a]||0)).slice(0,6);
  (selected||[]).forEach(s=>{if(!top.includes(s))top.push(s)});
  return top;
}
function medNames(){const c={};Object.values(S.days).forEach(d=>(d.meds||[]).forEach(m=>c[m.n]=(c[m.n]||0)+1));return Object.keys(c).sort((a,b)=>c[b]-c[a]).slice(0,8)}
function symList(){return Array.isArray(S.symList)?S.symList:SYM}
const DAY_FIELDS=new Set(['flow','noFlow','sym','note','mood','w','temp','pads','meds','sx']);
function clean(k){
  const d=S.days[k];if(!d)return;
  if(d.meds&&!d.meds.length)delete d.meds;
  if(!d.pads)delete d.pads;
  if(!d.sx)delete d.sx;
  if(d.noFlow!==true&&!d.flow&&!d.sym?.length&&!d.note&&!d.mood&&!d.w&&!d.temp&&!d.meds&&!d.pads&&!d.sx&&Object.keys(d).every(name=>DAY_FIELDS.has(name)))delete S.days[k];
}
function markPill(k){
  if(k>today()){toast('Будущий приём можно только запланировать');return}
  if(S.taken[k]){toast('Уже отмечено сегодня');return}
  if(!commitS(()=>{S.taken[k]={at:k===today()?new Date().toISOString():null}}))return;
  const lh=lateH(k);
  const cell=document.querySelector(`.blister-cell[data-blister-date="${k}"]`);
  if(cell){
    cell.classList.add('blister-pop','is-taken');
    cell.classList.remove('is-action','is-today');
    setTimeout(()=>render(),280);
  }else render();
  if(packInfo(k)&&packInfo(k).active&&lh>=12)openHelp('miss');
  else toast('Отмечено ✓',()=>{delete S.taken[k];save();render()});
}
function newPackId(){return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')}
function startPack(k){
  if(!commitS(()=>{
    P().packIds={...P().packIds,[k]:newPackId()};
    P().packs=P().packs.filter(p=>p!==k);P().packs.push(k);P().packs.sort();
    if(P().stock!==null&&P().stock>0)P().stock--;
  }))return;
  render();toast('Новая пачка с '+fmt(k));
}

/* ---------- окна ---------- */
function sheet(html,onBind,{onClose,swipe=true,isDirty,onDiscard}={}){
  const bg=document.createElement('div');bg.className='sheet-bg';
  const origin=document.activeElement;
  const originId=origin?.id;
  bg.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" tabindex="-1"><div class="grab" aria-hidden="true"></div>
    <button class="sheet-close icon-btn" aria-label="Закрыть окно">${icon('close')}</button>${html}</div>`;
  document.body.appendChild(bg);
  const sh=bg.firstChild, title=sh.querySelector('h1,h2');
  if(title){title.id||='sheet-title-'+document.querySelectorAll('.sheet-bg').length;sh.setAttribute('aria-labelledby',title.id)}
  let closed=false, asking=false, pushed=false;
  const finish=()=>{
    if(!bg.isConnected||closed)return;
    closed=true;
    if(window.__lunaSheetGuard===requestClose)window.__lunaSheetGuard=null;
    if(pushed){pushed=false;try{history.back()}catch(e){}}
    bg.remove();onClose?.();render();
    const focusTarget=origin?.isConnected?origin:originId&&document.getElementById(originId);
    focusTarget?.focus?.({preventScroll:true});
  };
  const requestClose=()=>{
    if(!bg.isConnected||closed||asking)return;
    if(isDirty?.()){
      asking=true;
      sheet(`<h2>Запись не сохранена</h2><p class="mut sm" style="margin:0 0 14px">Можно продолжить ввод или закрыть без сохранения.</p>
        <div class="row set-confirm"><button class="btn" id="draft-drop">Не сохранять</button><button class="btn main" id="draft-keep" style="width:auto;padding:11px 18px;font-size:15px">Продолжить запись</button></div>`,(box,done)=>{
        box.querySelector('#draft-keep').onclick=()=>{asking=false;done()};
        box.querySelector('#draft-drop').onclick=()=>{asking=false;onDiscard?.();done();finish()};
      },{swipe:false,onClose:()=>{asking=false}});
      return;
    }
    finish();
  };
  const close=force=>{if(force===true)finish();else requestClose()};
  if(isDirty){
    window.__lunaSheetGuard=requestClose;
    try{history.pushState({lunaSheet:1},'');pushed=true}catch(e){}
  }
  sh.querySelector('.sheet-close').onclick=requestClose;
  bg.addEventListener('click',e=>{if(e.target===bg)requestClose()});
  // Focus stays in the topmost window, including when a second window covers settings.
  sh.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();requestClose();return}
    if(event.key!=='Tab')return;
    const items=[...sh.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, a[href]')]
      .filter(item=>item.getClientRects().length&&!item.hidden&&item.tabIndex!==-1);
    if(!items.length){event.preventDefault();return}
    const index=items.indexOf(document.activeElement);
    if(event.shiftKey&&index<=0||!event.shiftKey&&(index<0||index===items.length-1)){
      event.preventDefault();items[event.shiftKey?items.length-1:0].focus();
    }
  });
  const grab=sh.querySelector('.grab');
  let y0=null,dy=0;
  grab.addEventListener('touchstart',e=>{if(swipe)y0=e.touches[0].clientY},{passive:true});
  grab.addEventListener('touchmove',e=>{if(y0===null)return;dy=e.touches[0].clientY-y0;if(dy>0)sh.style.transform=`translateY(${dy}px)`},{passive:true});
  const reset=()=>{sh.style.transform='';y0=null;dy=0};
  grab.addEventListener('touchend',()=>{if(dy>90)requestClose();else reset()},{passive:true});
  grab.addEventListener('touchcancel',reset,{passive:true});
  sh.focus({preventScroll:true});
  onBind?.(sh,close);
  return close;
}

function openDay(k){
  const previous=S.days[k]||{};
  const draft=draftRead('day',k);
  const dd=Object.assign({flow:0,sym:[],note:'',mood:'',pads:0,meds:[],w:0,temp:0,sx:false},previous,draft&&draft.dd||{});
  dd.sym=[...(dd.sym||[])];
  dd.meds=[...(dd.meds||[])];
  const pi=S.mode==='pill'?packInfo(k):null,cd=shownCycleDay(k);
  const rest=pi&&!pi.active&&P().type==='break';
  const future=k>today();
  let taken=future?undefined:(draft&&'taken' in draft?draft.taken:S.taken[k]), pillChanged=!!(draft&&draft.pillChanged), flowPicked=!!(draft&&draft.flowPicked);
  const auto=!!(S.autoPeriodDays||{})[k];
  const flowShown=flowPicked||(!auto&&(!!previous.flow||previous.noFlow===true));
  const allSym=[...symList(),...dd.sym.filter(x=>!symList().includes(x))];
  const freq=frequentSyms(allSym,dd.sym);
  const restSym=allSym.filter(s=>!freq.includes(s));
  const symChip=s=>`<button class="chip ${dd.sym.includes(s)?'on':''}" aria-pressed="${dd.sym.includes(s)}" data-s="${esc(s)}">${esc(s)}</button>`;
  const pill=pi?`<div id="day-pill" class="day-pill"></div>`:'';
  const keptFacts=future&&(previous.flow||previous.sym?.length||previous.mood||previous.w||previous.temp||previous.pads||previous.meds?.length||previous.sx);
  const html=`<h2>Запись · ${fmt(k)} ${parse(k).getFullYear()}</h2>
  ${cd?`<p class="mut sm day-cycle">День цикла ${cd}</p>`:''}${pill}
  ${future?'':`<p class="dim sm" id="day-flow-state">${flowShown?'Уже записано: '+FLOW[dd.flow]:auto?'Автоотметка, интенсивность не указана':'Интенсивность не указана'}</p>
  <h4>Кровотечение</h4><div class="chips" id="fl">${FLOW.map((f,i)=>`<button class="chip flow-${i} ${flowShown&&dd.flow===i?'on':''}" aria-pressed="${flowShown&&dd.flow===i}" data-f="${i}">${f}</button>`).join('')}</div>
  <p class="dim sm" id="day-mood-state">${dd.mood?'Уже записано: '+esc(dd.mood):'Настроение не указано'}</p>
  <h4>Настроение</h4><div class="chips">${MOOD.map(m=>`<button class="chip ${dd.mood===m?'on':''}" aria-pressed="${dd.mood===m}" data-mo="${m}">${m}</button>`).join('')}</div>
  <h4>Частые симптомы</h4><div class="chips" id="sy">${freq.map(symChip).join('')}</div>`}
  <label class="f" for="nt">Заметка</label><textarea id="nt" placeholder="Что важно запомнить об этом дне?">${esc(dd.note||'')}</textarea>
  ${future?'<p class="dim sm" id="day-plan">Будущий день: можно записать план или заметку. Факты приёма, симптомов, кровотечения и измерений сюда не ставятся.</p>':''}
  ${keptFacts?'<p class="dim sm" id="day-kept">Ранее записанные сведения этого дня сохранены и здесь не меняются.</p>':''}
  ${future?'':disclosure('day-extra','Дополнительные сведения',`
  ${restSym.length?`<h4>Другие симптомы</h4><div class="chips" id="sy-more">${restSym.map(symChip).join('')}</div>`:''}
  <h4>Средства гигиены за день</h4><div class="row"><div class="step" id="padst"><button type="button" data-pd="-1" aria-label="Убрать одно средство">−</button><b id="padv">${dd.pads||0}</b><span class="mut">шт.</span><button type="button" data-pd="1" aria-label="Добавить одно средство">+</button></div><span class="dim sm">прокладки, тампоны, смены чаши</span></div>
  <h4>Обезболивающее</h4><div id="medl"></div>
  <div class="med-fields"><label>Название<input id="mdn" list="mdl" placeholder="Например, нурофен"></label><label>Время<input id="mdt" type="time"></label><button class="btn small" id="mda">Добавить препарат</button></div>
  <datalist id="mdl">${medNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
  <div class="day-measurements"><label>Вес, кг<input id="wt" type="number" step="0.1" min="20" max="250" inputmode="decimal" value="${esc(dd.w||'')}"></label>
  <label>Температура, °C<input id="tp" type="number" step="0.1" min="34" max="42" inputmode="decimal" value="${esc(dd.temp||'')}"></label></div>
  <label class="row day-intimacy"><input type="checkbox" id="sx" ${dd.sx?'checked':''}> Была близость без презерватива</label>
  <div class="dim sm">Личная отметка дневника.</div>
  ${S.mode==='pill'?`<button class="btn small day-new-pack" id="np">С этого дня начала новую пачку</button>`:''}
  `,{inline:true})}
  <div class="sheet-footer"><button class="btn main" id="ok">Сохранить запись</button></div>`;
  const snap=()=>JSON.stringify({dd:{flow:dd.flow,sym:dd.sym,note:dd.note,mood:dd.mood,pads:dd.pads,meds:dd.meds,w:dd.w,temp:dd.temp,sx:dd.sx},taken:taken||null,pillChanged});
  const baseline=JSON.stringify({dd:{flow:previous.flow||0,sym:[...(previous.sym||[])],note:previous.note||'',mood:previous.mood||'',pads:previous.pads||0,meds:[...(previous.meds||[])],w:previous.w||0,temp:previous.temp||0,sx:!!previous.sx},taken:future?null:(S.taken[k]||null),pillChanged:false});
  let persist=()=>{}, onHide=()=>{};
  sheet(html,(sh,close)=>{
    const field=selector=>sh.querySelector(selector);
    persist=()=>{
      dd.note=field('#nt')?.value??dd.note;
      const weight=parseFloat(field('#wt')?.value), temp=parseFloat(field('#tp')?.value);
      if(field('#wt'))dd.w=weight>0?Math.round(weight*10)/10:0;
      if(field('#tp'))dd.temp=temp>0?temp:0;
      if(field('#sx'))dd.sx=field('#sx').checked;
      const pending=field('#mdn')?.value.trim()||'';
      if(snap()!==baseline||pending||flowPicked)draftWrite({kind:'day',id:k,dd:{flow:dd.flow,sym:[...dd.sym],note:dd.note,mood:dd.mood,pads:dd.pads,meds:[...dd.meds],w:dd.w,temp:dd.temp,sx:dd.sx},taken:taken||null,pillChanged,flowPicked,pendingMed:pending,pendingTime:field('#mdt')?.value||''});
    };
    const updatePressed=(button,active)=>{
      button.classList.toggle('on',active);button.setAttribute('aria-pressed',active);
    };
    const select=(selector,active)=>sh.querySelectorAll(selector).forEach(b=>updatePressed(b,active(b)));
    sh.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{dd.flow=+b.dataset.f;flowPicked=true;select('[data-f]',x=>x===b);field('#day-flow-state').textContent='Выбрано: '+FLOW[dd.flow];persist()});
    sh.querySelectorAll('[data-pd]').forEach(b=>b.onclick=()=>{dd.pads=Math.max(0,Math.min(30,(dd.pads||0)+ +b.dataset.pd));field('#padv').textContent=dd.pads;persist()});
    const medList=field('#medl');
    const drawMeds=()=>{
      if(!medList)return;
      medList.innerHTML=dd.meds.map((m,i)=>`<div class="kv"><span>${esc(m.n)}</span><span class="v">${esc(m.t||'')} <button data-mdx="${i}" aria-label="Удалить ${esc(m.n)}">✕</button></span></div>`).join('');
      medList.querySelectorAll('[data-mdx]').forEach(b=>b.onclick=()=>{dd.meds.splice(+b.dataset.mdx,1);drawMeds();persist()});
    };
    drawMeds();
    if(field('#mdt'))field('#mdt').value=draft?.pendingTime|| (k===today()?new Date().toTimeString().slice(0,5):'');
    if(field('#mdn')&&draft?.pendingMed)field('#mdn').value=draft.pendingMed;
    if(field('#mdn'))field('#mdn').oninput=persist;
    if(field('#mdt'))field('#mdt').oninput=persist;
    if(field('#mda'))field('#mda').onclick=()=>{
      const name=field('#mdn').value.trim();if(!name){field('#mdn').focus();return}
      dd.meds.push({n:name,t:field('#mdt').value});field('#mdn').value='';drawMeds();persist();
    };
    sh.querySelectorAll('[data-mo]').forEach(b=>b.onclick=()=>{
      dd.mood=dd.mood===b.dataset.mo?'':b.dataset.mo;select('[data-mo]',x=>x.dataset.mo===dd.mood);persist();
    });
    sh.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{
      const symptom=b.dataset.s,index=dd.sym.indexOf(symptom);
      if(index<0)dd.sym.push(symptom);else dd.sym.splice(index,1);
      updatePressed(b,index<0);persist();
    });
    field('#nt').oninput=persist;
    if(field('#wt'))field('#wt').oninput=persist;if(field('#tp'))field('#tp').oninput=persist;if(field('#sx'))field('#sx').onchange=persist;
    const drawPill=()=>{
      const container=field('#day-pill');
      const clock=takenClock(taken);
      container.innerHTML=`<strong>${esc(P().name)}</strong><small>${rest?'День схемы':'Таблетка'} ${pi.day} из ${pi.len} · ${pi.active?'Активная':rest?'Перерыв':'Плацебо'}</small>
      ${future||rest?`<small>По плану в ${P().time}</small>`:`<div class="row"><button class="btn small" id="pt" aria-pressed="${!!taken}">${taken?'✓ Снять отметку':'Выпила'}</button>
      ${taken?`<label class="day-pill-time">Время приёма<input type="time" id="ptm" value="${clock}"></label>`:`<small>По плану в ${P().time}</small>`}</div>`}`;
      const button=field('#pt');
      if(button)button.onclick=()=>{
        if(k>today()){toast('Будущий приём можно только запланировать');return}
        taken=taken?undefined:{at:k===today()?new Date().toISOString():null};
        pillChanged=true;drawPill();persist();field('#pt')?.focus({preventScroll:true});
      };
      const time=field('#ptm');
      if(time)time.onchange=()=>{
        if(!time.value){taken={...taken,at:null};pillChanged=true;persist();return}
        const[h,m]=time.value.split(':').map(Number);
        const old=takenAt(taken)?new Date(taken.at):null, changed=parse(k);
        changed.setHours(h,m,0,0);
        if(old&&old.getDate()!==changed.getDate()&&old>changed&&h<12)changed.setDate(changed.getDate()+1);
        taken={...taken,at:changed.toISOString()};pillChanged=true;persist();
      };
    };
    if(pi)drawPill();
    onHide=()=>{if(document.hidden)persist()};
    document.addEventListener('visibilitychange',onHide);
    window.addEventListener('pagehide',persist);
    const store=()=>{
      dd.note=field('#nt').value.trim();
      if(future){
        const record={...S.days[k]};
        if(dd.note)record.note=dd.note;else delete record.note;
        if(Object.keys(record).length)S.days[k]=record;else delete S.days[k];
        if(S.days[k])clean(k);
        return;
      }
      const weight=parseFloat(field('#wt').value), temp=parseFloat(field('#tp').value);
      dd.w=weight>0?Math.round(weight*10)/10:0;
      dd.temp=temp>0?temp:0;
      dd.sx=field('#sx').checked;
      const record={...S.days[k]};
      const defaults={flow:0,sym:[],note:'',mood:'',w:0,temp:0,pads:0,meds:[],sx:false};
      for(const [name,defValue] of Object.entries(defaults)){
        if(!m3eq(dd[name],previous[name]??defValue))record[name]=dd[name];
      }
      if(flowPicked){if(dd.flow===0)record.noFlow=true;else delete record.noFlow;if(S.autoPeriodDays)delete S.autoPeriodDays[k]}
      if(Object.keys(record).length){S.days[k]=record;clean(k)}
      if(pillChanged){
        if(k>today()){toast('Будущий приём можно только запланировать');return}
        if(taken)S.taken[k]=taken;
        else delete S.taken[k];
      }
    };
    const start=field('#np');
    if(start)start.onclick=()=>{
      if(!commitS(()=>store()))return;
      draftClear('day',k);startPack(k);close(true);
    };
    field('#ok').onclick=()=>{
      if(!commitS(()=>store()))return;
      draftClear('day',k);close(true);toast('Запись сохранена');
    };
    sh.classList.add('day-editor');
    bindDisclosures(sh);
    if(draft)persist();
  },{isDirty:()=>{
    const note=document.querySelector('#nt');
    if(note)dd.note=note.value;
    const pending=document.querySelector('#mdn')?.value.trim();
    return snap()!==baseline||!!pending||flowPicked;
  },onDiscard:()=>draftClear('day',k),onClose:()=>{
    document.removeEventListener('visibilitychange',onHide);
    window.removeEventListener('pagehide',persist);
  }});
}

function openHelp(which){
  const miss=`<h2>Если пропустила таблетку</h2><div class="help">
  <p>Луна ведёт записи и напоминает о приёме, но не определяет, что делать при пропуске, опоздании или других обстоятельствах.</p>
  <p>Сверься с инструкцией именно своего препарата. Если сомневаешься или нужна помощь, обратись к врачу или фармацевту.</p></div>`;
  const gen=`<h2>Как пользоваться</h2><div class="help">
  ${S.mode==='pill'?`<p>💊 <b>После приёма</b> жми "Выпила" на главной. Кольцо показывает всю пачку: красным - дни без отметки, серым - ${P().type==='break'?'перерыв':'плацебо'}.</p>`:''}
  <p>🩸 <b>Месячные</b>: жми "Начало месячных", потом каждый день приложение спросит, идут ли ещё. Прошлые дни можно отметить в календаре. Длину цикла и месячных меняй в настройках ⚙︎.</p>
  ${S.mode==='pill'?`<p>💊 <b>Расписание пачки</b>: Отрази уже выбранную схему кнопкой "Пропустить плацебо" или "Пропустить перерыв". Это меняет календарь и напоминания, а не назначения или отметки месячных.</p>
  <p>📦 <b>Новая пачка</b> отображается автоматически по календарному расписанию. Если начала раньше или позже - открой этот день в календаре и нажми "С этого дня начала новую пачку".</p>
  <p>⏰ <b>Напоминание.</b> ${APP?'Уведомления о таблетке и месячных включаются в настройках ⚙︎ → "Уведомления".':'В браузере Луна не умеет будить телефон, поэтому поставь обычный будильник на '+P().time+'. В приложении для Android (apk) будут настоящие уведомления.'}</p>`:`<p>⏰ Напоминания о месячных можно включить в настройках, если они доступны.</p>`}
  <p>🔒 <b>Данные</b> по умолчанию хранятся на устройстве. Яндекс Диск подключается по желанию: туда синхронизируется полный профиль.</p>
  <p>Луна не определяет овуляцию и не оценивает защиту от беременности.</p>
  ${S.mode==='pill'?'<button class="btn full" id="tomiss" style="margin-top:8px">Что делать при пропуске</button>':''}</div>`;
  sheet(which==='miss'?miss:gen,(sh,close)=>{const b=sh.querySelector('#tomiss');if(b)b.onclick=()=>{close();openHelp('miss')}});
}

function packSkipCtrl(pi,t){
  if(P().inactive<1)return '';
  if(pi.skipped){
    return `<div class="pack-skip-bar is-on" role="status">
      <span class="pack-skip-status">Пачка без ${P().type==='placebo'?'плацебо':'перерыва'}</span>
      <button type="button" class="pack-skip-undo" data-unskip="${pi.start}">Вернуть ${P().type==='placebo'?'плацебо':'перерыв'}</button>
    </div>`;
  }
  if(pi.active){
    const rest=P().type==='placebo'?'плацебо':'перерыв';
    return `<div class="pack-skip-bar">
      <button type="button" class="pack-skip-chip" data-skip="${pi.start}" title="Изменить только расписание по выбранной схеме: пропустить ${rest} и начать новую пачку ${fmt(add(pi.start,P().active))}">Пропустить ${rest}</button><span class="dim sm">Отметка выбранной схемы в календаре</span>
    </div>`;
  }
  return `<div class="pack-skip-bar">
    <button type="button" class="pack-skip-chip" data-skipnow>Начать новую пачку сегодня</button><span class="dim sm">Отметка выбранной схемы в календаре</span>
  </div>`;
}
function skipBtn(pi,t){return packSkipCtrl(pi,t)}
function stepper(id,v,min,max,unit){return `<div class="step" data-id="${id}" data-min="${min}" data-max="${max}"><button type="button" data-d="-1">−</button><b>${v}</b><span class="mut">${unit}</span><button type="button" data-d="1">+</button></div>`}
function bindSteppers(root,obj,units){root.querySelectorAll('.step').forEach(st=>st.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{const id=st.dataset.id;obj[id]=Math.min(+st.dataset.max,Math.max(+st.dataset.min,obj[id]+ +b.dataset.d));st.querySelector('b').textContent=obj[id];if(units[id])st.querySelector('span').textContent=units[id](obj[id])}))}
const U={len:n=>plural(n,'день','дня','дней'),dur:n=>plural(n,'день','дня','дней'),after:n=>plural(n,'день','дня','дней')};
function historyWindowControl(c){
  const value=c.historyWindow==='1'||c.historyWindow==='all'?c.historyWindow:'3';
  return `<select id="history-window" aria-label="Период для расчёта по истории">${[['1','Последний цикл'],['3','Последние 3 цикла'],['all','Вся история']].map(([id,label])=>`<option value="${id}" ${value===id?'selected':''}>${label}</option>`).join('')}</select>`;
}
function cycBlock(mode,c){
  let h=`<h4>Цикл и месячные</h4>`;
  h+=`<div class="${mode==='natural'?'':'hide'}" data-for="natural"><label class="f">Длина цикла (от начала одних месячных до начала следующих)</label>${stepper('len',c.len,18,45,U.len(c.len))}
  <label class="row" style="margin-top:10px;gap:10px;font-size:14px"><input type="checkbox" id="cauto" ${c.auto?'checked':''} style="width:20px;height:20px"> Подстраивать по моей истории${natural().hist?' (сейчас в среднем '+natural().hist+')':''}</label></div>`;
  h+=`<div class="${mode==='pill'?'':'hide'} dim sm" data-for="pill" style="margin-top:6px">На КОК цикл = одна пачка (${L()} дней), поэтому длину цикла задаёт схема ниже.</div>`;
  h+=`<label class="f">Месячные длятся</label>${stepper('dur',c.dur,1,10,U.dur(c.dur))}`;
  h+=`<div class="${mode==='pill'?'':'hide'}" data-for="pill"><label class="f">Ориентир: через ... после последней активной таблетки</label>${stepper('after',c.after,1,6,U.after(c.after))}</div>`;
  return h;
}
function setRow(label,control){return `<div class="set-row"><span class="set-lab">${label}</span><div class="set-val">${control}</div></div>`}
function setCard(id,glyph,title,hint,body){
  return `<details class="set-card" data-sec="${id}"><summary><span class="set-ico">${icon(glyph)}</span><span class="set-text"><b>${title}</b><small data-hint="${id}">${esc(hint)}</small></span><span class="set-caret">${icon('down')}</span></summary><div class="set-body">${body}</div></details>`;
}
function stockHint(stock){return stock===null?'запас не учитываем':('запас '+stock+' '+plural(stock,'пачка','пачки','пачек'))}
function cycleHint(){
  const p=P(),pi=packInfo(today());
  if(S.mode==='natural')return 'без таблеток · цикл '+C().len+' дн. · месячные '+C().dur+' дн.';
  const sch=PRESETS.find(x=>x.id===p.preset);
  return (p.name||'КОК')+' · '+(sch?sch.name:'своя схема')+(pi?' · сегодня №'+pi.day:'')+' · '+stockHint(p.stock);
}
function lookHint(){
  const pet=S.pet&&S.pet!=='none'?((PETS[S.pet]||{}).n||S.pet):'без питомца';
  const {accent,background}=appearance();
  return pet+' · '+accent[1]+' · '+background[1];
}
function notifCats(){
  return S.mode==='pill'?[['pill','таблетка'],['again','повтор'],['last','последняя активная'],['period','месячные']]:[['period','месячные']];
}
function notifAccess(){
  if(!APP)return {browser:true,perm:false,channel:false,exact:false};
  let combined=true;try{combined=!!AndroidApp.notificationsAllowed()}catch(e){combined=false}
  let perm=combined,channel=combined,exact=true;
  try{if(AndroidApp.notificationsPermissionAllowed)perm=!!AndroidApp.notificationsPermissionAllowed()}catch(e){perm=false}
  try{if(AndroidApp.notificationChannelAllowed)channel=!!AndroidApp.notificationChannelAllowed()}catch(e){channel=false}
  try{if(AndroidApp.exactAlarmsAllowed)exact=!!AndroidApp.exactAlarmsAllowed()}catch(e){}
  return {browser:false,perm,channel,exact,combined};
}
function notifHint(){
  if(!APP)return 'в браузере нет Android-напоминаний';
  const a=notifAccess();
  if(!a.perm)return 'нет разрешения Android';
  if(!a.channel)return 'канал уведомлений выключен';
  const N=Object.assign({pill:true,again:true,period:true,last:true},S.notif||{});
  const on=notifCats().filter(([k])=>N[k]).map(([,n])=>n);
  if(!on.length)return 'выключены';
  return on.join(', ')+(a.exact?'':' · время может сдвинуться');
}
function feelHint(){const n=symList().length;return n+' '+plural(n,'симптом','симптома','симптомов')}
function syncHint(){
  if(typeof storeHold==='function'&&storeHold())return 'синхронизация на паузе';
  if(!ydOn())return 'только на устройстве';
  if(YD.st==='err')return 'ошибка синхронизации';
  if(YD.st==='wait')return 'идёт синхронизация';
  return ydGet().last?'Яндекс Диск · '+ydWhen():'Яндекс Диск · ещё не было успешной синхронизации';
}
function securityHint(){return pinHash()?'код включён':'без кода-пароля'}
function aboutHint(){return APP?('сборка '+(apkCur()||'?')):'PWA · подсказки и версия'}
function confirmChange(title,text,onYes){
  sheet(`<h2>${title}</h2><p class="mut sm" style="margin:0 0 14px">${text}</p><div class="row set-confirm"><button class="btn" id="cn">Отмена</button><button class="btn main" id="cy" style="width:auto;padding:11px 18px;font-size:15px">Подтвердить</button></div>`,(sh,close)=>{
    sh.querySelector('#cn').onclick=close;
    sh.querySelector('#cy').onclick=()=>{close();onYes()};
  },{swipe:false});
}
function stockControl(stock){
  if(stock===null)return `<button type="button" class="btn small" id="stock-on">Учитывать запас</button><input id="pk" type="hidden" value="">`;
  return `<div class="stock-ctrl" role="group" aria-label="Пачек в запасе">
    <button type="button" data-stock="-1" aria-label="Уменьшить запас">−</button>
    <input id="pk" type="number" min="0" max="50" inputmode="numeric" value="${stock}" aria-label="Пачек в запасе">
    <button type="button" data-stock="1" aria-label="Увеличить запас">+</button>
    <button type="button" class="linkbtn stock-off" id="stock-off">не учитывать</button>
  </div>`;
}
function settingsCycleBody(){
  const p=P(),c=C(),pi=packInfo(today()),mode=S.mode;
  const sch=PRESETS.map(x=>`<option value="${x.id}" ${p.preset===x.id?'selected':''}>${x.name}</option>`).join('')+`<option value="custom" ${p.preset==='custom'?'selected':''}>Своя</option>`;
  return `<div class="seg" id="mode"><button type="button" data-m="pill" class="${mode==='pill'?'on':''}">Пью КОК</button><button type="button" data-m="natural" class="${mode==='natural'?'on':''}">Без таблеток</button></div>
  <div data-for="natural" class="${mode==='natural'?'':'hide'}">
    ${setRow('Длина цикла',stepper('len',c.len,18,45,U.len(c.len)))}
    <label class="set-check"><input type="checkbox" id="cauto" ${c.auto?'checked':''}> Подстраивать по истории${natural().hist?' (сейчас '+natural().hist+')':''}</label>
  </div>
  <div data-for="pill" class="${mode==='pill'?'':'hide'} dim sm set-note">На КОК длину цикла задаёт схема пачки (${L()} дн.).</div>
  ${setRow('Месячные длятся',stepper('dur',c.dur,1,10,U.dur(c.dur)))}
  <div data-for="pill" class="${mode==='pill'?'':'hide'}">${setRow('Через … после активных',stepper('after',c.after,1,6,U.after(c.after)))}<div class="dim sm set-note">По отмеченным кровотечениям в перерывах учимся сразу. Если их ещё нет, используем среднюю длину цикла, когда она подходит к схеме. Иначе - этот ориентир.</div></div>
  ${setRow('Средняя длина цикла',historyWindowControl(c))}
  <div id="pillset" class="${mode==='pill'?'':'hide'}">
    ${setRow('Препарат',`<input id="pn" value="${esc(p.name)}" aria-label="Название препарата">`)}
    ${setRow('Схема',`<select id="ps" aria-label="Схема приёма">${sch}</select>`)}
    <div id="cust" class="set-custom ${p.preset==='custom'?'':'hide'}"><input id="ca" type="number" min="1" max="120" value="${p.active}" aria-label="Активных дней"><span class="mut">+</span><input id="ci" type="number" min="0" max="14" value="${p.inactive}" aria-label="Дней перерыва"><select id="ct" aria-label="Тип перерыва"><option value="placebo" ${p.type==='placebo'?'selected':''}>плацебо</option><option value="break" ${p.type==='break'?'selected':''}>перерыв</option></select></div>
    ${setRow('Время',`<input id="pt" type="time" value="${p.time}" aria-label="Время приёма">`)}
    ${setRow('Сегодня №',`<input id="pd" type="number" min="1" max="${L()}" value="${pi?pi.day:1}" aria-label="Номер сегодняшней таблетки">`)}
    <div class="dim sm set-note">Смена номера пересчитает пачку — спросим подтверждение.</div>
    ${setRow('Пачек в запасе',`<div id="stockbox">${stockControl(p.stock)}</div>`)}
  </div>`;
}
function openSettings(){
  const html=`<div class="settings-head"><h2 id="settings-title">Настройки</h2><div class="save-ind" id="saveind" data-st="saved" aria-live="polite">${icon('check')} Сохранено</div></div>
  <div class="settings-acc" id="setacc">
    ${setCard('cycle','pill','Цикл и таблетки',cycleHint(),settingsCycleBody())}
    ${setCard('look','moon','Оформление и питомец',lookHint(),`<div class="settings-links"><button class="btn" id="open-pets">${icon('heart')} Питомец ${icon('chevron')}</button><button class="btn" id="open-appearance">${icon('moon')} Оформление ${icon('chevron')}</button></div>`)}
    ${setCard('notif','bell','Уведомления',notifHint(),APP?notifControls():`<p class="dim sm" style="margin:0">В браузере Луна не будит телефон. Настоящие уведомления есть в Android-приложении.</p>`)}
    ${setCard('feel','care','Самочувствие',feelHint(),`<div class="chips" id="syl"></div><div class="row set-add-sym"><input id="sya" aria-label="Название симптома" placeholder="Например, спина"><button class="btn small" id="syb">Добавить</button></div>`)}
    ${setCard('sync','cloud','Синхронизация и копии',syncHint(),`<div id="ydbox">${ydBox()}</div>
      <h4>Копия данных</h4>
      <div class="dim sm">Скачайте файл и храните его у себя. В копии есть дневник — не отправляйте её в чаты.</div>
      <div class="row"><button class="btn small" id="ex">Скачать копию</button><button class="btn small" id="exc">Скопировать копию</button><button class="btn small" id="im">Загрузить копию</button><input type="file" id="imf" accept=".json,application/json,text/plain" class="hide"></div>
      <details class="set-nested"><summary class="dim sm">Вставить копию текстом</summary><textarea id="imt" placeholder="вставь сюда скопированную копию"></textarea><button class="btn small" id="imtb" style="margin-top:6px">Загрузить из текста</button></details>
      <h4>Локальные снимки</h4>
      <div class="dim sm">Снимки хранятся только на этом устройстве и не зависят от Яндекс Диска. Стирание истории на устройстве оставляет снимки, полное удаление копий снимает их.</div>
      <div id="snap-list">${snapshotList()}</div>
      <h4>Перенос из «Мой календарь»</h4>
      <div class="dim sm">Там: Настройки → Резервная копия → сохранить на телефон. То, что уже есть в Луне, не сотрётся.</div>
      <div class="row" style="margin-top:6px"><button class="btn small" id="pcb">📥 Выбрать файл копии</button><input type="file" id="pcf" class="hide"></div>`)}
    ${setCard('security','lock','Безопасность',securityHint(),`<div id="pinbox"></div>
      <button class="btn small danger" id="rs-local" style="margin-top:12px">Стереть историю на устройстве</button>
      <div class="dim sm" style="margin-top:6px">Дневник очищается, локальный снимок остаётся для восстановления. PIN и локальные копии тоже остаются. Яндекс Диск не удаляется.</div>
      <button class="btn small danger" id="rs-all" style="margin-top:12px">Удалить всю локальную историю и копии без восстановления</button>
      <div class="dim sm" style="margin-top:6px">Удаляет дневник, снимки, карантин, черновики, PIN и данные напоминаний на этом устройстве. Восстановить их из приложения будет нельзя.${typeof storeShareWipeHint==='function'?storeShareWipeHint():''}</div>
      <button class="btn small danger" id="rs-disk" style="margin-top:8px">Стереть данные на Яндекс Диске</button>
      <div class="dim sm" style="margin-top:6px">Это разные действия. Стирание на устройстве не удаляет Диск, и наоборот. Скачанные вами файлы и копии в сети Луна не удаляет.</div>`)}
    ${setCard('about','info','О приложении',aboutHint(),`<button class="linkbtn" id="settings-help" style="margin:0">Подсказки по приложению</button><a class="linkbtn" href="privacy.html" id="settings-privacy" style="display:flex;align-items:center;min-height:44px;margin:0">Политика конфиденциальности</a>${APP?apkBlock():'<p class="dim sm" style="margin:8px 0 0">Дневник по умолчанию хранится на устройстве. Яндекс Диск подключается по желанию и синхронизирует полный профиль. Медицинских выводов приложение не делает.</p>'}`)}
  </div>`;
  sheet(html,(sh,close)=>{
    sh.classList.add('settings-sheet');
    saveIndSet('saved');
    const hint=(id,text)=>{const el=sh.querySelector(`[data-hint="${id}"]`);if(el)el.textContent=text};
    const refreshHints=()=>{hint('cycle',cycleHint());hint('look',lookHint());hint('notif',notifHint());hint('feel',feelHint());hint('sync',syncHint());hint('security',securityHint());hint('about',aboutHint())};
    const persist=(opts)=>{const ok=save(opts);refreshHints();return ok};
    const snapPacks=()=>JSON.stringify({packs:[...P().packs],skip:{...(P().skip||{})},stock:P().stock,preset:P().preset,active:P().active,inactive:P().inactive,type:P().type});

    sh.querySelectorAll('.set-card').forEach(card=>{
      card.addEventListener('toggle',()=>{
        if(!card.open)return;
        if(card.dataset.sec==='notif')refreshNotifPanel();
        else clearNotifReturn();
        sh.querySelectorAll('.set-card').forEach(other=>{if(other!==card)other.open=false});
      });
    });

    const syncModeUi=()=>{
      const mode=S.mode;
      sh.querySelectorAll('[data-m]').forEach(x=>x.classList.toggle('on',x.dataset.m===mode));
      sh.querySelector('#pillset')?.classList.toggle('hide',mode!=='pill');
      sh.querySelectorAll('[data-for]').forEach(x=>x.classList.toggle('hide',x.dataset.for!==mode));
    };
    sh.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{
      const next=b.dataset.m;if(next===S.mode)return;
      confirmChange('Сменить режим?',next==='pill'?'Включим учёт таблеток и схему пачки. Прогноз перестроится.':'Уберём схему КОК с главного экрана. История дней сохранится.',()=>{
        S.mode=next;
        if(next==='pill'&&!P().packs.length){const day=Math.min(L(),Math.max(1,+(sh.querySelector('#pd')?.value||1)));P().packs=[add(today(),-(day-1))]}
        persist({msg:'Режим сохранён',undo:(()=>{const prev=next==='pill'?'natural':'pill';return()=>{S.mode=prev;persist();syncModeUi();refreshHints()}})()});
        syncModeUi();
      });
    });

    const bindCycSteppers=()=>{
      sh.querySelectorAll('.set-body .step').forEach(st=>{
        st.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{
          const id=st.dataset.id,prev=C()[id];
          C()[id]=Math.min(+st.dataset.max,Math.max(+st.dataset.min,C()[id]+ +b.dataset.d));
          st.querySelector('b').textContent=C()[id];
          if(U[id])st.querySelector('span').textContent=U[id](C()[id]);
          persist({msg:'Сохранено',undo:()=>{C()[id]=prev;persist();const cur=sh.querySelector(`.step[data-id="${id}"]`);if(cur){cur.querySelector('b').textContent=prev;if(U[id])cur.querySelector('span').textContent=U[id](prev)}}});
        });
      });
    };
    bindCycSteppers();
    const cauto=sh.querySelector('#cauto');
    if(cauto)cauto.onchange=()=>{const prev=C().auto;C().auto=cauto.checked;persist({msg:'Сохранено',undo:()=>{C().auto=prev;cauto.checked=prev;persist()}})};

    const hw=sh.querySelector('#history-window');
    if(hw)hw.onchange=()=>{C().historyWindow=hw.value;persist()};
    const pn=sh.querySelector('#pn'),pt=sh.querySelector('#pt');
    if(pn){const commit=()=>{const prev=P().name;const next=pn.value.trim()||'КОК';if(next===prev)return;P().name=next;persist({msg:'Название сохранено',undo:()=>{P().name=prev;pn.value=prev;persist()}})};pn.addEventListener('change',commit);pn.addEventListener('blur',commit)}
    if(pt){const commit=()=>{const prev=P().time;const next=pt.value||'21:00';if(next===prev)return;P().time=next;persist({msg:'Время сохранено',undo:()=>{P().time=prev;pt.value=prev;persist()}})};pt.addEventListener('change',commit)}

    const applyScheme=(pr)=>{
      P().preset=pr;
      if(pr==='custom'){P().active=Math.max(1,+(sh.querySelector('#ca').value)||21);P().inactive=Math.max(0,+(sh.querySelector('#ci').value)||0);P().type=sh.querySelector('#ct').value}
      else{const x=PRESETS.find(z=>z.id===pr);P().active=x.active;P().inactive=x.inactive;P().type=x.type}
      const pd=sh.querySelector('#pd');if(pd)pd.max=L();
      if(typeof blisterSyncToPillScheme==='function'&&blisterGet())blisterSyncToPillScheme('смена схемы');
    };
    const ps=sh.querySelector('#ps');
    if(ps){
      let locked=ps.value;
      ps.onchange=()=>{
        const next=ps.value;if(next===locked){sh.querySelector('#cust').classList.toggle('hide',next!=='custom');return}
        ps.value=locked;
        confirmChange('Изменить схему?', 'Схема влияет на календарь активных дней и прогноз месячных. Пачка не сдвинется, если не менять номер таблетки.',()=>{
          const before=snapPacks();
          applyScheme(next);locked=next;ps.value=next;sh.querySelector('#cust').classList.toggle('hide',next!=='custom');
          persist({msg:'Схема сохранена',undo:()=>{const o=JSON.parse(before);Object.assign(P(),o);P().skip=o.skip;locked=P().preset;ps.value=locked;sh.querySelector('#cust').classList.toggle('hide',locked!=='custom');if(sh.querySelector('#ca')){sh.querySelector('#ca').value=P().active;sh.querySelector('#ci').value=P().inactive;sh.querySelector('#ct').value=P().type}persist()}});
        });
      };
    }
    ['ca','ci','ct'].forEach(id=>{
      const el=sh.querySelector('#'+id);if(!el)return;
      el.onchange=()=>{
        if(P().preset!=='custom')return;
        confirmChange('Изменить свою схему?','Это влияет на длину пачки и календарь.',()=>{
          const before=snapPacks();applyScheme('custom');persist({msg:'Схема сохранена',undo:()=>{const o=JSON.parse(before);Object.assign(P(),o);P().skip=o.skip;sh.querySelector('#ca').value=P().active;sh.querySelector('#ci').value=P().inactive;sh.querySelector('#ct').value=P().type;persist()}});
        });
      };
    });

    const pd=sh.querySelector('#pd');
    if(pd){
      const shown=()=>String(packInfo(today())?.day||1);
      pd.value=shown();
      const revert=()=>{pd.value=shown()};
      const commitDay=()=>{
        const day=Math.min(L(),Math.max(1,+pd.value||1));
        const cur=packInfo(today());
        if(cur&&cur.day===day){pd.value=day;return}
        confirmChange('Пересчитать пачку?','Начало текущей пачки сдвинется так, чтобы сегодня была таблетка №'+day+'. Остальные настройки не изменятся.',()=>{
          const before=snapPacks();
          const st=add(today(),-(day-1));P().packs=P().packs.filter(x=>x<st);P().packs.push(st);
          pd.value=day;
          persist({msg:'Пачка обновлена',undo:()=>{const o=JSON.parse(before);P().packs=o.packs;P().skip=o.skip;pd.value=shown();persist()}});
        });
        revert();
      };
      pd.addEventListener('change',commitDay);
    }

    const bindStock=()=>{
      const box=sh.querySelector('#stockbox');if(!box)return;
      const paint=()=>{box.innerHTML=stockControl(P().stock);wire()};
      const wire=()=>{
        const on=box.querySelector('#stock-on');
        if(on)on.onclick=()=>{const prev=P().stock;P().stock=1;persist({msg:'Учёт запаса включён',undo:()=>{P().stock=prev;persist();paint()}});paint();return};
        const off=box.querySelector('#stock-off');
        if(off)off.onclick=()=>{const prev=P().stock;P().stock=null;persist({msg:'Учёт запаса выключен',undo:()=>{P().stock=prev;persist();paint()}});paint();return};
        box.querySelectorAll('[data-stock]').forEach(b=>b.onclick=()=>{
          const prev=P().stock;if(prev===null)return;
          P().stock=Math.min(50,Math.max(0,prev+ +b.dataset.stock));
          persist({msg:'Запас сохранён',undo:()=>{P().stock=prev;persist();paint()}});paint();
        });
        const inp=box.querySelector('#pk');
        if(inp&&inp.type==='number'){
          const commit=()=>{
            const prev=P().stock;if(prev===null)return;
            const next=Math.min(50,Math.max(0,+inp.value||0));
            if(next===prev){inp.value=prev;return}
            P().stock=next;persist({msg:'Запас сохранён',undo:()=>{P().stock=prev;persist();paint()}});paint();
          };
          inp.addEventListener('change',commit);inp.addEventListener('blur',commit);
        }
      };
      wire();
    };
    bindStock();

    sh.querySelector('#ex').onclick=exportData;
    bindYdBox(sh);
    const sl=[...symList()];
    const drawSy=()=>{sh.querySelector('#syl').innerHTML=sl.map((x,i)=>`<span class="chip">${esc(x)} <button type="button" data-sx="${i}" aria-label="Удалить симптом ${esc(x)}">✕</button></span>`).join('')||'<span class="dim sm">пусто</span>';
      sh.querySelectorAll('[data-sx]').forEach(b=>b.onclick=()=>{const prev=[...sl];sl.splice(+b.dataset.sx,1);S.symList=[...sl];persist({msg:'Список обновлён',undo:()=>{sl.splice(0,sl.length,...prev);S.symList=[...sl];persist();drawSy()}});drawSy()});refreshHints()};
    drawSy();
    const addSy=()=>{const v=sh.querySelector('#sya').value.trim();if(!v)return;const prev=[...sl];if(!sl.includes(v))sl.push(v);S.symList=[...sl];persist({msg:'Симптом добавлен',undo:()=>{sl.splice(0,sl.length,...prev);S.symList=[...sl];persist();drawSy()}});sh.querySelector('#sya').value='';drawSy()};
    sh.querySelector('#syb').onclick=addSy;sh.querySelector('#sya').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addSy()}};
    drawPinBox(sh);bindNotif(sh);
    sh.querySelector('#settings-help').onclick=()=>{close();openHelp()};
    sh.querySelector('#open-pets').onclick=()=>openDesign('pets',sh);
    sh.querySelector('#open-appearance').onclick=()=>openDesign('appearance',sh);
    sh.querySelector('#pcb').onclick=()=>sh.querySelector('#pcf').click();
    sh.querySelector('#pcf').onchange=e=>importPC(e.target.files[0],close);
    sh.querySelector('#exc').onclick=()=>confirmChange('Скопировать копию?','В буфере будет полный дневник. Не вставляйте его в мессенджеры и общие чаты.',()=>{
      const t=JSON.stringify(S);try{navigator.clipboard.writeText(t).then(()=>toast('Копия в буфере. Храните её только у себя'),()=>toast('Не получилось скопировать'))}catch(e){toast('Не получилось скопировать')}
    });
    sh.querySelector('#im').onclick=()=>sh.querySelector('#imf').click();
    sh.querySelector('#imf').onchange=e=>importData(e.target.files[0],close);
    sh.querySelector('#imtb').onclick=()=>loadText(sh.querySelector('#imt').value,close);
    const snapRestore=kind=>{
      const snap=storeSnapGet(kind);if(!snap||!snap.raw){toast('Снимка пока нет');return}
      const chk=storeParseText(snap.raw,{source:'local'});if(!chk.ok){toast(chk.err);return}
      confirmChange('Восстановить снимок?',storePreview(chk.data),async()=>{const r=await storeApplyBackup(chk.data);if(!r.ok){toast(r.err);render();return}close();render();toast('Снимок восстановлен')});
    };
    sh.querySelectorAll('[data-snap]').forEach(b=>b.onclick=()=>snapRestore(b.dataset.snap));
    sh.querySelector('#rs-local').onclick=()=>confirmChange('Стереть историю на устройстве?','Дневник на этом телефоне будет очищен. Локальные снимки, карантин и PIN останутся — историю можно вернуть из снимка. Яндекс Диск не удаляется. Синхронизация будет на паузе, иначе облако может вернуть историю.',async()=>{
      const r=await storeWipeLocal();if(!r.ok){toast(r.err);return}close();render();toast('История на устройстве стёрта. Снимки и PIN остались. Диск не тронут.');
    });
    sh.querySelector('#rs-all').onclick=()=>confirmChange('Удалить всю локальную историю и копии?','Это необратимо. Будут удалены дневник, локальные снимки, карантин, облачная база, токен Диска, черновики, PIN, данные напоминаний Android и локальные файлы экспорта приложения. Скачанные вами файлы, чужие копии и Яндекс Диск не удаляются. Отменить после подтверждения нельзя.'+(typeof storeShareWipeHint==='function'?storeShareWipeHint():''),async()=>{
      const r=await storeWipeAllLocal();if(!r.ok){toast(r.err);return}close();render();toast('Локальная история и копии удалены. Диск, скачанные файлы и сетевые копии не тронуты.');
    });
    sh.querySelector('#rs-disk').onclick=()=>confirmChange('Стереть данные на Яндекс Диске?','Будут удалены luna.json и дневные копии в папке приложения. Данные на этом устройстве останутся.',async()=>{
      const r=await storeWipeDisk();toast(r.ok?'Данные на Диске стёрты. На устройстве история осталась.':r.err);
      ydBadge();
      const syncHintEl=sh.querySelector('[data-hint="sync"]');if(syncHintEl)syncHintEl.textContent=syncHint();
    });
    refreshHints();
  },{onClose:clearNotifReturn});
}

const setupW={step:'start',mode:'',name:'',preset:'',time:'',day:'',prev:false,last:'',unknown:false,mark:false,holdStart:false};
function setupReminderHint(){
  const a=notifAccess();
  if(a.browser)return 'Время сохранится в дневнике. Напоминания работают в приложении для Android.';
  if(!a.perm&&typeof AndroidApp.askNotifications==='function')return 'Нажми «Начать», и Луна попросит разрешить уведомления. Можно отказаться.';
  if(!a.perm||!a.channel)return 'Уведомления выключены. Время всё равно сохранится.';
  return '';
}
function setupView(){
  if(setupW.step==='start'&&!setupW.holdStart&&Object.keys(S.days||{}).length)setupW.step='mode';
  const w=setupW, back=w.step!=='start'?`<button class="btn" id="setup-back" type="button">Назад</button>`:'';
  let body='';
  if(w.step==='start')body=`<h2 style="margin:0 0 10px">Как начнём?</h2>
    <button class="btn main setup-choice" data-setup="fresh" id="setup-start">Начать с нуля</button>
    <button class="btn setup-choice" data-setup="restore">Восстановить копию Луны</button>
    <button class="btn setup-choice" data-setup="import">Перенести из «Мой календарь»</button>
    <button class="linkbtn" id="setup-diff" type="button">Чем отличаются копия и перенос?</button>
    <input type="file" id="imf-setup" accept=".json,application/json,text/plain" class="hide">
    <input type="file" id="pcf-setup" class="hide">`;
  else if(w.step==='mode')body=`<h2 style="margin:0 0 10px">Какой режим?</h2>
    <div class="seg" id="mode"><button type="button" data-m="pill" class="${w.mode==='pill'?'on':''}">Пью КОК</button><button type="button" data-m="natural" class="${w.mode==='natural'?'on':''}">Без таблеток</button></div>
    <div class="setup-actions">${back}<button class="btn main" id="setup-next" ${w.mode?'':'disabled'}>Далее</button></div>`;
  else if(w.step==='natural')body=`<h2 style="margin:0 0 10px">Последние месячные</h2>
    <label class="f" for="ls">Когда начались последние месячные?</label><input id="ls" type="date" max="${today()}" value="${esc(w.last)}">
    <label class="row" style="margin-top:12px;gap:10px"><input type="checkbox" id="ls-mark" ${w.mark?'checked':''} style="width:20px;height:20px"> Отметить эти дни как месячные</label>
    <p class="dim sm" id="ls-hint">${w.mark&&w.last?`Отметим ${Math.max(0,Math.min(periodLength(),diff(w.last,today())+1))} ${plural(Math.max(0,Math.min(periodLength(),diff(w.last,today())+1)),'день','дня','дней')}. Интенсивность можно уточнить позже.`:'Интенсивность заранее не считается введённой.'}</p>
    <button class="btn setup-choice" id="ls-unknown" type="button">Не помню / Начать без истории</button>
    <details class="set-nested"><summary>Длина цикла</summary>${cycBlock('natural',S.cyc)}</details>
    <div class="setup-actions">${back}<button class="btn main" id="go">Начать</button></div>`;
  else if(w.step==='pill1')body=`<h2 style="margin:0 0 10px">Препарат и схема</h2>
    <label class="f" for="pn">Какие таблетки?</label><input id="pn" value="${esc(w.name)}" placeholder="Название по инструкции">
    <label class="f" for="ps">Схема по инструкции препарата</label><select id="ps"><option value="">Выбери схему</option>${PRESETS.map(x=>`<option value="${x.id}" ${w.preset===x.id?'selected':''}>${x.name} - ${x.hint}</option>`).join('')}</select>
    <div class="setup-actions">${back}<button class="btn main" id="setup-next">Далее</button></div>`;
  else body=`<h2 style="margin:0 0 10px">Время и номер</h2>
    <label class="f" for="pt">Во сколько пьёшь?</label><input id="pt" type="time" value="${esc(w.time)}">
    <div class="dim sm" id="setup-reminder-hint">${setupReminderHint()}</div>
    <label class="f" for="pd">Какую по счёту таблетку пьёшь сегодня?</label><input id="pd" type="number" min="1" step="1" inputmode="numeric" value="${esc(w.day)}">
    <label class="row" style="margin-top:12px;gap:10px;font-size:15px"><input type="checkbox" id="prev" ${w.prev?'checked':''} style="width:20px;height:20px"> Предыдущие таблетки этой пачки выпиты</label>
    <div class="dim sm">Время прошлых приёмов не подставляется: отметка будет без точного часа.</div>
    <div class="setup-actions">${back}<button class="btn main" id="go">Начать</button></div>`;
  return `<header><h1><span>☾</span> Луна</h1></header><div class="card" id="setup-card">${body}</div>
  <a class="linkbtn" href="privacy.html" id="setup-privacy" style="display:flex;align-items:center;justify-content:center;min-height:44px;margin:0 12px">Политика конфиденциальности</a>
  ${w.step==='start'&&YD.cid?`<div class="card" style="text-align:center"><div class="mut sm">Уже пользуешься Луной на другом устройстве?</div>${ydOn()?`<div class="sm" style="margin-top:6px">${YD.st==='err'?esc(YD.msg):'Загружаю данные из Яндекс Диска…'}</div>`:'<button class="btn small" id="ydin" style="margin-top:8px">Войти через Яндекс</button>'}</div>`:''}`;
}
function bindSetup(){
  const w=setupW, yi=$('#ydin'); if(yi)yi.onclick=ydLogin;
  const keep=()=>{
    if($('#pn'))w.name=$('#pn').value;
    if($('#ps'))w.preset=$('#ps').value;
    if($('#pt'))w.time=$('#pt').value;
    if($('#pd'))w.day=$('#pd').value;
    if($('#prev'))w.prev=$('#prev').checked;
    if($('#ls'))w.last=$('#ls').value;
    if($('#ls-mark'))w.mark=$('#ls-mark').checked;
  };
  const goStep=step=>{keep();w.step=step;render()};
  $('#setup-back')&&($('#setup-back').onclick=()=>{const next=w.step==='pill2'?'pill1':w.step==='pill1'||w.step==='natural'?'mode':'start';if(next==='start')w.holdStart=true;goStep(next)});
  document.querySelectorAll('[data-setup]').forEach(b=>b.onclick=()=>{
    if(b.dataset.setup==='fresh')goStep('mode');
    if(b.dataset.setup==='restore')$('#imf-setup').click();
    if(b.dataset.setup==='import')$('#pcf-setup').click();
  });
  const diffBtn=$('#setup-diff'); if(diffBtn)diffBtn.onclick=()=>sheet(`<h2>Копия и перенос</h2><p class="mut sm">Полная копия Луны возвращает дневник целиком. Перенос из «Мой календарь» только добавляет историю месячных и заметки. До подтверждения ничего не меняется.</p>`);
  const im=$('#imf-setup'); if(im)im.onchange=e=>importData(e.target.files[0]);
  const pc=$('#pcf-setup'); if(pc)pc.onchange=e=>importPC(e.target.files[0]);
  document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{w.mode=b.dataset.m;document.querySelectorAll('[data-m]').forEach(x=>x.classList.toggle('on',x===b));const n=$('#setup-next');if(n)n.disabled=false});
  $('#setup-next')&&($('#setup-next').onclick=()=>{
    keep();
    if(w.step==='mode'){if(!w.mode)return;goStep(w.mode==='pill'?'pill1':'natural');return}
    if(w.step==='pill1'){if(!w.name.trim()||!w.preset){toast('Укажи название и схему');return}goStep('pill2')}
  });
  if(w.step==='natural'){
    bindSteppers($('#app'),S.cyc,U);
    const refreshHint=()=>{
      keep();
      const hint=$('#ls-hint');
      if(!hint)return;
      const n=w.last&&w.last<=today()?Math.max(0,Math.min(periodLength(),diff(w.last,today())+1)):0;
      hint.textContent=w.mark&&n?`Отметим ${n} ${plural(n,'день','дня','дней')}. Интенсивность можно уточнить позже.`:'Интенсивность заранее не считается введённой.';
    };
    $('#ls')&&($('#ls').oninput=refreshHint);
    $('#ls-mark')&&($('#ls-mark').onchange=$('#ls-mark').onclick=refreshHint);
    $('#ls-unknown').onclick=()=>finishSetup({unknown:true});
  }
  $('#go')&&($('#go').onclick=()=>finishSetup());
}
function finishSetup(opts){
  if(storeShellMissing())return;
  const w=setupW, unknown=!!(opts&&opts.unknown);
  if(!unknown){
    if($('#pn'))w.name=$('#pn').value; if($('#ps'))w.preset=$('#ps').value; if($('#pt'))w.time=$('#pt').value; if($('#pd'))w.day=$('#pd').value; if($('#prev'))w.prev=$('#prev').checked; if($('#ls'))w.last=$('#ls').value; if($('#ls-mark'))w.mark=$('#ls-mark').checked;
  }else{w.unknown=true;w.last='';w.mark=false}
  if(w.mode==='pill'){
    if(!w.name.trim()||!w.preset){toast('Укажи название и схему');return}
    if(!w.time||!w.day){toast('Укажи время и номер таблетки');return}
    const x=PRESETS.find(z=>z.id===w.preset);if(!x){toast('Выбери схему');return}
    const day=Number(w.day);
    if(!Number.isInteger(day)||day<1||day>x.active+x.inactive){toast('Укажи целый номер таблетки в пределах схемы');return}
    const access=notifAccess();
    const ask=!access.browser&&!access.perm&&typeof AndroidApp.askNotifications==='function';
    if(!commitS(()=>{
      // The setup decision is saved atomically with the time, before invoking Android.
      // Do not prompt again on the next launch, even if permission was declined.
      if(APP)S.nfAsked=1;
      S.mode='pill';
      const p=P();p.name=w.name.trim();
      Object.assign(p,{preset:x.id,active:x.active,inactive:x.inactive,type:x.type});p.time=w.time;
      p.packs=[add(today(),-(day-1))];
      if(w.prev)for(let i=1;i<day;i++){const k=add(today(),-i);if(packInfo(k).active||P().type==='placebo')S.taken[k]={at:null}}
      if($('#cauto'))S.cyc.auto=$('#cauto').checked;
      S.setup=true;S.since=S.since||today();
    }))return;
    if(ask){try{AndroidApp.askNotifications()}catch(e){toast('Время сохранено. Разрешение на уведомления можно дать в настройках.')}}
  }else{
    if(!unknown&&!w.last){toast('Укажи дату или выбери «Не помню»');return}
    if(!unknown&&w.last>today()){toast('Дата не позже сегодня');return}
    if(!unknown&&w.last&&!w.mark){toast('Чтобы записать месячные, подтверди отметку');return}
    if(!commitS(()=>{
      S.mode='natural';
      if(!unknown&&w.last&&w.mark){
        S.autoPeriodDays=S.autoPeriodDays||{};
        const count=periodLength();
        for(let i=0;i<count;i++){
          const k=add(w.last,i);
          if(k>today())break;
          if((S.days[k]||{}).flow||S.days[k]?.noFlow===true)continue;
          S.days[k]=S.days[k]||{sym:[],note:''};
          S.days[k].flow=i===0?3:2;
          S.autoPeriodDays[k]=w.last;
        }
      }
      if($('#cauto'))S.cyc.auto=$('#cauto').checked;
      S.setup=true;S.since=S.since||today();
    }))return;
  }
  setupW.step='start';render();
}

function hash(s){let h=0;for(const c of s)h=(h*31+c.charCodeAt(0))|0;return Math.abs(h)}
function pickBy(arr,seed){return arr[hash(seed)%arr.length]}
function petSay(t){
  const now=new Date(),h=now.getHours(),pi=S.mode==='pill'?packInfo(t):null,cp=curPeriod(t),seed=t+h;
  if(h<7)return{m:'sleep',s:'Zzz… спокойной ночи 🌙'};
  if(cp&&cp.today)return{m:'cozy',s:pickBy(['Грелку уже нагрела 🫖',`${cp.day}-й день. Я рядом 💗`,'Сегодня можно помедленнее','Плед, чай и сериал?','Обнимаю вместе с грелкой'],seed)};
  if(pi&&pi.active&&!S.taken[t]){const late=(now-schedAt(t))/36e5;if(late>=0)return{m:'idle',s:`Таблетка ждёт 💊 (было в ${P().time})`};if(late>-3)return{m:'idle',s:`Таблетка сегодня в ${P().time} 💊`}}
  if(pi&&S.taken[t])return{m:'happy',s:pickBy(['Таблетка выпита ✨','Галочка на месте!','Отмечено, молодец 💊','Всё по плану ✨'],seed)};
  const ns=nextBleedStart(t);if(ns){const d=diff(t,ns);if(d>=1&&d<=3)return{m:'idle',s:`Через ${d} ${plural(d,'день','дня','дней')} могут начаться месячные. Запасы на месте?`}}
  if(h>=23)return{m:'sleep',s:'Пора баиньки 🌙'};
  const cd=shownCycleDay(t);
  return{m:'idle',s:pickBy([cd?`День цикла ${cd}. Всё спокойно 🌙`:'Привет! 🌙','Я тут 🐾','Как ты сегодня?',h<12?'Доброе утро ☀️':'Хорошего вечера ✨'],seed)};
}
/* ---------- приложение для Android (apk): уведомления и цвет полосок ---------- */
const APP=!!(window.AndroidApp&&window.AndroidApp.setSchedule);
function doseTarget(k, pi=packInfo(k)) {
  if (!S.setup || !pi || (!pi.active && P().type !== 'placebo')) return null;
  const slot=S.blister?.slots?.[pi.day-1];
  if (slot?.role==='break' || blisterSlotExcluded(pi, pi.day-1)) return null;
  const pill=P();
  const anchor=pill.packs.filter(start=>start<=pi.start).sort().pop();
  const packId=pill.packIds?.[anchor] || anchor;
  return [k,pi.start,pi.day,packId,pill.active,pill.inactive,pill.type,pi.active?'active':'placebo'].join('/');
}
function nativeSchedule(){
  if(!APP)return;
  if(typeof storeShellMissing==='function'&&storeShellMissing())return;
  if(typeof storeBroken==='function'&&storeBroken())return;
  const eligible={};
  const N=Object.assign({pill:true,again:true,period:true,last:true},S.notif||{}),out=[],t=today(),now=Date.now();
  const estimate=S.mode==='pill'?pillBleedEstimate():null;
  if (pillBridge && S.setup && N.pill) {
    for (const date of pillRequest('outstanding').dates) {
      const target=doseTarget(date);
      if (target && !S.taken[date]) eligible[target]=date;
    }
  }
  const cutoff=pillBridge ? now-3*36e5 : now;
  for(let i=pillBridge?-1:0;S.setup&&i<30;i++){
    const k=add(t,i);
    if(S.mode==='pill'){
      const pi=packInfo(k);
      const target=doseTarget(k,pi);
      if(N.pill&&target&&!S.taken[k]){
        eligible[target]=k;
        const at=schedAt(k).getTime();
        const pill={target, title:'Луна', text:'Пора выпить таблетку'};
        if(at>cutoff)out.push({...pill,id:'p'+k,at});
        if(N.again&&at+2*36e5>cutoff)out.push({...pill,id:'p2'+k,at:at+2*36e5});
      }
      if(N.last&&pi&&pi.active&&!pi.skipped&&P().inactive>0&&pi.day===P().active&&!(S.brk||{})[pi.start]){const d=parse(k);d.setHours(12,0,0,0);if(+d>cutoff)out.push({id:'l'+k,at:+d,title:'Сегодня последняя активная таблетка',text:'Проверь календарное расписание в Луне.'})}
    }
    const tomorrow=add(k,1);
    const periodTomorrow=N.period&&(estimate?pillBleedCandidates(tomorrow,estimate).some(x=>x.date===tomorrow&&!estimate.owners.has(x.owner)):predBleed(tomorrow)&&!predBleed(k));
    if(periodTomorrow&&!(S.days[k]||{}).flow){const d=parse(k);d.setHours(10,0,0,0);if(+d>cutoff)out.push({id:'b'+k,at:+d,title:'По прогнозу, месячные могут начаться завтра 🩸',text:'Проверь запас средств гигиены'})}
  }
  if (!pillBridge) {
    try { AndroidApp.setSchedule(JSON.stringify(out)); } catch (e) {}
    return;
  }
  // An action can land between a manual edit and this save. Android returns
  // unacknowledged edits before accepting a replacement snapshot.
  for (const item of out) if (item.at<=now) item.onlyIfQueued=true;
  const acknowledged=[];
  for (;;) {
    const reply=pillRequest('save',{state:JSON.stringify(S),items:out,eligible,acknowledged});
    if (!reply.events) break;
    for (const event of reply.events) {
      acknowledged.push(event.token);
      if (doseTarget(event.date)!==event.target) continue;
      const previous=S.taken[event.date];
      if (!previous || Date.parse(previous.at)>event.at) S.taken[event.date]={at:new Date(event.at).toISOString()};
      delete eligible[event.target];
      if (ydOn()) ydSet({chg:Date.now()});
    }
  }
  if (acknowledged.length) {
    localStorage.setItem(KEY,JSON.stringify(S));
    render();
  }
}
function apkBlock(){
  if(!APP)return '';
  return `<h4>📱 Приложение</h4><div class="sm">Версия ${apkCur()||'?'}${apkLatest()>apkCur()?` · есть новая ${apkLatest()}`:''}</div><div class="row" style="margin-top:6px"><button class="btn small" id="apkchk">Проверить обновление</button>${apkLatest()>apkCur()?`<span class="sm">Обновите Луну в RuStore</span>`:''}</div>`;
}
function notifControls(){
  if(!APP)return '';
  const N=Object.assign({pill:true,again:true,period:true,last:true},S.notif||{});
  const a=notifAccess();
  const cb=(k,txt)=>`<label class="set-check"><input type="checkbox" data-nf="${k}" ${N[k]?'checked':''}> ${txt}</label>`;
  const status=[];
  if(!a.perm)status.push(`<div class="sm notif-status" style="color:var(--warn)">Разрешение Android на уведомления выключено. <button class="btn small" id="nfask">Разрешить</button></div>`);
  else if(!a.channel)status.push(`<div class="sm notif-status" style="color:var(--warn)">Канал уведомлений Луны выключен. <button class="btn small" id="nfchan">Открыть настройки канала</button></div>`);
  if(a.perm&&a.channel&&!a.exact)status.push(`<div class="sm notif-status" style="color:var(--warn)">Точное время недоступно: Android может показать напоминание позже. <button class="btn small" id="nfexact">Разрешить точные будильники</button></div>`);
  else if(a.perm&&a.channel&&a.exact)status.push(`<div class="sm notif-status">Разрешение, канал и точное время доступны.</div>`);
  return `${status.join('')}
  ${S.mode==='pill'?cb('pill','Таблетка — в '+P().time)+cb('again','Повторить через 2 часа, если не отмечена')+cb('last','Последняя активная по расписанию'):''}
  ${cb('period','За день до месячных')}
  <div class="dim sm" style="margin-top:6px">На заблокированном экране видно только «Луна». Очередь напоминаний рассчитана на 30 дней.</div>`;
}
function notifBox(){
  if(!APP)return '';
  return `${apkBlock()}<h4>🔔 Уведомления</h4><div class="notif-panel-body">${notifControls()}</div>`;
}
function openNotifSheet(){
  if(!APP)return;
  sheet(`<h2>Напоминания</h2>${notifBox()}`,sh=>{sh.classList.add('notif-sheet');bindNotif(sh)},{onClose:clearNotifReturn});
}
function notifPanelBody(sh){return sh?.querySelector('.set-card[data-sec="notif"] .set-body, .notif-panel-body')}
const NOTIF_RETURN='luna-notif-return';
function rememberNotifReturn(sh){try{sessionStorage.setItem(NOTIF_RETURN,JSON.stringify({at:Date.now(),view:sh.classList.contains('notif-sheet')?'bell':'settings'}))}catch(e){}}
function clearNotifReturn(){try{sessionStorage.removeItem(NOTIF_RETURN)}catch(e){}}
function restoreNotifPanel(){
  let mark=null;try{mark=JSON.parse(sessionStorage.getItem(NOTIF_RETURN));clearNotifReturn()}catch(e){clearNotifReturn()}
  const at=mark?.at||0;
  if(APP&&S.setup&&at&&Date.now()-at>=0&&Date.now()-at<5*60000&&!$('.lock')&&!$('.sheet-bg')){
    if(mark.view==='bell'){openNotifSheet();return}
    openSettings();
    const card=$('.settings-sheet .set-card[data-sec="notif"]');if(card)card.open=true;
  }
}
function refreshNotifPanel(){
  if(!APP)return;
  const sh=$('.notif-sheet,.settings-sheet'),body=notifPanelBody(sh);
  if(!body)return;
  const hint=sh.querySelector('[data-hint="notif"]');if(hint)hint.textContent=notifHint();
  const state=JSON.stringify([notifAccess(),S.mode,P().time,S.notif]);
  if(body.dataset.notifState===state)return;
  body.innerHTML=notifControls();body.dataset.notifState=state;bindNotif(sh);
}
function bindNotif(sh){
  const body=notifPanelBody(sh);
  if(body)body.dataset.notifState=JSON.stringify([notifAccess(),S.mode,P().time,S.notif]);
  const c=sh.querySelector('#apkchk');if(c)c.onclick=()=>apkCheck(true);
  sh.querySelectorAll('[data-nf]').forEach(c=>c.onchange=()=>{
    const key=c.dataset.nf,prev=!!(S.notif||{})[key];
    S.notif=Object.assign({},S.notif||{},{[key]:c.checked});
    save({msg:'Уведомления сохранены',undo:()=>{S.notif=Object.assign({},S.notif||{},{[key]:prev});c.checked=prev;save()}});
    const hint=sh.querySelector('[data-hint="notif"]');if(hint)hint.textContent=notifHint();
  });
  const a=sh.querySelector('#nfask');if(a)a.onclick=()=>{rememberNotifReturn(sh);try{AndroidApp.askNotifications()}catch(e){}toast('Подтверди в окне Android')};
  const ch=sh.querySelector('#nfchan');if(ch)ch.onclick=()=>{rememberNotifReturn(sh);try{AndroidApp.openNotificationSettings()}catch(e){try{AndroidApp.askNotifications()}catch(x){}}toast('Открой канал уведомлений Луны')};
  const ex=sh.querySelector('#nfexact');if(ex)ex.onclick=()=>{rememberNotifReturn(sh);try{AndroidApp.openExactAlarmSettings()}catch(e){}toast('Разреши точные будильники в Android')};
}
if(APP){try{AndroidApp.setBars('#211631')}catch(e){}}
/* новая версия apk: раз в день (после 10:00) смотрим номер сборки в Releases и сравниваем со своим */
function apkCur(){try{return +AndroidApp.versionCode()||0}catch(e){return 0}}
function apkLatest(){return 0}
function apkCheck(force){
  if(!APP||!force)return;
  toast('Проверьте обновление Луны в RuStore');
}
function apkNote(){
  return '';
}
function apkBind(){
  const b=document.getElementById('apkbk');if(b)b.onclick=exportData;
  const l=document.getElementById('apklater');if(l)l.onclick=()=>{try{localStorage.setItem('luna-apkskip',String(apkLatest()))}catch(e){}render()};
}

/* ---------- синхронизация через Яндекс Диск ----------
   Данные лежат у самой хозяйки: "Приложения/Луна" на её Диске. Приложение видит только эту папку.
   Один файл luna.json + копии по дням в папке "Копии" (последние 14). */
const YD={cid:'d7394ecf458b4e3da60b81e8220107bb',redir:'https://sofaleya.github.io/luna/',api:'https://cloud-api.yandex.net/v1/disk/resources',file:'app:/luna.json',dir:'app:/Копии',key:'luna-yd',bkey:'luna-yd-base',okey:'luna-yd-oauth',pkey:'luna-yd-pending',busy:false,again:false,t:null,st:'',msg:''};
function ydGet(){try{return JSON.parse(localStorage.getItem(YD.key)||'{}')||{}}catch(e){return{}}}
function ydSet(p){const m=ydGet();for(const k in p){if(p[k]===undefined)delete m[k];else m[k]=p[k]}try{localStorage.setItem(YD.key,JSON.stringify(m))}catch(e){}return m}
function ydOn(){return !!(YD.cid&&ydGet().tok)}
function ydBase(){try{const t=localStorage.getItem(YD.bkey);return t?JSON.parse(t):undefined}catch(e){return undefined}}
function ydBaseSet(d){try{localStorage.setItem(YD.bkey,JSON.stringify(d))}catch(e){}}
function ydRead(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch(e){return null}}
function ydWrite(key,val){try{if(val)localStorage.setItem(key,JSON.stringify(val));else localStorage.removeItem(key)}catch(e){}}
function ydClearHash(){try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
function ydOauthTake(){const pending=ydRead(YD.okey);ydWrite(YD.okey,null);return pending}
function ydPending(){return ydRead(YD.pkey)}
function ydPendingSet(val){ydWrite(YD.pkey,val)}
function ydState(){const a=new Uint8Array(16);if(crypto&&crypto.getRandomValues)crypto.getRandomValues(a);else for(let i=0;i<a.length;i++)a[i]=Math.floor(Math.random()*256);return [...a].map(b=>b.toString(16).padStart(2,'0')).join('')}
function ydConsumeCallback(){
  const h=location.hash||'';
  if(h.indexOf('access_token=')<0&&h.indexOf('error=')<0&&h.indexOf('state=')<0)return;
  const q=new URLSearchParams(h.slice(1));
  ydClearHash();
  if(typeof STORE_BROKEN!=='undefined'&&STORE_BROKEN?.update)return;
  const pending=ydOauthTake();
  const state=q.get('state')||'';
  const fresh=pending&&pending.state&&state&&pending.state===state&&Date.now()-(pending.at||0)<30*60*1000;
  if(!fresh){
    if(q.get('access_token')||q.get('error'))YD.msg='Вход в Яндекс не подтверждён. Подключение не изменено.';
    return;
  }
  if(q.get('access_token')){
    ydPendingSet({tok:q.get('access_token'),exp:Date.now()+(+q.get('expires_in')||31536000)*1000});
    YD.needConfirm=true;
  }else YD.msg='Яндекс не дал доступ'+(q.get('error')==='access_denied'?': вход отменён':'');
}
ydConsumeCallback();
window.addEventListener('hashchange',()=>{ydConsumeCallback();setTimeout(()=>{if(typeof ydMaybeConfirm==='function')ydMaybeConfirm()},0)});
if(ydPending()?.tok)YD.needConfirm=true;
function ydLogin(){
  const state=ydState();
  ydWrite(YD.okey,{state,at:Date.now()});
  location.href='https://oauth.yandex.ru/authorize?response_type=token&client_id='+YD.cid+'&redirect_uri='+encodeURIComponent(YD.redir)+'&force_confirm=yes&state='+encodeURIComponent(state);
}
function ydAskConfirm(){
  const pending=ydPending();
  if(!pending?.tok||document.getElementById('ydok'))return;
  if(pinHash()&&!unlocked)return;
  const had=ydOn();
  sheet(`<h2>Подключить Яндекс Диск?</h2><p class="mut sm" style="margin:0 0 14px">${had?'Сейчас уже есть подключение. Новая синхронизация начнётся только после подтверждения аккаунта.':'Первая синхронизация начнётся только после подтверждения аккаунта.'} Данные на устройстве не изменятся, пока ты не подтвердишь.</p><div class="row set-confirm"><button class="btn" id="ydno">Отмена</button><button class="btn main" id="ydok" style="width:auto;padding:11px 18px;font-size:15px">Подтвердить</button></div>`,(sh,close)=>{
    sh.querySelector('#ydno').onclick=()=>{ydPendingSet(null);YD.needConfirm=false;close();toast('Подключение Яндекса не изменено')};
    sh.querySelector('#ydok').onclick=()=>{
      const next=ydPending();
      if(!next?.tok){close();return}
      ydSet({tok:next.tok,exp:next.exp,mod:undefined,sent:undefined,last:undefined,daily:undefined});
      ydPendingSet(null);YD.needConfirm=false;close();
      toast('Яндекс Диск подключён');
      ydSync(true);
    };
  },{swipe:false,onClose:()=>{if(ydPending()?.tok){ydPendingSet(null);YD.needConfirm=false}}});
}
function ydMaybeConfirm(){if(YD.needConfirm||ydPending()?.tok)ydAskConfirm()}
function ydOff(){try{localStorage.removeItem(YD.key);localStorage.removeItem(YD.bkey);localStorage.removeItem(YD.okey);localStorage.removeItem(YD.pkey)}catch(e){}YD.st='';YD.needConfirm=false;render()}
function ydReq(method,url){const ac=YD.ac;return fetch(url,{method,headers:{Authorization:'OAuth '+ydGet().tok},signal:ac&&ac.signal}).then(r=>{if(r.status===401){ydSet({tok:undefined,mod:undefined});YD.msg='Вход в Яндекс устарел, войди заново';throw{code:401}}return r})}
function ydOk(r){if(!r.ok)throw{code:r.status};return r}
function ydMeta(){return ydReq('GET',YD.api+'?fields=modified&path='+encodeURIComponent(YD.file)).then(r=>r.status===404?null:ydOk(r).json())}
function ydDownload(){const ac=YD.ac;return ydReq('GET',YD.api+'/download?path='+encodeURIComponent(YD.file)).then(r=>ydOk(r).json()).then(j=>fetch(j.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:ac&&ac.signal})).then(r=>ydOk(r).text()).then(t=>{try{return JSON.parse(t)}catch(e){throw{code:'bad'}}})}
function ydUpload(path,text){const ac=YD.ac;return ydReq('GET',YD.api+'/upload?overwrite=true&path='+encodeURIComponent(path)).then(r=>ydOk(r).json()).then(j=>fetch(j.href,{method:'PUT',body:new Blob([text],{type:'application/json'}),signal:ac&&ac.signal})).then(ydOk)}
async function ydDaily(day,gen){
  const alive=()=>typeof storeSyncAlive!=='function'||storeSyncAlive(gen);
  if(!alive())return;
  await ydReq('PUT',YD.api+'?path='+encodeURIComponent(YD.dir)).then(r=>{if(r.status!==409)ydOk(r)});
  if(!alive())return;
  await ydReq('POST',YD.api+'/copy?overwrite=true&from='+encodeURIComponent(YD.file)+'&path='+encodeURIComponent(YD.dir+'/luna-'+day+'.json')).then(ydOk);
  if(!alive())return;
  const r=await ydReq('GET',YD.api+'?limit=200&sort=name&fields=_embedded.items.name,_embedded.items.path&path='+encodeURIComponent(YD.dir)).then(r=>ydOk(r).json());
  if(!alive())return;
  const it=((r._embedded&&r._embedded.items)||[]).filter(x=>/^luna-\d{4}-\d\d-\d\d\.json$/.test(x.name));
  for(let i=0;i<it.length-14;i++){if(!alive())return;try{await ydReq('DELETE',YD.api+'?permanently=true&path='+encodeURIComponent(it[i].path))}catch(e){}}
}
/* склейка: b - что было в Диске при прошлой синхронизации, l - этот телефон, r - Диск сейчас */
const m3eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const m3obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const m3prims=a=>Array.isArray(a)&&a.every(x=>x===null||typeof x!=='object');
function merge3(b,l,r){
  if(m3eq(l,r))return l;if(m3eq(b,l))return r;if(m3eq(b,r))return l;
  if(l===undefined)return r;if(r===undefined)return l;
  if(m3obj(l)&&m3obj(r)){const bo=m3obj(b)?b:{},o={};for(const k of new Set([...Object.keys(r),...Object.keys(l)])){const v=k==='gone'&&typeof storeMergeGone==='function'?storeMergeGone(bo[k],l[k],r[k]):merge3(bo[k],l[k],r[k]);if(v!==undefined)o[k]=v}return o}
  if(m3prims(l)&&m3prims(r)){const bs=m3prims(b)?b.map(String):[],ls=l.map(String),rs=r.map(String),res=[],had={};
    for(const x of [...l,...r]){const k=String(x);if(had[k])continue;had[k]=1;if(bs.includes(k)&&(!ls.includes(k)||!rs.includes(k)))continue;res.push(x)}return res}
  if(Array.isArray(l)&&Array.isArray(r)&&typeof storeMergeList==='function')return storeMergeList(b,l,r);
  return l;
}
async function ydPush(){
  if(storeShellMissing())return;
  if(typeof storeHold==='function'&&storeHold())return;
  if(typeof storeBroken==='function'&&storeBroken())return;
  const gen=typeof storeGen==='function'?storeGen():0;
  if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
  const chg=ydGet().chg||0;
  await ydUpload(YD.file,JSON.stringify({v:1,app:'luna',savedAt:Date.now(),data:S}));
  if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
  const meta=await ydMeta();if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
  ydSet({mod:meta&&meta.modified,sent:chg});ydBaseSet(S);
  const day=today();if(ydGet().daily!==day){try{await ydDaily(day,gen);if(typeof storeSyncAlive==='function'&&storeSyncAlive(gen))ydSet({daily:day})}catch(e){}}
}
async function ydSync(loud){
  if(storeShellMissing())return;
  if(!ydOn())return;
  if(typeof storeBroken==='function'&&storeBroken())return;
  if(typeof storeHold==='function'&&storeHold()){
    if(loud)toast('Синхронизация на паузе: сначала подтвердите восстановление с Диска или сотрите Диск');
    return;
  }
  if(YD.busy){YD.again=true;return}
  const gen=typeof storeGen==='function'?storeGen():0;
  const op=(YD.op=(YD.op||0)+1);
  YD.ac=typeof AbortController==='function'?new AbortController():null;
  YD.busy=true;YD.busyOp=op;YD.st='wait';ydBadge();
  const run=(async()=>{
    try{
      const m=ydGet(),meta=await ydMeta();
      if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
      if(meta&&meta.modified!==m.mod){
        const r=await ydDownload();const chk=r&&storeInspect(r.data||r,{source:'import'});if(!chk||!chk.ok)throw{code:'bad'};
        if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
        const base=m.mod?storeNormProfile(ydBase()||{}):undefined;
        const mine=storeNormProfile(JSON.parse(JSON.stringify(S)),base);
        const remote=storeNormProfile(chk.data,base||mine);
        const pending=(m.chg||0)>(m.sent||0);
        const staleCloud=pending&&(r.savedAt||0)<(m.chg||0);
        let merged=!S.setup?remote:merge3(base,mine,remote);
        merged=storeApplyGone(storeNormProfile(merged,base||mine));
        if(typeof storeGoneConflict==='function'&&storeGoneConflict(merged,mine,base)){
          if(loud)toast('Конфликт удаления: запись с другого устройства не восстановлена автоматически');
          merged=typeof storeResolveGoneConflict==='function'?storeResolveGoneConflict(merged,mine,base):merged;
        }
        // Local settings saved after the cloud snapshot must not be overwritten by stale remote values.
        if(S.setup&&staleCloud){
          for(const k of ['mode','pill','cyc','notif','pet','appearance','symList','compact','blister'])merged[k]=mine[k];
        }
        if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
        if(!m3eq(merged,mine)){S=fixS(merged);storeApplyGone(S);saveLocal();saveIndSet('saved');if(!document.querySelector('.sheet-bg'))render()}else if(!S.setup)render()
        ydSet({mod:meta.modified});
        if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
        if(!m3eq(merged,remote))await ydPush();
        else ydBaseSet(merged);
      }else if(!meta||(m.chg||0)>(m.sent||0))await ydPush();
      if(typeof storeSyncAlive==='function'&&!storeSyncAlive(gen))return;
      ydSet({last:Date.now()});YD.st='ok';YD.msg='';if(loud)toast('Синхронизировано ✓');
    }catch(e){if(typeof storeHold==='function'&&storeHold()){YD.st='';YD.msg=''}else{YD.st='err';if(!YD.msg)YD.msg=e&&e.code?('ошибка '+e.code):(e&&e.name==='AbortError'?'синхронизация остановлена':'нет связи с Яндексом');if(loud)toast('Не получилось: '+YD.msg);if(document.getElementById('saveind'))saveIndSet('err',YD.msg||'Ошибка синхронизации')}}
    finally{
      if(YD.busyOp===op){
        YD.busy=false;YD.inflight=null;ydBadge();
        if(YD.again&&!(typeof storeHold==='function'&&storeHold())&&!storeShellMissing()){YD.again=false;ydSync()}
      }
    }
  })();
  YD.inflight=run;
  return run;
}
function ydCopyReady(){if(!ydOn()||(typeof storeHold==='function'&&storeHold()))return false;const m=ydGet();return !!(m.last&&m.mod)}
function ydIcon(){if(!ydOn())return '<span style="opacity:.45">☁︎</span>';if(YD.st==='err')return '<span style="color:var(--bad)">☁︎</span>';if(YD.st==='wait')return '<span style="color:var(--warn)">☁︎</span>';if(!ydCopyReady())return '<span style="opacity:.45">☁︎</span>';return '<span style="color:var(--ok)">☁︎</span>'}
function ydWhen(){const l=ydGet().last;if(!l)return 'ещё не было';const d=new Date(l);return (key(d)===today()?'сегодня':fmt(key(d)))+' в '+d.toTimeString().slice(0,5)}
function snapWhen(snap){
  if(!snap)return '';
  if(snap.at){const d=new Date(snap.at);return (key(d)===today()?'сегодня':fmt(key(d)))+' в '+d.toTimeString().slice(0,5)}
  return snap.day?fmt(snap.day):'';
}
function snapshotList(){
  const rows=[];
  const pre=storeSnapGet('pre'), daily=storeSnapGet('daily');
  rows.push(`<button class="btn small snap-row" type="button" id="snap-pre" data-snap="pre">${pre&&pre.raw?'Перед заменой · '+esc(snapWhen(pre)):'Перед заменой · снимка пока нет'}</button>`);
  rows.push(`<button class="btn small snap-row" type="button" id="snap-day" data-snap="daily">${daily&&daily.raw?'Ежедневный · '+esc(snapWhen(daily)):'Ежедневный · снимка пока нет'}</button>`);
  storeUpdateSnapshots().forEach(snap=>rows.push(`<button class="btn small snap-row" type="button" data-snap="update:${esc(snap.id)}" data-update-snap="${esc(snap.id)}">Перед обновлением · ${esc(snapWhen(snap))}</button>`));
  return rows.join('');
}
function ydBox(){
  const hold=typeof storeHold==='function'&&storeHold();
  const tech=`<details class="sync-tech"><summary class="dim sm">Технические детали</summary><p class="dim sm">Папка на Диске: Приложения/Луна. Облачная копия подтверждается только после успешной синхронизации.</p></details>`;
  if(!YD.cid)return `<div class="dim sm">Скоро: ждём подключения приложения к Яндексу.</div>`;
  if(!ydOn())return `<div class="sm">Яндекс Диск не подключён</div><div class="dim sm">Данные остаются на этом устройстве. Облачная копия появится только после входа и успешной синхронизации.</div>${YD.msg?`<div class="sm" style="color:var(--bad);margin-top:6px">${esc(YD.msg)}</div>`:''}<button class="btn small" id="ydin" style="margin-top:8px">Войти через Яндекс</button>${tech}`;
  const last=ydGet().last;
  let status='подключён';
  let next='Можно синхронизировать сейчас.';
  if(hold){status='пауза';next='Снимите паузу, если нужно снова сверять историю с Диском.';}
  else if(YD.st==='wait'){status='идёт синхронизация';next='Дождитесь окончания.';}
  else if(YD.st==='err'){status='ошибка';next='Проверьте связь и синхронизируйте снова.';}
  else if(!last){status='подключён';next='Успешной синхронизации ещё не было. Наличие облачной копии пока не подтверждено.';}
  return `<div class="sm yd-status">Яндекс Диск: ${status} ${ydIcon()}</div>
    <div class="mut sm">Последняя успешная синхронизация: ${last?ydWhen():'ещё не было'}</div>
    ${YD.st==='err'?`<div class="sm" style="color:var(--bad)">${esc(YD.msg||'нет связи с Яндексом')}</div>`:''}
    ${hold?`<div class="sm" style="color:var(--warn)">Синхронизация на паузе. Облако само не меняет дневник.</div>`:''}
    <div class="dim sm">${next}</div>
    <div class="row" style="margin-top:8px"><button class="btn small" id="ydnow">${hold?'Снять паузу':'Синхронизировать сейчас'}</button><button class="btn small" id="ydout">Отключить</button></div>${tech}`;
}
function bindYdBox(sh){const a=sh.querySelector('#ydin'),b=sh.querySelector('#ydnow'),c=sh.querySelector('#ydout');
  if(a)a.onclick=ydLogin;if(b)b.onclick=()=>{
    if(storeHold()){confirmChange('Снять паузу синхронизации?','История на Диске может снова появиться на этом устройстве.',()=>{storeHoldSet(false);ydSync(true)});return}
    ydSync(true);
  };if(c)armed(c,()=>{ydOff();const bx=sh.querySelector('#ydbox');if(bx){bx.innerHTML=ydBox();bindYdBox(sh)}toast('Яндекс Диск отключён. Данные на телефоне остались. Файлы на Диске не удаляются.')})}
function ydBadge(){const b=document.getElementById('ydb');if(b)b.innerHTML=ydIcon();const bx=document.getElementById('ydbox');if(bx){bx.innerHTML=ydBox();bindYdBox(bx.closest('.sheet'))}}

/* ---------- код-пароль: хранится только на этом устройстве (хэш) ---------- */
const PINK='luna-pin';let unlocked=false,hiddenAt=0;
function pinHash(){try{return localStorage.getItem(PINK)}catch(e){return null}}
async function sha(t){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('luna:'+t));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function keypad(title,sub,onDone,extra){
  const bg=document.createElement('div');bg.className='lock';let v='';
  bg.innerHTML=`<div class="lk"><div style="font-size:40px">☾</div><div class="lt">${title}</div><div class="ls mut sm">${sub||''}</div><div class="dots">${'<i></i>'.repeat(4)}</div><div class="pad">${[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(x=>x===''?'<span></span>':`<button data-k="${x}">${x}</button>`).join('')}</div>${extra||''}</div>`;
  document.body.appendChild(bg);
  const dots=()=>bg.querySelectorAll('.dots i').forEach((d,i)=>d.classList.toggle('on',i<v.length));
  const api={close:()=>bg.remove(),fail:(msg)=>{v='';dots();bg.querySelector('.ls').textContent=msg;bg.querySelector('.dots').classList.add('shake');setTimeout(()=>bg.querySelector('.dots').classList.remove('shake'),400)},el:bg,sub:(t)=>{bg.querySelector('.ls').textContent=t},title:(t)=>{bg.querySelector('.lt').textContent=t}};
  bg.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{const k=b.dataset.k;if(k==='⌫')v=v.slice(0,-1);else if(v.length<4)v+=k;dots();if(v.length===4){const x=v;setTimeout(()=>{v='';dots();onDone(x,api)},120)}});
  return api;
}
function lockNow(){
  if(!pinHash()||document.querySelector('.lock'))return;unlocked=false;
  keypad('Луна','введи код',async(x,api)=>{if(await sha(x)===pinHash()){unlocked=true;api.close();if(typeof ACT!=='undefined'&&ACT&&!window._actDone){window._actDone=1;runAct()}ydMaybeConfirm()}else api.fail('неверный код')},
    `<button class="linkbtn" id="pinforgot">Забыла код</button>`);
  const f=document.getElementById('pinforgot');if(f)armed(f,()=>{
    const synced=ydOn();
    try{localStorage.removeItem(PINK);if(!synced)localStorage.removeItem(KEY);else{localStorage.removeItem(KEY);localStorage.removeItem(YD.bkey);ydSet({mod:undefined,sent:undefined})}localStorage.removeItem(YD.okey);localStorage.removeItem(YD.pkey)}catch(e){}
    if(pillBridge)pillRequest('clear');
    location.reload()});
}
function drawPinBox(sh){
  const box=sh.querySelector('#pinbox');if(!box)return;
  box.innerHTML=pinHash()?`<div class="sm">Код включён 🔒. Луна спросит его при открытии.</div><div class="row" style="margin-top:8px"><button class="btn small" id="pinch">Сменить код</button><button class="btn small" id="pinoff">Выключить</button></div>`
   :`<div class="dim sm">4 цифры при каждом открытии. Код хранится только на этом устройстве. Если забудешь - придётся стереть данные тут${YD.cid?' (с Яндекс Диском они вернутся)':''}.</div><button class="btn small" id="pinon" style="margin-top:8px">Поставить код</button>`;
  const setNew=()=>{let first=null;keypad('Новый код','придумай 4 цифры',async(x,api)=>{if(!first){first=x;api.title('Ещё раз');api.sub('повтори код')}else if(x===first){try{localStorage.setItem(PINK,await sha(x))}catch(e){}unlocked=true;api.close();drawPinBox(sh);toast('Код поставлен 🔒')}else{first=null;api.title('Новый код');api.fail('не совпало, давай сначала')}},'<button class="linkbtn" id="pincancel">Отмена</button>');document.getElementById('pincancel').onclick=()=>document.querySelector('.lock').remove()};
  const check=(then)=>{keypad('Текущий код','',async(x,api)=>{if(await sha(x)===pinHash()){api.close();then()}else api.fail('неверный код')},'<button class="linkbtn" id="pincancel">Отмена</button>');document.getElementById('pincancel').onclick=()=>document.querySelector('.lock').remove()};
  const on=box.querySelector('#pinon'),ch=box.querySelector('#pinch'),off=box.querySelector('#pinoff');
  if(on)on.onclick=setNew;if(ch)ch.onclick=()=>check(setNew);
  if(off)off.onclick=()=>check(()=>{try{localStorage.removeItem(PINK)}catch(e){}drawPinBox(sh);toast('Код выключен')});
}

/* ---------- импорт из "Мой календарь" ---------- */
async function pcFiles(buf){
  let u=new Uint8Array(buf);
  if(u[0]===0xAC&&u[1]===0xED){const parts=[];let i=4;
    while(i<u.length){const t=u[i];if(t===0x7A){const n=((u[i+1]<<24)|(u[i+2]<<16)|(u[i+3]<<8)|u[i+4])>>>0;parts.push(u.subarray(i+5,i+5+n));i+=5+n}else if(t===0x77){const n=u[i+1];parts.push(u.subarray(i+2,i+2+n));i+=2+n}else break}
    const o=new Uint8Array(parts.reduce((a,p)=>a+p.length,0));let q=0;parts.forEach(x=>{o.set(x,q);q+=x.length});u=o}
  let z=-1;for(let i=0;i<u.length-3;i++)if(u[i]===0x50&&u[i+1]===0x4b&&u[i+2]===3&&u[i+3]===4){z=i;break}
  if(z<0)throw new Error('nozip');u=u.slice(z);
  const dv=new DataView(u.buffer);let e=-1;
  for(let i=u.length-22;i>=0;i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
  if(e<0)throw new Error('noeocd');
  const cnt=dv.getUint16(e+10,true);let cd=dv.getUint32(e+16,true);const files={};
  for(let n=0;n<cnt;n++){
    const meth=dv.getUint16(cd+10,true),csz=dv.getUint32(cd+20,true),nl=dv.getUint16(cd+28,true),el=dv.getUint16(cd+30,true),cl=dv.getUint16(cd+32,true),off=dv.getUint32(cd+42,true);
    const name=new TextDecoder().decode(u.subarray(cd+46,cd+46+nl));
    const ds=off+30+dv.getUint16(off+26,true)+dv.getUint16(off+28,true);
    files[name]={meth,data:u.slice(ds,ds+csz)};cd+=46+nl+el+cl;
  }
  return files;
}
async function pcRead(f){
  let b=f.data;
  if(f.meth===8)b=new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  const s=new TextDecoder().decode(b),K='Period';let o='';
  for(let i=0;i<s.length;i++)o+=i%2?s[i]:String.fromCharCode(s.charCodeAt(i)^K.charCodeAt((i>>1)%K.length));
  try{return JSON.parse(o)}catch(e){try{return JSON.parse(o.slice(0,-1)+']')}catch(e2){return null}}
}
async function importPC(file,close){
  if(!file)return;
  try{
    const fs=await pcFiles(await file.arrayBuffer());
    const per=fs['1.period']?await pcRead(fs['1.period']):null;
    const notes=fs['1.note']?await pcRead(fs['1.note']):[];
    if(!per)throw new Error('noperiod');
    let np=0,nn=0,nw=0;const t=today();
    for(const p of per){if(/^\d{4}-\d\d-\d\d$/.test(p.date_str))np++}
    for(const n of (notes||[])){if(n&&/^\d{4}-\d\d-\d\d$/.test(n.date_str)&&n.note&&n.note.trim())nn++;if(n&&n.weight>0)nw++}
    confirmChange('Перенести историю?',`Будет добавлено: ${np} ${plural(np,'месячные','месячных','месячных')}, ${nn} ${plural(nn,'заметка','заметки','заметок')}${nw?', вес':''}. Это не полная копия Луны. До подтверждения дневник не изменится.`,()=>{
      np=0;nn=0;nw=0;
      const first=!S.setup;
      if(!commitS(()=>{
        for(const p of per){
          const st=p.date_str;if(!/^\d{4}-\d\d-\d\d$/.test(st))continue;
          const len=Math.min(15,Math.max(1,Math.abs(+p.period||4)+1));np++;
          for(let i=0;i<len;i++){const k=add(st,i);if(k>t)break;S.days[k]=S.days[k]||{sym:[],note:''};if(!S.days[k].flow&&S.days[k].noFlow!==true){S.days[k].flow=i<2?3:2;S.autoPeriodDays=S.autoPeriodDays||{};S.autoPeriodDays[k]=st}}
          if(add(st,len-1)<t)S.ended[st]=true;
        }
        for(const n of (notes||[])){
          const k=n.date_str;if(!/^\d{4}-\d\d-\d\d$/.test(k))continue;
          const d=S.days[k]=S.days[k]||{sym:[],note:''};
          if(n.note&&n.note.trim()){const tx=n.note.trim();if(!(d.note||'').includes(tx)){d.note=d.note?d.note+'\n'+tx:tx;nn++}}
          if(n.weight>0&&!d.w){d.w=Math.round(n.weight*0.45359237*10)/10;nw++}
          if(n.temperature>0&&!d.temp){const tc=n.temperature>50?(n.temperature-32)*5/9:n.temperature;d.temp=Math.round(tc*10)/10}
          if(n.symptom&&typeof n.symptom==='string'&&n.symptom.trim()){d.note=d.note?d.note+'\n'+n.symptom.trim():n.symptom.trim()}
          clean(k);
        }
      }))return;
      if(first){setupW.step='mode';setupW.mode='';setupW.holdStart=false;}
      if(close)close();else render();
      toast(`Перенесено: ${np} ${plural(np,'месячные','месячных','месячных')}, ${nn} ${plural(nn,'заметка','заметки','заметок')}${nw?', вес':''}`);
    });
  }catch(e){toast('Не получилось прочитать файл. Это точно копия из "Мой календарь"?')}
}

/* ---------- копии и сводка ---------- */
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
function exportData(){download('luna-'+today()+'.json',JSON.stringify(S,null,1),'application/json');toast('Копия скачана')}
function loadText(txt,close){
  const chk=storeParseText(txt,{source:'import'});
  if(!chk.ok){toast(chk.err||'Это не похоже на копию Луны');return}
  confirmChange('Восстановить копию?',storePreview(chk.data),async()=>{
    const r=await storeApplyBackup(chk.data);
    if(!r.ok){toast(r.err);render();return}
    P().packIds=Object.fromEntries((P().packs||[]).map(start=>[start,(P().packIds||{})[start]||newPackId()]));
    if(!save()){render();return}
    if(close)close();render();toast('Копия загружена');
  });
}
function importData(f,close){if(!f)return;const r=new FileReader();r.onload=()=>loadText(r.result,close);r.readAsText(f)}
function reportInRange(k,from,to){return k>=from&&k<=to}
function clipReportEpisode(e,from,to){
  const start=e.start<from?from:e.start, end=e.end>to?to:e.end;
  if(start>end)return null;
  let n=0,known=0,pads=0,mx=0;
  for(let x=start;x<=end;x=add(x,1)){
    if(!((S.days[x]||{}).flow>0))continue;
    n++;known=Math.max(known,knownFlow(x));
    const p=(S.days[x]||{}).pads||0;pads+=p;mx=Math.max(mx,p);
  }
  return n?{start,end,n,known,pads,mx,kind:e.kind}:null;
}
function doctorReportText(opt={}){
  const months=opt.months||6;
  const to=today();
  const from=add(to,-Math.round(months*30.5));
  const eps=episodes().map(e=>clipReportEpisode(e,from,to)).filter(Boolean);
  const on=k=>opt[k]!==false;
  let t='Отчёт для врача за '+months+' мес. ('+fmt(from)+' - '+fmt(to)+')\n';
  t+='Только фактические отметки. Прогноз сюда не входит.\n';
  if(S.mode==='pill'&&on('pills')){
    let exp=0,ok=0,late=0,unknown=0;
    for(let k=from;k<=to;k=add(k,1)){
      const pi=packInfo(k);if(!pi||!pi.active)continue;
      const marked=!!S.taken[k];
      if(S.since&&k<S.since&&!marked)continue;
      if(k===to&&!marked&&Date.now()<+schedAt(k))continue;
      exp++;if(marked){ok++;if(!takenAt(S.taken[k]))unknown++;else if(lateH(k)>=12)late++}
    }
    t+='Препарат: '+P().name+', схема '+P().active+'+'+P().inactive+(P().inactive?(P().type==='placebo'?' плацебо':' перерыв'):'')+', план приёма в '+P().time+'\n';
    if(exp)t+='Отметок приёма активных таблеток: '+ok+' из '+exp+', без отметки: '+(exp-ok)+(unknown?', время не указано: '+unknown:'')+(late?', позже плана на 12 ч и более: '+late:'')+'\n';
  }
  if(on('bleed')){
    t+='\nКровотечения:\n';
    if(!eps.length)t+='не отмечено\n';
    eps.forEach(e=>{t+='- '+fmtShort(e.start)+(e.end!==e.start?'-'+fmtShort(e.end):'')+': '+e.n+' дн., '+(e.known?'максимум "'+flowFactText(e.known)+'"':flowFactText(0))+(e.pads?', средств гигиены: '+e.pads+' (до '+e.mx+' в день)':'')+(e.kind?' ('+e.kind+')':'')+'\n'});
  }
  if(on('meds')){
    const md=[];Object.entries(S.days).forEach(([k,d])=>{if(reportInRange(k,from,to))(d.meds||[]).forEach(m=>md.push(fmtShort(k)+' '+m.n))});
    if(md.length)t+='\nОбезболивающее ('+md.length+' раз): '+md.sort().join('; ')+'\n';
  }
  if(on('visits')){
    const vs=(S.visits||[]).filter(v=>reportInRange(v.date,from,to)).sort((a,b)=>a.date<b.date?-1:1);
    if(vs.length)t+='\nВизиты и анализы:\n'+vs.map(v=>'- '+fmtShort(v.date)+'.'+parse(v.date).getFullYear()+' '+v.type+(opt.notes&&v.note?': '+v.note:'')).join('\n')+'\n';
  }
  if(on('sym')){
    const cnt={};Object.entries(S.days).forEach(([k,d])=>{if(reportInRange(k,from,to))(d.sym||[]).forEach(s=>cnt[s]=(cnt[s]||0)+1)});
    const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]);
    if(top.length)t+='\nСимптомы: '+top.map(([s,c])=>s.toLowerCase()+' - '+c).join(', ')+'\n';
    const moods=Object.entries(S.days).filter(([k,d])=>reportInRange(k,from,to)&&d.mood).sort();
    if(moods.length)t+='Настроение: '+moods.map(([k,d])=>fmtShort(k)+' '+d.mood).join('; ')+'\n';
  }
  if(opt.notes){
    const notes=Object.entries(S.days).filter(([k,d])=>reportInRange(k,from,to)&&d.note).sort();
    if(notes.length)t+='\nЛичные заметки:\n'+notes.map(([k,d])=>'- '+fmtShort(k)+': '+d.note).join('\n')+'\n';
  }
  return t;
}
async function copyDoctorReport(t,sh){
  const fail=()=>{
    const err=sh&&sh.querySelector('#rep-copy-err');
    if(err)err.hidden=false;
    const dl=sh&&sh.querySelector('#rep-download');
    if(dl)dl.hidden=false;
    toast('Не получилось скопировать. Можно скачать файл отчёта.');
  };
  try{
    if(!navigator.clipboard||!navigator.clipboard.writeText)throw new Error('clipboard');
    await navigator.clipboard.writeText(t);
    toast('Отчёт скопирован — вставьте его в сообщение врачу');
    return true;
  }catch(e){fail();return false}
}
function shareDoctorReport(t){
  if(!navigator.share){toast('Поделиться сейчас нельзя. Скопируйте отчёт.');return}
  navigator.share({title:'Отчёт для врача',text:t}).catch(e=>{
    if(e&&e.name==='AbortError')return;
    toast('Не получилось поделиться. Скопируйте отчёт.');
  });
}
function doctorSummary(){
  const state={months:6,bleed:true,sym:true,pills:S.mode==='pill',visits:true,meds:true,notes:false};
  let shown='';
  const box=()=>doctorReportText(state);
  sheet(`<h2>Отчёт для врача</h2>
    <label class="f" for="rep-months">Период</label>
    <select id="rep-months"><option value="3">3 месяца</option><option value="6" selected>6 месяцев</option><option value="12">12 месяцев</option></select>
    <div class="rep-secs">
      <label class="set-check"><input type="checkbox" data-rep="bleed" checked> Кровотечения</label>
      <label class="set-check"><input type="checkbox" data-rep="sym" checked> Симптомы и настроение</label>
      ${S.mode==='pill'?'<label class="set-check"><input type="checkbox" data-rep="pills" checked> Приём таблеток</label>':''}
      <label class="set-check"><input type="checkbox" data-rep="visits" checked> Визиты</label>
      <label class="set-check"><input type="checkbox" data-rep="meds" checked> Обезболивающее</label>
      <label class="set-check"><input type="checkbox" data-rep="notes"> Личные заметки</label>
    </div>
    <pre id="rep-preview" class="rep-preview"></pre>
    <p id="rep-copy-err" class="empty-note" hidden>Не получилось скопировать. Скачайте файл или попробуйте ещё раз.</p>
    <div class="rep-actions"><button class="btn main" id="rep-export">Скопировать отчёт</button>
    <button class="btn full" id="rep-share">Поделиться</button>
    <button class="btn full" id="rep-download" hidden>Скачать файл</button>
    <button class="btn full" id="rep-cancel">Отмена</button></div>`,(sh,close)=>{
    const refresh=()=>{
      state.months=+sh.querySelector('#rep-months').value;
      sh.querySelectorAll('[data-rep]').forEach(c=>{state[c.dataset.rep]=c.checked});
      shown=box();
      sh.querySelector('#rep-preview').textContent=shown;
    };
    sh.querySelector('#rep-months').onchange=refresh;
    sh.querySelectorAll('[data-rep]').forEach(c=>c.onchange=refresh);
    refresh();
    sh.querySelector('#rep-export').onclick=async()=>{if(await copyDoctorReport(shown,sh))close(true);else sh.querySelector('#rep-download').hidden=false};
    sh.querySelector('#rep-share').onclick=()=>shareDoctorReport(shown);
    sh.querySelector('#rep-download').onclick=()=>download('luna-otchet.txt',shown,'text/plain');
    sh.querySelector('#rep-cancel').onclick=()=>close();
  });
}

/* ---------- мелочи ---------- */
let toastT;
function toast(msg,undo){document.querySelectorAll('.toast').forEach(x=>x.remove());const d=document.createElement('div');d.className='toast';d.setAttribute('role','status');d.innerHTML=`<span>${esc(msg)}</span>${undo?'<button>Вернуть</button>':''}`;document.body.appendChild(d);if(undo)d.querySelector('button').onclick=()=>{d.remove();undo()};clearTimeout(toastT);toastT=setTimeout(()=>d.remove(),4000)}
const tabScroll = {};
window.addEventListener('popstate',()=>{if(window.__lunaSheetGuard){try{history.pushState({lunaSheet:1},'')}catch(e){} window.__lunaSheetGuard()}});
function changeTab(next) {
  if (window.__lunaSheetGuard) {
    window.__lunaSheetGuard();
    if (document.querySelector('.sheet-bg')) return;
  }
  if (next===tab) { scrollTo(0,0); return; }
  tabScroll[tab]=scrollY;
  tab=next;
  render();
  scrollTo(0,tabScroll[tab]||0);
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>changeTab(b.dataset.tab));
$('#quick-entry').onclick=()=>openDay(today());
let renderedDay=today();
function refreshDailyView() {
  if ($('.sheet-bg') || $('.lock')) return;
  const day=today();
  if (tab!=='today' && renderedDay===day) return;
  if (document.activeElement?.matches('#app :focus-visible, #app input, #app textarea')) return;
  renderedDay=day;
  render();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshDailyView();refreshNotifPanel()}});
window.addEventListener('focus',refreshNotifPanel);
setInterval(refreshDailyView,60000);
const ACT=(()=>{const a=new URLSearchParams(location.search).get('a');if(a){try{history.replaceState(null,'',location.pathname)}catch(e){}}return a})();
function runAct(){if(!ACT||!S.setup)return;const t=today();
  if(ACT==='pill'){if(S.mode!=='pill')return;const pi=packInfo(t);if(!pi){toast('Пачка не начата');return}if(!pi.active&&P().type==='break'){toast('Сегодня перерыв, таблетку не пьём');return}if(S.taken[t]){toast('Сегодня уже отмечено ✓');return}S.taken[t]={at:new Date().toISOString()};save();render();toast('Отмечено: выпила 💊')}
  if(ACT==='start')periodCalendarMode('start')}
if(typeof render==='function'){const lunaRender=render;render=function(){if(storeShellMissing()){const app=document.getElementById('app');const nav=document.querySelector('nav.tabs');if(nav)nav.classList.add('hide');if(app){app.dataset.screen='shell';app.innerHTML='<header><h1><span>☾</span> Луна</h1></header><div class="card" id="store-shell"><h2 style="margin:0 0 8px">Нужно перезагрузить Луну</h2><p class="mut" style="margin:0 0 10px">Часть файлов приложения не загрузилась. Данные на устройстве не изменены.</p><button class="btn" id="store-reload">Перезагрузить</button></div>';const b=document.getElementById('store-reload');if(b)b.onclick=()=>location.reload()}return}return lunaRender()}}
if(!storeShellMissing()&&pillBridge)nativeSchedule();
render();
if(!storeShellMissing()){ydSync();setInterval(()=>ydSync(),5*60000)}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hiddenAt=Date.now();else{if(!storeShellMissing())nativeSchedule();if(!storeShellMissing()&&!storeBroken()&&pinHash()&&hiddenAt&&Date.now()-hiddenAt>60000)lockNow();if(!storeShellMissing())ydSync()}});
if(!storeShellMissing()&&!storeBroken()){lockNow();if(!pinHash()){runAct();ydMaybeConfirm()}nativeSchedule();apkCheck();if(APP&&S.setup){try{if(!AndroidApp.notificationsAllowed()&&!S.nfAsked){S.nfAsked=1;saveLocal();AndroidApp.askNotifications()}}catch(e){}}}
if(!storeShellMissing()&&!storeBroken()){restoreNotifPanel();if(saveInd.st!=='err')storeUpdateBootFinish();}
window.lunaBeforeUpdate=async({build,phase})=>{
  window.lunaUpdateGuardMessage='';
  if(!['before-activate','before-reload'].includes(phase)||storeShellMissing()||storeBroken())return false;
  if(document.querySelector('.sheet-bg,.lock')||YD.busy||YD.inflight||YD.again||saveInd.st==='err'){
    window.lunaUpdateGuardMessage='Сначала заверши запись или синхронизацию.';
    return false;
  }
  try{
    const authoritative=storeRawProfile({strict:true});
    // A diary open in memory is not a first-time empty installation.
    if(S.setup && authoritative.raw==null){
      window.lunaUpdateGuardMessage='Не удалось прочитать сохранённый профиль. Старая версия остаётся.';
      return false;
    }
    if(storeSnapUpdate(build,authoritative))return true;
  }catch{}
  window.lunaUpdateGuardMessage='Не удалось сохранить копию. Старая версия остаётся.';
  return false;
};
// Update discovery uses the running HTML's build, never a remembered version flag.
function lunaWorkerMessage(worker,type,build,timeout=4000){
  return new Promise(resolve=>{
    if(!worker){resolve('retry');return}
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();resolve('retry')},timeout);
    channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.status||'retry')};
    try{worker.postMessage({type,build},[channel.port2])}catch{clearTimeout(timer);channel.port1.close();resolve('retry')}
  });
}
async function lunaFindWorker(reg,build){
  const deadline=performance.now()+25000;
  while(performance.now()<deadline){
    const waiting=reg.waiting;
    if(waiting&&await lunaWorkerMessage(waiting,'CHECK',build)==='verified')return {worker:waiting,waiting:true};
    const active=reg.active;
    if(active&&await lunaWorkerMessage(active,'CHECK',build)==='verified')return {worker:active,waiting:false};
    if(!reg.installing&&!reg.waiting&&active&&performance.now()+8000>deadline)break;
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  throw Error('shell unavailable');
}
async function lunaUpdateNow(remote,bar){
  const button=bar.querySelector('button'),label=bar.querySelector('span');
  if(button.disabled)return;
  button.disabled=true;button.textContent='Готовим версию…';
  let onController;
  try {
    if(!navigator.serviceWorker)throw Error('no worker');
    const latest=await fetch('version.txt?t='+Date.now(),{cache:'no-store'});
    if(!latest.ok)throw Error('version unavailable');
    remote=(await latest.text()).trim();
    if(!/^[0-9a-f]{40}$/.test(remote)||remote===document.querySelector('meta[name="luna-build"]')?.content)throw Error('version unavailable');
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg)throw Error('no registration');
    await reg.update();
    const target=await lunaFindWorker(reg,remote);
    // Integration contract (#23): the host provides an async hook that saves a
    // fresh local snapshot, guards dirty editors/busy sync (and checks again
    // before resolving true). Missing/false/throw is deliberately fail-closed.
    // No automatic page reload, state save or backup invocation from polling.
    if(typeof window.lunaBeforeUpdate!=='function'){
      label.textContent='Версия готова. Проверка сохранения данных ещё недоступна.';
      button.textContent='Повторить';button.disabled=false;return;
    }
    if(await window.lunaBeforeUpdate({build:remote,phase:'before-activate'})!==true){
      label.textContent=window.lunaUpdateGuardMessage||'Сначала заверши запись или синхронизацию.';
      button.textContent='Повторить';button.disabled=false;return;
    }
    if(target.waiting){
      const changed=new Promise(resolve=>{
        onController=()=>resolve(true);
        navigator.serviceWorker.addEventListener('controllerchange',onController,{once:true});
        setTimeout(()=>resolve(false),15000);
      });
      const result=await lunaWorkerMessage(target.worker,'ACTIVATE',remote,15000);
      if(result==='close-tabs'){
        label.textContent='Версия готова. Закрой все вкладки Луны и открой её снова.';
        button.textContent='Повторить';button.disabled=false;return;
      }
      if(result!=='verified'||!await changed)throw Error('activation incomplete');
    }
    // A corrupted waiting cache may have become active but not usable. Ask
    // again after controllerchange; never assume that activation proves launch.
    if(await lunaWorkerMessage(navigator.serviceWorker.controller,'CHECK',remote,15000)!=='verified')throw Error('version unavailable');
    // The verified worker may have changed controllers while the hook was
    // pending. Recheck editor/sync/snapshot immediately before touching the page.
    if(await window.lunaBeforeUpdate({build:remote,phase:'before-reload'})!==true){
      label.textContent=window.lunaUpdateGuardMessage||'Сначала заверши запись или синхронизацию.';
      button.textContent='Повторить';button.disabled=false;return;
    }
    location.reload();
  } catch {
    label.textContent='Не удалось подготовить обновление. Старая версия остаётся.';
    button.textContent='Повторить';button.disabled=false;
  } finally {
    if(onController)navigator.serviceWorker.removeEventListener('controllerchange',onController);
  }
}
async function lunaCheckUpdates(){
  const current=document.querySelector('meta[name="luna-build"]')?.content;
  if(current==='development'||storeShellMissing()||storeBroken()||!navigator.onLine)return;
  try{
    const res=await fetch('version.txt?t='+Date.now(),{cache:'no-store'});
    if(!res.ok)return;
    const remote=(await res.text()).trim();
    if(!/^[0-9a-f]{40}$/.test(remote)||current===remote)return;
    const existing=document.getElementById('luna-update-bar');
    if(existing)return;
    const bar=document.createElement('div');
    bar.id='luna-update-bar';
    bar.style.cssText='position:fixed;bottom:76px;left:12px;right:12px;max-width:500px;margin:auto;z-index:9999;background:#38233a;color:#fff;border:1px solid #ff6fa8;border-radius:14px;padding:12px 14px;box-shadow:0 6px 28px #0008;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px';
    bar.innerHTML='<span role="status">✨ Есть обновление</span> <button type="button" style="background:#ff6fa8;color:#1d121d;border-radius:10px;padding:9px 14px;font-weight:700">Обновить</button>';
    bar.querySelector('button').onclick=()=>lunaUpdateNow(remote,bar);
    document.body.appendChild(bar);
  }catch{}
}
setTimeout(lunaCheckUpdates,4000);
setInterval(lunaCheckUpdates,20*60*1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)lunaCheckUpdates()});
if('serviceWorker' in navigator&&window.isSecureContext){
  const register=()=>navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).catch(()=>{});
  if(document.readyState==='complete')register();else window.addEventListener('load',register);
}

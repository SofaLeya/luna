/* Виртуальный блистер: только визуал + S.taken. Медицинскую схему не меняет. */
const BLISTER_ACTIVE = '#e8b4a0';
const BLISTER_PLACEBO = '#f0ebe6';
const BLISTER_KEY = 'luna-ui-blister-home-open';
const BLISTER_WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function blisterNormalize(b) {
  if (!b || typeof b !== 'object') return null;
  const cols = Math.max(1, Math.min(10, +b.cols || 7));
  const slots = Array.isArray(b.slots) ? b.slots.map(s => ({
    role: s && (s.role === 'placebo' || s.role === 'break') ? s.role : 'active',
    color: (s && s.color) || (s && s.role === 'placebo' ? BLISTER_PLACEBO : BLISTER_ACTIVE),
  })) : [];
  if (!slots.length) return null;
  return {
    on: b.on !== false,
    cols,
    slots,
    source: b.source || 'template',
    archive: Array.isArray(b.archive) ? b.archive.slice(-8) : [],
  };
}

/** Слоты строго из текущей медицинской схемы препарата. */
function blisterFromCurrentScheme(source = 'template', colors) {
  const slots = [];
  for (let i = 0; i < P().active; i++) {
    slots.push({ role: 'active', color: (colors && colors[i]) || BLISTER_ACTIVE });
  }
  for (let i = 0; i < P().inactive; i++) {
    const idx = P().active + i;
    slots.push(P().type === 'break'
      ? { role: 'break', color: 'transparent' }
      : { role: 'placebo', color: (colors && colors[idx]) || BLISTER_PLACEBO });
  }
  return blisterNormalize({
    on: true,
    cols: 7,
    slots,
    source,
    archive: (S.blister && S.blister.archive) || [],
  });
}

function blisterFromScheme(active, inactive, type, source = 'template') {
  // Совместимость со старыми вызовами/тестами: если совпадает с текущей схемой — ок.
  const slots = [];
  for (let i = 0; i < active; i++) slots.push({ role: 'active', color: BLISTER_ACTIVE });
  for (let i = 0; i < inactive; i++) {
    slots.push(type === 'break'
      ? { role: 'break', color: 'transparent' }
      : { role: 'placebo', color: BLISTER_PLACEBO });
  }
  return blisterNormalize({ on: true, cols: 7, slots, source, archive: (S.blister && S.blister.archive) || [] });
}

function blisterTemplates() {
  return [
    { id: '21a', label: '21 активных', active: 21, inactive: 0, type: 'placebo' },
    { id: '21p7', label: '21 + 7 плацебо', active: 21, inactive: 7, type: 'placebo' },
    { id: '24p4', label: '24 + 4 плацебо', active: 24, inactive: 4, type: 'placebo' },
    { id: '28', label: '28 подряд', active: 28, inactive: 0, type: 'placebo' },
  ];
}

function blisterGet() {
  return blisterNormalize(S.blister);
}

function blisterSet(b, opts) {
  const prev = S.blister ? JSON.parse(JSON.stringify(S.blister)) : null;
  S.blister = blisterNormalize(b);
  const undo = opts && opts.undo ? () => { S.blister = prev; save(); render(); } : undefined;
  save(undo ? { msg: (opts && opts.msg) || 'Блистер сохранён', undo } : undefined);
}

function blisterArchiveCurrent(reason) {
  const cur = blisterGet();
  if (!cur) return (S.blister && S.blister.archive) || [];
  return [...(cur.archive || []), {
    at: today(),
    reason: reason || 'смена',
    name: P().name,
    cols: cur.cols,
    slots: cur.slots,
    source: cur.source,
  }].slice(-8);
}

function blisterSyncToPillScheme(reason) {
  const arch = blisterArchiveCurrent(reason);
  const next = blisterFromCurrentScheme('template');
  next.archive = arch;
  S.blister = next;
}

function blisterCellDate(pi, index) {
  return add(pi.start, index);
}

/** Ячейки после активной части при «отменить месячные» в этой пачке. */
function blisterSlotExcluded(pi, index) {
  return !!(pi && pi.skipped && index >= P().active);
}

function blisterStats(pi) {
  const b = blisterGet();
  if (!b || !pi) return { taken: 0, left: 0, total: 0 };
  let taken = 0, total = 0;
  b.slots.forEach((slot, i) => {
    if (blisterSlotExcluded(pi, i)) return;
    if (slot.role === 'break') return;
    total++;
    if (S.taken[blisterCellDate(pi, i)]) taken++;
  });
  return { taken, left: Math.max(0, total - taken), total };
}

function blisterOpenPref() {
  try { return localStorage.getItem(BLISTER_KEY) !== '0'; } catch (e) { return true; }
}
function blisterOpenPrefSet(v) {
  try { localStorage.setItem(BLISTER_KEY, v ? '1' : '0'); } catch (e) {}
}

function blisterWeekdays(pi, cols) {
  const start = parse(pi.start).getDay();
  return Array.from({ length: cols }, (_, i) => BLISTER_WD[(start + i) % 7]);
}

function blisterSnapMedical() {
  return JSON.stringify({
    mode: S.mode,
    active: P().active,
    inactive: P().inactive,
    type: P().type,
    preset: P().preset,
    packs: [...P().packs],
    skip: { ...(P().skip || {}) },
    time: P().time,
    taken: JSON.parse(JSON.stringify(S.taken)),
  });
}

function blisterGridHtml(pi, t, {
  interactive = true,
  showMeta = false,
  draftTaken = null,
  onDraft = false,
} = {}) {
  const b = blisterGet();
  if (!b || !pi) return '';
  const cols = onDraft ? b.cols : Math.min(b.cols,7);
  const stats = blisterStats(pi);
  const days = blisterWeekdays(pi, cols);
  const takenMap = draftTaken || S.taken;
  const head = days.map(d => `<span class="blister-wd">${d}</span>`).join('');
  const cells = b.slots.map((slot, i) => {
    const day = i + 1;
    const k = blisterCellDate(pi, i);
    const excluded = blisterSlotExcluded(pi, i);
    const isBreak = slot.role === 'break';
    const entry = takenMap[k];
    const isTaken = !excluded && !isBreak && !!entry && !entry.__remove;
    const isToday = !excluded && k === t && day === pi.day;
    const isFuture = !excluded && k > t;
    const missed = !excluded && !isBreak && !isTaken && k < t && day < pi.day;
    const canToggle = interactive && !excluded && !isBreak && !isFuture && (onDraft || isToday || missed || isTaken);
    const cls = [
      'blister-cell',
      'role-' + slot.role,
      excluded ? 'is-excluded' : '',
      isTaken ? 'is-taken' : '',
      isToday ? 'is-today' : '',
      isFuture ? 'is-future' : '',
      missed ? 'is-missed' : '',
      canToggle && !isTaken ? 'is-action' : '',
      canToggle && isTaken ? 'is-untake' : '',
    ].filter(Boolean).join(' ');
    const label = excluded
      ? `№${day} · не используется в этой пачке`
      : `${fmt(k)} · №${day}` + (isTaken ? ', принята' : isToday ? ', сегодня' : '');
    const style = excluded || isTaken || isBreak ? '' : `--pill:${slot.color || BLISTER_ACTIVE}`;
    return `<button type="button" class="${cls}" data-blister-day="${day}" ${excluded ? '' : `data-blister-date="${k}"`}
      aria-label="${esc(label)}" title="${esc(label)}" ${excluded ? 'disabled' : ''} ${excluded || !interactive ? 'tabindex="-1"' : ''} style="${style}">
      <span class="blister-well" aria-hidden="true"></span>
      <span class="blister-pill" aria-hidden="true"></span>
      <span class="blister-num">${day}</span>
    </button>`;
  }).join('');
  return `<div class="blister blister-full" style="--blister-cols:${cols}" role="group" aria-label="Виртуальный блистер">
    ${showMeta ? `<div class="blister-meta"><span>${stats.taken} из ${stats.total}</span><span>осталось ${stats.left}</span></div>` : ''}
    <div class="blister-pack">
      <div class="blister-wdrow" style="--blister-cols:${cols}">${head}</div>
      <div class="blister-grid">${cells}</div>
    </div>
  </div>`;
}

function blisterBlock(pi, t) {
  if (S.mode !== 'pill' || !pi) return '';
  const b = blisterGet();
  if (!b) {
    return `<div class="blister-wrap"><button type="button" class="blister-cta" id="blister-setup">${icon('pill')} Виртуальный блистер</button></div>`;
  }
  const open = blisterOpenPref();
  const st = blisterStats(pi);
  return `<div class="blister-wrap">
    <details class="blister-panel" id="blister-panel"${open ? ' open' : ''}>
      <summary class="blister-summary">
        <span class="blister-summary-main">${icon('pill')} Блистер</span>
        <span class="blister-summary-sub">${st.taken}/${st.total} · осталось ${st.left}${icon('down', 'blister-caret')}</span>
      </summary>
      <div class="blister-panel-body">
        ${blisterGridHtml(pi, t, { interactive: true, showMeta: false })}

      </div>
    </details>
  </div>`;
}

function blisterActions(){
  return `<div class="blister-actions row">
          <button type="button" class="btn small" id="blister-history">Прошлые дни</button>
          <button type="button" class="btn small" id="blister-edit">Изменить вид</button>
          <button type="button" class="btn small" id="blister-newpack">Новая упаковка</button>
        </div>`;
}

function blisterMarkRetrospective(k) {
  if (k > today()) { toast('Будущие дни отмечать нельзя'); return false; }
  if (S.taken[k]) return false;
  S.taken[k] = { at: null };
  return true;
}

function bindBlister(root) {
  const panel = root.querySelector('#blister-panel');
  if (panel) panel.addEventListener('toggle', () => blisterOpenPrefSet(panel.open));
  const setup = root.querySelector('#blister-setup');
  if (setup) setup.onclick = () => openBlisterWizard();
  const edit = root.querySelector('#blister-edit');
  if (edit) edit.onclick = () => openBlisterWizard({ edit: true });
  const hist = root.querySelector('#blister-history');
  if (hist) hist.onclick = () => openBlisterHistoryEditor();
  const neu = root.querySelector('#blister-newpack');
  if (neu) neu.onclick = () => confirmBlisterNewPack();

  root.querySelectorAll('[data-blister-date].is-action').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.blisterDate;
      if (S.taken[k] || k > today()) return;
      btn.classList.add('blister-pop');
      if (k === today()) markPill(k);
      else {
        if (typeof commitS === 'function') {
          if (!commitS(() => blisterMarkRetrospective(k))) return;
        } else {
          blisterMarkRetrospective(k);
          save();
        }
        setTimeout(() => render(), 260);
        toast('Отмечено за ' + fmt(k), () => { delete S.taken[k]; save(); render(); });
      }
    };
  });
  root.querySelectorAll('[data-blister-date].is-untake').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.blisterDate;
      const old = S.taken[k];
      if (!old) return;
      confirmChange('Снять отметку?', `Убрать приём за ${fmt(k)} (№${btn.dataset.blisterDay})?`, () => {
        delete S.taken[k];
        save();
        render();
        toast('Отметка снята', () => { S.taken[k] = old; save(); render(); });
      });
    };
  });
}

function confirmBlisterNewPack() {
  const t = today();
  const pi = packInfo(t);
  if (!pi) { startPack(t); return; }
  confirmChange('Начать новую упаковку?',
    'Текущая пачка закроется, новая начнётся с сегодня. Шаблон блистера сохранится. Отметки прошлых дней не переносятся на новые даты.',
    () => {
      const tpl = blisterGet();
      startPack(t);
      if (tpl) {
        const next = blisterNormalize({ ...tpl, archive: blisterArchiveCurrent('новая упаковка') });
        S.blister = next;
        save();
      } else blisterSet(blisterFromCurrentScheme('template'));
      toast('Новая упаковка');
      render();
    });
}

function openBlisterWizard(opts = {}) {
  const editing = !!opts.edit && blisterGet();
  const scheme = `${P().active}+${P().inactive}`;
  sheet(`<h2>${editing ? 'Вид блистера' : 'Виртуальный блистер'}</h2>
    <p class="mut sm" style="margin:0 0 10px">Только внешний вид упаковки. Схема приёма сейчас ${scheme} (${P().type === 'break' ? 'перерыв' : 'плацебо'}) — её блистер не меняет. Медицинские правки — в настройках.</p>
    <div class="blister-ways">
      <button type="button" class="btn full" data-bw="photo">${icon('image')} По фотографии упаковки</button>
      <button type="button" class="btn full" data-bw="tpl">${icon('pill')} Из шаблона под текущую схему</button>
      <button type="button" class="btn full" data-bw="custom">${icon('edit')} Цвета и сетка вручную</button>
      ${!editing ? `<button type="button" class="btn full" data-bw="quick">${icon('check')} Быстро из текущей схемы</button>` : ''}
    </div>
    ${editing ? `<button type="button" class="linkbtn danger" id="blister-off" style="margin-top:12px">Выключить блистер</button>` : ''}`, (sh, close) => {
    sh.querySelectorAll('[data-bw]').forEach(b => b.onclick = () => {
      const mode = b.dataset.bw;
      close();
      if (mode === 'photo') openBlisterPhoto();
      else if (mode === 'tpl') openBlisterTemplate();
      else if (mode === 'custom') openBlisterCustom();
      else finishBlisterCreate(blisterFromCurrentScheme('template'), { suggestedEmpty: [] });
    });
    const off = sh.querySelector('#blister-off');
    if (off) off.onclick = () => {
      const prev = S.blister;
      S.blister = null;
      save({ msg: 'Блистер выключен', undo: () => { S.blister = prev; save(); render(); } });
      close();
      render();
    };
  });
}

function openBlisterTemplate() {
  const curMatch = blisterTemplates().filter(t => t.active === P().active && t.inactive === P().inactive && (t.inactive === 0 || t.type === P().type));
  const other = blisterTemplates().filter(t => !curMatch.includes(t));
  const btn = t => `<button type="button" class="btn full" data-tpl="${t.id}" ${curMatch.includes(t) ? '' : 'disabled'}><b>${t.label}</b><small class="mut"> ${t.active}${t.inactive ? ' + ' + t.inactive : ''}</small></button>`;
  sheet(`<h2>Шаблон блистера</h2>
    <p class="mut sm">Подходят только шаблоны с той же схемой, что сейчас (${P().active}+${P().inactive}). Чтобы взять другой — сначала смените схему в настройках.</p>
    <div class="blister-ways">${(curMatch.length ? curMatch : []).map(btn).join('') || '<p class="dim sm">Нет точного шаблона — используйте «Быстро из текущей схемы» или ручные цвета.</p>'}
    ${other.length ? `<p class="dim sm" style="margin-top:10px">Другие шаблоны (сначала смена схемы):</p>${other.map(btn).join('')}` : ''}</div>
    <button type="button" class="btn main" id="bcur" style="margin-top:12px">Взять текущую схему</button>`, (sh, close) => {
    sh.querySelectorAll('[data-tpl]:not([disabled])').forEach(b => b.onclick = () => {
      const tpl = blisterTemplates().find(x => x.id === b.dataset.tpl);
      const next = blisterFromScheme(tpl.active, tpl.inactive, tpl.type, 'template');
      next.archive = blisterArchiveCurrent('шаблон');
      close();
      finishBlisterCreate(next, { suggestedEmpty: [] });
    });
    sh.querySelector('#bcur').onclick = () => {
      close();
      finishBlisterCreate(blisterFromCurrentScheme('template'), { suggestedEmpty: [] });
    };
  });
}

function openBlisterCustom(seed) {
  const medical = blisterSnapMedical();
  const base = seed || blisterGet() || blisterFromCurrentScheme('custom');
  // Жёстко выравниваем роли/число под схему; правим только цвета и столбцы.
  const scheme = blisterFromCurrentScheme('custom');
  let cols = base.cols;
  let slots = scheme.slots.map((s, i) => ({
    ...s,
    color: (base.slots[i] && base.slots[i].color) || s.color,
  }));
  const draw = (sh) => {
    const body = sh.querySelector('#bcustom');
    // Та же упаковка/сетка, что у основного блистера: без .blister-grid ячейки схлопываются.
    const cells = slots.map((s, i) => {
      const style = s.role === 'break' ? '' : `--pill:${s.color}`;
      return `<button type="button" class="blister-cell role-${s.role}" data-i="${i}" style="${style}" aria-label="Ячейка ${i + 1}">
        <span class="blister-well" aria-hidden="true"></span>
        <span class="blister-pill" aria-hidden="true"></span>
        <span class="blister-num">${i + 1}</span>
      </button>`;
    }).join('');
    body.innerHTML = `<p class="dim sm">${slots.length} ячеек по схеме ${P().active}+${P().inactive}. Здесь меняются только цвета и столбцы — не тип и не число таблеток.</p>
      <div class="set-row"><span class="set-lab">Столбцов</span><div class="set-val"><div class="step" data-id="bcols" data-min="5" data-max="10"><button type="button" data-d="-1">−</button><b>${cols}</b><span class="mut"></span><button type="button" data-d="1">+</button></div></div></div>
      <p class="dim sm">Нажмите ячейку, чтобы сменить визуальный цвет (роль active/placebo/break не меняется).</p>
      <div class="blister blister-full blister-edit" style="--blister-cols:${cols}" role="group" aria-label="Превью блистера">
        <div class="blister-pack">
          <div class="blister-grid">${cells}</div>
        </div>
      </div>
      <button type="button" class="btn main" id="bok" style="margin-top:12px">Далее</button>`;
    body.querySelector('.step[data-id="bcols"]').querySelectorAll('[data-d]').forEach(btn => {
      btn.onclick = () => { cols = Math.min(10, Math.max(5, cols + +btn.dataset.d)); draw(sh); };
    });
    body.querySelectorAll('[data-i]').forEach(cell => {
      cell.onclick = () => {
        const i = +cell.dataset.i;
        if (slots[i].role === 'break') return;
        const palette = slots[i].role === 'placebo'
          ? ['#f0ebe6', '#ffffff', '#e8e0d8', '#f5f0ea']
          : ['#e8b4a0', '#d4a074', '#c48a6a', '#f0c4b0', '#e0a890'];
        const cur = palette.indexOf(slots[i].color);
        slots[i] = { ...slots[i], color: palette[(cur + 1 + palette.length) % palette.length] };
        draw(sh);
      };
    });
    body.querySelector('#bok').onclick = () => {
      if (blisterSnapMedical() !== medical) {
        toast('Схема приёма не должна меняться при правке вида');
        return;
      }
      // Роли слотов уже из схемы; сохраняем только цвета/столбцы.
      const next = blisterNormalize({ on: true, cols, slots, source: 'custom', archive: blisterArchiveCurrent('ручная') });
      sh.closest('.sheet-bg')?.querySelector('.sheet-close')?.click();
      finishBlisterCreate(next, { suggestedEmpty: [] });
    };
  };
  sheet(`<h2>Цвета и сетка</h2><div id="bcustom"></div>`, sh => draw(sh));
}

/* ---------- История приёма (общий шаг) ---------- */
function finishBlisterCreate(draftBlister, { suggestedEmpty = [], fromPhoto = false } = {}) {
  const medical = blisterSnapMedical();
  const pi = packInfo(today());
  if (!pi) {
    toast('Сначала начните пачку');
    return;
  }
  // Черновик только в памяти; S.blister ещё не пишем.
  const draft = blisterNormalize(draftBlister);
  if (!draft) return;
  // Выравниваем длину под текущую схему на случай фото.
  const scheme = blisterFromCurrentScheme(draft.source, draft.slots.map(s => s.color));
  const slots = scheme.slots.map((s, i) => ({
    ...s,
    color: (draft.slots[i] && draft.slots[i].role === s.role && draft.slots[i].color) || s.color,
  }));
  const aligned = blisterNormalize({ ...draft, slots, cols: draft.cols || 7 });

  const draftTaken = JSON.parse(JSON.stringify(S.taken));
  suggestedEmpty.forEach(i => {
    if (i < 0 || i >= aligned.slots.length) return;
    if (aligned.slots[i].role === 'break') return;
    const k = blisterCellDate(pi, i);
    if (k <= today() && !draftTaken[k]) draftTaken[k] = { __suggest: true };
  });

  openBlisterHistoryStep(aligned, draftTaken, medical, { fromPhoto });
}

function openBlisterHistoryStep(aligned, draftTaken, medical, { fromPhoto = false } = {}) {
  const pi = packInfo(today());
  const t = today();
  const countNew = () => {
    let n = 0;
    aligned.slots.forEach((slot, i) => {
      if (slot.role === 'break') return;
      const k = blisterCellDate(pi, i);
      if (k > t) return;
      const d = draftTaken[k];
      if (d && !d.__remove && !S.taken[k]) n++;
    });
    return n;
  };

  const draw = (sh) => {
    const body = sh.querySelector('#bhist');
    const neu = countNew();
    // Временно подставляем aligned для рендера сетки
    const prev = S.blister;
    S.blister = aligned;
    const grid = blisterGridHtml(pi, t, { interactive: true, showMeta: false, draftTaken, onDraft: true });
    S.blister = prev;
    body.innerHTML = `<p class="mut sm">Какие таблетки уже приняты? Существующие отметки подставлены. Предложенные с фото — только подсветка, пока не подтвердите.</p>
      ${fromPhoto ? '<p class="dim sm">Пустые ячейки с фото выделены заранее; снимите лишние нажатием.</p>' : ''}
      ${grid}
      <div class="row" style="margin-top:8px"><button type="button" class="btn small" id="bmark-upto">Отметить все по выбранную</button></div>
      <p class="sm" id="bnewcount" style="margin:10px 0">Новых отметок в историю: <b>${neu}</b></p>
      <div class="row"><button type="button" class="btn" id="bcancel">Отмена</button>
      <button type="button" class="btn main" id="bsave" style="width:auto;padding:11px 16px;font-size:15px">Сохранить блистер</button></div>`;

    body.querySelectorAll('[data-blister-date]').forEach(btn => {
      btn.onclick = () => {
        const k = btn.dataset.blisterDate;
        const day = +btn.dataset.blisterDay;
        if (k > t) { toast('Будущие дни отмечать нельзя'); return; }
        sh.dataset.pickUpto = String(day);
        if (draftTaken[k] && !S.taken[k]) {
          delete draftTaken[k];
        } else if (draftTaken[k] && S.taken[k]) {
          if (draftTaken[k].__remove) delete draftTaken[k].__remove;
          else draftTaken[k] = { ...S.taken[k], __remove: true };
        } else if (!draftTaken[k]) {
          draftTaken[k] = { at: null, __new: true };
        }
        draw(sh);
      };
    });
    body.querySelector('#bmark-upto').onclick = () => {
      const pickUpTo = +sh.dataset.pickUpto || 0;
      if (!pickUpTo) {
        toast('Сначала нажмите ячейку — до неё отметим все прошлые');
        return;
      }
      for (let i = 0; i < pickUpTo; i++) {
        const slot = aligned.slots[i];
        if (!slot || slot.role === 'break') continue;
        const k = blisterCellDate(pi, i);
        if (k > t) continue;
        if (!draftTaken[k]) {
          draftTaken[k] = { at: null, __new: true };
        } else if (draftTaken[k].__remove) delete draftTaken[k].__remove;
      }
      draw(sh);
    };
    body.querySelector('#bcancel').onclick = () => {
      sh.closest('.sheet-bg')?.querySelector('.sheet-close')?.click();
      // История не трогалась
    };
    body.querySelector('#bsave').onclick = () => {
      if (blisterSnapMedical() !== medical) {
        toast('Обнаружено изменение схемы — сохранение отменено');
        return;
      }
      // Подтверждённые подсказки с фото (__suggest) и ручные (__new) → в S.taken.
      // Уже существующие отметки не перезаписываем (сохраняем время).
      const apply = () => {
        Object.keys(draftTaken).forEach(k => {
          const d = draftTaken[k];
          if (!d) return;
          if (k > today()) return;
          if (d.__remove) {
            if (S.taken[k]) delete S.taken[k];
            return;
          }
          if (S.taken[k]) return;
          if (d.__suggest || d.__new || d.at===null || d.at) {
            S.taken[k] = { at: d.at || null };
          }
        });
        const arch = blisterArchiveCurrent(aligned.source || 'create');
        aligned.archive = arch;
        S.blister = aligned;
        const m = JSON.parse(medical);
        Object.assign(P(), { active: m.active, inactive: m.inactive, type: m.type, preset: m.preset, packs: m.packs, skip: m.skip, time: m.time });
      };
      if (typeof commitS === 'function') { if (!commitS(apply)) return; }
      else { apply(); save(); }
      sh.closest('.sheet-bg')?.querySelector('.sheet-close')?.click();
      render();
      toast('Блистер сохранён');
    };
  };
  sheet(`<h2>Какие таблетки уже приняты?</h2><div id="bhist"></div>`, sh => draw(sh), { swipe: false });
}

function openBlisterHistoryEditor() {
  const pi = packInfo(today());
  if (!pi || !blisterGet()) return;
  const medical = blisterSnapMedical();
  const draftTaken = JSON.parse(JSON.stringify(S.taken));
  // Reuse history step but saving only updates taken + keeps blister
  const aligned = blisterGet();
  openBlisterHistoryStep(aligned, draftTaken, medical, { fromPhoto: false });
}

/* ---------- Фото: локальный анализ ---------- */
function openBlisterPhoto() {
  sheet(`<h2>Блистер по фото</h2>
    <p class="mut sm">Фото не покидает устройство. Луна попробует найти сетку, цвета и пустые ячейки; нумерацию OCR в браузере не обещаем — порядок слева направо, сверху вниз.</p>
    <div class="row"><button type="button" class="btn small" id="bpick">Сфотографировать / выбрать</button>
      <input type="file" id="bfile" accept="image/*" capture="environment" class="hide"></div>
    <div id="bphoto-stage" class="bphoto-stage"></div>`, (sh, close) => {
    const stage = sh.querySelector('#bphoto-stage');
    sh.querySelector('#bpick').onclick = () => sh.querySelector('#bfile').click();
    sh.querySelector('#bfile').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      stage.innerHTML = `<div class="bphoto-status" data-st="busy">Обрабатываю фото…</div>`;
      try {
        const url = URL.createObjectURL(f);
        const img = await loadBlisterImage(url);
        const result = analyzeBlisterPhoto(img);
        if (!result.ok) {
          stage.innerHTML = `<div class="bphoto-status" data-st="err">${esc(result.error)}</div>
            <div class="row" style="margin-top:8px">
              <button type="button" class="btn small" id="bmanual">Разметить вручную</button>
              <button type="button" class="btn small" id="bquick">Из текущей схемы</button>
            </div>`;
          stage.querySelector('#bmanual').onclick = () => { close(); mountBlisterPhotoManual(url, close); };
          stage.querySelector('#bquick').onclick = () => { close(); finishBlisterCreate(blisterFromCurrentScheme('template'), {}); };
          return;
        }
        stage.innerHTML = `<div class="bphoto-status" data-st="ok">Нашла сетку ${result.cols}×${result.rows}, пустых ≈ ${result.emptyIdx.length}. Проверьте и подтвердите.</div>
          <div class="bphoto-preview-wrap"><canvas id="bcanvas" class="bphoto-canvas"></canvas></div>
          <div class="row" style="margin-top:8px">
            <button type="button" class="btn small" id="bfix">Поправить сетку</button>
            <button type="button" class="btn main" id="bgo" style="width:auto;font-size:15px;padding:10px 14px">Далее</button>
          </div>`;
        drawBlisterAnalysisPreview(stage.querySelector('#bcanvas'), img, result);
        stage.querySelector('#bfix').onclick = () => { close(); mountBlisterPhotoManual(url, close, result); };
        stage.querySelector('#bgo').onclick = () => {
          const colors = result.colors;
          const next = blisterFromCurrentScheme('photo', colors);
          next.cols = result.cols;
          close();
          finishBlisterCreate(next, { suggestedEmpty: result.emptyIdx, fromPhoto: true });
        };
      } catch (err) {
        stage.innerHTML = `<div class="bphoto-status" data-st="err">Не удалось обработать фото</div>`;
      }
    };
  });
}

function loadBlisterImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function analyzeBlisterPhoto(img) {
  const maxW = 720;
  const scale = Math.min(1, maxW / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  // 1) Границы упаковки: bbox «не слишком тёмных» пикселей
  let minX = w, minY = h, maxX = 0, maxY = 0, hit = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const lum = (data[i] + data[i + 1] + data[i + 2]) / 3;
      if (lum > 40) {
        hit++;
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
  }
  if (hit < 80) return { ok: false, error: 'Не вижу упаковку на фото. Попробуйте при дневном свете или разметьте вручную.' };

  const pad = 4;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const bw = maxX - minX + 1, bh = maxY - minY + 1;

  // 2) Оценка сетки по проекциям градиента (без OpenCV / без имитации OCR)
  const colsGuess = guessBlisterAxis(data, w, h, minX, minY, bw, bh, 'x') || 7;
  const rowsGuess = guessBlisterAxis(data, w, h, minX, minY, bw, bh, 'y') || Math.max(1, Math.ceil(L() / colsGuess));
  const cols = Math.min(10, Math.max(5, colsGuess));
  const rows = Math.min(6, Math.max(1, rowsGuess));

  // 3) Ячейки: цвет + пустота
  const need = L();
  const colors = [];
  const emptyIdx = [];
  const scores = [];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const idx = r * cols + col;
      if (idx >= need && idx >= cols * rows) break;
      const x0 = minX + Math.floor((col + 0.18) * bw / cols);
      const y0 = minY + Math.floor((r + 0.18) * bh / rows);
      const cw = Math.max(2, Math.floor(0.64 * bw / cols));
      const ch = Math.max(2, Math.floor(0.64 * bh / rows));
      const sample = sampleBlisterCell(data, w, x0, y0, cw, ch);
      scores.push(sample);
      colors[idx] = sample.hex;
      if (sample.empty) emptyIdx.push(idx);
    }
  }

  // Если пустых «слишком много» — эвристика слабая
  if (emptyIdx.length > need * 0.85) {
    return { ok: false, error: 'Неуверенно отличаю пустые ячейки. Лучше поправить сетку вручную.' };
  }

  return {
    ok: true,
    cols,
    rows,
    bounds: { minX, minY, maxX, maxY, bw, bh },
    colors,
    emptyIdx: emptyIdx.filter(i => i < need),
    scores,
  };
}

function guessBlisterAxis(data, w, h, minX, minY, bw, bh, axis) {
  const len = axis === 'x' ? bw : bh;
  const proj = new Float32Array(len);
  for (let a = 1; a < len - 1; a++) {
    let acc = 0, n = 0;
    if (axis === 'x') {
      for (let y = minY; y < minY + bh; y += 3) {
        const x = minX + a;
        const i = (y * w + x) * 4;
        const j = (y * w + x - 1) * 4;
        acc += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);
        n++;
      }
    } else {
      for (let x = minX; x < minX + bw; x += 3) {
        const y = minY + a;
        const i = (y * w + x) * 4;
        const j = ((y - 1) * w + x) * 4;
        acc += Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);
        n++;
      }
    }
    proj[a] = acc / Math.max(1, n);
  }
  // Автокорреляция для периода
  let bestP = 0, bestS = 0;
  const minP = Math.floor(len / 10), maxP = Math.floor(len / 4);
  for (let p = minP; p <= maxP; p++) {
    let s = 0, n = 0;
    for (let i = 0; i + p < len; i += 2) { s += proj[i] * proj[i + p]; n++; }
    s /= Math.max(1, n);
    if (s > bestS) { bestS = s; bestP = p; }
  }
  if (!bestP) return 0;
  const count = Math.round(len / bestP);
  return count >= 3 && count <= 10 ? count : 0;
}

function sampleBlisterCell(data, w, x0, y0, cw, ch) {
  let r = 0, g = 0, b = 0, n = 0, varAcc = 0;
  const lums = [];
  for (let y = y0; y < y0 + ch; y += 2) {
    for (let x = x0; x < x0 + cw; x += 2) {
      const i = (y * w + x) * 4;
      if (i < 0 || i >= data.length) continue;
      r += data[i]; g += data[i + 1]; b += data[i + 2];
      lums.push((data[i] + data[i + 1] + data[i + 2]) / 3);
      n++;
    }
  }
  if (!n) return { hex: BLISTER_ACTIVE, empty: false, lum: 0 };
  r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
  const mean = lums.reduce((a, x) => a + x, 0) / lums.length;
  for (const x of lums) varAcc += (x - mean) * (x - mean);
  const variance = varAcc / lums.length;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  // Пустая фольга: ниже насыщенность, часто выше «дырявая» вариация или темнее центр
  const empty = (sat < 28 && variance > 180) || (sat < 22 && mean < 110);
  const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  return { hex, empty, lum: mean, sat, variance };
}

function drawBlisterAnalysisPreview(canvas, img, result) {
  const w = Math.min(520, img.naturalWidth);
  const h = Math.round(img.naturalHeight * (w / img.naturalWidth));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const sx = w / Math.min(720, img.naturalWidth);
  // bounds were in scaled analyze coords — approximate overlay using cols/rows full frame
  ctx.strokeStyle = 'rgba(255,111,168,.85)';
  ctx.lineWidth = 2;
  for (let r = 0; r < result.rows; r++) {
    for (let c = 0; c < result.cols; c++) {
      const x = (c + 0.05) * w / result.cols;
      const y = (r + 0.05) * h / result.rows;
      const cw = 0.9 * w / result.cols;
      const ch = 0.9 * h / result.rows;
      const idx = r * result.cols + c;
      ctx.strokeStyle = result.emptyIdx.includes(idx) ? 'rgba(255,90,106,.95)' : 'rgba(89,211,154,.85)';
      ctx.strokeRect(x, y, cw, ch);
    }
  }
}

function mountBlisterPhotoManual(url, closeWizard, seed) {
  sheet(`<h2>Ручная сетка на фото</h2><div id="bman" class="bphoto-stage"></div>`, (sh, close) => {
    const stage = sh.querySelector('#bman');
    let cols = (seed && seed.cols) || 7;
    let rows = (seed && seed.rows) || Math.max(1, Math.ceil(L() / cols));
    let marks = Array(cols * rows).fill('full');
    (seed && seed.emptyIdx || []).forEach(i => { if (i < marks.length) marks[i] = 'empty'; });
    let paint = 'empty';
    const redraw = () => {
      const total = cols * rows;
      if (marks.length !== total) {
        const next = Array(total).fill('full');
        for (let i = 0; i < Math.min(total, marks.length); i++) next[i] = marks[i];
        marks = next;
      }
      stage.innerHTML = `<div class="bphoto-frame"><img src="${url}" alt=""><div class="bphoto-grid" style="--bc:${cols};--br:${rows}">${marks.map((m, i) =>
        `<button type="button" class="bphoto-cell ${m}" data-i="${i}"><i>${i + 1}</i></button>`).join('')}</div></div>
        <div class="seg" style="margin-top:8px">
          <button type="button" data-p="empty" class="${paint === 'empty' ? 'on' : ''}">Пустая</button>
          <button type="button" data-p="full" class="${paint === 'full' ? 'on' : ''}">С таблеткой</button>
        </div>
        <div class="row" style="margin-top:8px">
          <label class="sm">Столбцы <input id="bcols" type="number" min="5" max="10" value="${cols}" style="width:64px"></label>
          <label class="sm">Ряды <input id="brows" type="number" min="1" max="6" value="${rows}" style="width:64px"></label>
        </div>
        <button type="button" class="btn main" id="bapply" style="margin-top:10px">Далее</button>`;
      stage.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { paint = b.dataset.p; redraw(); });
      stage.querySelector('#bcols').onchange = e => { cols = Math.min(10, Math.max(5, +e.target.value || 7)); redraw(); };
      stage.querySelector('#brows').onchange = e => { rows = Math.min(6, Math.max(1, +e.target.value || 4)); redraw(); };
      stage.querySelectorAll('.bphoto-cell').forEach(cell => {
        cell.onclick = () => { marks[+cell.dataset.i] = paint; redraw(); };
      });
      stage.querySelector('#bapply').onclick = () => {
        const emptyIdx = marks.map((m, i) => m === 'empty' ? i : -1).filter(i => i >= 0 && i < L());
        const next = blisterFromCurrentScheme('photo');
        next.cols = cols;
        close();
        closeWizard();
        finishBlisterCreate(next, { suggestedEmpty: emptyIdx, fromPhoto: true });
      };
    };
    redraw();
  }, { swipe: false });
}

function blisterMaybeOfferNewPack(pi, t) {
  if (!blisterGet() || !pi) return '';
  if (pi.day !== pi.len || !S.taken[t]) return '';
  if ((S.dism || {})['blister-next-' + pi.start]) return '';
  return `<div class="alert info"><b>Упаковка закончилась</b>Можно начать новую по сохранённому виду блистера.
    <div class="row"><button class="btn small" id="blister-next">Новая упаковка</button>
    <button class="btn small" data-dism="blister-next-${pi.start}">Позже</button></div></div>`;
}

/* Виртуальный блистер: визуал и настройка. Приём только через S.taken / packs. */
const BLISTER_ACTIVE = '#e8b4a0';
const BLISTER_PLACEBO = '#f0ebe6';
const BLISTER_KEY = 'luna-ui-blister-open';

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

function blisterFromScheme(active, inactive, type, source = 'template') {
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
  save(opts && opts.undo ? { msg: opts.msg || 'Блистер сохранён', undo: () => { S.blister = prev; save(); render(); } } : undefined);
}

function blisterArchiveCurrent(reason) {
  const cur = blisterGet();
  if (!cur) return;
  const archive = [...(cur.archive || []), {
    at: today(),
    reason: reason || 'смена',
    name: P().name,
    cols: cur.cols,
    slots: cur.slots,
    source: cur.source,
  }].slice(-8);
  return archive;
}

function blisterSyncToPillScheme(reason) {
  const arch = blisterArchiveCurrent(reason);
  const next = blisterFromScheme(P().active, P().inactive, P().type, 'template');
  if (arch) next.archive = arch;
  S.blister = next;
}

function blisterCellDate(pi, index) {
  return add(pi.start, index);
}

function blisterStats(pi) {
  const b = blisterGet();
  if (!b || !pi) return { taken: 0, left: 0, total: 0 };
  let taken = 0, total = 0;
  b.slots.forEach((slot, i) => {
    if (slot.role === 'break') return;
    total++;
    if (S.taken[blisterCellDate(pi, i)]) taken++;
  });
  return { taken, left: total - taken, total };
}

function blisterOpenPref() {
  try { return localStorage.getItem(BLISTER_KEY) === '1'; } catch (e) { return false; }
}
function blisterOpenPrefSet(v) {
  try { localStorage.setItem(BLISTER_KEY, v ? '1' : '0'); } catch (e) {}
}

function blisterGridHtml(pi, t, { interactive = true, compact = false } = {}) {
  const b = blisterGet();
  if (!b || !pi) return '';
  const cols = b.cols;
  const stats = blisterStats(pi);
  const cells = b.slots.map((slot, i) => {
    const day = i + 1;
    const k = blisterCellDate(pi, i);
    const isBreak = slot.role === 'break';
    const isTaken = !isBreak && !!S.taken[k];
    const isToday = k === t && day === pi.day;
    const isFuture = k > t;
    const missed = !isBreak && !isTaken && k < t && day < pi.day;
    const role = slot.role;
    const cls = [
      'blister-cell',
      'role-' + role,
      isTaken ? 'is-taken' : '',
      isToday ? 'is-today' : '',
      isFuture ? 'is-future' : '',
      missed ? 'is-missed' : '',
      interactive && isToday && !isTaken && !isBreak ? 'is-action' : '',
    ].filter(Boolean).join(' ');
    const label = isBreak ? 'Перерыв, день ' + day
      : isTaken ? 'День ' + day + ', принята'
        : isToday ? 'Сегодня, день ' + day
          : 'День ' + day + (role === 'placebo' ? ', плацебо' : '');
    const style = isTaken || isBreak ? '' : `--pill:${slot.color || BLISTER_ACTIVE}`;
    return `<button type="button" class="${cls}" data-blister-day="${day}" data-blister-date="${k}"
      aria-label="${esc(label)}" ${interactive ? '' : 'tabindex="-1"'} style="${style}">
      <span class="blister-foil" aria-hidden="true"></span>
      <span class="blister-pill" aria-hidden="true"></span>
      <span class="blister-num">${day}</span>
    </button>`;
  }).join('');
  return `<div class="blister ${compact ? 'blister-compact' : 'blister-full'}" style="--blister-cols:${cols}" role="group" aria-label="Виртуальный блистер">
    <div class="blister-meta"><span>${stats.taken} из ${stats.total} принято</span><span>осталось ${stats.left}</span></div>
    <div class="blister-grid">${cells}</div>
  </div>`;
}

function blisterBlock(pi, t) {
  if (S.mode !== 'pill' || !pi) return '';
  const b = blisterGet();
  if (!b) {
    return `<div class="blister-wrap"><button type="button" class="blister-cta" id="blister-setup">${icon('pill')} Виртуальный блистер</button></div>`;
  }
  const open = blisterOpenPref();
  // Полная сетка по умолчанию скрыта мини-полоской внутри уже свёрнутого «О пачке» —
  // на главную в закрытом disclosure высоты не добавляет.
  return `<div class="blister-wrap">
    <details class="blister-panel" id="blister-panel"${open ? ' open' : ''}>
      <summary class="blister-summary">
        <span class="blister-summary-main">${icon('pill')} Блистер · ${blisterStats(pi).taken}/${blisterStats(pi).total}</span>
        <span class="blister-summary-sub">осталось ${blisterStats(pi).left}${icon('down', 'blister-caret')}</span>
      </summary>
      <div class="blister-panel-body">
        ${blisterGridHtml(pi, t, { interactive: true })}
        <div class="blister-actions row">
          <button type="button" class="btn small" id="blister-edit">Изменить</button>
          <button type="button" class="btn small" id="blister-newpack">Новая упаковка</button>
        </div>
      </div>
    </details>
  </div>`;
}

function bindBlister(root) {
  const panel = root.querySelector('#blister-panel');
  if (panel) {
    panel.addEventListener('toggle', () => blisterOpenPrefSet(panel.open));
  }
  const setup = root.querySelector('#blister-setup');
  if (setup) setup.onclick = () => openBlisterWizard();
  const edit = root.querySelector('#blister-edit');
  if (edit) edit.onclick = () => openBlisterWizard({ edit: true });
  const neu = root.querySelector('#blister-newpack');
  if (neu) neu.onclick = () => confirmBlisterNewPack();
  root.querySelectorAll('[data-blister-date].is-action').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.blisterDate;
      if (S.taken[k]) return;
      btn.classList.add('blister-pop');
      markPill(k);
    };
  });
  root.querySelectorAll('[data-blister-date].is-taken').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.blisterDate;
      const old = S.taken[k];
      if (!old) return;
      delete S.taken[k];
      save();
      render();
      toast('Отметка снята', () => { S.taken[k] = old; save(); render(); });
    };
  });
}

function confirmBlisterNewPack() {
  const t = today();
  const pi = packInfo(t);
  confirmChange('Начать новую упаковку?', 'Пачка начнётся с сегодня. История приёма сохранится. Блистер возьмёт сохранённый шаблон ячеек.', () => {
    startPack(t);
    if (!blisterGet()) blisterSet(blisterFromScheme(P().active, P().inactive, P().type, 'template'));
    toast('Новая упаковка');
  });
}

function openBlisterWizard(opts = {}) {
  const editing = !!opts.edit && blisterGet();
  const html = `<h2>${editing ? 'Блистер' : 'Виртуальный блистер'}</h2>
    <p class="mut sm" style="margin:0 0 10px">Только визуал упаковки. Приём по-прежнему в календаре и кнопке «Выпила». Медицинский тип таблеток не угадываем — активные и плацебо задаёте вы.</p>
    <div class="blister-ways">
      <button type="button" class="btn full" data-bw="photo">${icon('image')} По фотографии упаковки</button>
      <button type="button" class="btn full" data-bw="tpl">${icon('pill')} Из шаблона (21 / 24 / 28)</button>
      <button type="button" class="btn full" data-bw="custom">${icon('edit')} Произвольная схема</button>
    </div>
    ${editing ? `<button type="button" class="linkbtn danger" id="blister-off" style="margin-top:12px">Выключить блистер</button>` : ''}`;
  sheet(html, (sh, close) => {
    sh.querySelectorAll('[data-bw]').forEach(b => b.onclick = () => {
      const mode = b.dataset.bw;
      close();
      if (mode === 'photo') openBlisterPhoto();
      else if (mode === 'tpl') openBlisterTemplate();
      else openBlisterCustom();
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
  const items = blisterTemplates().map(t =>
    `<button type="button" class="btn full" data-tpl="${t.id}"><b>${t.label}</b><small class="mut"> ${t.active}${t.inactive ? ' + ' + t.inactive : ''} яч.</small></button>`
  ).join('');
  sheet(`<h2>Шаблон блистера</h2><div class="blister-ways">${items}</div>`, (sh, close) => {
    sh.querySelectorAll('[data-tpl]').forEach(b => b.onclick = () => {
      const tpl = blisterTemplates().find(x => x.id === b.dataset.tpl);
      const arch = blisterArchiveCurrent('шаблон');
      const next = blisterFromScheme(tpl.active, tpl.inactive, tpl.type, 'template');
      next.archive = arch || [];
      // Подстроим схему пачки только если длины совпали с выбором пользователя — спросим.
      const needScheme = P().active !== tpl.active || P().inactive !== tpl.inactive || (tpl.inactive && P().type !== tpl.type);
      const apply = () => {
        if (needScheme) {
          P().active = tpl.active;
          P().inactive = tpl.inactive;
          P().type = tpl.type;
          P().preset = PRESETS.find(p => p.active === tpl.active && p.inactive === tpl.inactive && p.type === tpl.type)?.id || 'custom';
        }
        blisterSet(next, { msg: 'Шаблон блистера сохранён', undo: true });
        close();
        render();
      };
      if (needScheme) {
        confirmChange('Обновить схему приёма?', `Шаблон «${tpl.label}» отличается от текущей схемы ${P().active}+${P().inactive}. История дней сохранится, прогноз перестроится.`, apply);
      } else apply();
    });
  });
}

function openBlisterCustom(seed) {
  const base = seed || blisterGet() || blisterFromScheme(P().active, P().inactive, P().type, 'custom');
  let cols = base.cols;
  let slots = base.slots.map(s => ({ ...s }));
  const draw = (sh) => {
    const body = sh.querySelector('#bcustom');
    body.innerHTML = `<div class="set-row"><span class="set-lab">Столбцов</span><div class="set-val">${stepper('bcols', cols, 5, 10, '')}</div></div>
      <div class="set-row"><span class="set-lab">Ячеек</span><div class="set-val"><div class="step" data-id="bcount" data-min="7" data-max="35"><button type="button" data-d="-1">−</button><b>${slots.length}</b><span class="mut">шт.</span><button type="button" data-d="1">+</button></div></div></div>
      <p class="dim sm">Нажмите ячейку: активная → плацебо → перерыв.</p>
      <div class="blister blister-full blister-edit" style="--blister-cols:${cols}" id="bgrid">${slots.map((s, i) =>
        `<button type="button" class="blister-cell role-${s.role}" data-i="${i}" style="--pill:${s.color}"><span class="blister-pill"></span><span class="blister-num">${i + 1}</span></button>`
      ).join('')}</div>
      <button type="button" class="btn main" id="bok" style="margin-top:12px">Сохранить блистер</button>`;
    const colStep = body.querySelector('.step[data-id="bcols"]');
    colStep.querySelectorAll('[data-d]').forEach(btn => btn.onclick = () => {
      cols = Math.min(10, Math.max(5, cols + +btn.dataset.d));
      draw(sh);
    });
    body.querySelector('.step[data-id="bcount"]').querySelectorAll('[data-d]').forEach(btn => {
      btn.onclick = () => {
        const next = Math.min(35, Math.max(7, slots.length + +btn.dataset.d));
        while (slots.length < next) slots.push({ role: 'active', color: BLISTER_ACTIVE });
        while (slots.length > next) slots.pop();
        draw(sh);
      };
    });
    body.querySelectorAll('[data-i]').forEach(cell => {
      cell.onclick = () => {
        const i = +cell.dataset.i;
        const order = ['active', 'placebo', 'break'];
        const n = order[(order.indexOf(slots[i].role) + 1) % order.length];
        slots[i] = {
          role: n,
          color: n === 'placebo' ? BLISTER_PLACEBO : n === 'break' ? 'transparent' : BLISTER_ACTIVE,
        };
        draw(sh);
      };
    });
    body.querySelector('#bok').onclick = () => {
      const active = slots.filter(s => s.role === 'active').length;
      const placebo = slots.filter(s => s.role === 'placebo').length;
      const brk = slots.filter(s => s.role === 'break').length;
      const inactive = placebo + brk;
      const type = brk && !placebo ? 'break' : 'placebo';
      const applyLayout = () => {
        const arch = blisterArchiveCurrent('ручная');
        blisterSet({ on: true, cols, slots, source: 'custom', archive: arch || [] }, { msg: 'Блистер сохранён', undo: true });
        sh.closest('.sheet-bg')?.querySelector('.sheet-close')?.click();
        render();
      };
      if (active !== P().active || inactive !== P().inactive) {
        confirmChange('Согласовать схему с блистером?',
          `В блистере ${active} активных и ${inactive} после них. Обновить схему приёма под это? История приёма по датам сохранится.`,
          () => {
            P().active = Math.max(1, active || 1);
            P().inactive = inactive;
            P().type = type;
            P().preset = 'custom';
            applyLayout();
          });
      } else applyLayout();
    };
  };
  sheet(`<h2>Своя схема</h2><div id="bcustom"></div>`, sh => draw(sh));
}

/* Фото: полуавтоматическая разметка сеткой. Без внешнего API и без имитации OCR. */
function openBlisterPhoto() {
  sheet(`<h2>Блистер по фото</h2>
    <p class="mut sm">Фото остаётся на устройстве. Надёжного локального OCR номеров в браузере нет — разметьте сетку вручную. Можно попросить подсказку «пустых» ячеек по яркости.</p>
    <div class="row"><button type="button" class="btn small" id="bpick">Выбрать фото</button>
      <input type="file" id="bfile" accept="image/*" capture="environment" class="hide"></div>
    <div id="bphoto-stage" class="bphoto-stage hide"></div>`, (sh, close) => {
    sh.querySelector('#bpick').onclick = () => sh.querySelector('#bfile').click();
    sh.querySelector('#bfile').onchange = e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      mountBlisterPhotoEditor(sh.querySelector('#bphoto-stage'), url, close);
    };
  });
}

function mountBlisterPhotoEditor(stage, url, closeWizard) {
  stage.classList.remove('hide');
  let cols = 7, rows = 4;
  // cell state: 'full' | 'empty' — только превью; в taken не пишем без подтверждения
  let marks = Array(cols * rows).fill('full');
  let roles = Array(cols * rows).fill('active');
  for (let i = cols * (rows - 1); i < cols * rows; i++) roles[i] = 'placebo';
  let startDate = today();
  let paint = 'empty';

  const redraw = () => {
    const total = cols * rows;
    if (marks.length !== total) {
      const nextM = Array(total).fill('full');
      const nextR = Array(total).fill('active');
      for (let i = 0; i < Math.min(total, marks.length); i++) { nextM[i] = marks[i]; nextR[i] = roles[i]; }
      for (let i = cols * (rows - 1); i < total; i++) if (i >= marks.length) nextR[i] = 'placebo';
      marks = nextM; roles = nextR;
    }
    stage.innerHTML = `<div class="bphoto-frame">
        <img src="${url}" alt="Упаковка" draggable="false">
        <div class="bphoto-grid" style="--bc:${cols};--br:${rows}">${marks.map((m, i) =>
          `<button type="button" class="bphoto-cell ${m} role-${roles[i]}" data-i="${i}" aria-label="Ячейка ${i + 1}"><i>${i + 1}</i></button>`
        ).join('')}</div>
      </div>
      <div class="bphoto-tools">
        <div class="seg" id="bpaint">
          <button type="button" data-p="empty" class="${paint === 'empty' ? 'on' : ''}">Пустая</button>
          <button type="button" data-p="full" class="${paint === 'full' ? 'on' : ''}">С таблеткой</button>
          <button type="button" data-p="role" class="${paint === 'role' ? 'on' : ''}">Тип</button>
        </div>
        <div class="row" style="margin-top:8px">
          <label class="sm">Столбцы <input id="bcols" type="number" min="5" max="10" value="${cols}" style="width:64px"></label>
          <label class="sm">Ряды <input id="brows" type="number" min="1" max="6" value="${rows}" style="width:64px"></label>
        </div>
        <label class="f" for="bstart">Дата первой таблетки в этой упаковке</label>
        <input id="bstart" type="date" value="${startDate}">
        <label class="set-check" style="margin-top:8px"><input type="checkbox" id="bconfirm-taken"> Отметить пустые ячейки как уже принятые в истории</label>
        <p class="dim sm">Без галочки пустые ячейки только в превью: историю приёма не трогаем.</p>
        <div class="row" style="margin-top:8px">
          <button type="button" class="btn small" id="bhint">Подсказать пустые по яркости</button>
          <button type="button" class="btn main" id="bapply" style="width:auto;font-size:15px;padding:10px 14px">Сохранить</button>
        </div>
      </div>`;
    stage.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { paint = b.dataset.p; redraw(); });
    stage.querySelector('#bcols').onchange = e => { cols = Math.min(10, Math.max(5, +e.target.value || 7)); redraw(); };
    stage.querySelector('#brows').onchange = e => { rows = Math.min(6, Math.max(1, +e.target.value || 4)); redraw(); };
    stage.querySelector('#bstart').onchange = e => { startDate = e.target.value || today(); };
    stage.querySelectorAll('.bphoto-cell').forEach(cell => {
      cell.onclick = () => {
        const i = +cell.dataset.i;
        if (paint === 'role') {
          roles[i] = roles[i] === 'active' ? 'placebo' : roles[i] === 'placebo' ? 'break' : 'active';
        } else marks[i] = paint;
        redraw();
      };
    });
    stage.querySelector('#bhint').onclick = () => suggestEmptyFromPhoto(stage.querySelector('.bphoto-frame img'), cols, rows, marks, () => redraw());
    stage.querySelector('#bapply').onclick = () => {
      const writeTaken = stage.querySelector('#bconfirm-taken').checked;
      const slots = roles.map((role, i) => ({
        role,
        color: role === 'placebo' ? BLISTER_PLACEBO : role === 'break' ? 'transparent' : BLISTER_ACTIVE,
      }));
      const emptyIdx = marks.map((m, i) => m === 'empty' ? i : -1).filter(i => i >= 0);
      const apply = () => {
        const arch = blisterArchiveCurrent('фото');
        const active = slots.filter(s => s.role === 'active').length;
        const inactive = slots.length - active;
        const type = slots.some(s => s.role === 'break') && !slots.some(s => s.role === 'placebo') ? 'break' : 'placebo';
        P().active = Math.max(1, active || P().active);
        P().inactive = Math.max(0, inactive);
        P().type = type;
        P().preset = 'custom';
        const st = startDate;
        P().packs = P().packs.filter(x => x < st);
        P().packs.push(st);
        if (writeTaken) {
          emptyIdx.forEach(i => {
            if (slots[i].role === 'break') return;
            const k = add(st, i);
            if (k <= today() && !S.taken[k]) S.taken[k] = { at: schedAt(k).toISOString() };
          });
        }
        blisterSet({ on: true, cols, slots, source: 'photo', archive: arch || [] }, { msg: 'Блистер по фото сохранён', undo: true });
        closeWizard();
        render();
        if (emptyIdx.length && !writeTaken) toast('Пустые ячейки только в превью — в историю не записаны');
      };
      if (emptyIdx.length && writeTaken) {
        confirmChange('Записать приём за пустые ячейки?',
          `В историю попадут ${emptyIdx.length} отметок. Пропуски без галочки не создаются. Продолжить?`, apply);
      } else apply();
    };
  };
  redraw();
}

function suggestEmptyFromPhoto(img, cols, rows, marks, done) {
  if (!img || !img.naturalWidth) { toast('Сначала дождитесь загрузки фото'); return; }
  try {
    const c = document.createElement('canvas');
    const w = Math.min(640, img.naturalWidth);
    const h = Math.round(img.naturalHeight * (w / img.naturalWidth));
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const scores = [];
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x0 = Math.floor((col + 0.2) * w / cols);
        const y0 = Math.floor((r + 0.2) * h / rows);
        const cw = Math.floor(0.6 * w / cols);
        const ch = Math.floor(0.6 * h / rows);
        const data = ctx.getImageData(x0, y0, Math.max(1, cw), Math.max(1, ch)).data;
        let sum = 0, n = 0;
        for (let i = 0; i < data.length; i += 16) {
          sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
          n++;
        }
        scores.push(sum / Math.max(1, n));
      }
    }
    const sorted = [...scores].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    // Пустые фольги часто темнее/контрастнее — эвристика, не OCR.
    let changed = 0;
    scores.forEach((sc, i) => {
      if (sc < median * 0.92) { if (marks[i] !== 'empty') changed++; marks[i] = 'empty'; }
    });
    done();
    toast(changed ? `Подсказка: отмечено пустых ≈ ${changed}. Проверьте вручную` : 'Явных пустых по яркости не видно — разметьте руками');
  } catch (e) {
    toast('Не удалось разобрать фото — разметьте ячейки вручную');
  }
}

function blisterMaybeOfferNewPack(pi, t) {
  if (!blisterGet() || !pi) return '';
  if (pi.day !== pi.len || !S.taken[t]) return '';
  if ((S.dism || {})['blister-next-' + pi.start]) return '';
  return `<div class="alert info"><b>Упаковка закончилась</b>Можно начать новую по сохранённому шаблону блистера.
    <div class="row"><button class="btn small" id="blister-next">Новая упаковка</button>
    <button class="btn small" data-dism="blister-next-${pi.start}">Позже</button></div></div>`;
}

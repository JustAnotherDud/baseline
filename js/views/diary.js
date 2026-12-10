let diaryEntries = [];
const mealToggles = new Map();   // id da refeição -> encolhida (só desta sessão, nada se guarda)

const NUTRIENT_MAP = {
  calories: { key: 'calories', label: 'Calorias', unit: 'kcal', color: 'var(--accent)' },
  protein:  { key: 'protein',  label: 'PROT',  unit: 'g',    color: 'var(--blue)'   },
  carbs:    { key: 'carbs',    label: 'CARBS', unit: 'g',    color: 'var(--yellow)' },
  fat:      { key: 'fat',      label: 'FAT',   unit: 'g',    color: 'var(--orange)' },
  fiber:    { key: 'fiber',    label: 'Fibra',     unit: 'g',    color: 'var(--accent)' },
};

// "F 88 · C 40 · Fib 6 · P 76": cada par letra+valor é indivisível (.mp, nowrap); a linha só quebra nos " · ".
// 3.º elemento opcional: style inline do par (destaque).
function macroPairs(pairs) {
  return pairs.map(([l, v, st]) => `<span class="mp"${st ? ` style="${st}"` : ''}>${l} ${v}</span>`).join(' · ');
}

// Cabeçalho de uma refeição. À esquerda: nome (quebra em vez de reticências) e, por baixo, hora e macros
// sem quebrar; o nome e a hora são tocáveis (sublinhado pontilhado) e abrem o sheet da refeição. À
// direita: coluna kcal, alinhada à direita, com algarismos tabulares; seta
// (caixa discreta, toque ≥ 40 px) e "+" (≥ 44 px). Os macros quebram em 2 linhas se não couberem. Tocar na seta ou no resto do cabeçalho expande/encolhe.
// Refeição sem entradas: sem coluna kcal nem seta.
function mealHeaderHtml(meal, mes) {
  const r = n => Math.round(n);
  const sum = k => mes.reduce((s, e) => s + (+e[k] || 0), 0);
  const hm = fmtHM(meal.sort_at);
  const tap = t => `<button type="button" class="meal-tap" data-meal-edit aria-label="Editar nome e hora">${t}</button>`;
  const has = mes.length > 0;
  const figs = has
    ? `<div class="meal-figs"><span class="meal-kcal-val">${r(sum('calories'))}</span></div>`
    : '';
  const chev = has
    ? '<button type="button" class="meal-chev" aria-label="Expandir ou encolher refeição"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>'
    : '';
  const macros = has
    ? `<div class="meal-macros">${hm ? tap(hm) + ' · ' : ''}${macroPairs([['F', r(sum('fat'))], ['C', r(sum('carbs'))], ['Fib', r(sum('fiber'))], ['P', r(sum('protein'))]])}</div>`
    : (hm ? `<div class="meal-macros">${tap(hm)}</div>` : '');
  return `
      <div class="meal-header">
        <div class="meal-header-left">
          <div class="meal-name">${tap(escHtml(mealLabel(meal)))}</div>
          ${macros}
        </div>
        ${figs}
        ${chev}
        <button type="button" class="meal-add" aria-label="Registar nesta refeição">+</button>
      </div>`;
}

const SIGNED_MINUS = '−';

// "+X ↑" (acima) ou "−X ↓" (abaixo), vermelho; "✓" verde dentro. Estado de rangeState().
function rangeBadgeHtml(st, cls) {
  if (st.status === 'in') return `<span class="${cls}" style="color:var(--accent)">✓</span>`;
  const up = st.status === 'above';
  return `<span class="${cls}" style="color:var(--red)">${up ? '+' : SIGNED_MINUS}${st.diff} ${up ? '↑' : '↓'}</span>`;
}

// Barra de range (decorativa): trilho, banda min..max, traço no ideal (se houver) e
// marcador do valor (só com `value` != null). kind: 'kcal' ou 'macro' (escala e tamanhos).
// tip (opcional): texto do tooltip de rato (data-tip, ver .has-tip).
// tipRight: o tooltip ancora à direita (última coluna do grid, para não sair do ecrã).
function rangeBarHtml(range, kind, value, color, tip, tipRight) {
  const scale = rangeBarScale(range, kind);
  if (!scale) return '';
  const pos = v => rangeBarPos(v, scale).toFixed(2);
  const left = range.min != null ? +pos(range.min) : 0;
  const right = range.max != null ? +pos(range.max) : 100;
  const base = range.ideal != null ? `<span class="rbar-base" style="left:${pos(range.ideal)}%"></span>` : '';
  const dot = value != null ? `<span class="rbar-dot" style="left:${pos(value)}%;background:${color}"></span>` : '';
  const tipAttr = tip ? ` has-tip${tipRight ? ' tip-r' : ''}" data-tip="${escHtml(tip)}` : '';
  return `<div class="rbar rbar-${kind}${tipAttr}" aria-hidden="true"><span class="rbar-band" style="left:${left}%;width:${right - left}%"></span>${base}${dot}</div>`;
}

// baseline: daily_targets.calories do dia (ou null). goal: objetivo ativo de app_config.goals (ou
// null). week: linha de kcal_week (média de 7 dias, estado, n_days), ou null.
// Macros: abaixo do mín "−X ↓", acima do máx "+X ↑" (vermelho), dentro ✓ verde. kcal: só a média de 7
// dias tem estado (a barra mostra-a, com o ideal a traço). Sem baseline: kcal só com o total.
// blocks: daily_targets.blocks_active do dia (composição da manutenção, para o tooltip), ou null.
// Tooltips de rato (.has-tip): 7 dias, barra das kcal e delta/manutenção; textos em nutrition.js.
// weight: peso de referência do dia (goals_resolved), só para o tooltip g/kg das barras de proteína e gordura.
function renderToday(entries, baseline, goal, week, blocks, weight) {
  diaryEntries = entries;
  const rg = goalRanges(goal, baseline) || {};
  const tot = {kcal:0, fat:0, carb:0, prot:0, fiber:0};
  entries.forEach(e => {
    tot.kcal  += +e.calories;
    tot.fat   += +e.fat;
    tot.carb  += +e.carbs;
    tot.prot  += +e.protein;
    tot.fiber += +e.fiber || 0;
  });

  const r = n => Math.round(n);
  const hasData = entries.length > 0;
  const signed = n => (n > 0 ? '+' : n < 0 ? SIGNED_MINUS : '') + Math.abs(n);

  // ── CALORIES ──
  // O dia não tem estado de kcal (cor neutra): só o delta vs manutenção e, num dia acabado, o aviso do
  // piso. O estado é o da média de 7 dias (week = linha de kcal_week).
  const kcalNum = r(tot.kcal);
  const kcalColor = 'var(--accent)';
  let kcalRight = '';
  if (baseline > 0) {
    const floor = kcalFloor(goal, baseline);
    const belowFloor = hasData && floor != null && currentDate < localDate() && tot.kcal < floor;
    const line1 = hasData
      ? `<span style="color:var(--text3)">${signed(r(tot.kcal - baseline))} vs manutenção</span>`
      : '';
    const warn = belowFloor
      ? `<span style="color:var(--red);white-space:nowrap">⚠ abaixo do piso ${floor}</span>`
      : '';
    const parts = [`<span style="white-space:nowrap">manutenção ${r(baseline)}</span>`, warn].filter(Boolean);
    const diag = blocks && blocks.energy_diag;
    const tip = baselineTipText(baseline, blocks ? deriveBlocks(blocks).chips : [], diag, goal);
    kcalRight = `<span class="kcal-right has-tip tip-r" data-tip="${escHtml(tip)}">${line1}<span class="kcal-sub">${parts.join(' · ')}</span></span>`;
  }
  // Média de 7 dias: delta médio, estado face à banda (delta sobre o baseline) e dias na média.
  const hasWeek = week && week.avg_delta != null;
  const weekRange = hasWeek && week.band_min != null && week.band_max != null
    ? { min: week.band_min, max: week.band_max, ideal: goal && goal.calories ? goal.calories.ideal : null } : null;
  // status null (menos de 3 dias, decidido em kcal_week): sem cor de estado
  const weekColor = !week || !week.status ? 'var(--text3)' : week.status === 'in' ? 'var(--accent)' : 'var(--red)';
  const avgLine = hasWeek
    ? `<div class="kcal-avg7"><span class="has-tip" data-tip="${escHtml(weekTipText(week, goal, currentDate, localDate()))}">7 dias: ${signed(week.avg_delta)}/dia vs manutenção `
      + (week.status ? rangeBadgeHtml({ status: week.status, diff: week.diff }, '') + ' · ' : '')
      + `${week.n_days} ${week.n_days === 1 ? 'dia' : 'dias'}</span></div>`
    : '';

  // ── MACROS (grid) ── gramas absolutos do objetivo; sem objetivo, só o valor.
  const macros = [
    { key: 'fat',     label: 'FAT',   actual: tot.fat,   color: 'var(--orange)' },
    { key: 'carbs',   label: 'CARBS', actual: tot.carb,  color: 'var(--yellow)' },
    { key: 'fiber',   label: 'FIB',   actual: tot.fiber, color: 'var(--accent)' },
    { key: 'protein', label: 'PROT',  actual: tot.prot,  color: 'var(--blue)'   },
  ];
  const cellsHTML = macros.map(m => {
    const range = rg[m.key];
    const rngTxt = rangeText(range);   // '' sem objetivo
    const st = hasData && rngTxt ? rangeState(m.actual, range) : null;
    const topRight = st ? rangeBadgeHtml(st, 'macro-cell-badge') : '';
    const rngLine = rngTxt
      ? `<div class="macro-cell-tgt" style="margin-top:3px">${rngTxt}</div>`
        + rangeBarHtml(range, 'macro', hasData ? m.actual : null, rangeColor(m.actual, range),
                       perKgTipText(goal && goal[m.key], weight), m.key === 'protein')
      : '';

    return `<div class="macro-cell" data-nutrient="${m.key}">
      <div style="display:flex;justify-content:space-between;align-items:baseline;white-space:nowrap">
        <span class="macro-cell-label">${m.label}</span>
        ${topRight}
      </div>
      <div style="display:flex;align-items:baseline;gap:2px;margin-top:3px">
        <span class="macro-cell-val" style="color:${m.color}">${r(m.actual)}</span>
      </div>
      ${rngLine}
    </div>`;
  }).join('');

  const summary = document.querySelector('#view-today .macro-summary');
  summary.innerHTML = `
    <div class="diary-kcal-row" style="justify-content:flex-start;align-items:baseline;gap:8px">
      <span class="diary-kcal-num" id="tot-kcal" style="font-size:36px;color:${kcalColor}">${kcalNum}</span>
      <span class="diary-kcal-tgt" style="cursor:pointer" onclick="go('targets')" title="Ver objetivo e manutenção">kcal</span>
      ${kcalRight}
    </div>
    ${weekRange ? rangeBarHtml(weekRange, 'kcal', week.avg_delta, weekColor, kcalBarTipText(week, goal)) : ''}
    ${avgLine}
    <div class="macro-grid">${cellsHTML}</div>`;

  // Tap handlers → open nutrient ranking
  const kcalEl = summary.querySelector('#tot-kcal');
  kcalEl.style.cursor = 'pointer';
  kcalEl.onclick = () => openNutrientSheet(diaryEntries, NUTRIENT_MAP.calories);
  summary.querySelectorAll('.macro-cell').forEach(el => {
    const n = NUTRIENT_MAP[el.dataset.nutrient];
    if (!n) return;
    el.style.cursor = 'pointer';
    el.onclick = () => openNutrientSheet(diaryEntries, n);
  });

  const container = document.getElementById('diary-container');
  container.innerHTML = '';
  const visible = withVirtualMeal(diaryMeals(currentMeals, entries, localDate()), currentDate, localDate());
  const openId = mealOpenDefault(visible, entries);
  visible.forEach(meal => {
    const mes = entries.filter(e => e.meal_id === meal.id);
    const div = document.createElement('div');
    div.className = 'meal-section';
    // Encolhida por defeito, menos a mais recente com entradas; os toques ficam em mealToggles (sessão).
    const hasEntries = mes.length > 0;
    const collapsed = hasEntries && isMealCollapsed(meal.id, openId, mealToggles);
    if (collapsed) div.classList.add('collapsed');
    div.innerHTML = mealHeaderHtml(meal, mes);
    const headerEl = div.querySelector('.meal-header');
    const chevEl = div.querySelector('.meal-chev');
    const syncChev = () => {
      if (!chevEl) return;
      const open = !div.classList.contains('collapsed');
      chevEl.setAttribute('aria-expanded', String(open));
      chevEl.setAttribute('aria-label', (open ? 'Encolher' : 'Expandir') + ' refeição');
    };
    syncChev();
    // Toggle anima via CSS (classe .collapsed) — sem re-render, sem perder o estado.
    const toggle = () => {
      if (!hasEntries) return;
      const nc = !div.classList.contains('collapsed');
      mealToggles.set(meal.id, nc);
      div.classList.toggle('collapsed', nc);
      syncChev();
    };
    // Tocar na seta ou em qualquer parte do cabeçalho (menos no nome, na hora e no "+") expande/encolhe.
    headerEl.addEventListener('click', toggle);
    // Nome e hora abrem o sheet da refeição (a virtual, que ainda não existe na BD, abre-o em modo criar).
    headerEl.querySelectorAll('[data-meal-edit]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      openMealSheet(meal.virtual ? null : meal.id);
    }));
    div.querySelector('.meal-add').addEventListener('click', e => {
      e.stopPropagation();
      openLogForMeal(meal.virtual ? 'new' : meal.id);
    });

    if (!hasEntries) {
      const noEntry = document.createElement('div');
      noEntry.className = 'no-entries';
      noEntry.textContent = 'Sem registos';
      div.appendChild(noEntry);
    } else {
      // Entradas sempre no DOM, dentro de um wrapper colapsável (grid-rows).
      const wrap = document.createElement('div');
      wrap.className = 'meal-entries';
      const inner = document.createElement('div');
      inner.className = 'meal-entries-inner';
      mes.forEach(entry => {
        const entryEl = document.createElement('div');
        entryEl.className = 'diary-entry';
        entryEl.style.cursor = 'pointer';
        entryEl.innerHTML = `
          <div class="entry-info">
            <div class="entry-name"></div>
            <div class="entry-detail">${entry.grams ? numPt(entry.grams) + ' g · ' : ''}${macroPairs([['F', r(entry.fat)], ['C', r(entry.carbs)], ['Fib', r(+entry.fiber || 0)], ['P', r(entry.protein)]])}</div>
            ${entry.has_tara ? '<div class="entry-tara-flag">⚖ tem tara</div>' : ''}
          </div>
          <div class="entry-right">
            <div class="entry-kcal">${r(entry.calories)}</div>
          </div>`;
        entryEl.querySelector('.entry-name').innerHTML = highlightFoodKeywords(entry.food_name) + labelFlagHtml(entry.foods);
        entryEl.addEventListener('click', () => openEditEntry(entry.id));
        inner.appendChild(entryEl);
      });
      wrap.appendChild(inner);
      div.appendChild(wrap);
    }

    container.appendChild(div);
  });

  const addBtn = document.createElement('button');
  addBtn.className = 'meal-add-btn';
  addBtn.textContent = '+ Refeição';
  addBtn.addEventListener('click', () => openMealSheet(null));
  container.appendChild(addBtn);
}

function setDateLabel() {
  const d = new Date(currentDate+'T12:00:00');
  const fullEl = document.getElementById('today-date-full');
  if (fullEl) fullEl.textContent = d.toLocaleDateString('pt-PT',{day:'numeric',month:'long'});
  const wdEl = document.getElementById('today-weekday');
  if (wdEl) wdEl.textContent = d.toLocaleDateString('pt-PT',{weekday:'long'});
  const moEl = document.getElementById('today-month');
  if (moEl) moEl.textContent = d.toLocaleDateString('pt-PT',{month:'short'}).replace('.','').toUpperCase();
}

function changeDay(delta) {
  const d = new Date(currentDate + 'T12:00:00');
  d.setDate(d.getDate() + delta);
  currentDate = localDate(d);
  setDateLabel();
  loadToday();
}

function pickDate() {
  openDatePicker(currentDate, date => {
    currentDate = date;
    setDateLabel();
    loadToday();
  });
}

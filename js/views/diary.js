let diaryEntries = [];
const mealToggles = new Map();   // id da refeição -> encolhida (só desta sessão, nada se guarda)

const NUTRIENT_MAP = {
  calories: { key: 'calories', label: 'Calorias', unit: 'kcal', color: 'var(--accent)' },
  protein:  { key: 'protein',  label: 'PROT',  unit: 'g',    color: 'var(--blue)'   },
  carbs:    { key: 'carbs',    label: 'CARBS', unit: 'g',    color: 'var(--yellow)' },
  fat:      { key: 'fat',      label: 'FAT',   unit: 'g',    color: 'var(--orange)' },
  fiber:    { key: 'fiber',    label: 'Fibra',     unit: 'g',    color: 'var(--accent)' },
};

// "F 88 · C 40 · P 76": cada par letra+valor é indivisível (.mp, nowrap); a linha só quebra nos " · ".
function macroPairs(pairs) {
  return pairs.map(([l, v]) => `<span class="mp">${l} ${v}</span>`).join(' · ');
}

// Cabeçalho de uma refeição. À esquerda: nome (quebra em vez de reticências) e, por baixo, hora e macros
// sem quebrar; o nome e a hora são tocáveis (sublinhado pontilhado) e abrem o sheet da refeição. À
// direita: coluna kcal, alinhada à direita, com algarismos tabulares; seta
// (caixa discreta, toque ≥ 40 px) e "+" (≥ 44 px). Os macros quebram em 2 linhas se não couberem. Tocar na seta ou no resto do cabeçalho expande/encolhe.
// Refeição sem entradas: sem coluna kcal nem seta.
function mealHeaderHtml(meal, mes) {
  const r = n => Math.round(n);
  const sum = k => mes.reduce((s, e) => s + +e[k], 0);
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
    ? `<div class="meal-macros">${hm ? tap(hm) + ' · ' : ''}${macroPairs([['F', r(sum('fat'))], ['C', r(sum('carbs'))], ['P', r(sum('protein'))]])}</div>`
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

// Barra de range (decorativa): trilho, banda min..max, traço do baseline (se houver) e
// marcador do valor (só com `value` != null). kind: 'kcal' ou 'macro' (escala e tamanhos).
function rangeBarHtml(range, kind, value, baseline, color) {
  const scale = rangeBarScale(range, kind);
  if (!scale) return '';
  const pos = v => rangeBarPos(v, scale).toFixed(2);
  const left = range.min != null ? +pos(range.min) : 0;
  const right = range.max != null ? +pos(range.max) : 100;
  const base = baseline > 0 ? `<span class="rbar-base" style="left:${pos(baseline)}%"></span>` : '';
  const dot = value != null ? `<span class="rbar-dot" style="left:${pos(value)}%;background:${color}"></span>` : '';
  return `<div class="rbar rbar-${kind}" aria-hidden="true"><span class="rbar-band" style="left:${left}%;width:${right - left}%"></span>${base}${dot}</div>`;
}

// ranges: app_config.target_ranges (ou null). Por nutriente, range com limites manda; senão, o
// comportamento antigo (floors de daily_targets, hidratos residuais, zonas %).
function renderToday(entries, t, ranges) {
  diaryEntries = entries;
  const rg = ranges || {};
  const tot = {kcal:0, fat:0, carb:0, prot:0, fiber:0};
  entries.forEach(e => {
    tot.kcal  += +e.calories;
    tot.fat   += +e.fat;
    tot.carb  += +e.carbs;
    tot.prot  += +e.protein;
    tot.fiber += +e.fiber || 0;
  });

  const r = n => Math.round(n);
  const hasTargets = t.calories > 0;
  const hasData = entries.length > 0;
  const rawPct = (v, m) => m > 0 ? v / m * 100 : 0;

  // ── CALORIES ──
  const kcalNum = r(tot.kcal);
  const kcalPct = rawPct(tot.kcal, t.calories);
  const kcalTxt = rangeText(rg.calories);   // '' sem range
  const kcalSt  = hasData ? rangeState(tot.kcal, rg.calories) : null;
  const kcalColor = kcalSt ? rangeColor(tot.kcal, rg.calories)
    : (hasTargets && hasData) ? getNutrientColor('calories', kcalPct) : 'var(--accent)';
  let kcalRight = '';
  if (kcalTxt) {
    // Linha 1: estado + range; linha 2: delta face à baseline de manutenção (sem baseline, omite).
    const line1 = !kcalSt
      ? `<span style="color:var(--text3)">${kcalTxt}</span>`
      : kcalSt.status === 'in'
        ? `<span style="color:var(--accent)">✓ ${kcalTxt}</span>`
        : `<span style="color:var(--red)">${kcalSt.status === 'above' ? '+' + kcalSt.diff + ' ↑' : SIGNED_MINUS + kcalSt.diff + ' ↓'} ${kcalTxt}</span>`;
    const base = r(t.calories), delta = kcalNum - base;
    const line2 = hasTargets
      ? `<span style="color:var(--text3)">Δ ${delta > 0 ? '+' : delta < 0 ? SIGNED_MINUS : ''}${Math.abs(delta)} vs ${base}</span>`
      : '';
    kcalRight = `<span style="margin-left:auto;display:inline-flex;flex-direction:column;align-items:flex-end;font-size:12px;font-family:var(--mono)">${line1}${line2}</span>`;
  } else if (hasTargets) {
    const diff = t.calories - kcalNum;
    const pct  = Math.round(kcalPct);
    const restHTML = diff >= 0
      ? `<span style="color:var(--text2)">${diff}↓ rest.</span>`
      : `<span style="color:var(--accent)">+${Math.abs(diff)} excesso</span>`;
    kcalRight = `<span style="margin-left:auto;display:inline-flex;align-items:baseline;gap:6px;font-size:12px;font-family:var(--mono)">${restHTML}<span style="color:var(--text3)">${pct}%</span></span>`;
  }

  // ── MACROS (grid) ──
  // Com range (app_config.target_ranges): dentro ✓ verde, fora vermelho com a distância.
  // Sem range, fallback: P, F e fibra são floors de daily_targets (passar é ok, abaixo é o sinal);
  // hidratos são residuais (o que sobra, nunca sinalizado). Ver PRODUCT.md.
  const macros = [
    { key: 'fat',     label: 'FAT',   actual: tot.fat,   floor: t.fat,     color: 'var(--orange)', role: 'floor'    },
    { key: 'carbs',   label: 'CARBS', actual: tot.carb,  target: t.carbs,  color: 'var(--yellow)', role: 'residual' },
    { key: 'protein', label: 'PROT',  actual: tot.prot,  floor: t.protein, color: 'var(--blue)',   role: 'floor'    },
    { key: 'fiber',   label: 'FIB',   actual: tot.fiber, floor: t.fiber,   color: 'var(--accent)', role: 'floor'    },
  ];
  const cellsHTML = macros.map(m => {
    const val = r(m.actual);
    const rngTxt = rangeText(rg[m.key]);   // '' sem range
    let topRight = '';   // linha 1, junto ao nome: estado
    let valLine  = '';   // linha 2: valor (cor da macro) + referência
    let rngLine  = '';   // linha 3 (só com range): o range

    if (rngTxt) {
      valLine = `<span class="macro-cell-val" style="color:${m.color}">${val}</span>`;
      const st = hasData ? rangeState(m.actual, rg[m.key]) : null;
      if (st) topRight = rangeBadgeHtml(st, 'macro-cell-badge');
      rngLine = `<div class="macro-cell-tgt" style="margin-top:3px">${rngTxt}</div>`
        + rangeBarHtml(rg[m.key], 'macro', hasData ? m.actual : null, t[m.key], rangeColor(m.actual, rg[m.key]));
    } else if (m.role === 'residual') {
      // Hidratos: cor própria + % informativa (neutra) — nunca sinalizado.
      const pct = (hasTargets && m.target > 0) ? Math.round(rawPct(m.actual, m.target)) : null;
      if (pct !== null) topRight = `<span style="font-size:11px;color:var(--text3);font-family:var(--mono)">${pct}%</span>`;
      valLine = `<span class="macro-cell-val" style="color:${m.color}">${val}</span>`;
    } else {
      // Floor (P/F): abaixo → restante + %; atingido → só ✓.
      const tgtHTML = hasTargets && m.floor > 0 ? `<span class="macro-cell-tgt" style="color:var(--text3)">≥${m.floor}</span>` : '';
      valLine = `<span class="macro-cell-val" style="color:${m.color}">${val}</span>${tgtHTML}`;
      const st = hasTargets ? macroFloorState(m.key, m.actual, m.floor) : null;
      if (st && st.status === 'below') {
        topRight = `<span style="display:inline-flex;align-items:baseline;gap:4px;font-family:var(--mono)"><span style="font-size:11px;color:var(--red)">−${st.deficit} ↓</span><span style="font-size:11px;color:var(--text3)">${st.pct}%</span></span>`;
      } else if (st) {
        topRight = `<span style="font-size:11px;color:var(--accent);font-family:var(--mono)">✓</span>`;
      }
    }

    return `<div class="macro-cell" data-nutrient="${m.key}">
      <div style="display:flex;justify-content:space-between;align-items:baseline;white-space:nowrap">
        <span class="macro-cell-label">${m.label}</span>
        ${topRight}
      </div>
      <div style="display:flex;align-items:baseline;gap:2px;margin-top:3px">
        ${valLine}
      </div>
      ${rngLine}
    </div>`;
  }).join('');

  const summary = document.querySelector('#view-today .macro-summary');
  summary.innerHTML = `
    <div class="diary-kcal-row" style="justify-content:flex-start;align-items:baseline;gap:8px">
      <span class="diary-kcal-num" id="tot-kcal" style="font-size:36px;color:${kcalColor}">${kcalNum}</span>
      <span class="diary-kcal-tgt" style="cursor:pointer" onclick="go('targets')" title="Ver baseline de manutenção">${hasTargets && !kcalTxt ? '/ ' + t.calories + ' kcal' : 'kcal'}</span>
      ${kcalRight}
    </div>
    ${rangeBarHtml(rg.calories, 'kcal', hasData ? tot.kcal : null, t.calories, rangeColor(tot.kcal, rg.calories))}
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
            <div class="entry-detail">${entry.grams ? numPt(entry.grams) + ' g · ' : ''}${macroPairs([['F', r(entry.fat) + ' g'], ['C', r(entry.carbs) + ' g'], ['P', r(entry.protein) + ' g']])}</div>
            ${entry.has_tara ? '<div class="entry-tara-flag">⚖ tem tara</div>' : ''}
          </div>
          <div class="entry-right">
            <div class="entry-kcal">${r(entry.calories)}</div>
          </div>`;
        entryEl.querySelector('.entry-name').innerHTML = highlightFoodKeywords(entry.food_name);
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

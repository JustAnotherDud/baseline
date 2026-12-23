let loadStatsGen = 0;
let statsPeriod = 7; // 7 | 14 | 30

async function loadStats() {
  const gen = ++loadStatsGen;
  const container = document.getElementById('stats-container');
  const periodEl  = document.getElementById('stats-period');
  if (!container) return;
  container.innerHTML = '<div class="loading">A carregar...</div>';

  // ── Date range: from = today - N days, to = yesterday ──────────────────
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const to = localDate(yesterday);

  const fromDate = new Date();
  fromDate.setDate(fromDate.getDate() - statsPeriod);
  const from = localDate(fromDate);

  if (periodEl) {
    const fmt = d => { const p = d.split('-'); return `${p[2]}/${p[1]}`; };
    periodEl.textContent = `${fmt(from)} – ${fmt(to)}`;
  }

  if (!db) { container.innerHTML = '<div class="loading">Sem ligação à base de dados.</div>'; return; }

  const [diaryRes, targetsRes, streakRes, goals] = await Promise.all([
    db.from('diary')
      .select('date,food_name,calories,protein,carbs,fat,fiber')
      .gte('date', from).lte('date', to),
    db.from('daily_targets')
      .select('date,calories')
      .gte('date', from).lte('date', to),
    // Streak: uma linha por dia (v_day_totals), não por entrada. Pelo diary, 60 dias podiam passar das 1000
    // linhas que o PostgREST devolve, e o número parava em 60.
    db.from('v_day_totals')
      .select('date')
      .gt('n_entries', 0).lte('date', to)
      .order('date', { ascending: false }),
    fetchGoals(to),   // peso do último dia do período (as médias usam um só objetivo)
  ]);
  if (gen !== loadStatsGen) return;
  if (diaryRes.error || targetsRes.error || streakRes.error) {   // sem rede não é "0 dias" nem "sem dados"
    container.innerHTML = '<div class="loading">Erro ao carregar. Verifica a ligação.</div>';
    return;
  }
  const goal = activeGoal(goals);

  const diaryRows  = diaryRes.data   || [];
  const targetRows = targetsRes.data || [];
  const streakRows = streakRes.data  || [];

  // ── Aggregate diary by date ────────────────────────────────────────────
  const diaryMap = new Map();
  diaryRows.forEach(e => {
    const d = diaryMap.get(e.date) || { calories:0, protein:0, carbs:0, fat:0, fiber:0 };
    d.calories += +(e.calories || 0);
    d.protein  += +(e.protein  || 0);
    d.carbs    += +(e.carbs    || 0);
    d.fat      += +(e.fat      || 0);
    d.fiber    += +(e.fiber    || 0);
    diaryMap.set(e.date, d);
  });

  // ── Target map ────────────────────────────────────────────────────────
  const targetsMap = new Map();
  targetRows.forEach(t => targetsMap.set(t.date, t));

  // ── Days with both diary + target ─────────────────────────────────────
  const pairedDates = [...diaryMap.keys()].filter(d => targetsMap.has(d));

  // ── Streak calculation ────────────────────────────────────────────────
  const datesWithEntries = new Set(streakRows.map(r => r.date));
  let streak = 0;
  if (datesWithEntries.has(to)) {
    streak = 1;
    const checkDate = new Date(to + 'T12:00:00');
    checkDate.setDate(checkDate.getDate() - 1);
    while (true) {
      const ds = localDate(checkDate);
      if (!datesWithEntries.has(ds)) break;
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    }
  }

  // ── Build sections ─────────────────────────────────────────────────────
  container.innerHTML = '';

  // Médias diárias
  const sec1 = document.createElement('div');
  sec1.className = 'stats-section';

  if (pairedDates.length === 0) {
    sec1.innerHTML = `
      <div class="stats-section-title">Médias diárias</div>
      <div class="stats-empty">Sem dados suficientes para calcular médias.</div>`;
  } else {
    const n = pairedDates.length;
    const avg = { calories:0, protein:0, carbs:0, fat:0, fiber:0 };
    let baseSum = 0;
    pairedDates.forEach(d => {
      const diary = diaryMap.get(d);
      Object.keys(avg).forEach(k => { avg[k] += diary[k]; });
      baseSum += +(targetsMap.get(d).calories || 0);
    });
    Object.keys(avg).forEach(k => { avg[k] = Math.round(avg[k] / n); });
    // Alvo = ideal do objetivo ativo (kcal pelo baseline médio); a cor é o estado da média na banda.
    const rgAvg = goalRanges(goal, baseSum / n) || {};
    const tgt = {};
    Object.keys(avg).forEach(k => { tgt[k] = rgAvg[k] && rgAvg[k].ideal != null ? rgAvg[k].ideal : 0; });

    const avgRows = [
      { label: 'Calorias', unit: 'kcal', key: 'calories', nutrient: 'calories' },
      { label: 'FAT',   unit: 'g',    key: 'fat',      nutrient: 'fat'      },
      { label: 'CARBS', unit: 'g',    key: 'carbs',    nutrient: 'carbs'    },
      { label: 'FIB',   unit: 'g',    key: 'fiber',    nutrient: 'fiber'    },
      { label: 'PROT',  unit: 'g',    key: 'protein',  nutrient: 'protein'  },
    ].map(({ label, unit, key, nutrient }) => {
      const actual = avg[key];
      const target = tgt[key];
      const pct    = target > 0 ? actual / target * 100 : 0;
      const color  = rangeColor(actual, rgAvg[nutrient]) || 'var(--text2)';
      const pctStr = target > 0 ? Math.round(pct) + '%' : '—';
      return `
        <div class="stats-row">
          <div class="stats-label">${label}</div>
          <div class="stats-values">
            <span style="color:${color};font-weight:600">${actual}</span>
            <span class="stats-of">/${target || HIST_DASH} ${unit}</span>
            <span class="stats-pct" style="color:${color}">${pctStr}</span>
          </div>
          <div class="stats-bar-track">
            <div class="stats-bar-fill" style="width:${Math.min(100,pct)}%;background:${color}"></div>
          </div>
        </div>`;
    }).join('');

    sec1.innerHTML = `
      <div class="stats-section-title">Médias diárias · ${n} dia${n!==1?'s':''}</div>
      ${avgRows}`;
  }
  container.appendChild(sec1);

  // Streak: dias seguidos com registos
  const secStreak = document.createElement('div');
  secStreak.className = 'stats-section';
  secStreak.innerHTML = `
    <div class="stats-section-title">Streak de registo</div>
    <div style="display:flex;align-items:baseline;gap:8px">
      <span style="font-family:var(--mono);font-size:36px;font-weight:600;color:var(--accent)">${streak}</span>
      <span style="font-size:14px;color:var(--text2)">dias consecutivos</span>
    </div>`;
  container.appendChild(secStreak);

  closeDotTip();

  // Aderência calórica
  const sec2 = document.createElement('div');
  sec2.className = 'stats-section';

  const dots = [];
  const iterDate = new Date(from + 'T12:00:00');
  const toDateObj = new Date(to + 'T12:00:00');
  while (iterDate <= toDateObj) {
    const dateStr = localDate(iterDate);
    const dd = String(iterDate.getDate()).padStart(2, '0');
    const mm = String(iterDate.getMonth() + 1).padStart(2, '0');
    const label = `${dd}/${mm}`;
    const diary  = diaryMap.get(dateStr);
    const target = targetsMap.get(dateStr);
    let color = 'var(--surface3)';
    let pct   = null;
    if (diary && target && target.calories > 0) {
      pct   = diary.calories / target.calories * 100;
      const kr = goalRanges(goal, target.calories);
      color = (kr && rangeColor(diary.calories, kr.calories)) || 'var(--text3)';
    }
    const titleAttr = adherenceDotText(label, pct);
    // title para desktop (hover); data-tip + tabindex para o tooltip por toque.
    const tipAttrs = `title="${titleAttr}" data-tip="${titleAttr}" role="button" tabindex="0" aria-label="${titleAttr}"`;

    if (statsPeriod === 7) {
      dots.push(`
        <div class="stats-dot-col">
          <div class="stats-dot" style="background:${color}" ${tipAttrs}></div>
          <div class="stats-dot-label">${label}</div>
        </div>`);
    } else if (statsPeriod === 14) {
      dots.push(`<div class="stats-dot" style="background:${color};width:calc(100%/7 - 4px);aspect-ratio:1;max-width:32px;flex-shrink:0" ${tipAttrs}></div>`);
    } else {
      dots.push(`<div class="stats-dot" style="background:${color};aspect-ratio:1" ${tipAttrs}></div>`);
    }
    iterDate.setDate(iterDate.getDate() + 1);
  }

  let dotsHtml;
  if (statsPeriod === 7) {
    dotsHtml = `<div class="stats-dots">${dots.join('')}</div>`;
  } else if (statsPeriod === 14) {
    dotsHtml = `<div style="display:flex;flex-wrap:wrap;gap:4px">${dots.join('')}</div>`;
  } else {
    dotsHtml = `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px">${dots.join('')}</div>`;
  }

  sec2.innerHTML = `
    <div class="stats-section-title">Aderência calórica · ${statsPeriod} dias</div>
    ${dotsHtml}`;
  container.appendChild(sec2);

  // Top 5 alimentos
  const sec3 = document.createElement('div');
  sec3.className = 'stats-section';

  if (diaryRows.length === 0) {
    sec3.innerHTML = `
      <div class="stats-section-title">Alimentos mais frequentes</div>
      <div class="stats-empty">Sem registos neste período.</div>`;
  } else {
    const foodMap = new Map();
    diaryRows.forEach(({ food_name, calories }) => {
      const f = foodMap.get(food_name) || { count: 0, totalKcal: 0 };
      f.count++;
      f.totalKcal += +(calories || 0);
      foodMap.set(food_name, f);
    });

    const topFoods = [...foodMap.entries()]
      .sort((a, b) => b[1].count - a[1].count || b[1].totalKcal - a[1].totalKcal)
      .slice(0, 5);

    const topRows = topFoods.map(([name, { count, totalKcal }], idx) => `
      <div class="stats-top-item">
        <div class="stats-top-rank">${idx + 1}</div>
        <div class="stats-top-name">${escHtml(name)}</div>
        <div class="stats-top-meta">${count}× · ${Math.round(totalKcal)} kcal</div>
      </div>`).join('');

    sec3.innerHTML = `
      <div class="stats-section-title">Alimentos mais frequentes</div>
      ${topRows}`;
  }
  container.appendChild(sec3);
}

function setStatsPeriod(n) {
  statsPeriod = n;
  document.querySelectorAll('#stats-period-chips .sort-chip')
    .forEach(c => c.classList.toggle('active', +c.dataset.p === n));
  loadStats();
}

// ── Tooltip por toque nos pontos de aderência ─────────────────────────────────
// Um toque abre; outro ponto troca; mesmo ponto ou tocar fora fecha. Um só elemento,
// com delegação no document (os pontos são recriados a cada render).
let dotTipEl = null, dotTipFor = null;

function closeDotTip() {
  if (dotTipEl) { dotTipEl.remove(); dotTipEl = null; }
  if (dotTipFor) { dotTipFor.classList.remove('tip-open'); dotTipFor = null; }
}

function openDotTip(dot) {
  closeDotTip();
  const tip = document.createElement('div');
  tip.className = 'dot-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = dot.dataset.tip;
  document.body.appendChild(tip);
  const r = dot.getBoundingClientRect();
  tip.style.left = tipLeft(r.left + r.width / 2, tip.offsetWidth, window.innerWidth, 8) + 'px';
  // Por cima do ponto; se não houver espaço (cabeçalho fixo), por baixo.
  const above = r.top - tip.offsetHeight - 8;
  tip.style.top = (above >= 8 ? above : r.bottom + 8) + 'px';
  dot.classList.add('tip-open');
  dotTipEl = tip; dotTipFor = dot;
}

document.addEventListener('click', e => {
  const dot = e.target.closest && e.target.closest('.stats-dot[data-tip]');
  if (!dot || dot === dotTipFor) { closeDotTip(); return; }
  openDotTip(dot);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeDotTip(); return; }
  const dot = e.target.closest && e.target.closest('.stats-dot[data-tip]');
  if (dot && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); dot.click(); }
});
document.addEventListener('scroll', closeDotTip, true);

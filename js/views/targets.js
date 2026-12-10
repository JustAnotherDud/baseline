let currentTargetsDate  = localDate();
let refreshTargetsGen   = 0;

const NO_VAL = '—';    // valor em falta
let currentGoals = null;    // app_config.goals lido no último refresh

async function loadTargetsForm() {
  currentTargetsDate = localDate();
  updateTargetsDateLabel();
  await refreshTargets();
}

function updateTargetsDateLabel() {
  const el = document.getElementById('targets-date-btn');
  if (!el) return;
  const today = localDate();
  const d     = new Date(currentTargetsDate + 'T12:00:00');
  const label = d.toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
  el.textContent = currentTargetsDate === today ? `Hoje — ${label}` : label;
}

const GOAL_ROWS = [
  { key: 'calories', label: 'Calorias', unit: 'kcal' },
  { key: 'fat',      label: 'FAT',      unit: 'g' },
  { key: 'carbs',    label: 'CARBS',    unit: 'g' },
  { key: 'fiber',    label: 'Fibra',    unit: 'g' },
  { key: 'protein',  label: 'PROT',     unit: 'g' },
];

// Seletor (um <option> por objetivo) e description do ativo. Texto da BD: só textContent/Option.
function renderGoalPicker(goals) {
  const sel = document.getElementById('goal-select');
  const desc = document.getElementById('goal-desc');
  sel.innerHTML = '';
  const all = goals && goals.goals && typeof goals.goals === 'object' ? goals.goals : {};
  Object.entries(all).forEach(([k, g]) => sel.add(new Option((g && g.label) || k, k, false, k === goals.active)));
  sel.disabled = !Object.keys(all).length;
  const g = activeGoal(goals);
  desc.textContent = g ? (g.description || '') : 'Sem objetivo ativo em app_config.goals.';
}

// Linha por baixo da tabela: peso que resolveu os g/kg e de onde veio. Vazia sem objetivos.
function renderGoalWeight(goals) {
  const el = document.getElementById('goal-weight');
  if (!el) return;
  const w = goals && goals.weight_kg;
  const src = goals && goals.weight_source === 'avg7' ? 'média de 7 dias' : 'última pesagem';
  el.textContent = !goals ? '' : w == null ? 'Peso de referência: sem pesagens (gramas de reserva)'
    : `Peso de referência: ${numPt(w, 1)} kg (${src})`;
}

// Tabela mín / ideal / máx do objetivo ativo. kcal: absolutas do dia ("2762") com o delta por baixo
// ("(−300)"); sem baseline, só o delta. why por baixo de cada linha.
function renderGoalTable(goal, baseline, goals) {
  const el = document.getElementById('goal-table');
  el.innerHTML = '';
  renderGoalWeight(goals);
  if (!goal) return;
  const hasWeight = goals && goals.weight_kg != null;   // sem peso, os gramas são o fallback: sem g/kg
  const rg = goalRanges(goal, baseline);
  const cell = (cls, text, sub) => {
    const c = document.createElement('div');
    c.className = cls;
    c.textContent = text;
    if (sub) {
      const s = document.createElement('div');
      s.className = 'goal-sub';
      s.textContent = sub;
      c.appendChild(s);
    }
    return c;
  };
  ['', 'mín', 'ideal', 'máx'].forEach(h => el.appendChild(cell('goal-th', h)));
  const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  GOAL_ROWS.forEach(({ key, label, unit }) => {
    const spec = goal[key];
    if (!spec) return;
    el.appendChild(cell('goal-label', label, unit));
    ['min', 'ideal', 'max'].forEach(f => {
      if (spec[f] == null) { el.appendChild(cell('goal-val goal-none', NO_VAL)); return; }
      if (key !== 'calories') {
        el.appendChild(cell('goal-val', String(spec[f]), hasWeight ? perKgText(spec, f) : ''));   // "110" e "1,6 g/kg" por baixo
        return;
      }
      const abs = rg.calories ? rg.calories[f] : null;
      el.appendChild(abs != null
        ? cell('goal-val', String(abs), `(${signed(+spec[f])})`)
        : cell('goal-val', signed(+spec[f])));
    });
    if (spec.why) el.appendChild(cell('goal-why', String(spec.why)));
  });
}

// Muda goals.active na BD: lê o value atual, troca só `active`, grava o objeto inteiro.
async function onGoalChange(key) {
  if (!db) return;
  const { data, error } = await db.from('app_config').select('value').eq('key', 'goals').maybeSingle();
  if (error || !data || !data.value || !data.value.goals || !data.value.goals[key]) {
    toast('Erro ao ler objetivos');
    return refreshTargets();
  }
  const value = { ...data.value, active: key };
  const { error: upErr } = await db.from('app_config').update({ value }).eq('key', 'goals');
  if (upErr) toast('Erro ao gravar objetivo');
  await refreshTargets();
}

// Blocos da forma actual de blocks_active (plans/039 fase 3): `core_kcal` e
// `activity_kcal_by_id` (uma entrada por actividade). O resto fica de fora.
// Tipo do ICU -> emoji e nome do chip. Outros tipos: o nome do tipo, sem emoji.
const ACTIVITY_CHIP = {
  Run: ['🏃', 'Corrida'],
  Walk: ['🚶', 'Caminhada'],
  Hike: ['🥾', 'Caminhada (trilho)'],
  Ride: ['🚴', 'Bicicleta'],
};

// "🏃 Corrida 9,0 km · 562". Sem meta (linhas antigas) devolve null.
function activityChipText(meta, kcal) {
  if (!meta || typeof meta !== 'object' || !meta.type) return null;
  const [emoji, name] = ACTIVITY_CHIP[meta.type] || ['', meta.type];
  const km = +meta.km;
  const dist = km > 0 ? ` ${km.toFixed(1).replace('.', ',')} km` : '';
  return `${emoji ? emoji + ' ' : ''}${name}${dist} · ${Math.round(kcal)}`;
}

function deriveBlocks(blocksActive) {
  const chips = [];
  let sum = 0;

  const core = +blocksActive.core_kcal;
  if (core > 0) {
    sum += core;
    chips.push({ label: 'Núcleo', value: core });
  }

  const byId = blocksActive.activity_kcal_by_id;
  const meta = blocksActive.activity_meta;
  if (byId && typeof byId === 'object') {
    const entries = Object.entries(byId);
    entries.forEach(([activityId, kcal]) => {
      const n = +kcal;
      if (!(n > 0)) return;
      sum += n;
      const text = activityChipText(meta && meta[activityId], n);
      chips.push({ label: entries.length > 1 ? `Atividade ${activityId}` : 'Atividade', value: n, text });
    });
  }

  return { chips, sum: Math.round(sum) };
}

// Forma actual de energy_diag (baseline plana, 16/11): tem sempre a chave avg_run_kcal_per_day (null quando
// o gasto não foi medido). O energy_delta_kcal saiu a 07/12 e não serve para distinguir.
function isCurrentShape(diag) {
  return !!diag && typeof diag === 'object' && Object.hasOwn(diag, 'avg_run_kcal_per_day');
}

// O SE do gasto medido ronda 130 kcal (plans/036): mostrar kcal com mais
// precisão que isso é falsa exactidão. Baseline e gasto a 50, margem a 10.
const roundTo = (n, step) => Math.round(n / step) * step;

// Janela normal de current_trend_weight_adaptive (primeiro valor do default).
// Só serve de recurso para linhas sem `lookback_expanded` no diagnóstico.
const NORMAL_LOOKBACK_DAYS = 56;

// Notas de contexto energético a partir de blocks_active.energy_diag.
function energyNotes(diag) {
  if (!diag || typeof diag !== 'object') return [];
  const notes = [];

  const exp = +diag.expenditure_estimate_kcal;
  if (Number.isFinite(exp)) {
    const se = +diag.expenditure_se_kcal;
    const margin = Number.isFinite(se) && se > 0 ? ` ±${roundTo(se, 10)}` : '';
    const days = diag.lookback_days_used;
    const logged = diag.days_logged_in_window;
    const win = days ? ` · janela ${days}d (${logged ?? '—'}d logados)` : '';
    notes.push(`Gasto medido ${roundTo(exp, 50)}${margin} kcal/dia${win}`);
  } else if (diag.energy_source === 'modeled_fallback') {
    notes.push('Energia por fallback modelado — sem dias suficientes de diário para medir o gasto.');
  }

  // Ingestão registada dos 7 dias anteriores (sem hoje) contra o gasto medido.
  const d7 = diag.intake_7d_delta_kcal;
  if (d7 != null && Number.isFinite(+d7)) {
    const n = roundTo(+d7, 10);
    notes.push(`Ingestão 7d ${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} kcal face ao gasto`);
  }

  // unallocated > 0 é bug do backend: mostrar.
  const unalloc = +diag.unallocated_kcal;
  if (Number.isFinite(unalloc) && unalloc > 0) {
    notes.push(`⚠ ${unalloc} kcal descartadas na composição de macros — não devia acontecer.`);
  }
  if (diag.floors_conflict === true || diag.floors_conflict === 'true') {
    notes.push('⚠ Piso de hidratos e piso de gordura em conflito — gordura ficou no mínimo.');
  }
  return notes;
}

async function refreshTargets() {
  const gen = ++refreshTargetsGen;
  document.getElementById('targets-loading').style.display = 'block';
  document.getElementById('targets-display').style.opacity = '0.4';

  const [targetsResult, goals] = await Promise.all([
    db
      ? db.from('daily_targets').select('calories,blocks_active,updated_at').eq('date', currentTargetsDate).maybeSingle()
      : { data: null },
    fetchGoals(currentTargetsDate),
  ]);

  if (gen !== refreshTargetsGen) return;

  const row = (targetsResult && targetsResult.data) || null;
  currentGoals = goals;
  renderGoalPicker(goals);
  renderGoalTable(activeGoal(goals), row ? +row.calories : null, goals);

  document.getElementById('targets-loading').style.display = 'none';
  document.getElementById('targets-display').style.opacity = '1';

  const hint       = document.getElementById('targets-hint');
  const blocksEl   = document.getElementById('targets-blocks');
  const chipsEl    = document.getElementById('targets-blocks-chips');
  const warningEl  = document.getElementById('targets-blocks-warning');
  const noteEl     = document.getElementById('targets-energy-note');
  const pushTime   = document.getElementById('targets-push-time');
  const coverageEl = document.getElementById('targets-coverage-badge');

  // Tudo o que é opcional começa escondido; cada parte mostra-se se tiver dados.
  const show = (el, display = 'block') => { el.style.display = display; };
  [hint, blocksEl, warningEl, noteEl, pushTime, coverageEl].forEach(el => show(el, 'none'));

  if (!row) {
    document.getElementById('t-kcal').textContent = NO_VAL;
    document.getElementById('t-kcal-sub').textContent = 'kcal';
    hint.textContent = 'Sem baseline para esta data.';
    show(hint);
    return;
  }

  // Só a forma actual (baseline plana desde 16/11: energy_diag com avg_run_kcal_per_day)
  // mostra blocos e notas; datas antigas mostram só o total.
  const blocks = row.blocks_active;
  const diag = blocks?.energy_diag ?? null;
  const currentShape = isCurrentShape(diag);
  const lookbackDays = diag?.lookback_days_used;
  const loggedDays   = diag?.days_logged_in_window;

  // Badge só quando a janela foi alargada para além da normal (56d é o normal).
  const expanded = diag?.lookback_expanded ?? (Number.isFinite(lookbackDays) ? lookbackDays > NORMAL_LOOKBACK_DAYS : false);
  if (currentShape && expanded === true && Number.isFinite(lookbackDays)) {
    coverageEl.textContent = `Estimativa alargada a ${lookbackDays}d (${loggedDays ?? '—'}d logados)`;
    show(coverageEl, 'inline-block');
  }

  // Valor exato: é o mesmo que soma às kcal da tabela e do Diário ("manutenção 3062").
  document.getElementById('t-kcal').textContent = row.calories > 0 ? String(Math.round(+row.calories)) : NO_VAL;
  document.getElementById('t-kcal-sub').textContent = 'kcal · Núcleo + Atividade';

  const { chips, sum } = currentShape ? deriveBlocks(blocks) : { chips: [] };
  if (chips.length) {
    chipsEl.innerHTML = '';
    chips.forEach(({ label, value, text }) => {
      const chip = document.createElement('span');
      chip.className = 'block-chip';
      chip.textContent = text || `${label} ${Math.round(value)}kcal`;
      chipsEl.appendChild(chip);
    });
    show(blocksEl);

    // A soma dos blocos fecha com o total. Soma != total indica dupla contagem;
    // 15kcal de folga para o arredondamento dos macros.
    const calories = +row.calories;
    const diff = Number.isFinite(calories) ? sum - calories : 0;
    if (Math.abs(diff) > 15) {
      warningEl.textContent =
        `⚠ Blocos somam ${sum}kcal contra uma baseline de ${calories}kcal ` +
        `(${diff > 0 ? '+' : ''}${diff}kcal). Os dois deviam fechar — ` +
        `possível dupla contagem ou bloco em falta.`;
      show(warningEl);
    }

    const notes = energyNotes(diag);
    if (notes.length) {
      noteEl.innerHTML = '';
      notes.forEach((text) => {
        const line = document.createElement('div');
        line.textContent = text;
        noteEl.appendChild(line);
      });
      show(noteEl);
    }
  }

  // Push de outro dia mostra também a data.
  if (row.updated_at) {
    const pushDate = new Date(row.updated_at);
    const hhmm     = pushDate.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    const isToday  = pushDate.toLocaleDateString('pt-PT') === new Date().toLocaleDateString('pt-PT');
    const ddmm     = pushDate.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
    pushTime.textContent = isToday ? `Push às ${hhmm}` : `Push a ${ddmm} às ${hhmm}`;
    show(pushTime);
  }
}

async function onTargetsDateChange(dateStr) {
  currentTargetsDate = dateStr;
  updateTargetsDateLabel();
  await refreshTargets();
}

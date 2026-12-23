let loadTodayGen = 0;
let currentMeals = [];   // v_meal_day do dia em vista (ordem do dia; `no` só para mostrar)

// Linha de daily_targets do dia ({calories, blocks_active}); null sem linha. A baseline é calories.
async function fetchTargetRow(dateStr) {
  if (!db) return null;
  const { data } = await db.from('daily_targets').select('calories,blocks_active').eq('date', dateStr).maybeSingle();
  return data || null;
}

// Objetivos inteiros ({active, goals, weight_kg, weight_source, ...}) para o dia refDate (default hoje): rpc
// goals_resolved, com a proteína e a gordura em g/kg já em gramas para o peso desse dia. Se a rpc falhar, cai
// no JSON bruto de app_config.goals (gramas de reserva, sem peso). Chave em falta ou erro: null (sem estados).
async function fetchGoals(refDate) {
  if (!db) return null;
  try {
    const res = await db.rpc('goals_resolved', { p_date: refDate || localDate() });
    if (!res.error && res.data && typeof res.data === 'object') return res.data;
    const { data, error } = await db.from('app_config').select('value').eq('key', 'goals').maybeSingle();
    if (error || !data || !data.value || typeof data.value !== 'object') return null;
    return data.value;
  } catch {
    return null;
  }
}

// Média de 7 dias das kcal (rpc kcal_week: 7 dias antes de refDate, nunca hoje). Uma linha
// {avg_delta, n_days, status, diff, band_min, band_max}; null em erro.
async function fetchKcalWeek(refDate) {
  if (!db) return null;
  const { data, error } = await db.rpc('kcal_week', { p_ref: refDate });
  return error || !data || !data[0] ? null : data[0];
}

// Dia das entradas que estão no ecrã. Se a leitura do dia pedido demora ou falha, não ficam os números
// de outro dia por baixo da data nova (offline, o supabase-js repete os GET durante ~7 s antes de desistir).
let renderedDate = null;
function clearToday(msg) {
  renderedDate = null;
  currentMeals = [];
  document.querySelector('#view-today .macro-summary').innerHTML = '';
  document.getElementById('diary-container').innerHTML = `<div class="loading">${msg}</div>`;
}

async function loadToday() {
  if (!db) return;
  const gen = ++loadTodayGen;
  const date = currentDate;
  const otherDay = renderedDate !== date;
  const slow = otherDay && setTimeout(() => { if (gen === loadTodayGen) clearToday('A carregar...'); }, 500);
  const [{ data, error }, meals, goals, targetRow, week] = await Promise.all([
    db.from('diary').select('*, foods(label_check, label_check_note)').eq('date', date).order('logged_at'),
    fetchMeals(date),
    fetchGoals(date),
    fetchTargetRow(date),
    fetchKcalWeek(date),
  ]);
  if (slow) clearTimeout(slow);
  if (gen !== loadTodayGen || date !== currentDate) return;   // a meia-noite muda currentDate sem recarregar o Diário
  if (error) {
    toast('Erro ao carregar diário');
    if (otherDay) clearToday('Sem ligação. Este dia ainda não carregou.');
    return;
  }
  currentMeals = meals || [];
  const baseline = targetRow && targetRow.calories > 0 ? +targetRow.calories : null;
  renderToday(data || [], baseline, activeGoal(goals), week, targetRow && targetRow.blocks_active, goals && goals.weight_kg);
  renderedDate = date;
}

async function fetchMeals(dateStr) {
  if (!db) return null;
  const { data, error } = await db.from('v_meal_day').select('*').eq('date', dateStr).order('no');
  return error ? null : data;
}

// Cria uma refeição vazia (RPC meal_new); devolve o id, ou null em erro.
async function createMeal(dateStr, name = null, startedAt = null) {
  const { data, error } = await db.rpc('meal_new', { p_date: dateStr, p_name: name, p_started_at: startedAt });
  if (error || data == null) { toast('Erro ao criar refeição'); return null; }
  return data;
}

// Refeição onde gravar: a escolhida, ou uma nova ('new'). Depois de criada fica escolhida:
// os registos seguintes vão para ela.
async function resolveMealId() {
  if (selectedMealId !== 'new') return selectedMealId;
  const id = await createMeal(currentDate);
  if (id == null) return null;
  selectedMealId = id;
  mealManuallySelected = true;
  currentMeals = (await fetchMeals(currentDate)) || currentMeals;
  populateMealSelect(document.getElementById('sheet-meal-select'), id);
  return id;
}

async function saveDiary(extra = {}) {
  if (!selectedFood) return false;
  const g = parseFloat(document.getElementById('log-grams').value);
  if (!g || g <= 0) { toast('Indica a quantidade em gramas'); return false; }
  const c = v => Math.round((parseFloat(v)||0)/100*g*10)/10;
  // Linha fechada antes de criar a refeição: com a rede lenta, fechar o sheet ou mudar de dia a meio
  // limpava selectedFood e o registo perdia-se sem aviso.
  const row = {
    date:currentDate,
    food_id:selectedFood.id, food_name:selectedFood.name,
    grams:g,
    ...mapNutrients(k => c(selectedFood[k + '_per_100g'])),
    has_tara:      !!extra.has_tara,
  };
  const mealId = await resolveMealId();
  if (mealId == null) return false;
  const { error } = await db.from('diary').insert({ ...row, meal_id:mealId });
  if (error) { toast('Erro ao guardar'); return false; }
  toast(`${row.food_name} guardado ✓`);
  return true;
}

async function saveEditEntry() {
  if (!editingEntry) return;
  const isQuick = !editingEntry.grams && editingEntry.grams !== 0;
  const taraEl = document.getElementById('edit-tara-box');
  const hasTara = !!(taraEl && taraEl.classList.contains('checked'));

  let patch;
  if (isQuick) {
    const n = id => { const el = document.getElementById(id); return el ? parseFloat(el.value) || 0 : 0; };
    patch = { ...mapNutrients(k => n('eq-' + k)), has_tara: hasTara };
  } else {
    const g = parseGramsExpr(document.getElementById('edit-grams').value);
    if (!g || g <= 0) { toast('Indica a quantidade'); return; }
    const factor = g / (editingEntry.grams || g);
    const r = v => Math.round((parseFloat(v) || 0) * factor * 1000) / 1000;   // 3 casas: edições seguidas não acumulam arredondamento
    patch = { grams: g, ...mapNutrients(k => r(editingEntry[k])), has_tara: hasTara };
  }

  // select: um update de uma linha já apagada (SQL, MCP) não dá erro, devolve zero linhas.
  const { data, error } = await whileSaving(db.from('diary').update(patch).eq('id', editingEntry.id).select('id'));
  if (error) { toast('Erro ao guardar'); return; }
  toast(data && !data.length ? 'Este registo já não existe' : 'Atualizado');
  closeEditEntry();
  loadToday();
}


async function delEntryFromEdit() {
  if (!editingEntry) return;
  if (!confirm('Eliminar este registo?')) return;
  const { error } = await whileSaving(db.from('diary').delete().eq('id', editingEntry.id));
  if (error) { toast('Erro ao eliminar'); return; }
  toast('Eliminado');
  closeEditEntry();
  loadToday();
}

async function getDayScores(year, month) {
  if (!db) return new Map();
  const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const nm   = month === 11 ? 0 : month + 1;
  const ny   = month === 11 ? year + 1 : year;
  const to   = `${ny}-${String(nm + 1).padStart(2, '0')}-01`;
  try {
    const [diaryRes, targetsRes] = await Promise.all([
      db.from('diary').select('date,calories,protein,carbs,fat').gte('date', from).lt('date', to),
      db.from('daily_targets').select('date,calories').gte('date', from).lt('date', to),
    ]);

    // Aggregate diary client-side by date
    const diaryMap = new Map();
    (diaryRes.data || []).forEach(e => {
      if (!diaryMap.has(e.date)) diaryMap.set(e.date, { calories: 0, protein: 0, carbs: 0, fat: 0 });
      const t = diaryMap.get(e.date);
      t.calories += +(e.calories || 0);
      t.protein  += +(e.protein  || 0);
      t.carbs    += +(e.carbs    || 0);
      t.fat      += +(e.fat      || 0);
    });

    // Targets by date
    const targetsMap = new Map();
    (targetsRes.data || []).forEach(t => targetsMap.set(t.date, t));

    // Score de cada dia com entradas: quantos de kcal/P/C/F dentro do objetivo ativo (kcal pelo
    // baseline desse dia). Sem baseline ou sem objetivo: neutro.
    // Cada dia com o seu objetivo: os gramas de proteína e gordura seguem o peso dessa data (goals_resolved).
    const dates = [...diaryMap.keys()].filter(d => targetsMap.has(d));
    const goalByDate = new Map(await Promise.all(dates.map(async d => [d, activeGoal(await fetchGoals(d))])));
    const result = new Map();
    diaryMap.forEach((totals, date) => {
      const target = targetsMap.get(date);
      const rg = target ? goalRanges(goalByDate.get(date), target.calories) : null;
      if (!rg || !rg.calories) { result.set(date, 'neutral'); return; }
      let greens = 0;
      ['calories', 'protein', 'carbs', 'fat'].forEach(n => {
        if (rangeColor(totals[n], rg[n]) === 'var(--accent)') greens++;
      });
      result.set(date, greens >= 3 ? 'green' : greens === 2 ? 'yellow' : 'red');
    });

    return result;
  } catch {
    return new Map();
  }
}

async function moveEntryToMeal(entryId, newMealId) {
  if (!db) return false;
  const { error } = await whileSaving(db.from('diary').update({ meal_id: newMealId }).eq('id', entryId));
  if (error) { toast('Erro ao mover entrada'); return false; }
  return true;
}

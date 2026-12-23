// ── TARA (peso do recipiente) ─────────────────────────────────────────────────
// Flag opcional do registo de log; reset a cada abertura do sheet / backToSearch.
let logHasTara = false;
function setLogTaraUI() {
  const box = document.getElementById('log-tara-box');
  const lbl = document.getElementById('log-tara-label');
  if (box) box.classList.toggle('checked', logHasTara);
  if (lbl) lbl.classList.toggle('checked', logHasTara);
}
function toggleLogTara() {
  logHasTara = !logHasTara;
  setLogTaraUI();
}
function resetLogTara() {
  logHasTara = false;
  setLogTaraUI();
}

// Debounce da pesquisa: 1 query depois de o utilizador parar de escrever,
// em vez de 1 por tecla. Input vazio limpa imediatamente (sem esperar).
let _searchDebT = null;
function searchDBDebounced() {
  const q = document.getElementById('log-q').value.trim();
  clearTimeout(_searchDebT);
  if (q.length < 1) { searchDB(); return; }   // limpar é instantâneo
  _searchDebT = setTimeout(searchDB, 300);
}

let searchGen = 0;
async function searchDB() {
  const gen = ++searchGen;
  const q = document.getElementById('log-q').value.trim().toLowerCase();
  const res = document.getElementById('log-results');
  if (q.length<1) { res.innerHTML='<div class="loading">Começa a escrever para pesquisar</div>'; return; }
  const { data, error } = await db.rpc('foods_search', { p_query: q, p_limit: 25 });
  if (gen !== searchGen) return;
  if (error) {
    console.error('searchDB error:', error.message);
    res.innerHTML = '';
    const msg = document.createElement('p');
    msg.className = 'empty-state';
    msg.textContent = 'Erro ao pesquisar. Verifica a ligação.';
    res.appendChild(msg);
    return;
  }
  if (!data||!data.length) {
    const q2 = document.getElementById('log-q').value.trim();
    const q2h = q2.replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
    // Para o onclick: escapar \ e ' senão um nome com apóstrofe (ex: "d'água") parte a string JS.
    const q2js = q2h.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    res.innerHTML = `<div style="padding:12px 20px">
      <div style="font-size:13px;color:var(--text3);margin-bottom:10px">Sem resultados para "${q2h}"</div>
      <button class="btn btn-secondary" style="font-size:13px;padding:10px" onclick="openAddFoodFromLog('${q2js}')">+ Criar "${q2h}"</button>
    </div>`;
    return;
  }
  renderSearchResults(data);
}

function groupFoodResults(foods) {
  const map = {};
  foods.forEach(f => {
    if (!map[f.name]) map[f.name] = [];
    map[f.name].push(f);
  });
  return map; // { "Iogurte Grego": [food1, food2, food3], ... }
}

function renderSearchResults(foods) {
  const container = document.getElementById('log-results');
  container.innerHTML = '';

  const groups = groupFoodResults(foods);

  Object.entries(groups).forEach(([name, items]) => {
    if (items.length === 1) {
      container.appendChild(buildFoodItem(items[0]));
    } else {
      container.appendChild(buildFoodGroup(name, items));
    }
  });
}

function buildFoodItem(food) {
  const item = document.createElement('div');
  item.className = 'sr-item';
  item.innerHTML = `
      <div><div class="sr-name">${highlightFoodKeywords(food.name)}${labelFlagHtml(food)}</div><div class="sr-detail">${food.brand?escHtml(food.brand)+' · ':''}${food.calories_per_100g} kcal · ${macroPairs([['F', food.fat_per_100g || 0], ['C', food.carbs_per_100g || 0], ['Fib', food.fiber_per_100g || 0], ['P', food.protein_per_100g || 0]])}</div></div>
      <div class="sr-kcal">${food.calories_per_100g}<br><span style="font-size:9px;color:var(--text3)">kcal/100g</span></div>`;
  item.onclick = () => pickFood(food.id);
  return item;
}

function buildFoodGroup(name, items) {
  const wrapper = document.createElement('div');
  wrapper.className = 'food-group';

  // Header do grupo
  const header = document.createElement('div');
  header.className = 'food-group-header';
  header.innerHTML = `
    <span class="food-group-name">${highlightFoodKeywords(name)}</span>
    <div class="food-group-meta">
      <span class="food-group-count">${items.length} marcas</span>
      <span class="food-group-chevron">›</span>
    </div>
  `;
  header.onclick = () => toggleFoodGroup(name, items, wrapper);
  wrapper.appendChild(header);

  return wrapper;
}

function toggleFoodGroup(name, items, wrapper) {
  const chevron = wrapper.querySelector('.food-group-chevron');
  const existing = wrapper.querySelector('.food-group-brands');

  if (existing) {
    existing.remove();
    chevron.classList.remove('open');
  } else {
    const brandsEl = document.createElement('div');
    brandsEl.className = 'food-group-brands';
    items.forEach(food => {
      const item = document.createElement('div');
      item.className = 'food-brand-item';
      item.innerHTML = `
        <span class="food-brand-name">${food.brand ? escHtml(food.brand) : 'Genérico'}${labelFlagHtml(food)}</span>
        <span class="food-brand-kcal">${Math.round(food.calories_per_100g)} kcal</span>
      `;
      item.onclick = () => pickFood(food.id);
      brandsEl.appendChild(item);
    });
    wrapper.appendChild(brandsEl);
    chevron.classList.add('open');
  }
}

let pickFoodGen = 0;
async function pickFood(id) {
  const gen = ++pickFoodGen;
  const {data} = await db.from('foods').select('*').eq('id',id).single();
  if (gen !== pickFoodGen) return;
  if (!data) { toast('Erro ao abrir o alimento'); return; }
  selectedFood=data;
  document.getElementById('log-stage-search').classList.remove('active');
  document.getElementById('log-stage-grams').classList.add('active');

  const serving = data.serving_size_g;
  document.getElementById('log-food-card').innerHTML=`
    <div class="food-card-name">${escHtml(data.name)}</div>
    <div class="food-card-sub">${data.brand?escHtml(data.brand)+' · ':''}${data.calories_per_100g} kcal/100g · ${macroPairs([['F', data.fat_per_100g || 0], ['C', data.carbs_per_100g || 0], ['Fib', data.fiber_per_100g || 0], ['P', data.protein_per_100g || 0]])}</div>`;

  // "+ porção" agora é estático (lado a lado com "tem tara") — só texto/visibilidade/handler.
  const doseBtn = document.getElementById('dose-btn');
  if (doseBtn) {
    if (serving) {
      doseBtn.textContent = `+ porção (${numPt(serving)} g)`;
      doseBtn.style.display = '';
      doseBtn.onclick = () => {
        const input = document.getElementById('log-grams');
        input.value = addPortion(input.value, serving);
        updatePreview();
      };
    } else {
      doseBtn.style.display = 'none';
      doseBtn.onclick = null;
    }
  }

  const gi = document.getElementById('log-grams');
  gi.value = '';
  updatePreview();
  setTimeout(()=>gi.focus(),100);
}

function updatePreview() {
  if (!selectedFood) return;
  const g = gramsSoFar(document.getElementById('log-grams').value);
  const c = v=>Math.round((parseFloat(v)||0)/100*g);
  document.getElementById('prev-kcal').textContent  = c(selectedFood.calories_per_100g);
  document.getElementById('prev-fat').textContent   = c(selectedFood.fat_per_100g);
  document.getElementById('prev-carb').textContent  = c(selectedFood.carbs_per_100g);
  document.getElementById('prev-fiber').textContent = c(selectedFood.fiber_per_100g);
  document.getElementById('prev-prot').textContent  = c(selectedFood.protein_per_100g);
  if (selectedFood.serving_size_g) {
    const doses = g > 0 ? numPt(g / selectedFood.serving_size_g, 1) : '';
    const infoEl = document.getElementById('dose-info');
    if (infoEl) infoEl.textContent = doses ? `${doses}×` : '';
  }
}

function backToSearch() {
  document.getElementById('log-stage-search').classList.add('active');
  document.getElementById('log-stage-grams').classList.remove('active');
  selectedFood=null;
  resetLogTara();
  const infoEl = document.getElementById('dose-info');
  if (infoEl) infoEl.textContent = '';
}

let _savingQuick = false;
async function saveQuick() {
  if (_savingQuick) return;
  _savingQuick = true;
  try {
    const name = document.getElementById('q-name').value.trim();
    if (!name) { toast('Indica o nome'); return; }
    // Linha fechada antes de criar a refeição, como em saveDiary.
    const row = {
      date:currentDate, food_name:name, grams:null,
      calories: parseFloat(document.getElementById('q-kcal').value)||0,
      fat:      parseFloat(document.getElementById('q-fat').value)||0,
      carbs:    parseFloat(document.getElementById('q-carb').value)||0,
      fiber:    parseFloat(document.getElementById('q-fiber').value)||0,
      protein:  parseFloat(document.getElementById('q-prot').value)||0,
    };
    const mealId = await resolveMealId();
    if (mealId == null) return;
    const {error} = await db.from('diary').insert({ ...row, meal_id:mealId });
    if (error) { toast('Erro ao guardar'); return; }
    toast('Registado'); closeLog(); clearQuick(); go('today');
  } finally {
    _savingQuick = false;
  }
}

function clearQuick() {
  ['q-name','q-kcal','q-fat','q-carb','q-fiber','q-prot'].forEach(id=>document.getElementById(id).value='');
}

function openLogForMeal(mealId) {
  selectedMealId = mealId;
  mealManuallySelected = true;
  openLog('db');
}

function openAddFoodFromLog(prefillName) {
  fromLogContext = true;
  openAddFood();
  if (prefillName) {
    setTimeout(() => { document.getElementById('f-name').value = prefillName; }, 100);
  }
}

function selectSheetMealFromDropdown(value) {
  selectedMealId = value === 'new' ? 'new' : +value;
  mealManuallySelected = true;
}

// Selecção inicial no sheet de registo: a mais recente enquanto a regra das 2 h (RPC meal_suggest,
// constante em app_config) responde; sem refeição sugerida, "+ Nova refeição". Editável.
let presetMealGen = 0;
async function presetMealSelection() {
  const sel = document.getElementById('sheet-meal-select');
  const latest = currentMeals.find(m => m.is_latest);
  selectedMealId = latest ? latest.id : 'new';
  populateMealSelect(sel, selectedMealId);
  if (!db) return;
  const gen = ++presetMealGen;
  const { data, error } = await db.rpc('meal_suggest', { p_date: currentDate });
  if (error || gen !== presetMealGen || mealManuallySelected) return;
  selectedMealId = data == null ? 'new' : data;
  populateMealSelect(sel, selectedMealId);
}

// Há alguma coisa por gravar no sheet de registo? 'saving', 'dirty' ou 'idle' (ver rollOpenSheet).
// Só conta o modo à vista: os campos do outro podem ter restos de uma abertura anterior.
function logSheetState() {
  if (_savingDiary || _savingQuick) return 'saving';
  if (document.getElementById('sheet-food').classList.contains('open')) return 'dirty';   // a criar um alimento por cima
  const quick = document.getElementById('log-quick').style.display !== 'none';
  const ids = quick ? ['q-name', 'q-kcal', 'q-fat', 'q-carb', 'q-fiber', 'q-prot'] : ['log-q'];
  return selectedFood || ids.some(id => document.getElementById(id).value.trim()) ? 'dirty' : 'idle';
}

// ── SAVE DIARY HANDLER (DOM side of saveDiary) ───────────────────────────────

let _savingDiary = false;
async function handleSaveDiary() {
  if (_savingDiary) return;
  _savingDiary = true;
  try {
    const rawGrams = document.getElementById('log-grams').value;
    const parsed = parseGramsExpr(rawGrams);
    if (!parsed || parsed <= 0) { toast('Quantidade inválida'); return; }
    document.getElementById('log-grams').value = parsed;
    const ok = await saveDiary({ has_tara: logHasTara });
    if (!ok) return;
    // Reset UI — voltar ao stage de pesquisa sem fechar o sheet
    selectedFood = null;
    resetLogTara();
    document.getElementById('log-stage-grams').classList.remove('active');
    document.getElementById('log-stage-search').classList.add('active');
    document.getElementById('log-q').value = '';
    document.getElementById('log-results').innerHTML =
      '<div class="loading">Começa a escrever para pesquisar</div>';
    loadToday();
    setTimeout(() => document.getElementById('log-q').focus(), 100);
  } finally {
    _savingDiary = false;
  }
}

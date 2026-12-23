// Rede lenta ou em baixo: nada se perde sem aviso e nunca se mostram números de outro dia.
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { fakeDocument, fakeDb } = require('./_fakes.js');

const plain = x => JSON.parse(JSON.stringify(x));
const gate = () => { let open; const p = new Promise(r => { open = r; }); return { p, open }; };
const FAIL = { data: null, error: { message: 'Failed to fetch' } };
const ARROZ = { id: 3, name: 'Arroz', calories_per_100g: 130 };

function load(files, extra = {}) {
  const document = fakeDocument();
  const summary = document.getElementById('summary');
  document.querySelector = () => summary;
  const toasts = [];
  const timers = [];
  const ctx = loadScript(files, {
    document, setTimeout: (f, ms) => { timers.push([f, ms]); return timers.length; }, clearTimeout: () => {},
    currentDate: '2026-12-23', selectedMealId: 'new', mealManuallySelected: true, ...extra,
  });
  ctx.toast = m => toasts.push(m);
  for (const f of ['closeEditEntry', 'pushSheetState', 'go']) ctx[f] = () => {};
  return { ctx, document, summary, toasts, timers };
}

// ── registo ──────────────────────────────────────────────────────────────────

test('saveDiary: fechar o sheet e mudar de dia enquanto a refeição nova se cria não perde o registo', async () => {
  const g = gate();
  const { db, calls } = fakeDb({}, { meal_new: () => g.p });
  const { ctx, document, toasts } = load(['js/nutrition.js', 'js/ui.js', 'js/db.js'], { db, selectedFood: ARROZ });
  document.getElementById('log-grams').value = '100';
  const done = ctx.saveDiary({});
  ctx.selectedFood = null; ctx.currentDate = '2026-12-22';            // closeLog() + changeDay(-1)
  g.open({ data: 99, error: null });
  assert.equal(await done, true);
  const p = plain(calls.find(c => c.op === 'insert').payload);
  assert.deepEqual([p.date, p.meal_id, p.food_name, p.grams, p.calories], ['2026-12-23', 99, 'Arroz', 100, 130]);
  assert.deepEqual(toasts, ['Arroz guardado ✓']);
});

test('saveQuick: idem, com os valores escritos quando se tocou em Guardar', async () => {
  const g = gate();
  const { db, calls } = fakeDb({}, { meal_new: () => g.p });
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js', 'js/db.js', 'js/views/log.js'], { db });
  document.getElementById('q-name').value = 'Sopa'; document.getElementById('q-kcal').value = '200';
  const done = ctx.saveQuick();
  ctx.currentDate = '2026-12-22'; document.getElementById('q-kcal').value = '';
  g.open({ data: 99, error: null });
  await done;
  const p = plain(calls.find(c => c.op === 'insert').payload);
  assert.deepEqual([p.date, p.meal_id, p.food_name, p.calories], ['2026-12-23', 99, 'Sopa', 200]);
});

test('searchDB: a resposta de uma pesquisa antiga não substitui a da atual', async () => {
  const slow = gate();
  const { db } = fakeDb({}, { foods_search: a => (a.p_query === 'a' ? slow.p : { data: [{ id: 2, name: 'Atum' }], error: null }) });
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js', 'js/views/log.js'], { db });
  const shown = [];
  ctx.renderSearchResults = foods => shown.push(foods[0].name);
  document.getElementById('log-q').value = 'a';
  const first = ctx.searchDB();
  document.getElementById('log-q').value = 'atum';
  await ctx.searchDB();
  slow.open({ data: [{ id: 1, name: 'Arroz' }], error: null });
  await first;
  assert.deepEqual(shown, ['Atum']);
});

// ── edição ───────────────────────────────────────────────────────────────────

test('openEditEntry: tocar em duas entradas seguidas não mistura as gramas de uma com a outra', async () => {
  const slow = gate();
  const rows = { 1: { id: 1, food_id: 10, food_name: 'Arroz', grams: 100, calories: 130 }, 2: { id: 2, food_id: 20, food_name: 'Atum', grams: 50, calories: 50 } };
  const { db } = fakeDb({
    diary: q => ({ data: { ...rows[q.eq[0][1]] }, error: null }),
    foods: q => (q.eq[0][1] === 10 ? slow.p : { data: { serving_size_g: 80 }, error: null }),
  });
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js'], { db, editingEntry: null });
  const first = ctx.openEditEntry(1);
  await ctx.openEditEntry(2);
  slow.open({ data: { serving_size_g: 30 }, error: null });
  await first;
  assert.equal(ctx.editingEntry.food_name, 'Atum');
  assert.equal(ctx.editingEntry._serving_size_g, 80);
  assert.equal(document.getElementById('edit-grams').value, 50);      // dava 100
});

test('openEditEntry sem rede: avisa e não abre', async () => {
  const { db } = fakeDb({ diary: () => FAIL });
  const { ctx, document, toasts } = load(['js/nutrition.js', 'js/ui.js'], { db, editingEntry: null });
  await ctx.openEditEntry(1);
  assert.deepEqual(toasts, ['Erro ao abrir o registo']);
  assert.equal(ctx.editingEntry, null);
  assert.equal(document.getElementById('sheet-edit').classList.contains('open'), false);
});

// ── Diário ───────────────────────────────────────────────────────────────────

function loadDiary(diary) {
  const { db } = fakeDb({ diary });
  const t = load(['js/nutrition.js', 'js/ui.js', 'js/db.js'], { db, currentMeals: [] });
  t.ctx.renderToday = () => { t.summary.innerHTML = 'kcal de ' + t.ctx.currentDate; };
  return t;
}

test('loadToday: dia novo sem rede limpa os números do dia anterior', async () => {
  let ok = true;
  const { ctx, document, summary, toasts } = loadDiary(() => (ok ? { data: [], error: null } : FAIL));
  await ctx.loadToday();
  assert.equal(summary.innerHTML, 'kcal de 2026-12-23');
  ok = false;
  await ctx.loadToday();                                              // o mesmo dia: o que lá está continua certo
  assert.equal(summary.innerHTML, 'kcal de 2026-12-23');
  ctx.currentDate = '2026-12-22';
  await ctx.loadToday();
  assert.equal(summary.innerHTML, '');
  assert.match(document.getElementById('diary-container').innerHTML, /ainda não carregou/);
  assert.deepEqual(toasts, ['Erro ao carregar diário', 'Erro ao carregar diário']);
});

test('loadToday: dia novo em rede lenta mostra "A carregar..." ao fim de 500 ms, não o dia anterior', async () => {
  let wait = null;
  const { ctx, document, summary, timers } = loadDiary(() => (wait ? wait.p : { data: [], error: null }));
  await ctx.loadToday();
  wait = gate(); ctx.currentDate = '2026-12-22'; timers.length = 0;
  const done = ctx.loadToday();
  assert.equal(timers[0][1], 500); timers[0][0]();
  assert.equal(summary.innerHTML, '');
  assert.match(document.getElementById('diary-container').innerHTML, /A carregar/);
  wait.open({ data: [], error: null });
  await done;
  assert.equal(summary.innerHTML, 'kcal de 2026-12-22');
});

test('loadToday: o dia mudou a meio do pedido (meia-noite): a resposta antiga não se desenha', async () => {
  const wait = gate();
  const { ctx, summary } = loadDiary(() => wait.p);
  const done = ctx.loadToday();
  ctx.currentDate = '2026-12-24';
  wait.open({ data: [], error: null });
  await done;
  assert.equal(summary.innerHTML, '');
});

// ── Calendário e Estatísticas ────────────────────────────────────────────────

test('openDatePicker: a grelha desenha-se antes de os scores chegarem', () => {
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js'], { getDayScores: () => new Promise(() => {}) });
  let cells = 0;
  document.getElementById('dp-grid').appendChild = () => { cells++; };
  ctx.openDatePicker('2026-12-23', () => {});
  assert.equal(cells, 7 + 1 + 31);                                    // cabeçalho, 1 vazio (01/12 é terça), 31 dias
});

test('Estatísticas: sem rede diz que falhou, não "0 dias consecutivos"; o streak lê v_day_totals', async () => {
  const listen = { addEventListener() {} };
  const run = async fail => {
    const days = Array.from({ length: 90 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 1 - i); return d; });
    const { db, calls } = fakeDb({
      diary: () => (fail ? FAIL : { data: [], error: null }),
      v_day_totals: () => (fail ? FAIL : { data: days.map(d => ({ date: vm.runInContext('localDate', t.ctx)(d) })), error: null }),
    });
    const t = load(['js/nutrition.js', 'js/ui.js'], { db, fetchGoals: async () => null });
    t.ctx.document.addEventListener = listen.addEventListener;
    const parts = [];
    t.document.getElementById('stats-container').appendChild = el => parts.push(el.innerHTML);
    vm.runInContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/views/stats.js'), 'utf8'), t.ctx);
    await t.ctx.loadStats();
    return { html: t.document.getElementById('stats-container').innerHTML, parts: parts.join(''), calls };
  };
  const off = await run(true);
  assert.match(off.html, /Erro ao carregar/); assert.equal(off.parts, '');
  const on = await run(false);
  assert.match(on.parts, />90<\/span>/);                              // parava em 60
  assert.ok(on.calls.some(c => c.table === 'v_day_totals'));
});

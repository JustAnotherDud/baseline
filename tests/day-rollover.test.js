// Mudança de dia com um sheet aberto que grava em currentDate: o registo e "+ Refeição".
const vm = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { fakeDocument, fakeDb } = require('./_fakes.js');

const YESTERDAY = '2026-12-23', TODAY = '2026-12-24';
const plain = x => JSON.parse(JSON.stringify(x));

// App às 07:30 de 24/12, em memória desde 23/12 com o Diário em `date`.
function boot({ date = YESTERDAY, open = ['sheet-log'], meals = [] } = {}) {
  const document = fakeDocument();
  const listeners = {}, toasts = [], loads = [], polls = [];
  const el = id => document.getElementById(id);
  document.hidden = false;
  document.addEventListener = (t, f) => { listeners[t] = f; };
  document.querySelectorAll = sel => (sel === '.sheet-overlay.open' ? Object.entries(document.els)
    .filter(([id, e]) => /^sheet-|-overlay$/.test(id) && e.classList.contains('open')).map(([, e]) => e) : []);
  document.querySelector = sel => document.querySelectorAll(sel)[0] || null;
  const { db, calls } = fakeDb({}, { meal_new: () => ({ data: 99, error: null }) });
  const ctx = loadScript(['js/nutrition.js', 'js/db.js', 'js/ui.js', 'js/views/log.js', 'js/views/targets.js', 'js/app.js'], {
    document, supabase: { createClient: () => ({}) }, setTimeout: () => 0, clearTimeout() {},
    setInterval: f => { polls.push(f); }, window: { addEventListener: (t, f) => { listeners[t] = f; } },
    history: { replaceState() {}, pushState() {} }, location: { hash: '#today', reload() { throw new Error('reload'); } },
    setDateLabel() {}, _savingFood: false, fetch: async () => { throw new Error('offline'); }, sessionStorage: {},
  });
  ctx.toast = m => toasts.push(m);
  ctx.lisbonDate = () => TODAY;
  ctx.updateTargetsDateLabel = () => {};
  vm.runInContext(`db = __db; appToday = '${YESTERDAY}'; currentDate = '${date}'; currentTargetsDate = '${YESTERDAY}';
    selectedMealId = 7; mealManuallySelected = true; currentMeals = [{ id: 7, name: 'Jantar', no: 1 }]`, Object.assign(ctx, { __db: db }));
  ctx.loadToday = async () => { loads.push(get('currentDate')); ctx.__m = meals; vm.runInContext('currentMeals = __m', ctx); };
  const get = v => vm.runInContext(v, ctx);
  for (const id of ['sheet-log', 'sheet-food', 'sheet-edit', 'meal-edit-overlay']) el(id).id = id;
  el('app').style.display = 'flex'; el('log-quick').style.display = 'none';
  open.forEach(id => el(id).classList.add('open'));
  return { ctx, el, get, calls, toasts, loads, back: () => listeners.visibilitychange(), poll: () => polls[0]() };
}
const isOpen = (t, id) => t.el(id).classList.contains('open');

test('registo esquecido aberto, sem nada escrito: fecha, avança para hoje e recarrega', () => {
  for (const how of ['back', 'poll']) {
    const t = boot();
    t[how]();
    assert.equal(isOpen(t, 'sheet-log'), false);
    assert.equal(t.get('currentDate'), TODAY);
    assert.deepEqual(t.loads, [TODAY]);
    assert.deepEqual(t.toasts, []);
  }
});

test('avança mesmo que o último refresh tenha sido há menos de 15 s', () => {
  const t = boot();
  vm.runInContext('lastAutoRefresh = Date.now()', t.ctx);
  t.back();
  assert.equal(t.get('currentDate'), TODAY);
});

test('restos no modo escondido não contam como trabalho por gravar', () => {
  const t = boot();
  t.el('q-name').value = 'Sopa antiga';                               // entrada rápida abandonada antes
  t.back();
  assert.equal(isOpen(t, 'sheet-log'), false);
});

test('com algo por gravar: fica aberto, passa para hoje numa refeição nova e avisa uma vez', async () => {
  const cases = {
    alimento: t => vm.runInContext("selectedFood = { id: 3, name: 'Arroz', calories_per_100g: 130 }", t.ctx),
    pesquisa: t => { t.el('log-q').value = 'arr'; },
    rapida: t => { t.el('log-quick').style.display = 'block'; t.el('q-kcal').value = '200'; },
    'alimento novo por cima': t => t.el('sheet-food').classList.add('open'),
  };
  for (const [name, fill] of Object.entries(cases)) {
    const t = boot({ meals: [{ id: 50, name: 'Pequeno-almoço', no: 1 }] });
    fill(t);
    t.back(); t.back(); t.poll();
    await new Promise(setImmediate);
    assert.equal(isOpen(t, 'sheet-log'), true, name);
    assert.equal(t.get('currentDate'), TODAY, name);
    assert.equal(t.get('selectedMealId'), 'new', name);
    assert.deepEqual(t.toasts, ['Mudou o dia: isto fica em 24/12'], name);
    assert.deepEqual(t.loads, [TODAY], name);
    assert.match(t.el('sheet-meal-select').innerHTML, /value="50"/, name);     // refeições de hoje no select
    assert.doesNotMatch(t.el('sheet-meal-select').innerHTML, /value="7"/, name);
  }
});

test('o registo que ficou a meio grava em hoje, numa refeição de hoje', async () => {
  const t = boot();
  vm.runInContext("selectedFood = { id: 3, name: 'Arroz', calories_per_100g: 130 }", t.ctx);
  t.el('log-grams').value = '100';
  t.back();
  await t.ctx.handleSaveDiary();
  assert.equal(plain(t.calls.find(c => c.rpc === 'meal_new').args).p_date, TODAY);
  const p = plain(t.calls.find(c => c.op === 'insert').payload);
  assert.deepEqual([p.date, p.meal_id, p.grams], [TODAY, 99, 100]);
});

test('a gravar na mudança de dia: não mexe em nada; no refresh seguinte fecha e avança', () => {
  const t = boot();
  vm.runInContext('_savingDiary = true', t.ctx);
  t.back();
  assert.equal(isOpen(t, 'sheet-log'), true); assert.equal(t.get('currentDate'), YESTERDAY);
  vm.runInContext('_savingDiary = false', t.ctx);
  t.poll();
  assert.equal(isOpen(t, 'sheet-log'), false); assert.equal(t.get('currentDate'), TODAY);
});

test('dia passado (ou futuro) aberto de propósito: o registo fica como está', () => {
  for (const date of ['2026-12-20', '2026-12-26']) {
    const t = boot({ date });
    t.back(); t.poll();
    assert.equal(isOpen(t, 'sheet-log'), true);
    assert.equal(t.get('currentDate'), date); assert.equal(t.get('selectedMealId'), 7);
    assert.deepEqual(t.toasts, []);
  }
});

test('mesmo dia: o registo aberto não se toca', () => {
  const t = boot();
  t.ctx.lisbonDate = () => YESTERDAY;
  t.back();
  assert.equal(isOpen(t, 'sheet-log'), true); assert.deepEqual(t.loads, []);
});

test('"+ Refeição" aberto: sem nome fecha; com nome passa para hoje com a hora de agora', () => {
  const a = boot({ open: ['meal-edit-overlay'] });
  a.el('meal-edit-overlay').dataset.create = '1'; a.el('meal-edit-time').value = '22:00';
  a.back();
  assert.equal(isOpen(a, 'meal-edit-overlay'), false); assert.equal(a.get('currentDate'), TODAY);
  const b = boot({ open: ['meal-edit-overlay'] });
  b.el('meal-edit-overlay').dataset.create = '1'; b.el('meal-edit-time').value = 'ontem'; b.el('meal-edit-name').value = 'Ceia';
  b.back();
  assert.equal(isOpen(b, 'meal-edit-overlay'), true); assert.equal(b.get('currentDate'), TODAY);
  assert.match(b.el('meal-edit-time').value, /^\d\d:\d\d$/);
  assert.deepEqual(b.toasts, ['Mudou o dia: isto fica em 24/12']);
});

test('editar entrada ou refeição existente (gravam pelo id): o dia espera que se feche', () => {
  for (const id of ['sheet-edit', 'meal-edit-overlay']) {
    const t = boot({ open: [id] });
    t.el('meal-edit-overlay').dataset.create = '';
    t.back();
    assert.equal(isOpen(t, id), true); assert.equal(t.get('currentDate'), YESTERDAY);
    t.el(id).classList.remove('open');
    t.poll();
    assert.equal(t.get('currentDate'), TODAY);
  }
});

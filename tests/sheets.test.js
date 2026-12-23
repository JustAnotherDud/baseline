// Fechar sheets (toque fora, Voltar) limpa o estado; criar alimento a partir do registo volta ao registo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { fakeDocument, fakeDb } = require('./_fakes.js');

function load(files, extra = {}) {
  const document = fakeDocument();
  const ctx = loadScript(files, { document, setTimeout: () => {}, currentDate: '2026-12-23', currentMeals: [], ...extra });
  ctx.toast = () => {};
  ctx.pushSheetState = () => {};
  return { ctx, document };
}

test('closeSheet: registo, edição e alimento limpam o estado; os outros só fecham', () => {
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js'], { selectedFood: { id: 1 }, editingEntry: { id: 2 }, editingFoodId: 3, fromLogContext: true, mealManuallySelected: true });
  const open = id => { const el = document.getElementById(id); el.id = id; el.classList.add('open'); return el; };
  const log = open('sheet-log'), edit = open('sheet-edit'), food = open('sheet-food'), other = open('move-meal-overlay');
  for (const el of [log, edit, food, other]) ctx.closeSheet(el);
  for (const el of [log, edit, food, other]) assert.equal(el.classList.contains('open'), false);
  assert.equal(ctx.selectedFood, null); assert.equal(ctx.mealManuallySelected, false);
  assert.equal(ctx.editingEntry, null);
  assert.equal(ctx.editingFoodId, null); assert.equal(ctx.fromLogContext, false);
});

test('Voltar (popstate) fecha o sheet de cima, não o de baixo', () => {
  const closed = [];
  const listeners = {};
  const document = fakeDocument();
  document.addEventListener = () => {};
  const ctx = loadScript(['js/nutrition.js', 'js/views/targets.js', 'js/app.js'], {
    document, supabase: { createClient: () => ({}) }, setInterval: () => 0,
    window: { addEventListener: (t, f) => { listeners[t] = f; } },
    history: { replaceState() {}, pushState() {} }, location: { hash: '#today' },
    setDateLabel() {}, loadToday() {}, loadFoods() {}, closeSheet: el => closed.push(el.id),
  });
  ctx.refreshTargets = async () => {};
  ctx.startApp();
  document.querySelectorAll = sel => (sel === '.sheet-overlay.open' ? [{ id: 'sheet-log' }, { id: 'sheet-food' }] : []);
  listeners.popstate();
  assert.deepEqual(closed, ['sheet-food']);
});

test('alimento criado a partir do registo: volta ao registo com ele escolhido', async () => {
  const novo = { id: 77, name: 'Kefir' };
  const { db } = fakeDb({ foods: () => ({ data: novo, error: null }) });
  const { ctx, document } = load(['js/nutrition.js', 'js/ui.js', 'js/views/foods.js'], { db, editingFoodId: null, fromLogContext: true });
  const picked = [];
  ctx.loadFoods = () => {}; ctx.pickFood = async id => { picked.push(id); };
  for (const [id, v] of [['f-name', 'Kefir'], ['f-kcal', '60'], ['f-prot', '3'], ['f-carb', '5'], ['f-fat', '3']]) document.getElementById(id).value = v;
  await ctx.saveFood();
  assert.deepEqual(picked, [77]);
  assert.equal(document.getElementById('sheet-log').classList.contains('open'), true);
  ctx.fromLogContext = false;                                         // criado na página Alimentos: fica lá
  await ctx.saveFood();
  assert.deepEqual(picked, [77]);
});

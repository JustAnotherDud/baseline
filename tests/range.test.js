const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { rangeState, rangeColor, rangeText, rangeBarScale, rangeBarPos, activeGoal, goalRanges, kcalFloor } = loadScript('js/nutrition.js');

// Objectos do sandbox vm têm outro prototype: spread antes de comparar.
const norm = o => (o == null ? o : { ...o });
const R = { min: 2600, max: 2950 };

test('sem range ou sem limites → null', () => {
  assert.equal(rangeState(100, null), null);
  assert.equal(rangeState(100, undefined), null);
  assert.equal(rangeState(100, { min: null, max: null }), null);
  assert.equal(rangeColor(100, null), null);
});

test('dentro, abaixo, acima', () => {
  assert.deepEqual(norm(rangeState(2800, R)), { status: 'in', diff: 0 });
  assert.deepEqual(norm(rangeState(2518, R)), { status: 'below', diff: 82 });
  assert.deepEqual(norm(rangeState(3010.4, R)), { status: 'above', diff: 60 });
});

test('limites exactos contam como dentro', () => {
  assert.equal(rangeState(2600, R).status, 'in');
  assert.equal(rangeState(2950, R).status, 'in');
  assert.equal(rangeState(2599, R).status, 'below');
  assert.equal(rangeState(2951, R).status, 'above');
});

test('max null: nunca acima', () => {
  const p = { min: 120, max: null };
  assert.equal(rangeState(500, p).status, 'in');
  assert.equal(rangeState(119, p).status, 'below');
});

test('min null: nunca abaixo', () => {
  const p = { min: null, max: 90 };
  assert.equal(rangeState(0, p).status, 'in');
  assert.equal(rangeState(91, p).status, 'above');
});

test('rangeColor: dentro accent, fora vermelho', () => {
  assert.equal(rangeColor(2800, R), 'var(--accent)');
  assert.equal(rangeColor(2500, R), 'var(--red)');
  assert.equal(rangeColor(3000, R), 'var(--red)');
});

test('rangeText', () => {
  assert.equal(rangeText({ min: 70, max: 110 }), '70–110');
  assert.equal(rangeText({ min: 120, max: null }), '≥120');
  assert.equal(rangeText({ min: null, max: 90 }), '≤90');
  assert.equal(rangeText(null), '');
});

// Objetivo 'perder_gordura' tal como está em app_config.goals (30/11/2026).
const GOALS = {
  active: 'perder_gordura',
  goals: {
    perder_gordura: {
      label: 'Perder gordura',
      calories: { relative_to: 'baseline', min: -500, ideal: -300, max: -100, why: 'x' },
      protein:  { min: 120, ideal: 140, max: null },
      fat:      { min: 55,  ideal: 70,  max: 90 },
      carbs:    { min: 250, ideal: 330, max: null },
      fiber:    { min: 25,  ideal: 30,  max: null },
    },
    manutencao: { label: 'Manutenção', calories: { min: -150, ideal: 0, max: 150 } },
  },
};

test('activeGoal: objetivo ativo ou null', () => {
  assert.equal(activeGoal(GOALS).label, 'Perder gordura');
  assert.equal(activeGoal({ ...GOALS, active: 'nada' }), null);
  assert.equal(activeGoal(null), null);
});

test('30/11 real: baseline 3062, 2690 kcal, G82 HC313 P155 Fib35, tudo ✓', () => {
  const rg = goalRanges(activeGoal(GOALS), 3062);
  assert.deepEqual([rg.calories.min, rg.calories.ideal, rg.calories.max], [2562, 2762, 2962]);
  assert.equal(rangeText(rg.calories), '2562–2962');
  assert.equal(rangeState(2690, rg.calories).status, 'in');
  assert.equal(rangeText(rg.fat), '55–90');
  assert.equal(rangeText(rg.carbs), '≥250');
  for (const [k, v] of [['fat', 82], ['carbs', 313], ['protein', 155], ['fiber', 35]]) {
    assert.equal(rangeState(v, rg[k]).status, 'in', k);
  }
});

test('29/11 real: baseline 2777, 2462 kcal → banda 2277–2677, ✓', () => {
  const rg = goalRanges(activeGoal(GOALS), 2777);
  assert.equal(rangeText(rg.calories), '2277–2677');
  assert.equal(rg.calories.ideal, 2477);
  assert.equal(rangeState(2462, rg.calories).status, 'in');
});

test('goalRanges: fora da banda dá a distância ao limite', () => {
  const rg = goalRanges(activeGoal(GOALS), 3062);
  assert.deepEqual(norm(rangeState(2400, rg.calories)), { status: 'below', diff: 162 });
  assert.deepEqual(norm(rangeState(3000, rg.calories)), { status: 'above', diff: 38 });
  assert.deepEqual(norm(rangeState(95, rg.fat)), { status: 'above', diff: 5 });
});

test('goalRanges: sem baseline, kcal null e macros continuam', () => {
  const rg = goalRanges(activeGoal(GOALS), null);
  assert.equal(rg.calories, null);
  assert.equal(rangeText(rg.protein), '≥120');
  assert.equal(goalRanges(null, 3000), null);
});

test('kcalFloor: baseline + daily_floor; null sem piso, objetivo ou baseline', () => {
  const g = { calories: { min: -500, max: -100, daily_floor: -600 } };
  assert.equal(kcalFloor(g, 3062.4), 3062 - 600);
  assert.equal(kcalFloor({ calories: { min: -500 } }, 3000), null);
  assert.equal(kcalFloor(null, 3000), null);
  assert.equal(kcalFloor(g, null), null);
});

test('rangeBarScale kcal: range no terço do meio', () => {
  assert.deepEqual(norm(rangeBarScale(R, 'kcal')), { start: 2250, end: 3300 });
});

test('rangeBarScale macro: 0 até max*1.25', () => {
  assert.deepEqual(norm(rangeBarScale({ min: 70, max: 110 }, 'macro')), { start: 0, end: 137.5 });
});

test('rangeBarScale só com min: min a 50%', () => {
  const s = rangeBarScale({ min: 120, max: null }, 'macro');
  assert.deepEqual(norm(s), { start: 0, end: 240 });
  assert.equal(rangeBarPos(120, s), 50);
});

test('rangeBarScale só com max', () => {
  assert.deepEqual(norm(rangeBarScale({ min: null, max: 90 }, 'macro')), { start: 0, end: 112.5 });
});

test('rangeBarScale kcal sem min ou sem max usa a regra dos macros', () => {
  assert.deepEqual(norm(rangeBarScale({ min: 2600, max: null }, 'kcal')), { start: 0, end: 5200 });
  assert.deepEqual(norm(rangeBarScale({ min: null, max: 2950 }, 'kcal')), { start: 0, end: 3687.5 });
});

test('rangeBarScale sem range ou sem limites → null', () => {
  assert.equal(rangeBarScale(null, 'macro'), null);
  assert.equal(rangeBarScale({ min: null, max: null }, 'kcal'), null);
});

test('perKgText e perKgTipText: g/kg só dos campos por kg, com peso', () => {
  const { perKgText, perKgTipText } = loadScript('js/nutrition.js');
  const prot = { min: 110, ideal: 125, max: null, per_kg: { min: 1.6, ideal: 1.8 } };
  assert.equal(perKgText(prot, 'min'), '1,6 g/kg');
  assert.equal(perKgText(prot, 'max'), '');
  assert.equal(perKgText({ min: 55 }, 'min'), '');
  assert.equal(perKgTipText(prot, 69.4), 'mín 1,6 · ideal 1,8 g/kg × 69,4 kg');
  assert.equal(perKgTipText({ min: 55, per_kg: { min: 0.8 } }, 69.4), 'mín 0,8 g/kg × 69,4 kg');
  assert.equal(perKgTipText(prot, null), '');
  assert.equal(perKgTipText({ min: 55 }, 69.4), '');
  assert.equal(perKgTipText(undefined, 69.4), '');
});

test('rangeBarPos: proporção e clamp', () => {
  const s = rangeBarScale(R, 'kcal');
  assert.equal(rangeBarPos(2250, s), 0);
  assert.ok(Math.abs(rangeBarPos(2600, s) - 100 / 3) < 1e-9);
  assert.equal(rangeBarPos(3300, s), 100);
  assert.equal(rangeBarPos(1000, s), 0);
  assert.equal(rangeBarPos(9999, s), 100);
  assert.equal(rangeBarPos(5, null), 0);
});

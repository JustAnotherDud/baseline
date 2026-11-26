const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { rangeState, rangeColor, rangeText, adherenceColor, rangeBarScale, rangeBarPos } = loadScript('js/nutrition.js');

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

test('adherenceColor: range manda; sem range cai nas zonas %', () => {
  assert.equal(adherenceColor('calories', 2800, 2000, { calories: R }), 'var(--accent)');
  assert.equal(adherenceColor('calories', 2000, 2000, null), 'var(--accent)');
  assert.equal(adherenceColor('calories', 2000, 2000, { fat: R }), 'var(--accent)');
  assert.equal(adherenceColor('calories', 1000, 2000, {}), 'var(--red)');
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

test('rangeBarPos: proporção e clamp', () => {
  const s = rangeBarScale(R, 'kcal');
  assert.equal(rangeBarPos(2250, s), 0);
  assert.ok(Math.abs(rangeBarPos(2600, s) - 100 / 3) < 1e-9);
  assert.equal(rangeBarPos(3300, s), 100);
  assert.equal(rangeBarPos(1000, s), 0);
  assert.equal(rangeBarPos(9999, s), 100);
  assert.equal(rangeBarPos(5, null), 0);
});

// Textos dos tooltips de rato do Diário (nutrition.js): tudo sai dos dados passados.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { weekWindow, weekTipText, kcalBarTipText, baselineTipText } = loadScript('js/nutrition.js');

const M = '−';
const GOAL = { calories: { min: -500, ideal: -300, max: -100, daily_floor: -600, floor_why: 'Porque sim.' } };
const WEEK = { avg_delta: -166, n_days: 7, status: 'in', diff: 0, band_min: -500, band_max: -100 };

test('weekWindow: 7 dias antes de ref, sem hoje; ref futuro limitado a hoje', () => {
  assert.deepEqual({ ...weekWindow('2026-12-08', '2026-12-08') }, { from: '2026-12-01', to: '2026-12-07' });
  assert.deepEqual({ ...weekWindow('2026-12-07', '2026-12-08') }, { from: '2026-11-30', to: '2026-12-06' });
  assert.deepEqual({ ...weekWindow('2027-01-01', '2026-12-08') }, { from: '2026-12-01', to: '2026-12-07' });
});

test('weekTipText: janela, dias, banda, ideal e distância ao ideal (kcal/dia e total)', () => {
  assert.equal(weekTipText(WEEK, GOAL, '2026-12-08', '2026-12-08'), [
    'Janela 01/12 a 07/12, sem hoje',
    '7 dias com diário',
    `Banda ${M}500 a ${M}100 · ideal ${M}300`,
    '134 kcal/dia acima do ideal, ~940 na semana',
  ].join('\n'));
});

test('weekTipText: abaixo do ideal, menos de 7 dias, e sem estado com menos de 3 dias', () => {
  const t = weekTipText({ ...WEEK, avg_delta: -450, n_days: 2, status: null, diff: null }, GOAL, '2026-12-08', '2026-12-08');
  assert.match(t, /^2 dias com diário$/m);
  assert.match(t, /150 kcal\/dia abaixo do ideal, ~300 em 2 dias/);
  assert.match(t, /Sem estado: só com 3 ou mais dias \(há 2\)/);
  assert.match(weekTipText({ ...WEEK, n_days: 1, status: null }, GOAL, '2026-12-08', '2026-12-08'), /^1 dia com diário$/m);
});

test('weekTipText: sem ideal omite a distância; sem média devolve ""', () => {
  const t = weekTipText(WEEK, { calories: { min: -500, max: -100 } }, '2026-12-08', '2026-12-08');
  assert.doesNotMatch(t, /ideal/);
  assert.equal(weekTipText({ ...WEEK, avg_delta: null, n_days: 0 }, GOAL, '2026-12-08', '2026-12-08'), '');
  assert.equal(weekTipText(null, GOAL, '2026-12-08', '2026-12-08'), '');
});

test('kcalBarTipText: zona = banda, traço = ideal, bola = média; sem banda ""', () => {
  const t = kcalBarTipText(WEEK, GOAL);
  assert.match(t, new RegExp(`^Zona: banda do objetivo \\(${M}500 a ${M}100 vs manutenção\\) · traço: ideal \\(${M}300\\)\\n`));
  assert.match(t, new RegExp(`Bola: média de 7 dias \\(${M}166\\)`));
  assert.equal(kcalBarTipText({ ...WEEK, band_min: null, band_max: null }, GOAL), '');
});

test('baselineTipText: núcleo + corrida do dia e piso com floor_why', () => {
  const chips = [{ label: 'Núcleo', value: 2736.5 }, { label: 'Atividade', value: 394, text: '🏃 Corrida 7,6 km · 394' }];
  const diag = { expenditure_estimate_kcal: 2864, avg_run_kcal_per_day: 127.5 };
  assert.equal(baselineTipText(3131, chips, diag, GOAL), [
    'Manutenção 3131 kcal',
    `Núcleo 2737: gasto sem corrida (medido 2864 ${M} corrida média 128)`,
    '+ 🏃 Corrida 7,6 km · 394',
    `Piso do dia: 3131 ${M} 600 = 2531 kcal`,
    'Porque sim.',
  ].join('\n'));
});

test('baselineTipText: dia sem corrida, sem piso, sem diagnóstico, sem baseline', () => {
  const t = baselineTipText(2723, [{ label: 'Núcleo', value: 2723.4 }], null, { calories: { min: -500 } });
  assert.equal(t, ['Manutenção 2723 kcal', 'Núcleo 2723: gasto sem corrida', '+ corrida do dia: nenhuma'].join('\n'));
  assert.equal(baselineTipText(2723, [], null, GOAL).split('\n')[1], `Piso do dia: 2723 ${M} 600 = 2123 kcal`);
  assert.equal(baselineTipText(null, [], null, GOAL), '');
});

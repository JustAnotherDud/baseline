const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { deriveBlocks, energyNotes, isCurrentShape } = loadScript('js/views/targets.js');

test('forma actual: avg_run_kcal_per_day presente (mesmo null), com ou sem energy_delta_kcal', () => {
  assert.equal(isCurrentShape({ avg_run_kcal_per_day: 12.5, energy_source: 'measured' }), true);
  assert.equal(isCurrentShape({ avg_run_kcal_per_day: null, energy_source: 'carried' }), true);
  assert.equal(isCurrentShape({ avg_run_kcal_per_day: 0, energy_delta_kcal: 0 }), true);
  assert.equal(isCurrentShape({ avg_activity_kcal_per_day: 300, work_kcal_per_hour: 60 }), false);   // antes de 16/11
  assert.equal(isCurrentShape(null), false);
});

// deriveBlocks só conhece a forma actual de blocks_active (plans/039 fase 3):
// `core_kcal` e `activity_kcal_by_id`. Tudo o resto fica de fora.

// Os valores voltam do sandbox node:vm, que é outro realm: deepStrictEqual
// compara prototypes e falha em arrays/objectos estruturalmente iguais.
// Spread normaliza para este realm.
const arr = a => (a == null ? a : [...a]);

test('só core_kcal e activity_kcal_by_id contam como blocos', () => {
  const { chips, sum } = deriveBlocks({
    core_kcal: 2739.3,
    activity_kcal_by_id: {},
    energy_diag: { expenditure_estimate_kcal: 3352 },
    work_kcal: 595.7,
  });
  assert.deepEqual(arr(chips.map(c => c.label)), ['Núcleo']);
  assert.equal(sum, 2739);
});

test('actividades expandem uma entrada por id, agregadas na soma', () => {
  const { chips, sum } = deriveBlocks({
    core_kcal: 2700,
    activity_kcal_by_id: { i1: 300, i2: 200 },
  });
  assert.deepEqual(arr(chips.map(c => c.label)), ['Núcleo', 'Atividade i1', 'Atividade i2']);
  assert.equal(sum, 3200);
});

test('uma só actividade não leva o id no rótulo', () => {
  const { chips } = deriveBlocks({ activity_kcal_by_id: { i1: 300 } });
  assert.deepEqual(arr(chips.map(c => c.label)), ['Atividade']);
});

test('chip com activity_meta: emoji, nome, km e kcal', () => {
  const { chips } = deriveBlocks({
    activity_kcal_by_id: { i1: 562, i2: 333, i3: 120, i4: 200, i5: 90 },
    activity_meta: {
      i1: { type: 'Run', km: 9.03 }, i2: { type: 'Walk', km: 9.57 },
      i3: { type: 'Hike', km: 4 }, i4: { type: 'Ride', km: 20 }, i5: { type: 'Soccer', km: 0 },
    },
  });
  assert.deepEqual(arr(chips.map(c => c.text)), [
    '🏃 Corrida 9,0 km · 562', '🚶 Caminhada 9,6 km · 333', '🥾 Caminhada (trilho) 4,0 km · 120',
    '🚴 Bicicleta 20,0 km · 200', 'Soccer · 90',
  ]);
});

test('chip sem activity_meta (ou sem a entrada) cai no formato antigo', () => {
  const a = deriveBlocks({ activity_kcal_by_id: { i1: 300, i2: 200 } });
  assert.deepEqual(arr(a.chips.map(c => c.text)), [null, null]);
  assert.deepEqual(arr(a.chips.map(c => c.label)), ['Atividade i1', 'Atividade i2']);
  const b = deriveBlocks({ activity_kcal_by_id: { i1: 300 }, activity_meta: { outro: { type: 'Run', km: 1 } } });
  assert.equal(b.chips[0].text, null);
});

test('blocos a zero não aparecem', () => {
  const { chips } = deriveBlocks({ core_kcal: 0, activity_kcal_by_id: { i1: 0 } });
  assert.deepEqual(arr(chips), []);
});

test('energyNotes: sem diag devolve vazio', () => {
  assert.deepEqual(arr(energyNotes(null)), []);
  assert.deepEqual(arr(energyNotes(undefined)), []);
  assert.deepEqual(arr(energyNotes({})), []);
});

test('energyNotes: gasto medido com margem e janela', () => {
  const notes = energyNotes({
    expenditure_estimate_kcal: 3352,
    expenditure_se_kcal: 108,
    lookback_days_used: 56,
    days_logged_in_window: 40,
  });
  assert.equal(notes.length, 1);
  assert.match(notes[0], /3350 ±110 kcal\/dia · janela 56d \(40d logados\)/);
});

test('energyNotes: gasto não medido (carried, null) não aparece como "Gasto medido 0"', () => {
  const notes = energyNotes({ energy_source: 'carried', expenditure_estimate_kcal: null, expenditure_se_kcal: null, lookback_days_used: null });
  assert.deepEqual(arr(notes), ['Gasto não medido neste dia: núcleo do último dia medido.']);
});

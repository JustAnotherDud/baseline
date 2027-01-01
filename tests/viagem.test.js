const test = require('node:test');
const assert = require('node:assert/strict');
const { pressKey, nextField, problem, summary, toRecord, toField, mergeList, totals } = require('../viagem/viagem.js');

const type = (keys) => keys.split('').reduce(pressKey, '');
const st = (x) => ({ c: '', t: '', p: '', ...x });

test('teclado: vírgula única, 2 casas, zero à esquerda', () => {
  assert.equal(type('5,1'), '5,1');
  assert.equal(type(',5'), '0,5');
  assert.equal(type('5,,123'), '5,12');
  assert.equal(type('05'), '5');
  assert.equal(pressKey('5,1', 'del'), '5,');
});

test('Seguinte dá a volta aos três campos', () => {
  assert.deepEqual(['c', 't', 'p'].map(nextField), ['t', 'p', 'c']);
});

test('validação', () => {
  assert.equal(problem(st({ c: '5,1' })), '');
  assert.equal(problem(st({ c: '5,' })), '');
  assert.equal(problem(st()), 'Falta um valor');
  assert.equal(problem(st({ c: '51' })), 'Consumo: entre 2 e 20');
  assert.equal(problem(st({ t: '1,4' })), '');
});

test('registo e resumo', () => {
  assert.deepEqual(toRecord(st({ c: '5,1', t: '1,40' }), 'x', 'h'),
    { id: 'x', tapped_at: 'h', l100km: 5.1, toll_eur: 1.4, parking_eur: null });
  assert.equal(summary(st({ c: '5,1', p: '2' })), '5,1 L/100 km · parque 2 €');
});

test('lista: registo por aplicar mostra já os valores novos; a fila do telemóvel ganha ao servidor', () => {
  const t = { start: '2027-01-01T14:34:00+00:00', km: 30, litres: 1.5, fuel_eur: 3, noted: false, toll_eur: null, parking_eur: null };
  const rec = (id, l100km, x) => ({ id, tapped_at: 'h', l100km, toll_eur: null, parking_eur: null, ...x });
  const out = mergeList({ trips: [t], pending: [rec('a', 7), rec('b', 5)] }, [rec('a', 6), rec('c', 10, { trip_start: '2027-01-01T14:34:00.000Z', toll_eur: 1 })]);
  assert.deepEqual(out.loose.map((r) => [r.id, r.l100km]), [['b', 5], ['a', 6]]);
  assert.equal(out.trips[0].litres, 3);
  assert.equal(out.trips[0].noted, true);
  const sum = totals(out.trips);
  assert.deepEqual([sum.km, sum.l100, sum.eur], [30, 10, 7]);
});

test('valor guardado para o teclado', () => {
  assert.deepEqual([5.1, 2, 1.4, null].map(toField), ['5,1', '2', '1,4', '']);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { pressKey, nextField, problem, summary, toRecord } = require('../viagem/viagem.js');

const type = (keys) => keys.split('').reduce(pressKey, '');
const st = (x) => ({ c: '', t: '', p: '', n: 0, ...x });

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
  assert.deepEqual(toRecord(st({ c: '5,1', t: '1,40', n: 2 }), 'x', 'h'),
    { id: 'x', tapped_at: 'h', l100km: 5.1, toll_eur: 1.4, parking_eur: null, extra_people: 2 });
  assert.equal(summary(st({ c: '5,1', p: '2', n: 1 })), '5,1 L/100 km · parque 2 € · 2 pessoas');
});

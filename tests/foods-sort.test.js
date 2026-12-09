const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { sortFoodsBy, foodsHelpLines } = loadScript(['js/nutrition.js', 'js/views/foods.js']);

const foods = [
  { name: 'Arroz', fiber_per_100g: 1.2 },
  { name: 'Aveia', fiber_per_100g: 10 },
  { name: 'Leite', fiber_per_100g: null },
];
const names = a => a.map(f => f.name);

test('sort por fibra: desc mais fibra primeiro, asc o contrário; null conta como 0', () => {
  assert.deepEqual([...names(sortFoodsBy(foods, 'fiber', 'desc'))], ['Aveia', 'Arroz', 'Leite']);
  assert.deepEqual([...names(sortFoodsBy(foods, 'fiber', 'asc'))], ['Leite', 'Arroz', 'Aveia']);
});

test('ajuda do sort por fibra', () => {
  assert.equal(foodsHelpLines('fiber', 'desc', '').sort, 'Ordem: mais fibra por 100 g primeiro');
});

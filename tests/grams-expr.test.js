const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');

// ui.js precisa de alguns stubs de DOM no topo — já cobertos pelo loadScript
const { parseGramsExpr, gramsSoFar, addPortion } = loadScript('js/ui.js', {
  document: { documentElement: {}, getElementById: () => null, querySelectorAll: () => [] },
  history: { pushState: () => {} },
  location: { hash: '' },
  setTimeout: () => {},
  clearTimeout: () => {},
});

// ── expressões válidas ────────────────────────────────────────────────────────
test("'100' → 100", () => assert.equal(parseGramsExpr('100'), 100));
test("'50+30' → 80", () => assert.equal(parseGramsExpr('50+30'), 80));
test("'3*25' → 75", () => assert.equal(parseGramsExpr('3*25'), 75));
test("'(20+30)*2' → 100", () => assert.equal(parseGramsExpr('(20+30)*2'), 100));
test("'100/3' → 33.3 (arredonda a 1 decimal)", () => assert.equal(parseGramsExpr('100/3'), 33.3));

// ── rejeições por resultado inválido ────────────────────────────────────────
test("'100/0' → null (Infinity rejeitado)", () => assert.equal(parseGramsExpr('100/0'), null));
test("'-50' → null (negativo rejeitado)", () => assert.equal(parseGramsExpr('-50'), null));

// ── inputs vazios/nulos ───────────────────────────────────────────────────────
test("'' → null", () => assert.equal(parseGramsExpr(''), null));
test("'   ' → null", () => assert.equal(parseGramsExpr('   '), null));
test("null → null", () => assert.equal(parseGramsExpr(null), null));
test("undefined → null", () => assert.equal(parseGramsExpr(undefined), null));

// ── caso limite: 0 → null (!raw é true para 0) ───────────────────────────────
// parseGramsExpr(0) devolve null porque !0 é true — o falsy check apanha 0.
// Comportamento actual documentado; se o utilizador precisar de 0g, terá de
// passar '0' como string.
test("0 → null (!raw apanha o falsy 0)", () => assert.equal(parseGramsExpr(0), null));

// ── vírgula decimal (teclado pt-PT) e "g" final ─────────────────────────────
test("'150,5' → 150.5", () => assert.equal(parseGramsExpr('150,5'), 150.5));
test("'120,5+85' → 205.5 (dava 120)", () => assert.equal(parseGramsExpr('120,5+85'), 205.5));
test("'0,5*200' → 100", () => assert.equal(parseGramsExpr('0,5*200'), 100));
test("'10g' → 10", () => assert.equal(parseGramsExpr('10g'), 10));
test("'120+85 g' → 205 (dava 120)", () => assert.equal(parseGramsExpr('120+85 g'), 205));

// ── o que não se percebe por inteiro é inválido, nunca só o princípio ────────
test("'abc' → null", () => assert.equal(parseGramsExpr('abc'), null));
test("'1.000,5' → null", () => assert.equal(parseGramsExpr('1.000,5'), null));
test("'3×25' → null (dava 3)", () => assert.equal(parseGramsExpr('3×25'), null));
test("'100+' → null (operador pendente não se grava)", () => assert.equal(parseGramsExpr('100+'), null));
test("'1e3' → 1000", () => assert.equal(parseGramsExpr('1e3'), 1000));

// ── pré-visualização e "+ porção" ────────────────────────────────────────────
test('gramsSoFar: valor da expressão; ignora o operador pendente; 0 se vazio', () => {
  assert.equal(gramsSoFar('100+50'), 150);
  assert.equal(gramsSoFar('100+'), 100);
  assert.equal(gramsSoFar('12,5'), 12.5);
  assert.equal(gramsSoFar(''), 0);
});
test('addPortion: soma à expressão inteira, não ao primeiro número', () => {
  assert.equal(addPortion('100+50', 30), 180);      // dava 130
  assert.equal(addPortion('12,5', 30), 42.5);       // dava 42
  assert.equal(addPortion('100+', 30), 130);
  assert.equal(addPortion('', 28.125), 28.125);
  assert.equal(addPortion('0.1', 0.2), 0.3);
});

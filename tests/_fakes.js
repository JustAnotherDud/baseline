// DOM e Supabase falsos partilhados pelos testes.

// DOM mínimo: qualquer id existe; cada elemento aceita o que o código lhe faz.
function fakeElement() {
  const classes = new Set();
  const el = {
    value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c),
      contains: c => classes.has(c), toggle: (c, on) => (on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c),
    },
    appendChild() {}, after() {}, addEventListener() {}, setAttribute() {}, focus() {}, select() {},
    querySelector: () => fakeElement(), querySelectorAll: () => [],
    closest: () => fakeElement(),
  };
  return el;
}
function fakeDocument() {
  const els = {};
  return {
    els,
    documentElement: {},
    body: { appendChild() {} },
    getElementById: id => (els[id] ??= fakeElement()),
    createElement: () => fakeElement(),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
}

// Supabase falso: regista cada query; responses[table](q) dá a resposta (ou uma promise, para simular rede lenta).
function fakeDb(responses = {}, rpcs = {}) {
  const calls = [];
  const db = {
    rpc(name, args) {
      calls.push({ rpc: name, args });
      return Promise.resolve(rpcs[name]?.(args) ?? { data: null, error: null });
    },
    from(table) {
      const q = { table, op: 'select', payload: null, eq: [] };
      calls.push(q);
      const chain = {
        insert(p) { q.op = 'insert'; q.payload = p; return chain; },
        update(p) { q.op = 'update'; q.payload = p; return chain; },
        delete() { q.op = 'delete'; return chain; },
        select() { return chain; }, order() { return chain; }, limit() { return chain; },
        gt() { return chain; }, gte() { return chain; }, lt() { return chain; }, lte() { return chain; },
        single() { return chain; }, maybeSingle() { return chain; },
        eq(k, v) { q.eq.push([k, v]); return chain; },
        then(ok, ko) { return Promise.resolve(responses[table]?.(q) ?? { data: null, error: null }).then(ok, ko); },
      };
      return chain;
    },
  };
  return { db, calls };
}

module.exports = { fakeElement, fakeDocument, fakeDb };

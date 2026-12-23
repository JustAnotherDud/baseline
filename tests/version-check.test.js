// Código antigo depois de um deploy: ao voltar à app compara o ?v= publicado com APP_VERSION.
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');
const { fakeDocument } = require('./_fakes.js');

const HOUR = 3600 * 1000;
const page = v => `<link rel="stylesheet" href="css/styles.css?v=css"><script src="js/config.js?v=${v}"></script><script src="js/app.js?v=app"></script>`;

function boot({ published, store = {}, storage, fail } = {}) {
  const document = fakeDocument();
  const listeners = {}, requests = [], reloads = [];
  let sheet = null, day = '2026-12-23';
  document.hidden = false;
  document.addEventListener = (t, f) => { listeners[t] = f; };
  document.querySelector = sel => (sel === '.sheet-overlay.open' ? sheet : null);
  const t = { published, fail, requests, reloads, store, status: 200, during: null };
  const ctx = loadScript(['js/nutrition.js', 'js/views/targets.js', 'js/app.js'], {
    document, supabase: { createClient: () => ({}) }, setInterval: () => 0,
    window: { addEventListener: (k, f) => { listeners[k] = f; } },
    history: { replaceState() {}, pushState() {} }, location: { hash: '#today', reload() { reloads.push(1); } },
    setDateLabel() {}, loadToday: async () => {}, _savingDiary: false, _savingQuick: false, _savingFood: false, _savingMealSheet: false,
    sessionStorage: storage || { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    fetch: async (url, opts) => {
      requests.push([url, opts.cache]);
      if (t.during) t.during();
      if (t.fail) throw new TypeError('Failed to fetch');
      return { ok: t.status === 200, status: t.status, text: async () => page(t.published) };
    },
  });
  ctx.lisbonDate = () => day;
  ctx.updateTargetsDateLabel = () => {};
  document.getElementById('app').style.display = 'flex';
  vm.runInContext("db = {}; versionDay = '2026-12-23'; appToday = '2026-12-23'", ctx);
  return Object.assign(t, {
    ctx, current: vm.runInContext('APP_VERSION', ctx),
    setSheet: s => { sheet = s; }, nextDay: () => { day = '2026-12-24'; },
    ago: ms => vm.runInContext(`versionAt = Date.now() - ${ms}`, ctx),
    back: async () => { listeners.visibilitychange(); listeners.focus(); await new Promise(setImmediate); },
  });
}

test('a versão do index.html e a APP_VERSION são a mesma (senão a app recarregava sem deploy)', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const { current } = boot();
  assert.deepEqual([...new Set([...html.matchAll(/\?v=([^"]+)/g)].map(m => m[1]))], [current]);
});

test('mudou o dia e há versão nova: recarrega uma vez, sem cache, com um só pedido', async () => {
  const t = boot({ published: '20261224' });
  t.nextDay(); await t.back();
  assert.deepEqual(t.requests, [['index.html', 'no-store']]);
  assert.equal(t.reloads.length, 1);
});

test('mesmo dia: só depois de 6 h', async () => {
  const t = boot({ published: '20261223zz' });
  t.ago(5.9 * HOUR); await t.back();
  assert.equal(t.requests.length, 0);
  t.ago(6 * HOUR); await t.back();
  assert.equal(t.requests.length, 1); assert.equal(t.reloads.length, 1);
});

test('versões são texto opaco: sufixo do mesmo dia ou versão "menor" (rollback) também contam', async () => {
  for (const v of ['20261223', '20261223b', '20250101', '20261223b-6'].filter(x => x !== boot().current)) {
    const t = boot({ published: v });
    t.nextDay(); await t.back();
    assert.equal(t.reloads.length, 1, v);
  }
});

test('mesma versão: não recarrega e só volta a perguntar no prazo', async () => {
  const t = boot(); t.published = t.current;
  t.nextDay(); await t.back(); await t.back();
  assert.equal(t.requests.length, 1); assert.equal(t.reloads.length, 0);
});

test('sem ciclo: se depois da recarga a versão continua diferente, não recarrega outra vez', async () => {
  const store = {};
  const a = boot({ published: '20261224', store });
  a.nextDay(); await a.back();
  const b = boot({ published: '20261224', store });                   // página recarregada: o CDN ainda deu a antiga
  b.nextDay(); await b.back();
  assert.equal(a.reloads.length, 1); assert.equal(b.reloads.length, 0);
  b.published = '20261225'; b.ago(6 * HOUR); await b.back();          // outro deploy: volta a poder
  assert.equal(b.reloads.length, 1);
});

test('sessionStorage bloqueado: não recarrega (não dava para garantir que não entra em ciclo)', async () => {
  const boom = () => { throw new Error('SecurityError'); };
  const t = boot({ published: '20261224', storage: { getItem: boom, setItem: boom } });
  t.nextDay(); await t.back();
  assert.equal(t.requests.length, 1); assert.equal(t.reloads.length, 0);
});

test('sheet aberto ou a gravar: nem pergunta; tenta no regresso seguinte', async () => {
  const block = {
    sheet: (t, on) => t.setSheet(on ? {} : null),
    _savingDiary: (t, on) => vm.runInContext(`_savingDiary = ${on}`, t.ctx),
    savesInFlight: (t, on) => vm.runInContext(`savesInFlight = ${on ? 1 : 0}`, t.ctx),
  };
  for (const [name, set] of Object.entries(block)) {
    const t = boot({ published: '20261224' });
    t.nextDay(); set(t, true); await t.back();
    assert.equal(t.requests.length, 0, name); assert.equal(t.reloads.length, 0, name);
    set(t, false); await t.back();
    assert.equal(t.reloads.length, 1, name);
  }
});

test('sheet aberto durante o pedido: não recarrega; recarrega no regresso seguinte', async () => {
  const t = boot({ published: '20261224' });
  t.during = () => t.setSheet({});
  t.nextDay(); await t.back();
  assert.equal(t.requests.length, 1); assert.equal(t.reloads.length, 0);
  t.during = null; t.setSheet(null); await t.back();
  assert.equal(t.reloads.length, 1);
});

test('sem rede ou resposta com erro: silêncio, sem recarga; volta a tentar no regresso seguinte', async () => {
  const t = boot({ published: '20261224', fail: true });
  t.ctx.toast = () => assert.fail('não pode avisar');
  t.nextDay(); await t.back();
  assert.equal(t.reloads.length, 0);
  t.fail = false; t.status = 503; await t.back();
  assert.equal(t.reloads.length, 0);
  t.status = 200; await t.back();
  assert.equal(t.reloads.length, 1);
});

test('página sem ?v= reconhecível (portal cativo de Wi-Fi): ignora', async () => {
  const t = boot();
  t.ctx.fetch = async () => ({ ok: true, text: async () => '<html>Aceita os termos</html>' });
  t.nextDay(); await t.back();
  assert.equal(t.reloads.length, 0);
});

test('whileSaving conta as escritas em curso, também quando falham', async () => {
  const { ctx } = boot();
  const n = () => vm.runInContext('savesInFlight', ctx);
  let done; const p = ctx.whileSaving(new Promise(r => { done = r; }));
  assert.equal(n(), 1); done('ok'); assert.equal(await p, 'ok'); assert.equal(n(), 0);
  await assert.rejects(ctx.whileSaving(Promise.reject(new Error('x')))); assert.equal(n(), 0);
});

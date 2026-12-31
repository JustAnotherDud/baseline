// Página da tag NFC do carro. O registo fica primeiro no telemóvel (fila) e só sai da fila quando o servidor
// responde: sem rede (parque subterrâneo) segue na próxima abertura, com a hora do toque.
const API = 'https://yvsjchzvoikqlpbqsphs.supabase.co/functions/v1/trip-input';
const LIMITS = { c: [2, 20, 'Consumo'], t: [0, 50, 'Portagem'], p: [0, 100, 'Parque'] };

function toNumber(s) { return s === '' ? null : parseFloat(s.replace(',', '.')); }

// Valor do campo depois de uma tecla: uma vírgula, no máximo 2 casas e 3 dígitos inteiros.
function pressKey(v, k) {
  if (k === 'del') return v.slice(0, -1);
  if (k === ',') return v.includes(',') ? v : (v || '0') + ',';
  const next = v === '0' ? k : v + k;
  return /^\d{1,3}(,\d{0,2})?$/.test(next) ? next : v;
}

// Consumo, portagem, parque e volta ao consumo.
function nextField(f) { return { c: 't', t: 'p', p: 'c' }[f]; }

// Mensagem de erro, ou '' se se pode gravar.
function problem(s) {
  for (const f of Object.keys(LIMITS)) {
    const [min, max, name] = LIMITS[f], n = toNumber(s[f]);
    if (n !== null && (n < min || n > max)) return `${name}: entre ${min} e ${max}`;
  }
  return s.c === '' && s.t === '' && s.p === '' && s.n === 0 ? 'Falta um valor' : '';
}

function summary(s) {
  const out = [];
  if (s.c) out.push(`${s.c} L/100 km`);
  if (s.t) out.push(`portagem ${s.t} €`);
  if (s.p) out.push(`parque ${s.p} €`);
  if (s.n) out.push(`${s.n + 1} pessoas`);
  return out.join(' · ');
}

function toRecord(s, id, tappedAt) {
  return { id, tapped_at: tappedAt, l100km: toNumber(s.c), toll_eur: toNumber(s.t), parking_eur: toNumber(s.p), extra_people: s.n };
}

function initPage() {
  const $ = (id) => document.getElementById(id);
  const mem = {}; // se o localStorage falhar, a página continua a funcionar só nesta abertura
  const store = {
    get(k) { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch { /* só em memória */ } },
  };
  const hash = new URLSearchParams(location.hash.slice(1)).get('t');
  if (hash) store.set('viagem_token', hash);
  const token = () => store.get('viagem_token') || '';
  const queue = () => { try { return JSON.parse(store.get('viagem_fila') || '[]'); } catch { return []; } };
  const setQueue = (q) => store.set('viagem_fila', JSON.stringify(q));

  let s, id, tappedAt, field;
  function reset() { s = { c: '', t: '', p: '', n: 0 }; id = crypto.randomUUID(); tappedAt = new Date().toISOString(); field = 'c'; }

  function draw() {
    document.querySelectorAll('[data-f]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.f === field);
      b.querySelector('b').textContent = s[b.dataset.f] || '–';
    });
    $('n').textContent = s.n;
    $('save').disabled = problem(s) === 'Falta um valor';
    $('msg').textContent = token() ? '' : 'Falta o token: abre a página pela tag do carro';
  }

  // 'ok' | 'rede' (fica na fila) | texto do erro (recusado: sai da fila, repetir não resolvia; 401 fica)
  async function send(rec) {
    let r;
    try {
      r = await fetch(API, { method: 'POST', body: JSON.stringify({ ...rec, t: token() }), signal: AbortSignal.timeout(15000) });
    } catch { return 'rede'; }
    if (r.status >= 500) return 'rede';
    if (r.status === 401) return 'Token recusado: regrava a tag';
    // Tira da fila só esta versão: uma correção feita entretanto fica.
    setQueue(queue().filter((q) => JSON.stringify(q) !== JSON.stringify(rec)));
    return r.ok ? 'ok' : ((await r.json().catch(() => ({}))).error || 'Recusado');
  }
  let flushing = null;
  function flush() {
    flushing ??= (async () => { for (const rec of queue()) if (await send(rec) === 'rede') break; })().finally(() => { flushing = null; });
    return flushing;
  }

  async function save() {
    const bad = problem(s);
    if (bad) { $('msg').textContent = bad; return; }
    if (!token()) return;
    const rec = toRecord(s, id, tappedAt);
    setQueue([...queue().filter((q) => q.id !== id), rec]);
    $('form').hidden = true; $('saved').hidden = false;
    $('sum').textContent = summary(s).split(' · ').map((x) => x.replace(/ /g, '\u00a0')).join(' · ');
    $('title').textContent = 'A guardar…'; $('note').textContent = '';
    const res = await send(rec);
    if (rec.id !== id || $('saved').hidden) return; // já se está a corrigir, ou é outra viagem
    $('title').textContent = res === 'ok' ? 'Guardado' : res === 'rede' ? 'Guardado no telemóvel' : 'Não gravou';
    $('note').textContent = res === 'ok' ? 'Junta-se à viagem quando ela chegar.'
      : res === 'rede' ? 'Sem rede. Segue sozinho quando houver rede com a página aberta, ou na próxima vez.' : res;
  }

  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'del']) {
    const b = document.createElement('button');
    b.textContent = k === 'del' ? '⌫' : k;
    if (k === 'del') b.setAttribute('aria-label', 'Apagar');
    b.onclick = () => { s[field] = pressKey(s[field], k); draw(); };
    $('keys').append(b);
  }
  document.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { field = b.dataset.f; draw(); }; });
  $('less').onclick = () => { s.n = Math.max(0, s.n - 1); draw(); };
  $('more').onclick = () => { s.n = Math.min(4, s.n + 1); draw(); };
  // ?. : a cache pode juntar por uma vez um index.html antigo a este ficheiro.
  $('next')?.addEventListener('click', () => { field = nextField(field); draw(); });
  $('save').onclick = save;
  $('fix').onclick = () => { $('saved').hidden = true; $('form').hidden = false; draw(); };

  // A tag pode reabrir a página que ficou aberta da viagem anterior: 3 min depois, é um registo novo.
  let hiddenAt = 0;
  const fresh = () => { reset(); $('saved').hidden = true; $('form').hidden = false; draw(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 3 * 60000) fresh();
    flush();
  });
  window.addEventListener('hashchange', fresh);
  window.addEventListener('online', flush);
  fresh();
  flush();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (typeof document !== 'undefined') initPage();
if (typeof module !== 'undefined') module.exports = { pressKey, nextField, problem, summary, toRecord };

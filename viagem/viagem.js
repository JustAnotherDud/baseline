// App «Viagem»: tab Registar (aberta pela tag NFC do carro) e tab Viagens (últimos 30 dias, editar os últimos 7).
// Um registo fica primeiro no telemóvel (fila) e só sai da fila quando o servidor
// responde: sem rede (parque subterrâneo) segue na próxima abertura, com a hora do toque.
// O consumo vem sozinho do site da VW (function vw-trips). Quando a VW pede um código por mail, aparece aqui a caixa.
const API = 'https://yvsjchzvoikqlpbqsphs.supabase.co/functions/v1/trip-input';
const API_VW = 'https://yvsjchzvoikqlpbqsphs.supabase.co/functions/v1/vw-trips';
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
  return s.c === '' && s.t === '' && s.p === '' ? 'Falta um valor' : '';
}

function summary(s) {
  const out = [];
  if (s.c) out.push(`${s.c} L/100 km`);
  if (s.t) out.push(`portagem ${s.t} €`);
  if (s.p) out.push(`parque ${s.p} €`);
  return out.join(' · ');
}

function toRecord(s, id, tappedAt) {
  return { id, tapped_at: tappedAt, l100km: toNumber(s.c), toll_eur: toNumber(s.t), parking_eur: toNumber(s.p) };
}

const fmt = (n, dec) => n.toLocaleString('pt-PT', { minimumFractionDigits: dec, maximumFractionDigits: dec });
// Número para o teclado: 5.1 -> '5,1'; null -> ''.
function toField(n) { return n === null || n === undefined ? '' : String(Math.round(n * 100) / 100).replace('.', ','); }

// Viagem com um registo ainda por aplicar no servidor (ou na fila): mostra já os valores novos.
function withRecord(t, r) {
  const out = { ...t, toll_eur: r.toll_eur, parking_eur: r.parking_eur, waiting: true };
  if (r.l100km !== null) {
    const price = t.litres ? t.fuel_eur / t.litres : null;
    out.litres = t.km * r.l100km / 100;
    out.fuel_eur = price === null ? null : out.litres * price;
    out.noted = true;
  }
  return out;
}
function l100(t) { return t.litres === null || !t.km ? null : t.litres / t.km * 100; }
function cost(t) { return (t.fuel_eur || 0) + (t.toll_eur || 0) + (t.parking_eur || 0); }

// Junta a resposta do servidor com a fila do telemóvel. Devolve { trips, loose }: loose = registos sem viagem.
function mergeList(data, queued) {
  const recs = [...data.pending.filter((p) => !queued.some((q) => q.id === p.id)), ...queued];
  const key = (x) => Date.parse(x);
  const trips = data.trips.map((t) => recs.filter((r) => r.trip_start && key(r.trip_start) === key(t.start)).reduce(withRecord, t));
  return { trips, loose: recs.filter((r) => !r.trip_start) };
}

function totals(trips) {
  const km = trips.reduce((a, t) => a + t.km, 0), litres = trips.reduce((a, t) => a + (t.litres || 0), 0);
  return { km, l100: km ? litres / km * 100 : 0, eur: trips.reduce((a, t) => a + cost(t), 0) };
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

  // trip: viagem a editar (null = registo de fim de viagem). waiting: registo sem viagem aberto a partir da lista.
  let s, id, tappedAt, field, trip = null, waiting = false;
  function reset() { trip = null; waiting = false; s = { c: '', t: '', p: '' }; id = crypto.randomUUID(); tappedAt = new Date().toISOString(); field = 'c'; }

  function draw() {
    document.querySelectorAll('[data-f]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.f === field);
      b.querySelector('b').textContent = s[b.dataset.f] || '–';
    });
    $('ctx').hidden = !trip && !waiting;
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
    if (trip?.noted && s.c === '') { $('msg').textContent = 'O consumo só se corrige, não se apaga'; return; }
    if (!token()) return;
    const rec = toRecord(s, id, tappedAt);
    if (trip) { await saveTrip({ ...rec, trip_start: trip.start }); return; }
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

  // -- Tab Viagens --
  const when = (iso) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const day = (iso) => {
    const d = new Date(iso), ago = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return x.toDateString(); };
    if (d.toDateString() === ago(0)) return 'Hoje';
    if (d.toDateString() === ago(1)) return 'Ontem';
    return d.toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  let data = null;
  try { data = JSON.parse(store.get('viagem_lista')); } catch { /* sem lista guardada */ }

  function show(tab) {
    $('form').hidden = tab !== 'form'; $('list').hidden = tab !== 'list'; $('saved').hidden = true;
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab));
    window.scrollTo(0, 0);
  }

  function row(title, sub, right, rightSub, todo, onclick) {
    const el = document.createElement(onclick ? 'button' : 'div');
    el.className = 'trip';
    const span = (big, small, warn) => {
      const x = document.createElement('span'), b = document.createElement('b'), m = document.createElement('small');
      b.textContent = big; m.textContent = small; if (warn) b.className = 'todo';
      x.append(b, m); return x;
    };
    el.append(span(title, sub), span(right, rightSub, todo));
    if (onclick) el.onclick = onclick;
    return el;
  }

  function drawList() {
    if (!data) return;
    const { trips, loose } = mergeList(data, queue());
    const box = $('rows'), head = (x) => { const h = document.createElement('h2'); h.textContent = x; box.append(h); };
    box.replaceChildren();
    if (loose.length) head('À espera da viagem');
    for (const r of loose) {
      const st = { c: toField(r.l100km), t: toField(r.toll_eur), p: toField(r.parking_eur) };
      box.append(row(summary(st), `${day(r.tapped_at)}, ${when(r.tapped_at)}`, '', '', false, () => {
        reset(); waiting = true; s = st; id = r.id; tappedAt = r.tapped_at; openForm('À espera da viagem', `${day(r.tapped_at)}, ${when(r.tapped_at)}`);
      }));
    }
    let last = '';
    for (const t of trips) {
      if (day(t.start) !== last) head(last = day(t.start));
      const c = l100(t), sub = [when(t.start), `${fmt(t.km, 1)} km`, `${Math.round(t.seconds / 60)} min`];
      if (t.toll_eur) sub.push(`portagem ${fmt(t.toll_eur, 2)} €`);
      if (t.parking_eur) sub.push(`parque ${fmt(t.parking_eur, 2)} €`);
      box.append(row(t.title || 'Viagem', sub.join(' · '), c === null ? '–' : `${t.noted ? '' : '~'}${fmt(c, 1)} L/100`, `${t.noted ? '' : '~'}${fmt(cost(t), 2)} €`, !t.noted,
        t.editable ? () => editTrip(t) : null));
    }
    const sum = totals(trips), b = document.createElement('b');
    b.textContent = `${fmt(sum.eur, 2)} € · ${fmt(sum.l100, 1)} L/100 km`;
    $('total').replaceChildren(b, `Últimos 30 dias: ${fmt(sum.km, 0)} km em ${trips.length} viagens`);
    $('total').hidden = false;
  }

  function openForm(title, sub) {
    field = 'c'; $('ctxTitle').textContent = title; $('ctxWhen').textContent = sub;
    show('form'); draw();
  }
  function editTrip(t) {
    reset(); trip = t;
    s = { c: t.noted ? toField(Math.round(l100(t) * 10) / 10) : '', t: toField(t.toll_eur), p: toField(t.parking_eur) };
    openForm(t.title || 'Viagem', `${day(t.start)}, ${when(t.start)} · ${fmt(t.km, 1)} km`);
  }

  async function load() {
    if (!token()) { $('listMsg').textContent = 'Falta o token: abre a página pela tag do carro'; return; }
    if (!data) $('listMsg').textContent = 'A carregar…';
    try {
      const r = await fetch(API, { method: 'POST', body: JSON.stringify({ t: token(), list: true }), signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(r.status);
      data = await r.json();
      store.set('viagem_lista', JSON.stringify(data));
      $('listMsg').textContent = '';
    } catch { $('listMsg').textContent = data ? 'Sem rede: a mostrar a última lista guardada' : 'Não consegui carregar as viagens'; }
    drawList();
  }

  async function saveTrip(rec) {
    setQueue([...queue().filter((q) => q.trip_start !== rec.trip_start), rec]);
    reset(); show('list'); drawList();
    $('listMsg').textContent = 'A guardar…';
    const res = await send(rec);
    if (res === 'ok') await load(); else drawList();
    $('listMsg').textContent = res === 'ok' ? 'Guardado. O calendário atualiza dentro de um minuto.'
      : res === 'rede' ? 'Guardado no telemóvel, segue quando houver rede.' : `Não gravou: ${res}`;
  }

  // -- Código da VW --
  async function vw(body) {
    const r = await fetch(API_VW, { method: 'POST', body: JSON.stringify({ ...body, t: token() }), signal: AbortSignal.timeout(90000) });
    return r.json();
  }
  function drawVw(st) {
    $('vw').hidden = !st.needs_code;
    $('vwCode').disabled = !st.ready;
    $('vwMsg').textContent = st.ready ? 'A VW enviou-te um código por mail para ler os consumos. Escreve-o aqui.' : 'A VW quer um código para ler os consumos. Pede um novo.';
  }
  async function checkVw() {
    if (!token()) return;
    try { const st = await vw({ status: true }); if (!st.error) drawVw(st); } catch { /* sem rede: vê-se na próxima abertura */ }
  }
  async function askVw(body, busy) {
    const buttons = $('vwForm').querySelectorAll('button');
    $('vwMsg').textContent = busy; buttons.forEach((b) => { b.disabled = true; });
    try {
      const st = await vw(body);
      if (st.error) { $('vwMsg').textContent = st.error; return; }
      $('vwCode').value = ''; drawVw(st);
      if (!st.needs_code) { show('list'); drawList(); await load(); $('listMsg').textContent = 'Ligado à VW. Os consumos passam a entrar sozinhos.'; }
    } catch { $('vwMsg').textContent = 'Não consegui falar com o servidor. Tenta outra vez.'; } finally { buttons.forEach((b) => { b.disabled = false; }); }
  }
  $('vwForm').onsubmit = (e) => { e.preventDefault(); const code = $('vwCode').value.trim(); if (code) askVw({ code }, 'A confirmar…'); };
  $('vwNew').onclick = () => askVw({ start: true }, 'A pedir o código…');

  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.tab === 'form') { if (trip || waiting || !$('saved').hidden) reset(); show('form'); draw(); return; }
      show('list'); drawList(); await flush(); await load();
    };
  });
  $('cancel').onclick = () => { reset(); show('list'); };

  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'del']) {
    const b = document.createElement('button');
    b.textContent = k === 'del' ? '⌫' : k;
    if (k === 'del') b.setAttribute('aria-label', 'Apagar');
    b.onclick = () => { s[field] = pressKey(s[field], k); draw(); };
    $('keys').append(b);
  }
  document.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { field = b.dataset.f; draw(); }; });
  $('next').onclick = () => { field = nextField(field); draw(); };
  $('save').onclick = save;
  $('fix').onclick = () => { $('saved').hidden = true; $('form').hidden = false; draw(); };

  // A tag pode reabrir a página que ficou aberta da viagem anterior: 3 min depois, é um registo novo.
  let hiddenAt = 0;
  const fresh = () => { reset(); show('form'); draw(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 3 * 60000) fresh();
    flush(); checkVw();
  });
  window.addEventListener('hashchange', fresh);
  window.addEventListener('online', flush);
  fresh();
  flush();
  checkVw();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (typeof document !== 'undefined') initPage();
if (typeof module !== 'undefined') module.exports = { pressKey, nextField, problem, summary, toRecord, toField, withRecord, mergeList, totals };

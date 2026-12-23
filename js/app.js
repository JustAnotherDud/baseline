const { createClient } = supabase;
let db = null;
let currentDate = localDate();
let selectedMealId = 'new';   // id da refeição escolhida no registo, ou 'new' (cria-se ao gravar)
let selectedFood = null;
let editingFoodId = null;
let editingEntry = null;
let fromLogContext = false;
let mealManuallySelected = false;

let appStarted = false;

// Sessão Supabase Auth: as policies RLS só aceitam o utilizador
// `authenticated`; sem sessão a UI fica bloqueada no ecrã de login.
// supabase-js persiste a sessão em localStorage e renova o token sozinho.
async function init() {
  const url = localStorage.getItem('nt_url');
  const key = localStorage.getItem('nt_key');
  // Chaves da Intervals.icu e da Hevy saíram do browser (plans/042 B2): limpa o que ficou.
  ['icu_id', 'icu_key', 'hevy_key', 'icu_enabled', 'hevy_enabled'].forEach(k => localStorage.removeItem(k));
  if (!url || !key) { db = null; showLogin(); return; }
  if (!db) {
    db = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
    db.auth.onAuthStateChange((event, session) => {
      if (!session) showLogin();
    });
  }
  const { data: { session } } = await db.auth.getSession();
  if (session) startApp();
  else showLogin();
}

function showLogin() {
  const hasConn = !!(localStorage.getItem('nt_url') && localStorage.getItem('nt_key'));
  document.getElementById('setup-conn').style.display = hasConn ? 'none' : 'flex';
  document.getElementById('setup-sub').textContent = hasConn
    ? 'Sessão terminada. Entra com a tua conta.'
    : 'Introduz as credenciais do teu projecto Supabase e a tua conta.';
  document.getElementById('setup-password').value = '';
  document.getElementById('setup-screen').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}

function startApp() {
  document.getElementById('setup-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  setDateLabel();
  loadTargetsForm();
  const _initialView = location.hash.replace('#', '') || 'today';
  history.replaceState({ view: _initialView }, '', '#' + _initialView);
  go(_initialView, false);
  loadFoods();
  if (appStarted) return;
  appStarted = true;
  window.addEventListener('popstate', () => {
    // Fecha o de cima: um sheet aberto a partir de outro vem depois dele no DOM.
    const _openSheets = document.querySelectorAll('.sheet-overlay.open');
    if (_openSheets.length) {
      closeSheet(_openSheets[_openSheets.length - 1]);
    } else {
      const _view = location.hash.replace('#', '') || 'today';
      go(_view, false);
    }
  });
}

async function saveSetup() {
  const hasConn = !!(localStorage.getItem('nt_url') && localStorage.getItem('nt_key'));
  const url = hasConn ? localStorage.getItem('nt_url')
    : document.getElementById('setup-url').value.trim().replace(/\/$/,'');
  const key = hasConn ? localStorage.getItem('nt_key')
    : document.getElementById('setup-key').value.trim();
  const email = document.getElementById('setup-email').value.trim();
  const password = document.getElementById('setup-password').value;
  if (!url || !key || !email || !password) { toast('Preenche todos os campos'); return; }
  const btn = document.getElementById('setup-submit');
  btn.disabled = true;
  try {
    if (!db) db = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) { if (!hasConn) db = null; toast('Login falhou: ' + error.message); return; }
    // URL/key só ficam guardados depois de um login válido.
    localStorage.setItem('nt_url', url);
    localStorage.setItem('nt_key', key);
    await init();
  } finally {
    btn.disabled = false;
  }
}

async function logout() {
  if (!confirm('Terminar sessão?')) return;
  if (db) await db.auth.signOut();
  showLogin();
}

async function resetSetup() {
  if (!confirm('Redefinir ligação Supabase?')) return;
  if (db) await db.auth.signOut();
  db = null;
  localStorage.removeItem('nt_url'); localStorage.removeItem('nt_key'); init();
}

function pushSheetState() {
  history.pushState({ sheet: true }, '', location.hash);
}

// Loader de cada view com dados que podem mudar noutro dispositivo ou numa sincronização (Diário e Manutenção
// leem daily_targets: o refresh ao voltar à app evita mostrar alvos antigos).
function loadView(view) {
  if (view === 'today') loadToday();
  else if (view === 'foods') loadFoods();
  else if (view === 'forma') loadBody();
  else if (view === 'stats') loadStats();
  else if (view === 'history') loadHistory();
  else if (view === 'targets') refreshTargets();
}

function go(view, _pushState = true) {
  // Hash de view desconhecido (bookmark velho, typo) → cai para 'today'.
  let viewEl = document.getElementById('view-' + view);
  if (!viewEl) { view = 'today'; viewEl = document.getElementById('view-today'); }
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  viewEl.classList.add('active');
  const nb = document.getElementById('nav-'+view);
  if (nb) nb.classList.add('active');
  loadView(view);
  if (view==='settings') loadSettingsView();
  if (_pushState) {
    history.pushState({ view }, '', '#' + view);
  }
}

async function loadSettingsView() {
  const verEl = document.getElementById('settings-version');
  if (verEl) verEl.textContent = 'v' + APP_VERSION;
}

async function clearCacheAndReload() {
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
  }
  location.reload(true);
}

// ── Refresh automático ───────────────────────────────────────────────────────
// Reflecte alterações feitas noutro dispositivo (ex.: registo no telemóvel
// enquanto o separador está aberto no PC). Recarrega a vista actual quando a
// app volta a ficar visível/focada + poll a cada 60s enquanto visível.
// Throttle de 15s para não duplicar pedidos (visibilitychange + focus disparam
// juntos ao voltar à app). Não recarrega com sheet aberto, para não pisar o que o
// utilizador está a fazer. Só o sheet conta: selectedFood/editingEntry podem ficar
// preenchidos depois de fechar e paravam o refresh (e a mudança de dia) até ao próximo reload.
let lastAutoRefresh = 0;

// Dia civil (Lisboa) em que a app esteve "hoje" pela última vez. Se a app fica aberta de um dia para o outro,
// quem estava em "hoje" avança para o novo hoje; quem estava de propósito noutro dia (passado ou futuro) fica.
// Com um sheet aberto espera, menos no registo e em "+ Refeição" (rollOpenSheet).
let appToday = lisbonDate();
function advanceDayIfRolled(now = lisbonDate()) {
  if (now === appToday) return;
  const prev = appToday;
  appToday = now;
  if (currentDate === prev) { currentDate = now; setDateLabel(); }
  if (currentTargetsDate === prev) { currentTargetsDate = now; updateTargetsDateLabel(); }
}

// Mudou o dia com o Diário em "hoje" e um sheet que grava em currentDate aberto: o registo (fica aberto
// depois de cada Guardar) ou "+ Refeição". Sem isto, o pequeno-almoço ia para ontem sem aviso.
//   nada por gravar: fecha; o refresh avança o dia a seguir.
//   algo por gravar: não se perde nem fica em ontem. O sheet continua, passa para hoje numa refeição nova
//     (a escolhida é de ontem e a BD recusa-a noutro dia) e um toast diz a data.
//   a gravar: a linha já saiu com a data do toque em Guardar; trata-se no refresh seguinte.
// A edição grava pelo id, o alimento não tem data e os outros sheets só leem: esperam que se fechem.
function rollOpenSheet(today) {
  const isOpen = el => !!el && el.classList.contains('open');
  const log = document.getElementById('sheet-log'), meal = document.getElementById('meal-edit-overlay');
  const moved = () => {
    advanceDayIfRolled(today);
    toast(`Mudou o dia: isto fica em ${histDdMm(today)}`, 6000);
  };
  if (isOpen(log)) {
    const state = logSheetState();
    if (state === 'saving') return;
    if (state === 'idle') { closeSheet(log); return; }
    moved();
    const sel = document.getElementById('sheet-meal-select');
    currentMeals = [];
    selectedMealId = 'new';
    populateMealSelect(sel, 'new');
    loadToday().then(() => populateMealSelect(sel, selectedMealId));   // junta as refeições de hoje, se já houver
  } else if (isOpen(meal) && meal.dataset.create && !_savingMealSheet) {
    if (!document.getElementById('meal-edit-name').value.trim()) { closeSheet(meal); return; }
    moved();
    document.getElementById('meal-edit-time').value = fmtHM(new Date().toISOString());   // a hora era a de ontem
    loadToday();
  }
}

const appVisible = () => !!db && !document.hidden && document.getElementById('app').style.display !== 'none';

function refreshCurrentView() {
  if (!appVisible()) return;
  const today = lisbonDate();
  const rolled = today !== appToday;
  if (rolled && currentDate === appToday) rollOpenSheet(today);
  if (document.querySelector('.sheet-overlay.open')) return;
  const now = Date.now();
  if (!rolled && now - lastAutoRefresh < 15000) return;
  lastAutoRefresh = now;
  advanceDayIfRolled(today);
  loadView(location.hash.replace('#', '') || 'today');
}

// ── Versão nova depois de um deploy ──────────────────────────────────────────
// Sem service worker, a app em memória corre o código antigo durante dias. Ao voltar à app, se mudou o dia
// ou passaram 6 h, lê o ?v= do index.html publicado e recarrega se for outro. As versões são texto opaco.
const VERSION_CHECK_MS = 6 * 3600 * 1000;
let versionDay = lisbonDate(), versionAt = Date.now();   // a página acabou de carregar: conta como verificada

function canReload() {
  return appVisible() && !document.querySelector('.sheet-overlay.open')
    && !savesInFlight && !_savingDiary && !_savingQuick && !_savingFood && !_savingMealSheet;
}

async function checkVersion() {
  const today = lisbonDate();
  if (!canReload() || (today === versionDay && Date.now() - versionAt < VERSION_CHECK_MS)) return;
  versionDay = today; versionAt = Date.now();
  const retry = () => { versionAt = 0; };   // não conta como verificada: tenta no próximo regresso
  let next;
  try {
    const res = await fetch('index.html', { cache: 'no-store' });
    if (!res.ok) { retry(); return; }
    next = (/js\/config\.js\?v=([^"'\s]+)/.exec(await res.text()) || [])[1];
  } catch { retry(); return; }              // sem rede (ex.: Wi-Fi ainda a ligar ao desbloquear): silêncio
  if (!next) { retry(); return; }           // não é a nossa página (portal de Wi-Fi)
  if (next === APP_VERSION) return;
  if (!canReload()) { retry(); return; }    // abriu um sheet ou começou a gravar durante o pedido
  // Uma recarga por versão: se o CDN ainda der a antiga, não entra em ciclo. Sem sessionStorage, não recarrega.
  try {
    if (sessionStorage.getItem('nt_reloaded_for') === next) return;
    sessionStorage.setItem('nt_reloaded_for', next);
  } catch { return; }
  location.reload();
}

// Primeiro o refresh: pode fechar o sheet de registo esquecido, que travava a recarga.
function onReturn() { refreshCurrentView(); checkVersion(); }

document.addEventListener('visibilitychange', onReturn);
window.addEventListener('focus', onReturn);
setInterval(refreshCurrentView, 60000);

init();

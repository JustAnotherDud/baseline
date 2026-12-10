// ── OBJETIVOS (app_config.goals) ─────────────────────────────────────────────
// {active, reviewed_at, goals: {chave: {label, description, calories, protein, fat, carbs, fiber}}}.
// Cada nutriente: {min, ideal, max, why}; null = sem piso/teto. calories é delta sobre o baseline
// do dia (daily_targets.calories); os macros são gramas absolutos. Edita-se na BD.

const GOAL_NUTRIENTS = ['calories', 'protein', 'carbs', 'fat', 'fiber'];

// Objetivo ativo; null sem chave válida.
function activeGoal(goals) {
  const g = goals && goals.goals && goals.goals[goals.active];
  return g && typeof g === 'object' ? g : null;
}

// Limites absolutos do dia: {nutriente: {min, ideal, max, why} | null}. kcal = baseline + delta;
// sem baseline (null ou ≤0) calories fica null. null sem objetivo.
function goalRanges(goal, baseline) {
  if (!goal) return null;
  const out = {};
  GOAL_NUTRIENTS.forEach(k => {
    const s = goal[k];
    if (!s || typeof s !== 'object') { out[k] = null; return; }
    let add = v => (v == null ? null : +v);
    if (k === 'calories') {
      if (!(baseline > 0)) { out[k] = null; return; }
      const b = Math.round(baseline);
      add = v => (v == null ? null : b + +v);
    }
    out[k] = { min: add(s.min), ideal: add(s.ideal), max: add(s.max), why: s.why ? String(s.why) : '' };
  });
  return out;
}

// Proteína e gordura podem vir de g/kg: goals_resolved já devolve os gramas (spec.min/ideal/max) para o peso do
// dia e mantém spec.per_kg {min?, ideal?, max?}. Texto "1,6 g/kg" de um campo; '' se o campo não é por kg.
function perKgText(spec, field) {
  const v = spec && spec.per_kg ? spec.per_kg[field] : null;
  return v == null ? '' : `${numPt(v)} g/kg`;
}

// Tooltip das barras de proteína e gordura: "mín 1,6 · ideal 1,8 g/kg × 69,4 kg". '' sem per_kg ou sem peso.
function perKgTipText(spec, weight) {
  const pk = spec && spec.per_kg;
  if (!pk || !(weight > 0)) return '';
  const parts = [['min', 'mín'], ['ideal', 'ideal'], ['max', 'máx']]
    .filter(([f]) => pk[f] != null).map(([f, label]) => `${label} ${numPt(pk[f])}`);
  return parts.length ? `${parts.join(' · ')} g/kg × ${numPt(weight)} kg` : '';
}

// Piso diário de kcal: baseline + calories.daily_floor do objetivo (kcal abaixo = dia assinalado).
// null sem objetivo, sem piso ou sem baseline. A média de 7 dias vem da BD (rpc kcal_week).
function kcalFloor(goal, baseline) {
  const f = goal && goal.calories ? goal.calories.daily_floor : null;
  return f == null || !(baseline > 0) ? null : Math.round(baseline) + +f;
}

// ── TOOLTIPS DO DIÁRIO (só com rato; ver .has-tip no CSS) ────────────────────
// Texto puro, linhas separadas por \n. Tudo vem dos dados passados; sem dados, ''.

const tipSigned = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n));
const tipNum = v => v != null && Number.isFinite(+v);

// Janela de kcal_week: [ref-7, ref) com ref limitado a hoje. {from, to} ISO, ambos incluídos.
function weekWindow(refDate, today) {
  const end = refDate < today ? refDate : today;
  const f = new Date(end + 'T12:00:00'); f.setDate(f.getDate() - 7);
  const t = new Date(end + 'T12:00:00'); t.setDate(t.getDate() - 1);
  return { from: localDate(f), to: localDate(t) };
}

// Linha "7 dias": janela, dias na média, banda e ideal, distância da média ao ideal, e porque
// não há estado (menos de 3 dias, ou objetivo sem banda).
function weekTipText(week, goal, refDate, today) {
  if (!week || week.avg_delta == null) return '';
  const w = weekWindow(refDate, today), n = week.n_days;
  const ideal = goal && goal.calories && tipNum(goal.calories.ideal) ? +goal.calories.ideal : null;
  const lines = [`Janela ${histDdMm(w.from)} a ${histDdMm(w.to)}, sem hoje`, `${n} ${n === 1 ? 'dia' : 'dias'} com diário`];
  const band = week.band_min != null && week.band_max != null ? `Banda ${tipSigned(week.band_min)} a ${tipSigned(week.band_max)}` : '';
  const id = ideal != null ? `ideal ${tipSigned(ideal)}` : '';
  if (band || id) lines.push([band, id].filter(Boolean).join(' · '));
  if (ideal != null) {
    const d = Math.round(week.avg_delta - ideal), tot = Math.abs(d) * n;
    lines.push(d === 0 ? 'Média no ideal'
      : `${Math.abs(d)} kcal/dia ${d > 0 ? 'acima' : 'abaixo'} do ideal, ~${tot >= 100 ? Math.round(tot / 10) * 10 : tot} ${n === 7 ? 'na semana' : `em ${n} dias`}`);
  }
  if (week.status == null) lines.push(n < 3 ? `Sem estado: só com 3 ou mais dias (há ${n})` : 'Sem estado: o objetivo não tem banda de kcal');
  return lines.join('\n');
}

// Barra das kcal, como o rangeBarHtml a desenha: zona = banda min..max do objetivo (delta vs manutenção),
// traço = ideal, bola = a média de 7 dias (cor = estado). '' sem banda.
function kcalBarTipText(week, goal) {
  if (!week || week.band_min == null || week.band_max == null || week.avg_delta == null) return '';
  const ideal = goal && goal.calories && tipNum(goal.calories.ideal) ? +goal.calories.ideal : null;
  return `Zona: banda do objetivo (${tipSigned(week.band_min)} a ${tipSigned(week.band_max)} vs manutenção)`
    + (ideal != null ? ` · traço: ideal (${tipSigned(ideal)})` : '')
    + `\nBola: média de 7 dias (${tipSigned(week.avg_delta)}); verde dentro, vermelho fora, cinzento com menos de 3 dias`;
}

// Manutenção do dia = núcleo (gasto sem corrida) + corrida do dia (chips de deriveBlocks), e o piso
// do dia (baseline + calories.daily_floor) com o floor_why do objetivo. diag = blocks_active.energy_diag.
function baselineTipText(baseline, chips, diag, goal) {
  if (!(baseline > 0)) return '';
  const r = Math.round;
  const lines = [`Manutenção ${r(baseline)} kcal`];
  const core = (chips || []).find(c => c.label === 'Núcleo');
  if (core) {
    const med = diag && tipNum(diag.expenditure_estimate_kcal) && tipNum(diag.avg_run_kcal_per_day)
      ? ` (medido ${r(+diag.expenditure_estimate_kcal)} − corrida média ${r(+diag.avg_run_kcal_per_day)})` : '';
    lines.push(`Núcleo ${r(core.value)}: gasto sem corrida${med}`);
    const acts = chips.filter(c => c !== core);
    lines.push(acts.length ? acts.map(c => `+ ${c.text || `${c.label} ${r(c.value)}`}`).join('\n') : '+ corrida do dia: nenhuma');
  }
  const floor = kcalFloor(goal, baseline);
  if (floor != null) {
    const df = +goal.calories.daily_floor;
    lines.push(`Piso do dia: ${r(baseline)} ${df < 0 ? '−' : '+'} ${Math.abs(df)} = ${floor} kcal`);
    if (goal.calories.floor_why) lines.push(String(goal.calories.floor_why));
  }
  return lines.join('\n');
}

// Estado face a {min, max}; null = sem piso/teto.
// Devolve null sem range ou sem limites. Limites contam como dentro; diff é inteiro, positivo.
function rangeState(actual, range) {
  if (!range) return null;
  const hasMin = range.min != null, hasMax = range.max != null;
  if (!hasMin && !hasMax) return null;
  const val = Math.round(actual);
  if (hasMin && val < range.min) return { status: 'below', diff: Math.round(range.min - val) };
  if (hasMax && val > range.max) return { status: 'above', diff: Math.round(val - range.max) };
  return { status: 'in', diff: 0 };
}

// Dentro = accent, fora = vermelho; sem zona amarela. null sem range.
function rangeColor(actual, range) {
  const st = rangeState(actual, range);
  if (!st) return null;
  return st.status === 'in' ? 'var(--accent)' : 'var(--red)';
}

// "70–110", "≥120", "≤X"; '' sem limites.
function rangeText(range) {
  if (!range) return '';
  const hasMin = range.min != null, hasMax = range.max != null;
  if (hasMin && hasMax) return `${range.min}–${range.max}`;
  if (hasMin) return `≥${range.min}`;
  if (hasMax) return `≤${range.max}`;
  return '';
}

// Escala das barras de range: {start, end} ou null sem limites.
// 'kcal' com min e max: o range ocupa o terço do meio. Resto (macros, ou kcal sem min/max):
// começa em 0; com max acaba em max*1.25; só com min acaba em min*1.6*1.25 (min a 50%).
function rangeBarScale(range, kind) {
  if (!range) return null;
  const hasMin = range.min != null, hasMax = range.max != null;
  if (!hasMin && !hasMax) return null;
  if (kind === 'kcal' && hasMin && hasMax) {
    const span = range.max - range.min;
    return { start: range.min - span, end: range.max + span };
  }
  return { start: 0, end: hasMax ? range.max * 1.25 : range.min * 1.6 * 1.25 };
}

// Posição em % (0 a 100) de um valor na escala; escala degenerada = 0.
function rangeBarPos(value, scale) {
  if (!scale || !(scale.end > scale.start)) return 0;
  return Math.min(100, Math.max(0, (value - scale.start) / (scale.end - scale.start) * 100));
}

// Aderência calórica (Estatísticas): texto do ponto de um dia ("05/10 · 94%").
function adherenceDotText(label, pct) {
  return pct !== null && pct !== undefined ? `${label} · ${Math.round(pct)}%` : `${label} · sem dados`;
}

// Tooltip centrado em centerX, encostado ao ecrã com margem; devolve o `left` em px.
function tipLeft(centerX, tipWidth, viewportWidth, margin) {
  const max = Math.max(margin, viewportWidth - tipWidth - margin);
  return Math.min(Math.max(centerX - tipWidth / 2, margin), max);
}

// Pesquisa de alimentos. "," separa alternativas (ou); dentro de cada uma, "&" junta
// condições (e) e "!" nega. Texto procura em nome e marca. Ex.: "continente&!light".

// "a&!b, c" -> [[{k:'a',neg:false},{k:'b',neg:true}],[{k:'c',neg:false}]]
function parseFoodQuery(raw) {
  return String(raw || '').split(',')
    .map(g => g.split('&').map(t => t.trim().toLowerCase()).filter(Boolean)
      .map(t => { const neg = t.startsWith('!'); return { k: (neg ? t.slice(1) : t).trim(), neg }; })
      .filter(t => t.k))
    .filter(g => g.length);
}

function foodMatchesQuery(food, raw) {
  const groups = parseFoodQuery(raw);
  if (!groups.length) return true;
  const name = (food.name || '').toLowerCase(), brand = (food.brand || '').toLowerCase();
  const test = ({ k, neg }) => {
    const hit = name.includes(k) || brand.includes(k);
    return neg ? !hit : hit;
  };
  return groups.some(g => g.every(test));
}

// Frase para a linha de ajuda: "continente e sem “light”" / "atum ou arroz". '' sem filtro.
function describeFoodQuery(raw) {
  const term = ({ k, neg }) => neg ? `sem “${k}”` : `“${k}”`;
  return parseFoodQuery(raw).map(g => g.map(term).join(' e ')).join(' ou ');
}

// ── REFEIÇÕES DINÂMICAS ──────────────────────────────────────────────────────
// Uma refeição por linha de v_meal_day: id estável; `no` é só para mostrar (calculado pela hora);
// `name` é opcional. `sort_at` = hora da refeição (started_at, ou a 1.ª entrada, ou a criação).

function mealLabel(m) {
  const n = m && typeof m.name === 'string' ? m.name.trim() : '';
  return n || `Refeição ${m ? m.no : '?'}`;
}

// 'HH:MM' local de um timestamp ISO; '' sem valor.
function fmtHM(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d)) return '';
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

// 'YYYY-MM-DD' + 'HH:MM' (hora local) -> timestamp ISO para meals.started_at; null se inválido.
function hmToTimestamp(dateStr, hm) {
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!t || !d || +t[1] > 23 || +t[2] > 59) return null;
  return new Date(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]).toISOString();
}

// Texto de uma opção de refeição nos selects: "Almoço · 12:40".
function mealOptionText(m) {
  const hm = fmtHM(m.sort_at);
  return mealLabel(m) + (hm ? ' · ' + hm : '');
}

// Refeições a mostrar no diário: as que têm entradas e, vazia, só a mais recente do dia e enquanto
// o dia não acabou (date >= hoje). Entradas de uma refeição que a vista não devolveu ganham uma
// refeição provisória: nunca se escondem entradas.
function diaryMeals(meals, entries, today) {
  const known = new Set(meals.map(m => m.id));
  const extra = [];
  entries.forEach(e => {
    if (known.has(e.meal_id)) return;
    known.add(e.meal_id);
    extra.push({ id: e.meal_id, name: null, no: '?', date: e.date, n_entries: 1, sort_at: e.logged_at, is_latest: false });
  });
  return meals.concat(extra).filter(m => m.n_entries > 0 || (m.is_latest && m.date >= today));
}

// Dia sem refeições a mostrar (hoje ou passado): uma "Refeição 1" vazia, só no cliente (não há linha
// na BD). O "+" regista normalmente e a BD cria a refeição real na 1.ª entrada. Nunca em dias futuros.
function withVirtualMeal(visible, date, today) {
  if (visible.length || date > today) return visible;
  return [{ id: null, virtual: true, name: null, no: 1, date, n_entries: 0, sort_at: null, is_latest: true }];
}

// Aberta por defeito: a mais recente com entradas; as outras abrem encolhidas.
function mealOpenDefault(visible, entries) {
  const withEntries = visible.filter(m => entries.some(e => e.meal_id === m.id));
  return withEntries.length ? withEntries[withEntries.length - 1].id : null;
}

// overrides (Map id -> encolhida) guarda os toques da sessão; nada se persiste.
function isMealCollapsed(id, openId, overrides) {
  return overrides.has(id) ? overrides.get(id) : id !== openId;
}

// ── HISTÓRICO ────────────────────────────────────────────────────────────────
// Uma linha de v_day_totals -> texto das células. Só formata: a agregação, o colapso de
// dias vazios e o delta vêm prontos da vista (nada de contas em JS).
//   dia sem entradas        -> kcal, macros e delta "—"
//   delta_tracked = false   -> delta '' (antes da manutenção pura: célula vazia, não "—")
//   hoje                    -> etiqueta; esbate kcal e delta (dia a meio, não é défice)

const HIST_DASH = '\u2014';
const HIST_MINUS = '\u2212';

// Fixo: toLocaleDateString varia com o ICU ('sexta' no Node, 'sex.' no Chrome).
const HIST_WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function histDdMm(iso) {
  const p = iso.split('-');
  return `${p[2]}/${p[1]}`;
}

// floorDelta: calories.daily_floor do objetivo ativo (delta sobre o baseline) ou null; dia acabado
// com delta abaixo dele ganha a etiqueta 'abaixo do piso'.
function historyRowModel(r, floorDelta) {
  if (r.is_gap) {
    return { gap: true, key: r.date, title: `${histDdMm(r.date_from)} a ${histDdMm(r.date)} \u00B7 sem registo` };
  }
  const wd = HIST_WEEKDAYS[new Date(r.date + 'T12:00:00').getDay()];
  const m = {
    gap: false, key: r.date, title: `${wd} ${histDdMm(r.date)}`, today: !!r.is_today,
    empty: r.n_entries === 0, kcal: HIST_DASH, macros: HIST_DASH, delta: HIST_DASH,
    dimNums: false, tags: [],
  };
  if (m.today) { m.tags.push('em curso'); m.dimNums = true; }
  if (m.empty) return m;

  const n = v => (v == null ? HIST_DASH : String(Math.round(+v)));
  m.kcal = n(r.kcal);
  m.macros = `F ${n(r.fat)} \u00B7 C ${n(r.carbs)} \u00B7 Fib ${n(r.fiber)} \u00B7 P ${n(r.protein)}`;

  if (!r.delta_tracked) m.delta = '';
  else if (r.delta_kcal != null) {
    const d = Math.round(+r.delta_kcal);
    m.delta = (d > 0 ? '+' : d < 0 ? HIST_MINUS : '') + Math.abs(d);
    if (floorDelta != null && !m.today && +r.delta_kcal < floorDelta) m.tags.push('abaixo do piso');
  }
  return m;
}

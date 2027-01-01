# Baseline

PWA pessoal, mobile-first e tema escuro: diário nutricional e composição corporal. Sem build, sem framework.

App: https://justanotherdud.github.io/baseline/

## Stack

- HTML, CSS e JS vanilla. Scripts por `<script>`, funções globais, `onclick=` no HTML.
- Supabase JS v2 e Chart.js 4.4.1 por CDN (com SRI).
- GitHub Pages.

## Configuração

Tudo em `localStorage`, preenchido no ecrã de setup ou em Definições.

| Chave | Conteúdo |
|---|---|
| `nt_url`, `nt_key` | URL e publishable key do Supabase |

Login obrigatório (Supabase Auth, email e palavra-passe, utilizador único, signups desligados). RLS restrito a `authenticated`: a publishable key sozinha não lê nada. A sessão fica em `localStorage` (supabase-js, refresh automático); sem sessão a app fica no ecrã de login. Logout em Settings.

## Ficheiros

Ordem de carregamento em `index.html`: `config.js`, `nutrition.js`, `db.js`, `ui.js`, `views/*.js`, `app.js` (último, chama `init()`).

- `js/config.js`: `localDate()` e `APP_VERSION`.
- `js/nutrition.js`: objetivos (`activeGoal`, `goalRanges`, `kcalFloor`; a média de 7 dias das kcal vem da rpc `kcal_week`), `rangeState`/`rangeColor`/`rangeText` e barras, os textos dos tooltips do Diário (`weekTipText`, `baselineTipText`), a pesquisa de alimentos (`foodMatchesQuery`), as refeições e o modelo do Histórico.
- `js/db.js`: queries do diário (`fetchKcalWeek`, `fetchTargetRow`), scores do date picker.
- `js/ui.js`: toast, sheets partilhados (edição, date picker, ranking, donut, mover entrada, sheet da refeição), `closeSheet` (toque fora e Voltar limpam o estado do sheet), gramas (`parseGramsExpr`, `gramsSoFar`, `addPortion`: expressões, vírgula ou ponto decimal; o que não se percebe por inteiro é inválido).
- `js/app.js`: `init` e login, router por hash (`go`), Definições, refresh automático e verificação de versão (ver "Refresh, mudança de dia e versão").
- `js/views/`: `diary`, `log` (sheet de registo), `foods`, `targets`, `stats`, `history` (Histórico), `body` (Forma).

- `viagem/`: página à parte, aberta pela tag NFC do carro (registar consumo, portagem e parque; ver e editar as viagens recentes). Não usa nada da app nem login; grava na Edge Function `trip-input` do sync_hub (`docs/fuelio.md` desse repo). Instala-se como app própria («Viagem», `viagem/manifest.json`), para a tag não abrir um separador novo no Chrome. Tem um service worker só dessa pasta: uma versão nova só aparece à segunda abertura.

Views: Diário, Comida, Forma e Mais (Manutenção, Histórico, Estatísticas, Definições).

## Refresh, mudança de dia e versão

- Ao voltar à app (`visibilitychange`, `focus`) e a cada 60 s recarrega a vista atual. Só um sheet aberto o trava.
- Passou a meia-noite de Lisboa: o Diário e a Manutenção que estavam em "hoje" avançam para o novo hoje; quem estava num dia passado ou futuro fica.
- Registo (ou "+ Refeição") aberto na mudança de dia, com o Diário em "hoje" (`rollOpenSheet`): sem nada escrito nem escolhido, fecha e o dia avança. Com algo por gravar, fica aberto, passa para hoje numa refeição nova e avisa ("Mudou o dia: isto fica em 24/12"). Os outros sheets não gravam pela data: o dia espera que se fechem.
- Versão (`checkVersion`): ao voltar à app, se mudou o dia ou passaram 6 h, lê o `?v=` de `js/config.js` no `index.html` publicado e recarrega se for diferente de `APP_VERSION`. Nunca com um sheet aberto ou uma escrita em curso (`whileSaving` e as flags `_saving*`), no máximo uma vez por versão (`sessionStorage`), sem aviso se falhar a rede.

## Schema Supabase

- `foods`: `name`, `brand`, `serving_size_g`, `calories_per_100g`, `protein_per_100g`, `carbs_per_100g`, `fat_per_100g`, `saturated_fat_per_100g`, `sugar_per_100g`, `fiber_per_100g`, `label_check` (bool, valores por confirmar no rótulo) e `label_check_note`. Com `label_check`, o Diário, o registo e a página Alimentos mostram ⚠ (toque ou hover mostra a nota); o Diário lê-a pelo join `diary.food_id → foods`, nunca se copia para o `diary`.
- `diary`: uma linha por item. `date`, `meal_id` (refeição do dia, FK para `meals`; `meal` é o slot antigo, ainda em uso, preenchido pelo trigger `diary_meal`), `food_id` (null em entrada rápida), `food_name`, `grams` (null em entrada rápida), `calories`, `protein`, `carbs`, `fat`, `saturated_fat`, `sugar`, `fiber`, `has_tara`, `logged_at`. Os nutrientes são um snapshot do momento do registo.
- `daily_targets`: uma linha por `date`, escrita só pela BD (cron 7, SQL, plano 039). Colunas: `calories` (o baseline de manutenção do dia), `blocks_active` (jsonb: `core_kcal`, `activity_kcal_by_id`, `activity_meta` `{id:{type,km}}` para os chips, `energy_diag`) e `updated_at`; os macros saíram a 07/12/2026. Linhas anteriores a 16/11 têm a forma antiga (`work_kcal`, `gym_kcal`, `gym_planned`, `run_type_*`, sem `energy_diag.avg_run_kcal_per_day`): a PWA mostra só o total, sem o painel de blocos.
- `meals`: uma linha por refeição e dia (`date`, `name` opcional, `started_at` editável, `legacy_key` do slot antigo). Sem limite de refeições por dia. Vista `v_meal_day`: `no` (número calculado pela hora, só para mostrar), `is_latest`, `sort_at` (`started_at`, senão 1.ª entrada, senão criação), totais. RPC `meal_new` (cria) e `meal_suggest` (regra das 2 h). Só se apaga uma refeição vazia (`ON DELETE RESTRICT`); as vazias ficam até as apagares.
- `app_config`: `maintenance_baseline_start` (2026-09-16: desde aí o target é manutenção pura e o delta é comparável); `goals` (jsonb, valores editados na BD: `{"active":"perder_gordura","reviewed_at":…,"goals":{"<chave>":{"label","description","calories":{"relative_to":"baseline","min":-500,"ideal":-300,"max":-100,"why","daily_floor":-600,"floor_why"},"protein":{"min","ideal","max","why"},"fat":…,"carbs":…,"fiber":…}}}`; kcal em delta sobre `daily_targets.calories`, macros em gramas; `max: null` = sem teto; a página Manutenção só troca `active`; sem a chave a app não mostra estados).
- RPC `kcal_week(p_ref)`: média de 7 dias das kcal (ver "Kcal: média de 7 dias"). Fonte única da PWA e do MCP `sync_hub_nutrition_summary`.
- `body_comp`: `date`, `weight_kg`, `body_fat_pct`, `muscle_mass_kg`, `bone_mass_kg`, `water_pct`. Preenchida pela sincronização do Garmin.

## Refeições (diário)

Refeições numeradas e dinâmicas: criadas a pedido ("+ refeição"), sem limite, ordenadas pela hora (`sort_at`), nome opcional (sem nome: "Refeição N"). O diário mostra só as que têm entradas, mais a vazia mais recente do dia (visível até haver outra mais recente ou o dia acabar). Encolhidas por defeito, menos a mais recente com entradas; tocar na seta ou em qualquer parte do cabeçalho expande ou encolhe (só da sessão, nada se guarda). Cabeçalho: à esquerda o nome (quebra em vez de reticências) e por baixo hora e macros; à direita kcal (alinhada à direita, `tabular-nums`), seta pequena sem caixa e o "+" (52 px) que regista nessa refeição. Refeição vazia: sem coluna kcal nem seta. Tocar no nome ou na hora (sublinhado pontilhado) abre o sheet da refeição: nome, hora (por defeito a da 1.ª entrada; corrige-se aqui, ex.: pré-registo à noite do que se bebe de manhã), "Ver detalhe" (donut) e "Remover" (só vazia).

Dia sem refeições (hoje ou passado, nunca futuro): mostra uma "Refeição 1" vazia só no cliente, sem linha na BD; o "+" regista em "Nova refeição" e a BD cria a real na 1.ª entrada; tocar no nome ou na hora abre o sheet em modo criar.

Registo sem escolha: o select do sheet vem pré-preenchido pelo RPC `meal_suggest` (a refeição mais recente se a última entrada foi há menos de `meal_join_window_minutes` = 120 min em `app_config`, senão "+ Nova refeição") e é editável. "Nova" cria a refeição ao gravar e os registos seguintes vão para ela.

## Pesquisa de alimentos no registo

O registo (PWA) e o MCP `sync_hub_foods_search` chamam o RPC `foods_search(p_query, p_limit)`, com a mesma gramática da página Alimentos (`,` ou, `&` e, `!` nega; nome e marca). Ordem: match no nome, depois só na marca; em cada grupo, entradas do diário com esse `food_id` nos últimos 60 dias (Europe/Lisbon), depois nome. Nunca consumidos ficam no fim do grupo. A gramática existe duas vezes (`foodMatchesQuery` em JS e `food_query_ok` em SQL): mexer num, mexer no outro. A página Alimentos filtra no cliente e ordena pelos chips.

## Alimentos e Estatísticas

Os preços, os custos e as promoções saíram do Baseline (plano 041 do sync_hub). Os dados antigos estão no schema `archive` da BD e em CSV (`D:\backups\baseline-custos-2026-11-10\`). A Fase B (16/11/2026) removeu as colunas de custo da BD.

- Alimentos, pesquisa: `,` = ou, `&` = e, `!` nega (nome e marca). Ex.: `continente&!light` (`foodMatchesQuery` em `nutrition.js`). O contador mostra "N de M" com filtro activo. Título, separadores, pesquisa, chips e uma linha de ajuda (ordem activa + filtro em palavras) ficam pinados no topo; `describeFoodQuery` e `foodsHelpLines`.
- Estatísticas, aderência calórica: tocar num ponto abre um tooltip "dd/mm · N%" (toque noutro ponto troca; tocar fora, no mesmo ponto, Esc ou scroll fecha); o `title` fica para desktop. `adherenceDotText` e `tipLeft` em `nutrition.js`.
- Estatísticas, streak: dias seguidos com registo até ontem, de `v_day_totals` (uma linha por dia; pelo `diary` podia bater no teto de 1000 linhas do PostgREST).

## Kcal: média de 7 dias

No Diário as kcal não têm estado por dia. `kcal_week(p_ref)` (SQL, migrações 055 e 056) devolve `avg_delta` (média de `delta_kcal` = kcal − baseline), `n_days`, `status` (`below`/`in`/`above` face a `calories.min`/`max` do objetivo ativo), `diff` e a banda. Janela: os 7 dias antes de `p_ref` (nunca hoje; `p_ref` é limitado a hoje), só dias com diário. Com 1 ou mais dias há média e `n_days`; `status` e `diff` só com 3 ou mais (null abaixo disso: a média sai sem cor). O Diário mostra o delta médio, o estado e os dias na média, só em texto; a barra das kcal mostra o dia, em cor neutra.

O dia atual mostra só o que comeu face ao baseline (sem cor de estado). Piso diário: `calories.daily_floor` (-600) em `app_config.goals`; kcal abaixo de baseline + piso dão `⚠ abaixo do piso` no Diário (só dias acabados, hoje a meio nunca) e a etiqueta `abaixo do piso` no Histórico. É um aviso, não um estado.

Tooltips (só com rato, `@media (hover: hover)`; no toque não aparece nada): linha dos 7 dias (janela, dias, banda, ideal, distância ao ideal) e delta/manutenção (manutenção = núcleo `core_kcal` + corrida do dia de `blocks_active`, mais o piso e o `floor_why`). Os textos vêm dos dados, em `nutrition.js`.

Ainda por dia: os pontos de aderência das Estatísticas e o score do date picker (`getDayScores`) avaliam as kcal de cada dia contra a banda.

## Histórico

Mais → Histórico: uma linha por dia, do mais recente para o mais antigo, do primeiro dia com diário até hoje (nunca dias futuros), em blocos de 30 linhas com "Carregar mais". Tocar numa linha abre o diário desse dia. Fonte: vista `v_day_totals` (`security_invoker`); a PWA só formata (`historyRowModel` em `nutrition.js`).

- Linha 1: dia, kcal, delta vs baseline de manutenção (`daily_targets`). Linha 2: P / C / F / fibra e etiquetas.
- Dia sem entradas: tudo "—". Delta antes de `maintenance_baseline_start`: célula vazia.
- Hoje: etiqueta "em curso", kcal e delta esbatidos (um dia a meio não é défice).
- Dia acabado com delta abaixo de `calories.daily_floor`: etiqueta "abaixo do piso" (nunca em hoje).
- Sequências de 3 ou mais dias sem entradas vêm colapsadas na vista numa só linha ("12/07 a 18/07 · sem registo"), por isso um bloco são 30 linhas, não 30 dias. Hoje nunca entra numa sequência.

## View Forma

Só lê `body_comp` (Supabase): última pesagem e gráfico de composição. Sem chamadas ao Intervals.icu nem à Hevy (saíram em 2026-11-11, plans/042 B2); a app limpa do `localStorage` as chaves antigas.

## Desenvolvimento

```bash
npm test                 # node:test, corre também no hook pre-push
node bump.js             # atualiza ?v= e APP_VERSION
node contrast-check.js   # gate WCAG AA dos tokens de cor
```

Activar o hook uma vez por clone: `git config core.hooksPath githooks`.

Novo loader async: guard de geração (`const gen = ++loadXGen; ... if (gen !== loadXGen) return;`) e erro à vista (uma leitura falhada não é "sem dados"). Ao gravar, fechar a linha (`date`, alimento, gramas) antes do primeiro `await`. Novo sheet: `ensureSheet()` e `pushSheetState()` ao abrir, para o botão Voltar do Android o fechar.

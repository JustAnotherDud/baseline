# CLAUDE.md

Mapa da app, schema e integrações: `README.md`. Produto e design: `PRODUCT.md` e `DESIGN.md`.

## Regras

- Sem build, sem bundler, sem ES modules. Scripts por `<script>`, funções globais, `onclick=` no HTML.
- `escHtml()` em toda a interpolação `innerHTML` com dados externos (alimentos).
- Diário em snapshot: editar `foods` não muda registos antigos.
- `daily_targets` (a baseline de manutenção do dia) é só de leitura na PWA. Só a BD escreve (cron 7, SQL).
- Datas `YYYY-MM-DD` por `localDate()`, nunca `toISOString()`.
- Kcal sem estado por dia no Diário: a média de 7 dias vem da rpc `kcal_week` (a regra dos 3 dias está lá; não recalcular em JS). O piso diário é só um aviso. Tooltips só com `@media (hover: hover)`.

## Antes de cada push

```bash
npm test          # o hook githooks/pre-push corre node --check + npm test
node bump.js      # actualiza ?v= e APP_VERSION
```

Ao mexer nas cores de `:root`: `node contrast-check.js`.

## Língua

Comentários, commits e docs em pt-PT. Voz telegráfica, sem marketing.

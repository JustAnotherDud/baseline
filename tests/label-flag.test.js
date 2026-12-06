const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadScript } = require('./_load.js');

const { labelFlagHtml } = loadScript('js/ui.js', {
  document: { documentElement: {}, getElementById: () => null },
});

test('sem flag, ou sem alimento (entrada rápida): nada', () => {
  assert.equal(labelFlagHtml(null), '');
  assert.equal(labelFlagHtml({ label_check: false, label_check_note: 'x' }), '');
});

test('com flag: botão ⚠ com a nota escapada em title e data-note', () => {
  const h = labelFlagHtml({ label_check: true, label_check_note: 'Site: "5" <b>' });
  assert.match(h, /class="label-flag"/);
  assert.match(h, /data-note="Site: &quot;5&quot; &lt;b&gt;"/);
  assert.match(h, /title="Site: &quot;5&quot; &lt;b&gt;"/);
});

test('com flag e sem nota: texto por omissão', () => {
  assert.match(labelFlagHtml({ label_check: true, label_check_note: null }), /por confirmar no rótulo/);
});

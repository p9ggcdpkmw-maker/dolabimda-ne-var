/* Tasarım token'larının metin kontrastı (WCAG AA ≥ 4.5:1). css/tokens.css okunur; değerler elle yazılmaz. */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../css/tokens.css'), 'utf8');

function block(sel){
  const i = css.indexOf(sel + '{'); assert.ok(i >= 0, sel + ' bulunamadı');
  return css.slice(i + sel.length + 1, css.indexOf('\n}', i));
}
function vars(txt){ const o = {}; for(const m of txt.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) o[m[1]] = m[2]; return o; }
const light = vars(block(':root'));
const dark = Object.assign({}, light, vars(block('[data-theme="dark"]')));

const chan = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
const lum = s => { const [r, g, b] = chan(s); return .2126 * r + .7152 * g + .0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

/* [yazı, zemin] çiftleri: arayüzde gerçekten yan yana kullanılanlar */
const PAIRS = [
  ['ink', 'bg'], ['ink', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['muted', 'soft'], ['muted', 'surface-2'],
  ['forest', 'surface'], ['forest', 'bg'], ['forest', 'sage-soft'], ['on-forest', 'forest'],
  ['amber-ink', 'amber-soft'], ['danger-ink', 'danger-soft'], ['ok', 'surface'], ['amber', 'surface'], ['danger', 'surface']
];
for(const [name, set] of [['açık', light], ['koyu', dark]]){
  test(name + ' tema: tüm yazı/zemin çiftleri AA (≥ 4.5:1)', () => {
    const bad = [];
    for(const [fg, bg] of PAIRS){
      assert.ok(set[fg] && set[bg], `token yok: ${fg} / ${bg}`);
      const r = ratio(set[fg], set[bg]);
      if(r < 4.5) bad.push(`${fg}(${set[fg]}) / ${bg}(${set[bg]}) = ${r.toFixed(2)}`);
    }
    assert.deepStrictEqual(bad, [], 'kontrastı yetersiz çiftler');
  });
}
test('açık tema varsayılan: koyu değerler yalnızca [data-theme="dark"] altında', () => {
  assert.ok(/--bg:#F7F2E8/.test(block(':root')), 'krem zemin');
  assert.ok(!/prefers-color-scheme:\s*dark/.test(css), 'sistem koyu moduna otomatik geçiş yok');
});

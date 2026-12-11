/* Simge (SVG) testleri: simge HTML'i hiçbir yerde metin olarak basılmamalı.
 * Bozulma örneği: ${esc(pantryIcon(c))} -> ekranda "<svg class=..." yazısı çıkar. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'js');
const read = f => fs.readFileSync(path.join(JS, f), 'utf8');
const files = fs.readdirSync(JS).filter(f => f.endsWith('.js'));
const stubDoc = () => ({ addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, documentElement: { dataset: {} } });
const ICON_FN = /\b(uiIcon|pantryIcon|groupIcon|catIcon)\s*\(|\.ico\b/;

// "name(" ile başlayan çağrının parantez içini döndürür (dizgi içindeki parantezler kabaca dengelenir)
function callArgs(src, name){
  const out = []; const re = new RegExp('(^|[^\\w.$])' + name + '\\(', 'g'); let m;
  while((m = re.exec(src))){
    let i = m.index + m[0].length, depth = 1; const start = i;
    while(i < src.length && depth){ const ch = src[i]; if(ch === '(') depth++; else if(ch === ')') depth--; i++; }
    out.push({ arg: src.slice(start, i - 1), line: src.slice(0, m.index).split('\n').length });
  }
  return out;
}

test('esc() içine simge HTML\'i verilmiyor', () => {
  const bad = [];
  files.forEach(f => callArgs(read(f), 'esc').forEach(c => { if(ICON_FN.test(c.arg)) bad.push(`${f}:${c.line} esc(${c.arg.slice(0, 60)})`); }));
  assert.deepEqual(bad, []);
});

test('toast() ve textContent simge HTML\'i almıyor (ikisi de metin basar)', () => {
  const bad = [];
  files.forEach(f => {
    const src = read(f);
    callArgs(src, 'toast').forEach(c => { if(ICON_FN.test(c.arg)) bad.push(`${f}:${c.line} toast`); });
    src.split('\n').forEach((l, i) => { const m = l.match(/\.(textContent|innerText|placeholder|title)\s*=([^;]*)/); if(m && ICON_FN.test(m[2])) bad.push(`${f}:${i + 1} ${m[1]}`); });
  });
  assert.deepEqual(bad, []);
});

test('koddaki her uiIcon(\'ad\') için simge tanımlı', () => {
  const ctx = vm.createContext({ document: stubDoc(), window: {} }); vm.runInContext(read('config.js'), ctx);
  const have = vm.runInContext('Object.keys(UI_ICONS)', ctx);
  const missing = new Set();
  files.forEach(f => { for(const m of read(f).matchAll(/uiIcon\('([a-z0-9-]+)'/g)) if(!have.includes(m[1])) missing.add(`${f}: ${m[1]}`); });
  const idx = fs.readFileSync(path.join(JS, '..', 'index.html'), 'utf8');
  assert.ok(!/&lt;svg/.test(idx), 'index.html içinde kaçışlı <svg var');
  assert.deepEqual([...missing], []);
});

test('Özet kategori kutuları simgeyi SVG olarak çizer, yazı olarak değil', () => {
  const ctx = vm.createContext({ console, document: stubDoc(), window: { addEventListener(){} }, addEventListener(){}, store: { read: () => null, write: () => true }, KEYS: {}, kitchenScopedKey: k => k });
  ctx.globalThis = ctx;
  ['config.js', 'kitchen-core.js', 'utils.js', 'pantry.js', 'homemeta.js'].forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
  const cats = vm.runInContext('PANTRY_CATS.concat(DNVCore.BUILTIN_GROUPS.map(g => "g:" + g.id), ["g:yok", "Bilinmeyen"])', ctx);
  vm.runInContext('homeMeta.groups.push({ id: "ozel", name: "Özel", icon: "<b>x</b>" })', ctx);
  cats.concat(['g:ozel']).forEach(c => {
    const html = vm.runInContext(`homeCatTileHtml(${JSON.stringify(c)}, 3)`, ctx);
    assert.ok(!html.includes('&lt;svg'), `${c}: simge yazı olarak basılmış`);
    if(c !== 'g:ozel') assert.ok(html.includes('<svg class="ui-ic"'), `${c}: simge yok`);
    else assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b>x'), 'kullanıcı simgesi kaçışlanmalı');
  });
});

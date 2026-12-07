/* Sürüm ve dosya tutarlılığı: README, config.js, sw.js, Worker, index.json, önyükleme listesi aynı sürümü/gerçeği göstermeli. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const appVersion = R('js/config.js').match(/APP_VERSION\s*=\s*'(v\d+)'/)[1];

test('sürüm: config.js = sw.js = Worker = README başlığı', () => {
  assert.equal(R('sw.js').match(/const VERSION = 'dnv-(v\d+)'/)[1], appVersion);
  assert.equal(R('cloudflare/worker.js').match(/const VERSION = '(v\d+)'/)[1], appVersion);
  assert.match(R('README.md').split('\n')[0], new RegExp(`\\(${appVersion}\\)`));
  assert.equal(JSON.parse(R('js/kitchen-core.js').match(/SCHEMA_VERSION\s*=\s*(\d+)/)[1]) >= 1, true);
});

test('sw.js önyükleme listesi: tüm js, tarif ve temel dosyalar var; listedeki her dosya diskte mevcut', () => {
  const core = R('sw.js').match(/const CORE = \[([\s\S]*?)\];/)[1].match(/"([^"]+)"/g).map(s => s.slice(1, -1));
  for (const f of core) if (f !== './') assert.ok(fs.existsSync(path.join(__dirname, '..', f)), 'diskte yok: ' + f);
  for (const f of fs.readdirSync(path.join(__dirname, '../js'))) assert.ok(core.includes('js/' + f), 'önyüklemede yok: js/' + f);
  for (const f of fs.readdirSync(path.join(__dirname, '../data/recipes'))) assert.ok(core.includes('data/recipes/' + f), 'önyüklemede yok: ' + f);
});

test('index.html: her js dosyası <script> ile yükleniyor (kitchen-core, utils\'ten önce)', () => {
  const html = R('index.html');
  const loaded = [...html.matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
  for (const f of fs.readdirSync(path.join(__dirname, '../js'))) assert.ok(loaded.includes('js/' + f), 'yüklenmiyor: ' + f);
  assert.ok(loaded.indexOf('js/kitchen-core.js') < loaded.indexOf('js/utils.js'));
  assert.ok(loaded.indexOf('js/api.js') < loaded.indexOf('js/auth.js'));
});

test('data/index.json: her tarif dosyası listede, sayılar gerçek, kimlikler tekil, kategoriler geçerli', () => {
  const idx = JSON.parse(R('data/index.json'));
  const cats = [...R('js/config.js').match(/const CATS = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const files = fs.readdirSync(path.join(__dirname, '../data/recipes'));
  assert.deepEqual(idx.files.map(f => f.file).sort(), files.sort(), 'index.json ile klasör uyuşmuyor');
  const ids = []; let total = 0;
  for (const f of idx.files) {
    const arr = JSON.parse(R('data/recipes/' + f.file));
    assert.equal(arr.length, f.count, f.file + ' sayısı'); total += arr.length;
    for (const r of arr) { ids.push(r.id); assert.ok(cats.includes(r.cat), `${r.id}: geçersiz kategori ${r.cat}`); assert.ok(r.servings >= 1 && r.ingredients.length, r.id); }
  }
  assert.equal(idx.total, total);
  assert.equal(new Set(ids).size, ids.length, 'yinelenen tarif kimliği');
});

test('istemci kodunda gizli anahtar yok', () => {
  for (const f of fs.readdirSync(path.join(__dirname, '../js'))) {
    const src = R('js/' + f);
    assert.ok(!/re_[A-Za-z0-9]{20,}/.test(src) && !/RESEND_API_KEY|SERVER_SECRET/.test(src), f + ' gizli anahtar içeriyor olabilir');
  }
});

test('x-user-id benzeri başlıkla kimlik doğrulama Worker\'da yok', () => {
  assert.ok(!/x-user-id/i.test(R('cloudflare/worker.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
});

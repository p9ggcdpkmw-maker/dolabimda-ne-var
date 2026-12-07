/* v22: barkodla evde kayıtlı ürün + Özet "Bunları önce tüket" — gerçek Chromium. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8087, APP = `http://localhost:${PORT}/index.html`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  await page.goto(APP); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0);
  const ev = f => page.evaluate(f);

  console.log('\n[barkod: evde kayıtlı ürün]');
  await ev(() => { const it = addPantry('Pınar Süt', { unit: 'lt', qty: 1, storage: 'fridge', barcode: '8690000000012', brand: 'Pınar' }); });
  const r = await ev(async () => { const x = await lookupBarcode('8690000000012'); return { f: x.found, s: x.source, n: x.name, b: x.brand, own: x.ownItem }; });
  ok('barkod daha önce kayıtlı ürünse ağsız bulunur', r.f && r.s === 'Evinizde kayıtlı' && r.n === 'Pınar Süt' && r.b === 'Pınar' && r.own, r);
  const bad = await ev(async () => (await lookupBarcode('1234567890123')).error || '');
  ok('hatalı kontrol hanesi hâlâ reddediliyor', /hatalı/.test(bad), bad);
  await ev(() => addPantry('Pınar Süt', { mode: 'merge_existing', unit: 'lt', qty: 1, barcode: '5901234123457', brand: 'Başka' }));
  ok('var olan barkod/marka ezilmiyor', await ev(() => { const p = pantry.find(x => x.name === 'Pınar Süt'); return p.barcode === '8690000000012' && p.brand === 'Pınar' && p.qty === 2; }));
  await ev(() => addPantry('Yoğurt', { unit: 'kg', qty: 1, storage: 'fridge' }));
  await ev(() => { const y = pantry.find(x => x.name === 'Yoğurt'); y.batches[0].expiryDate = new Date(Date.now() + 864e5).toISOString().slice(0, 10); y.batches[0].dateType = 'SKT'; savePantry(); });
  await ev(() => addPantry('Mercimek', { unit: 'kg', qty: 1, storage: 'pantry' }));
  await ev(() => { addPantry('Soğan', { unit: 'kg', qty: 1 }); addPantry('Havuç', { unit: 'kg', qty: 1 }); syncFridge(); renderPantry(); });
  await sleep(250);
  const c = await ev(() => [...document.querySelectorAll('.hv-recipe')].map(b => b.textContent));
  ok('Özet: SKT yaklaşan ürünle yapılabilen tarif önerisi çıkıyor ve ürünü anıyor', c.length > 0 && c.every(t => /yoğurt/i.test(t)), c);
  await ev(() => { switchTab('home'); });
  await page.click('.hv-recipe >> nth=0'); await sleep(300);
  ok('tarife tıklayınca tarif penceresi açılıyor', await ev(() => document.querySelector('#recipeModal').classList.contains('show')));
  ok('sayfa hatası yok', errs.length === 0, errs);
  await browser.close(); srv.kill();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})();

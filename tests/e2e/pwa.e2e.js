/* PWA / Service Worker testi: GERÇEK sunucu kapatılarak çevrimdışı açılış.
 * Bu test kendi statik sunucusunu başlatır (port 8081) ve test sırasında KAPATIR → tarayıcı yalnızca Service Worker önbelleğinden açılabilir. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8081, APP = `http://localhost:${PORT}/`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const ctx = await browser.newContext(); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  // eski sürüm önbelleği (v17) önceden var: yeni SW etkinleşince silinmeli
  await page.goto(APP); await page.evaluate(() => caches.open('dnv-v17').then(c => c.put('/x', new Response('old'))));
  await page.evaluate(() => navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))));
  await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller || false, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  console.log('\n[Service Worker]');
  const info = await page.evaluate(async () => ({ keys: await caches.keys(), ver: APP_VERSION }));
  ok('önbellek adı dnv-v22 ve uygulama sürümüyle aynı', info.keys.includes('dnv-v22') && info.ver === 'v22', info);
  ok('eski sürüm önbelleği (dnv-v17) temizlendi', !info.keys.includes('dnv-v17'), info.keys);
  const core = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const CORE = \[([\s\S]*?)\];/)[1].match(/"([^"]+)"/g).map(s => s.slice(1, -1));
  const cached = await page.evaluate(async () => (await (await caches.open('dnv-v22')).keys()).map(r => new URL(r.url).pathname));
  const missing = core.filter(f => !cached.includes('/' + (f === './' ? '' : f)));
  ok(`önyükleme listesi eksiksiz önbellekte (${core.length} dosya)`, missing.length === 0, missing);
  const diskJs = fs.readdirSync(path.join(ROOT, 'js')).map(f => 'js/' + f), diskRec = fs.readdirSync(path.join(ROOT, 'data/recipes')).map(f => 'data/recipes/' + f);
  const diskCss = fs.readdirSync(path.join(ROOT, 'css')).map(f => 'css/' + f);
  ok('diskteki TÜM js, css ve tarif dosyaları önyükleme listesinde', [...diskJs, ...diskCss, ...diskRec].every(f => core.includes(f)), [...diskJs, ...diskCss, ...diskRec].filter(f => !core.includes(f)));

  console.log('\n[Çevrimdışı açılış (sunucu gerçekten kapalı)]');
  await page.evaluate(() => { addPantry('Çevrimdışı Test Ürünü', { qty:3, unit:'adet', storage:'pantry' }); });
  srv.kill('SIGKILL'); await sleep(800);
  let reachable = true; try { await fetch(APP, { signal: AbortSignal.timeout(1500) }); } catch (e) { reachable = false; }
  ok('sunucu gerçekten erişilemez', !reachable);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof pantry !== 'undefined' && baseFoods.length > 0, null, { timeout: 15000 });
  ok('çevrimdışı açıldı, 311 tarif yüklendi', (await page.evaluate(() => baseFoods.length)) === 311);
  ok('çevrimdışı: eklenen stok duruyor', await page.evaluate(() => pantry.some(p => p.name === 'Çevrimdışı Test Ürünü' && p.qty === 3)));
  await page.evaluate(() => { const p = pantry.find(x => x.name === 'Çevrimdışı Test Ürünü'); setQty(p.id, 5); addShop('Test Alışveriş'); });
  await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length);
  ok('çevrimdışı stok ve alışveriş değişikliği kalıcı', await page.evaluate(() => pantry.find(p => p.name === 'Çevrimdışı Test Ürünü').qty === 5 && shop.some(s => s.name === 'Test Alışveriş')));
  ok('çevrimdışı: tarif listesi çiziliyor', (await page.evaluate(() => document.querySelectorAll('#rList > *').length)) > 0);
  ok('JS hatası yok', errs.length === 0, errs);

  console.log('\n[Eski JS sunulmuyor: dosya sunucuda değişince çevrimiçi yeniden açılışta YENİSİ gelir]');
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'dnvsite-'));
  fs.cpSync(ROOT, tmp, { recursive: true, filter: s => !/node_modules|\.git(\/|$)|\.wrangler/.test(s) });
  const srv2 = spawn('python3', ['-m', 'http.server', '8082', '--directory', tmp], { stdio: 'ignore' }); await sleep(1200);
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto('http://localhost:8082/'); await p2.waitForFunction(() => navigator.serviceWorker.controller || false, null, { timeout: 15000 }).catch(() => {});
  await p2.evaluate(() => navigator.serviceWorker.ready); await p2.reload(); await p2.waitForFunction(() => !!navigator.serviceWorker.controller);
  ok('1. yükleme: probe yok', (await p2.evaluate(() => window.__probe)) === undefined);
  fs.appendFileSync(path.join(tmp, 'js/config.js'), "\nwindow.__probe = 'yeni-surum';\n");
  await p2.reload(); await p2.waitForFunction(() => typeof pantry !== 'undefined');
  ok('sunucudaki değişiklik SW önbelleğinden eski dosya yerine hemen görünüyor', (await p2.evaluate(() => window.__probe)) === 'yeni-surum');
  srv2.kill('SIGKILL');
  await browser.close();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

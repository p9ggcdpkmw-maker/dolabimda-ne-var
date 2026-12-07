/* v22 prototip: Özet / Envanter / Ürün detayı — gerçek uygulama kodu, gerçek veri yolu (addPantry vb.).
 * Ekran görüntüleri SHOTS klasörüne yazılır. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8083, APP = `http://localhost:${PORT}/index.html`;
const SHOTS = process.env.SHOTS || '';
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const errs = [];
  const open = async (vp, opts = {}) => {
    const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(APP); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0, null, { timeout: 15000 });
    await page.evaluate(() => {
      const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      const a = addPantry('Süt', { unit:'lt', qty:2, storage:'fridge' }); setBatchExp(a, d(2));
      addPantry('Yumurta', { unit:'adet', qty:10, storage:'fridge' });
      const b = addPantry('Tavuk göğsü', { unit:'kg', qty:1, storage:'fridge' }); setBatchExp(b, d(-1));
      addPantry('Mercimek', { unit:'kg', qty:0.2, storage:'pantry' });
      addPantry('Domates', { unit:'kg', qty:1.5, storage:'fridge' });
      function setBatchExp(it, date){ if(it && it.batches && it.batches[0]) it.batches[0].expiryDate = date; savePantry(); }
      renderPantry(); renderShop();
    });
    return { ctx, page };
  };
  for (const [label, vp, o] of [['mobil', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }], ['masaustu', { width: 1280, height: 800 }, {}]]) {
    console.log(`\n[${label}]`);
    const { ctx, page } = await open(vp, o);
    const before = await page.evaluate(() => JSON.stringify(pantry.map(p => [p.id, p.name, p.qty])));
    const h = await page.evaluate(() => ({ stats: document.querySelectorAll('.hv-stat').length, exp: document.querySelectorAll('.hv-exp').length, cats: document.querySelectorAll('.hv-cat').length, ov: document.documentElement.scrollWidth > innerWidth, names: [...document.querySelectorAll('.hv-exp b')].map(x => x.textContent) }));
    ok('özet: 4 sayaç, gerçek veriden SKT kartları + kategori kutuları', h.stats === 4 && h.exp >= 2 && h.cats >= 3, h);
    ok('özet: SKT kartları yalnızca gerçek ürünler', h.names.every(n => ['Süt', 'Tavuk göğsü'].includes(n)), h.names);
    ok('özet: yatay taşma yok', !h.ov);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}-ozet.png`, fullPage: false });
    await page.evaluate(() => switchTab('fridge')); await sleep(250);
    const inv = await page.evaluate(() => ({ tiles: document.querySelectorAll('#pantryList .p-tile').length, rows: document.querySelectorAll('#pantryList .p-row').length, ov: document.documentElement.scrollWidth > innerWidth, minBtn: Math.min(...[...document.querySelectorAll('#pantryList .p-ctl button')].map(b => Math.min(b.offsetWidth, b.offsetHeight))) }));
    ok('envanter: her satırda ürün kutucuğu', inv.tiles === inv.rows && inv.rows === 5, inv);
    ok('envanter: yatay taşma yok', !inv.ov);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}-envanter.png`, fullPage: false });
    const sum0 = await page.evaluate(() => pantry.reduce((t, p) => t + p.qty, 0));
    await page.click('#pantryList [data-pinc] >> nth=0'); await sleep(150);
    const sum1 = await page.evaluate(() => pantry.reduce((t, p) => t + p.qty, 0));
    ok('stok +: mevcut buton çalışıyor', sum1 > sum0, [sum0, sum1]);
    await page.click('#pantryList [data-pdec] >> nth=0'); await sleep(150);
    ok('stok −: mevcut buton çalışıyor', (await page.evaluate(() => pantry.reduce((t, p) => t + p.qty, 0))) === sum0);
    await page.click('#pantryList [data-pedit] >> nth=0'); await sleep(250);
    const det = await page.evaluate(() => ({ hero: !!document.querySelector('#itemDetailBody .d-hero'), batch: document.querySelectorAll('#itemDetailBody .batch-edit-row').length, ov: document.documentElement.scrollWidth > innerWidth }));
    ok('detay: üst kart + mevcut parti düzenleyici korunuyor', det.hero && det.batch >= 0 && !det.ov, det);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${label}-detay.png`, fullPage: false });
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const m = document.querySelector('#itemDetailModal, .modal.open'); });
    ok('veri: ekranları gezmek stok kimliklerini bozmadı', (await page.evaluate(() => JSON.stringify(pantry.map(p => [p.id, p.name])))) === JSON.stringify(JSON.parse(before).map(x => [x[0], x[1]])));
    // --- kalan ekranlar ---
    await page.evaluate(() => { addShop('Zeytinyağı'); renderShop(); });
    for (const v of ['shop', 'recipes', 'menu', 'saved', 'home']) {
      await page.evaluate(v => switchTab(v), v); await sleep(250);
      const r = await page.evaluate(v => ({ ov: document.documentElement.scrollWidth > innerWidth, vis: getComputedStyle(document.getElementById('view-' + v)).display !== 'none' }), v);
      ok(`${v}: görünür, yatay taşma yok`, r.vis && !r.ov, r);
    }
    await page.evaluate(() => switchTab('shop')); await sleep(200);
    ok('alışveriş: satırlarda kategori kutucuğu', await page.evaluate(() => { const r = document.querySelectorAll('#shopList .s-row'); return r.length > 0 && [...r].every(x => x.querySelector('.p-tile')); }));
    ok('alışveriş: silme düğmesi ≥44px', await page.evaluate(() => { const b = document.querySelector('#shopList [data-sdel]'); return b.offsetWidth >= 44 && b.offsetHeight >= 44; }));
    for (const [n, fn] of [['mutfak', 'openKitchenModal()'], ['giriş', 'openAuthModal()'], ['barkod', 'openBarcodeModal()'], ['fiş', 'openReceiptModal()'], ['senkron', 'openSyncModal()']]) {
      await page.evaluate(fn); await sleep(350);
      const m = await page.evaluate(() => { const o = document.querySelector('.modal.open, .modal.show') || [...document.querySelectorAll('.modal')].find(x => getComputedStyle(x).display !== 'none'); if (!o) return null; const c = o.querySelector('.modal-content').getBoundingClientRect(); const x = o.querySelector('.modal-close'); return { w: Math.round(c.width), iw: innerWidth, close: Math.min(x.offsetWidth, x.offsetHeight), ov: document.documentElement.scrollWidth > innerWidth }; });
      ok(`${n} penceresi: sığıyor, kapatma ≥44px`, !!m && m.w <= m.iw && m.close >= 44 && !m.ov, m);
      await page.evaluate(() => document.querySelectorAll('.modal').forEach(x => x.classList.remove('open', 'show')));
    }
    await ctx.close();
  }
  ok('konsol/sayfa hatası yok', errs.length === 0, errs);
  await browser.close(); srv.kill();
  console.log(`\n${pass} geçti, ${fail} kaldı`); process.exit(fail ? 1 : 0);
})();

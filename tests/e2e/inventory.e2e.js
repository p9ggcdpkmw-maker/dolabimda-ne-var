/* v22 F3: ev kategorisi/konumu — gerçek Chromium, gerçek uygulama kodu. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8086, APP = `http://localhost:${PORT}/index.html`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto(APP); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0);
  const ev = f => page.evaluate(f);

  console.log('\n[kategori önerisi]');
  const g = await ev(() => ['Bulaşık deterjanı', 'Şampuan', 'Diş macunu', 'Kedi maması', 'Tuvalet kağıdı', 'Çamaşır suyu', 'Tuz', 'Krema', 'Süt', 'Dana kıyma', 'Mama'].map(guessGroup));
  ok('öneri: temizlik/kişisel/evcil/banyo doğru, gıdalar mutfakta kalıyor', JSON.stringify(g) === JSON.stringify(['temizlik', 'kisisel', 'kisisel', 'evcil', 'banyo', 'temizlik', 'mutfak', 'mutfak', 'mutfak', 'mutfak', 'mutfak']), g);

  console.log('\n[ekleme formu]');
  await ev(() => switchTab('fridge'));
  await page.fill('#pName', 'Bulaşık deterjanı'); await page.selectOption('#pUnit', 'adet'); await page.click('#pAddBtn'); await sleep(200);
  await page.fill('#pName', 'Tuz'); await page.selectOption('#pUnit', 'paket'); await page.click('#pAddBtn'); await page.click('#varBody [data-vname=""]'); await sleep(200);
  const items = await ev(() => pantry.map(p => ({ n: p.name, g: p.group, loc: p.locId, st: p.storage, dt: p.dateType, pol: p.expiryPolicy })));
  const det = items.find(i => i.n === 'Bulaşık deterjanı'), tuz = items.find(i => i.n === 'Tuz');
  ok('deterjan otomatik "temizlik", SKT zorunlu değil (dateType NONE)', det && det.g === 'temizlik' && det.dt === 'NONE' && det.pol === 'optional', det);
  ok('tuz "mutfak" kalıyor', tuz && tuz.g === 'mutfak', tuz);
  ok('tarif eşleşmesi yalnızca mutfak ürünlerini görüyor', await ev(() => fridge.includes('Tuz') && !fridge.includes('Bulaşık deterjanı')), await ev(() => fridge));
  ok('kategori sekmeleri: Tümü 2, Mutfak 1, Temizlik 1', await ev(() => { const t = [...document.querySelectorAll('#groupTabs [data-gtab]')].map(b => b.dataset.gtab + ':' + b.querySelector('small').textContent); return ['all:2', 'mutfak:1', 'temizlik:1'].every(x => t.includes(x)); }));
  await page.click('#groupTabs [data-gtab="temizlik"]'); await sleep(150);
  ok('Temizlik sekmesi yalnızca deterjanı listeliyor', await ev(() => { const r = [...document.querySelectorAll('#pantryList .p-row b')].map(b => b.textContent); return r.length === 1 && r[0] === 'Bulaşık deterjanı'; }));
  await page.click('#groupTabs [data-gtab="all"]');

  console.log('\n[kullanıcı kategorisi/konumu]');
  await page.click('#metaBtn'); await sleep(200);
  await page.fill('#mgName', 'Garaj'); await page.fill('#mgIcon', '🔧'); await page.click('#mgAdd'); await sleep(200);
  await page.fill('#mlName', 'Üst dolap'); await page.click('#mlAdd'); await sleep(200);
  const meta = await ev(() => JSON.parse(JSON.stringify(homeMeta)));
  ok('kategori ve konum eklendi', meta.groups.length === 1 && meta.groups[0].name === 'Garaj' && meta.locations.length === 1, meta);
  ok('yinelenen ad reddedilir (yerleşik "Temizlik")', await (async () => { await page.fill('#mgName', 'temizlik'); await page.click('#mgAdd'); await sleep(100); return (await ev(() => homeMeta.groups.length)) === 1; })());
  await ev(() => closeModal('metaModal'));
  const gid = meta.groups[0].id, lid = meta.locations[0].id;
  await ev(() => openItemDetailModal(pantry.find(p => p.name === 'Tuz').id)); await sleep(200);
  await page.selectOption('#idGroup', gid); await page.selectOption('#idStorage', lid);
  await page.fill('#idBrand', 'Marka X'); await page.fill('#idBarcode', '869-0000-000017'); await page.fill('#idNotes', 'Üst raf'); await page.click('#idSaveBtn'); await sleep(250);
  const t2 = await ev(() => pantry.find(p => p.name === 'Tuz'));
  ok('detayda kategori/konum/marka/barkod/not kaydedildi', t2.group === gid && t2.locId === lid && t2.storage === 'fridge' && t2.brand === 'Marka X' && t2.barcode === '8690000000017' && t2.notes === 'Üst raf', t2);
  ok('özel kategoriye taşınan ürün tarif eşleşmesinden çıktı', await ev(() => !fridge.includes('Tuz')));
  ok('satırda özel konum adı görünüyor', await ev(() => document.querySelector('#pantryList').textContent.includes('Üst dolap')));

  console.log('\n[kalıcılık: yeniden açılış]');
  await page.reload(); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length === 2);
  const r = await ev(() => ({ g: homeMeta.groups.map(x => x.name), l: homeMeta.locations.map(x => x.name), t: pantry.find(p => p.name === 'Tuz') }));
  ok('kategori/konum ve ürün alanları yeniden açılışta duruyor', r.g[0] === 'Garaj' && r.l[0] === 'Üst dolap' && r.t.group === gid && r.t.locId === lid && r.t.barcode === '8690000000017', r);

  console.log('\n[silme güvenliği: ürün kaybolmaz]');
  await ev(() => openMetaModal()); await sleep(200);
  await page.click(`[data-mdel="${gid}"]`); await sleep(150);
  await page.click(`[data-mdel="${lid}"]`); await sleep(150);
  const a = await ev(() => ({ n: pantry.length, t: pantry.find(p => p.name === 'Tuz'), g: homeMeta.groups.length, l: homeMeta.locations.length }));
  ok('kategori+konum silindi, 2 ürün de duruyor; Tuz → diger / eski saklama alanı', a.n === 2 && a.g === 0 && a.l === 0 && a.t.group === 'diger' && a.t.locId === a.t.storage, a);

  console.log('\n[eşitleme farkı]');
  ok('meta + ürün alanları işlem kuyruğuna çevrilebiliyor (diffStates)', await ev(() => { const a = DNVCore.normalizeState({ items: pantry.slice(0, 0) }); const b = DNVCore.normalizeState({ items: pantry, meta: { groups: [{ id: 'c-z', name: 'Z' }], locations: [] } }); return DNVCore.diffStates(a, b).some(o => o.type === 'meta.group.set'); }));

  console.log('\n[mobil 390]');
  await ctx.close();
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const p2 = await c2.newPage(); p2.on('pageerror', e => errs.push(e.message)); p2.on('dialog', d => d.accept());
  await p2.goto(APP); await p2.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0);
  await p2.evaluate(() => { addPantry('Şampuan', { unit: 'adet', qty: 1 }); switchTab('fridge'); });
  await sleep(300);
  ok('mobil: yatay taşma yok, ekleme formu sığıyor', await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p2.evaluate(() => openMetaModal()); await sleep(250);
  ok('mobil: yönetim penceresi sığıyor, kapatma ≥44px', await p2.evaluate(() => { const c = document.querySelector('#metaModal .modal-content').getBoundingClientRect(), x = document.querySelector('#metaClose'); return c.width <= innerWidth && x.offsetWidth >= 44 && x.offsetHeight >= 44 && document.documentElement.scrollWidth <= innerWidth; }));
  await c2.close();

  ok('sayfa hatası yok', errs.length === 0, errs);
  await browser.close(); srv.kill();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})();

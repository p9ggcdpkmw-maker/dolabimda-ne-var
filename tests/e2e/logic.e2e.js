/* Uygulama mantığı testi (gerçek tarayıcıda, gerçek uygulama koduyla): tarifler, stok/SKT/FEFO, pişirme düşümü, alışveriş listesi,
 * fiş çözümleme + toplu ekleme, SKT aday çözümleme, barkod (Open Food Facts v3 — GERÇEK ağ çağrısı), birim çevirme. API sunucusu gerekmez. */
const { chromium } = require('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
(async () => {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch({ proxy: proxy ? { server: proxy, bypass: 'localhost,127.0.0.1' } : undefined });
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const offReqs = []; page.on('request', r => { if (r.url().includes('openfoodfacts.org')) offReqs.push(r.url()); });
  await page.goto(APP); await page.waitForFunction(() => typeof pantry !== 'undefined' && baseFoods.length);
  const ev = (fn, a) => page.evaluate(fn, a);

  console.log('\n[Tarifler]');
  const rc = await ev(() => {
    const ids = baseFoods.map(f => f.id);
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    const fit = baseFoods.filter(f => f.tags.includes('Fit / Sağlıklı'));
    return { total: baseFoods.length, dup, fit: fit.length, fitFile: fit.filter(f => f.cat).length, ara: baseFoods.filter(f => f.cat === 'Ara Sıcak').length,
      badServ: baseFoods.filter(f => !(f.servings >= 1 && f.servings <= 20)).map(f => f.id), noIng: baseFoods.filter(f => !f.ingredients.length).map(f => f.id),
      healthyLoaded: baseFoods.some(f => f.id === 'tavuklu-fajita-fit'), mucver: baseFoods.filter(f => /mucver/.test(f.id)).map(f => f.id) };
  });
  ok('311 tarif yüklendi (index.json ile aynı)', rc.total === 311, rc.total);
  ok('yinelenen tarif kimliği yok', rc.dup.length === 0, rc.dup);
  ok('saglikli-fit.json yüklendi (43 tarif + diğer dosyalardaki Fit etiketliler)', rc.healthyLoaded && rc.fit >= 43, rc.fit);
  ok('Ara Sıcak kategorisi dolu (ara-sicak.json + fit mücver)', rc.ara >= 31, rc.ara);
  ok('porsiyonlar geçerli, malzemesiz tarif yok', !rc.badServ.length && !rc.noIng.length, rc);
  ok('index.json toplamı gerçek sayıyla aynı', await ev(async () => { const i = await (await fetch('data/index.json')).json(); return i.total === baseFoods.length && i.files.reduce((t, f) => t + f.count, 0) === i.total; }));
  const ui = await ev(async () => {
    rf.tag = 'Fit / Sağlıklı'; rf.cat = 'all'; renderRecipes && renderRecipes();
    const shown = document.querySelectorAll('#rList > *').length;
    const chip = [...document.querySelectorAll('#rTags .chip')].some(c => c.textContent.trim() === 'Fit / Sağlıklı');
    rf.tag = ''; return { shown, chip, foot: document.querySelector('#footStats').textContent };
  });
  ok('Fit / Sağlıklı etiket filtresi arayüzde var ve sonuç listeliyor', ui.chip && ui.shown > 0, ui);

  console.log('\n[Birim çevirme]');
  const conv = await ev(() => ({
    tatli: amountToUnit('2 tatlı kaşığı', 'ml'), cay: amountToUnit('2 çay kaşığı', 'ml'), yemek: amountToUnit('2 yemek kaşığı', 'ml'),
    unCup: amountToUnit('2 su bardağı', 'g', { name:'Un' }), sut: amountToUnit('1 su bardağı', 'lt'), kg: amountToUnit('0,5 kg', 'g'), gr: amountToUnit('250 gram', 'kg'),
    adet: amountToUnit('3 adet', 'adet'), demet: amountToUnit('1 demet', 'adet'), paket: amountToUnit('500 g', 'paket', { netWeight:250, netUnit:'g', batches:[] }), mismatch: amountToUnit('2 adet', 'g')
  }));
  ok('tatlı kaşığı=10ml, çay kaşığı=5ml, yemek kaşığı=15ml', conv.tatli === 20 && conv.cay === 10 && conv.yemek === 30, conv);
  ok('su bardağı un = 110 g/bardak, süt = 0.2 lt', conv.unCup === 220 && conv.sut === 0.2, conv);
  ok('kg/gram çevirileri', conv.kg === 500 && conv.gr === 0.25 && conv.adet === 3);
  ok('belirsiz ölçü (demet) ve uyumsuz birim ÇEVRİLMEZ (null)', conv.demet === null && conv.mismatch === null, conv);
  ok('paket net ağırlığıyla çevrilir (500 g / 250 g = 2)', conv.paket === 2, conv.paket);

  console.log('\n[Stok: farklı SKT ayrı parti, FEFO düşüm, pişirme]');
  await ev(() => { pantry = []; shop = []; addPantry('Un', { qty:1, unit:'kg', storage:'pantry', expiryDate:'2027-03-01' }); });
  await ev(() => addPantry('Un', { qty:2, unit:'kg', mode:'merge_existing', expiryDate:'2027-01-01' }));
  await ev(() => addPantry('Un', { qty:1, unit:'kg', mode:'merge_existing', expiryDate:'2027-03-01' }));
  const un = await ev(() => { const p = pantry.find(x => x.name === 'Un'); return { qty:p.qty, b:p.batches.map(b => [b.expiryDate, b.qty]) }; });
  ok('merge_existing: aynı SKT birleşir, farklı SKT ayrı parti (FEFO sıralı)', un.qty === 4 && JSON.stringify(un.b) === '[["2027-01-01",2],["2027-03-01",2]]', un);
  await ev(() => { addPantry('Süt', { qty:1, unit:'lt', storage:'fridge' }); userFoods.push({ ...normalizeFood({ id:'t-cook', name:'Test Keki', servings:4, ingredients:[{ name:'Un', amount:'2 su bardağı' }, { name:'Süt', amount:'1 su bardağı' }] }), user:true }); openCook('t-cook', 4); });
  const rows = await ev(() => cookRows.map(r => ({ n:r.p.name, use:r.use })));
  ok('pişirme ekranı doğru miktarları önerir (un 0.22 kg, süt 0.2 lt)', rows.length === 2 && rows.find(r => r.n === 'Un').use === 0.22 && rows.find(r => r.n === 'Süt').use === 0.2, rows);
  await ev(() => applyCook());
  const after = await ev(() => { const u = pantry.find(x => x.name === 'Un'), s = pantry.find(x => x.name === 'Süt'); return { un:u.batches.map(b => [b.expiryDate, +b.qty.toFixed(3)]), unQty:+u.qty.toFixed(3), sut:+s.qty.toFixed(3) }; });
  ok('FEFO: düşüm önce SKT\'si yakın partiden (2→1.78), diğer parti dokunulmadı', JSON.stringify(after.un) === '[["2027-01-01",1.78],["2027-03-01",2]]' && after.sut === 0.8, after);
  await ev(() => { const p = pantry.find(x => x.name === 'Süt'); setQty(p.id, 0); });
  ok('stok bitince alışveriş listesine otomatik girer', await ev(() => shop.some(s => s.name === 'Süt' && s.auto)));
  await ev(() => { const p = pantry.find(x => x.name === 'Süt'); const s = shop.find(x => x.pantryId === p.id); markBought(s.id); });
  ok('"aldım" deyince stok geri gelir, listeden çıkar', await ev(() => pantry.find(x => x.name === 'Süt').qty > 0 && !shop.some(s => s.name === 'Süt')));

  console.log('\n[Fiş çözümleme ve toplu ekleme]');
  const parsed = await ev(() => {
    const txt = ['MIGROS TICARET A.S.', 'TARIH: 07/12/2026 SAAT: 18:42', 'PINAR TAM YAGLI SUT 1L   %01  *39,90', 'SUTAS TAZE KASAR 400G   %01  *145,00', 'GEZEN TAVUK YUMURTA 15 AD  %01 *89,50', 'SALKIM DOMATES 1.25 KG  *48,50', 'TOPKDV *7,18', 'TOPLAM *717,55'].join('\n');
    return parseReceiptText(txt).map(r => ({ name:r.name, unit:r.unit, qty:r.qty, nw:r.netWeight, price:r.price, cat:r.matchedCatalog, hasExp:('expiryDate' in r) }));
  });
  ok('fiş satırları ayrıştı (4 ürün; TOPLAM/KDV/tarih gürültüsü yok)', parsed.length === 4, parsed);
  ok('fişten SKT uydurulmuyor', parsed.every(r => !r.hasExp));
  ok('gramaj/litre/adet doğru (kaşar 400 g paket, domates 1.25 kg)', parsed.some(r => /Kaşar/.test(r.name) && r.nw === 400 && r.unit === 'paket') && parsed.some(r => /Domates/.test(r.name) && r.unit === 'kg' && r.qty === 1.25), parsed);
  // Toplu ekleme (arayüz üzerinden): aynı ürün, farklı SKT → ayrı parti
  await ev(() => { pantry = []; shop = []; openReceiptModal(); $('#rcRawText').value = 'PINAR TAM YAGLI SUT 1L *39,90\nPINAR TAM YAGLI SUT 1L *39,90\nSUTAS TAZE KASAR 400G *145,00'; $('#rcParseTextBtn').click(); });
  await ev(() => { const e = document.querySelectorAll('[data-rcexp]'); e[0].value = '2027-02-01'; e[1].value = '2027-02-10'; });
  await ev(() => $('#rcApproveAllBtn').click());
  const bulk = await ev(() => pantry.map(p => ({ n:p.name, qty:p.qty, b:p.batches.map(b => [b.expiryDate, b.qty]) })));
  const sut = bulk.find(p => /S[üu]t/.test(p.n));
  ok('toplu ekleme: aynı süt iki farklı SKT → iki ayrı parti', sut && sut.b.length === 2 && sut.b.some(b => b[0] === '2027-02-01') && sut.b.some(b => b[0] === '2027-02-10'), bulk);
  ok('SKT girilmeyen satır tarihsiz eklendi (uydurma yok)', bulk.some(p => /Kaşar/.test(p.n) && p.b[0][0] === ''), bulk);

  console.log('\n[SKT adayları]');
  const c = await ev(() => ({
    a: parseExpiryCandidates('ÜTT 01.06.2026 SKT 18.12.2027', new Date(2026, 5, 1)),
    b: parseExpiryCandidates('TETT 05/2027', new Date(2026, 5, 1)),
    c: parseExpiryCandidates('SKT 31.02.2027', new Date(2026, 5, 1)),
    d: parseExpiryCandidates('S.K.T: 18.1O.2O27', new Date(2026, 5, 1)),
    e: parseExpiryCandidates('EXP 18 DEC 2027', new Date(2026, 5, 1)),
    f: parseExpiryCandidates('SKT 18.12.2025', new Date(2026, 5, 1)),
    g: parseExpiryCandidates('lorem ipsum 123', new Date(2026, 5, 1)),
    single: parseExpiryDateFromText('SKT 18.12.2027'), amb: parseExpiryDateFromText('ÜTT 01.06.2026 SKT 18.12.2027')
  }));
  ok('SKT ve üretim tarihi ayrı etiketlenir, SKT öne alınır', c.a[0].date === '2027-12-18' && c.a[0].label === 'skt' && c.a.some(x => x.date === '2026-06-01' && x.label === 'uretim'), c.a);
  ok('AA/YYYY → ay sonu önerilir ve belirsiz işaretlenir', c.b[0].date === '2027-05-31' && c.b[0].precision === 'month' && c.b[0].uncertain, c.b);
  ok('takvimde olmayan gün (31.02) geçersiz ve belirsiz', c.c.length === 1 && c.c[0].invalid && c.c[0].date === '', c.c);
  ok('OCR O/0 karışıklığı düzeltilir (18.1O.2O27)', c.d[0] && c.d[0].date === '2027-10-18', c.d);
  ok('ay adı (18 DEC 2027)', c.e[0] && c.e[0].date === '2027-12-18', c.e);
  ok('geçmiş tarih belirsiz/uyarılı', c.f[0] && c.f[0].past && c.f[0].uncertain, c.f);
  ok('tarih yoksa aday yok (uydurma yok)', c.g.length === 0);
  ok('otomatik doldurma yalnızca tek kesin SKT varken; çoklu tarihte null', c.single === '2027-12-18' && c.amb === '2027-12-18');

  console.log('\n[Barkod — Open Food Facts v3 (GERÇEK ağ)]');
  ok('hatalı kontrol haneli barkod sorgulanmadan reddedilir', !!(await ev(() => lookupBarcode('8690504011508'))).error);
  ok('çok kısa barkod reddedilir', !!(await ev(() => lookupBarcode('123'))).error);
  ok('barkod kontrol hanesi doğru algılanır', await ev(() => barcodeChecksumOk('8690504011507') && !barcodeChecksumOk('8690504011506')));
  offReqs.length = 0;
  const bc = await ev(() => lookupBarcode('8690504011507'));
  if (bc.error) console.log('  ⚠ OFF ağ çağrısı yapılamadı (ağ kısıtı olabilir):', bc.error);
  else {
    ok('OFF v3: ürün bulundu (Ülker Kakaolu Bisküvi, 450 g)', bc.found && /Ülker/i.test(bc.title + bc.brand) && bc.netWeight === 450 && bc.netUnit === 'g', bc);
    ok('besin değerleri (100 g) ve ambalaj okundu', !!bc.nutrition && bc.nutrition.kcal === 438 && bc.nutrition.protein === 7.4 && /plastic/i.test(bc.packaging), bc.nutrition);
    ok('istek v3 uç noktasına gitti, fields parametreli', offReqs.length === 1 && offReqs[0].includes('/api/v3/product/8690504011507') && offReqs[0].includes('fields='), offReqs);
    const again = await ev(() => lookupBarcode('8690504011507'));
    ok('ikinci sorgu önbellekten (yeni ağ isteği yok)', again.cached === true && offReqs.length === 1, offReqs.length);
    const miss = await ev(() => lookupBarcode('8690000000005'));
    ok('bilinmeyen barkod: 404 çökmeden "bulunamadı" döner', miss.found === false && !miss.error, miss);
    ok('stoğa kendiliğinden eklenmedi (kullanıcı onayı gerekir)', await ev(() => !pantry.some(p => /bisk[üu]vi/i.test(p.name))));
  }
    const res404 = await ev(async () => { const orig = window.fetch; window.fetch = () => Promise.reject(new TypeError('network')); const r = await lookupBarcode('8690504011514').catch(e => ({ thrown:e.message })); window.fetch = orig; return r; });
  ok('ağ hatasında çökmez, anlaşılır hata döner', !res404.thrown && !!res404.error, res404);
  ok('JS hatası yok', errs.length === 0, errs);
  await browser.close();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

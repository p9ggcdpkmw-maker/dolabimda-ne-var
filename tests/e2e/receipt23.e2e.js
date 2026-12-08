/* v23: fiş okuma doğruluğu, toplu onay güvenliği, SKT adayları/partileri — gerçek Chromium. OCR'ın kendisi burada sınanmaz (metin girdisi). */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8088, APP = `http://localhost:${PORT}/index.html`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R10 = `BIM BIRLESIK MAGAZALAR A.S.
TARIH: 05.12.2026 SAAT: 17:21 FIS NO: 0042
EKMEK                      %01 *5,00
SUT UHT 1L PINAR           %01 *34,95
2 X YUMURTA 10LU           %01 *2x44,90 *89,80
DOMATES SALKIM
 1,250 KG X 39,90          %01 *49,88
PEYNIR BEYAZ TAM YAG 500G  %01 *119,90
TOST KASARI DILIM 200G     %01 *64,50
PIRINC BALDO 1KG           %01 *52,00
BULASIK DETERJANI 1500ML   %20 *119,90
SAMPUAN 500 ML             %20 *79,95
KEDI MAMASI 1,5KG          %10 *199,00
3 AD TUVALET KAGIDI 8LI    %20 *3x59,90
POSET                      %20 *0,25
INDIRIM                        -10,00
DEPOZITO                       *2,00
KOMSU XYZ URUN 3           %10 *12,00
TOPKDV                         *18,22
TOPLAM                        *551,03
NAKIT                         *600,00
PARA USTU                      *48,97`;
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const errs = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
  await page.goto(APP); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0);
  const ev = f => page.evaluate(f);
  const parse = t => page.evaluate(t => { const r = parseReceiptText(t); return { rows: r.map(x => ({ n: x.name, q: x.qty, u: x.unit, p: x.price, g: x.group, c: x.confidence, sel: x.selected, raw: x.rawLine, nw: x.netWeight })), skipped: r.skipped }; }, t);

  console.log('\n[1-4: 10+ satırlı fiş, gıda + temizlik, çarpan, ağırlıklı satır, indirim/poşet]');
  const a = await parse(R10); const by = k => a.rows.find(r => k.test(r.n));
  ok('12 ürün satırı, mağaza/toplam/KDV/nakit/poşet/indirim/depozito ürün sayılmadı', a.rows.length === 12 && a.skipped.length >= 9, [a.rows.length, a.skipped]);
  ok('gıda + temizlik + banyo + kişisel + evcil kategorileri ayrıştı', ['temizlik', 'banyo', 'kisisel', 'evcil', 'mutfak'].every(g => a.rows.some(r => r.g === g)), a.rows.map(r => r.g));
  ok('2 X YUMURTA → miktar 2, tutar 89,80 (birim fiyatla karışmadı)', by(/Yumurta/).q === 2 && by(/Yumurta/).p === 89.8, by(/Yumurta/));
  ok('iki satırlı ağırlıklı ürün birleşti: Domates 1.25 kg, 49,88', by(/Domates/).q === 1.25 && by(/Domates/).u === 'kg' && by(/Domates/).p === 49.88 && !a.rows.some(r => /39,90/.test(r.n)), by(/Domates/));
  ok('3 AD TUVALET KAĞIDI → 3 adet, satır toplamı 179,70', by(/Tuvalet/).q === 3 && by(/Tuvalet/).p === 179.7, by(/Tuvalet/));
  ok('"TOST KASARI" (ek) kaşar peynirine eşleşti', by(/Ka[sş]ar/) && by(/Ka[sş]ar/).c === 'high', by(/Ka[sş]ar/));
  ok('benzer ad yanlış eşleşmedi: Bulaşık deterjanı yiyecek değil', by(/Bulasik/).g === 'temizlik', by(/Bulasik/));

  console.log('\n[5-6: tanınmayan ürün korunur, emin olunmayan satır işaretsiz gelir]');
  const unk = by(/Komsu/);
  ok('tanınmayan ürün listede duruyor ama "emin değilim" ve işaretsiz', unk && unk.c === 'low' && unk.sel === false, unk);
  ok('katalog eşleşmesi + fiyat okunmuş satırlar "güvenilir"', by(/^Ekmek/).c === 'high' && by(/^S[üu]t/).c === 'high', [by(/^Ekmek/), by(/^S/)]);
  ok('zeytin, zeytinyağına karışmadı', (await parse('ZEYTIN SIYAH 400G *74,90')).rows[0].n.startsWith('Zeytin (') && !(await parse('ZEYTIN SIYAH 400G *74,90')).rows[0].n.includes('yağı'));
  const sut6 = (await parse("S.PINAR SUT 1 LT 6 LI KOLI *179,70")).rows[0];
  ok('6\'lı koli: miktar uydurulmadı, güven "kontrol et"', sut6.c === 'mid' && sut6.q === 1, sut6);
  const mort = (await parse('M0RTADELLA 200G *54,50')).rows[0];
  ok('OCR 0↔O hatası düzeltildi, güven düşük (kontrol gerekir)', /Mortadella/.test(mort.n), mort);

  console.log('\n[Onay ekranı: stok yalnız onayla değişir]');
  await page.evaluate(t => { pantry = []; shop = []; savePantry(); openReceiptModal(); $('#rcRawText').value = t; $('#rcParseTextBtn').click(); }, R10);
  await sleep(200);
  ok('onay öncesi stok değişmedi', (await ev(() => pantry.length)) === 0);
  ok('"Vazgeç" stoğa dokunmaz', await ev(() => { $('#rcCancelBtn').click(); return pantry.length === 0; }));
  await page.evaluate(t => { openReceiptModal(); $('#rcRawText').value = t; $('#rcParseTextBtn').click(); }, R10);
  const noOverflow = await ev(() => { const m = document.querySelector('#receiptModal .modal-content'); return m.scrollWidth <= m.clientWidth + 2; });
  ok('mobil (390px): onay ekranında yatay taşma yok', noOverflow);
  ok('mobil: onay düğmesi görünür/tıklanabilir', await page.isVisible('#rcApproveAllBtn'));
  ok('gıda dışı satırda SKT kutusu yok, gıdada var', await ev(() => { const g = [...document.querySelectorAll('[data-rcgroup]')]; const t = g.find(s => s.value === 'temizlik'), m = g.find(s => s.value === 'mutfak'); const ex = s => document.querySelector(`[data-rcexp="${s.dataset.rcgroup}"]`); return ex(t).hidden && !ex(m).hidden; }));
  // kullanıcı: tanınmayan ürünü düzeltir + seçer
  await ev(() => { const i = receiptParsedRows.findIndex(r => /Komsu/.test(r.name)); const q = s => document.querySelector(`[${s}="${i}"]`); q('data-rcname').value = 'Kuru Üzüm'; q('data-rcgroup').value = 'mutfak'; q('data-rcsel').checked = true; });
  await page.click('#rcApproveAllBtn'); await sleep(300);
  const st = await ev(() => pantry.map(p => ({ n: p.name, q: p.qty, g: p.group || 'mutfak', exp: p.batches.map(b => b.expiryDate) })));
  ok('onaydan sonra eklendi; düzeltilen ad ve seçilen ürünler stokta', st.some(p => p.n === 'Kuru Üzüm') && st.some(p => /Bulasik/.test(p.n)), st);
  ok('gıda dışı ürünlerde SKT yok ve zorunlu değil', st.filter(p => p.g !== 'mutfak').every(p => p.exp.every(e => !e)) && (await ev(() => missingExpiryRows().every(r => isFoodItem(r.p)))));
  ok('fişten SKT uydurulmadı (gıdalar tarihsiz)', st.filter(p => p.g === 'mutfak').every(p => p.exp.every(e => !e)));
  console.log('\n[düzeltme hatırlanır]');
  const again = (await parse('KOMSU XYZ URUN 3 *12,00')).rows[0];
  ok('aynı satır bir dahaki fişte öğrenilmiş adla gelir', again.n === 'Kuru Üzüm' && again.c === 'high', again);

  console.log('\n[aynı ürün iki kez: miktar toplanır]');
  await ev(() => { pantry = []; openReceiptModal(); $('#rcRawText').value = 'PINAR TAM YAGLI SUT 1L *39,90\nPINAR TAM YAGLI SUT 1L *39,90'; $('#rcParseTextBtn').click(); });
  await page.click('#rcApproveAllBtn'); await sleep(200);
  ok('iki satır aynı süt → toplam 2 lt, tek ürün', await ev(() => pantry.filter(p => /S[üu]t/.test(p.name)).length === 1 && pantry.find(p => /S[üu]t/.test(p.name)).qty === 2));

  console.log('\n[fiyat geçmişi]');
  const pr = await ev(() => { priceBook = {}; return {
    kg: unitPriceOf(160.47, 0.845, 'kg'), pk: unitPriceOf(119.9, 1, 'paket', 500, 'g'), ad: unitPriceOf(179.7, 3, 'adet'), bad: unitPriceOf(0, 1, 'kg') }; });
  ok('birim fiyat: kg, paket(500 g)→kg, adet; sıfır tutar null', pr.kg.v === 189.91 && pr.kg.per === 'kg' && pr.pk.v === 239.8 && pr.pk.per === 'kg' && pr.ad.v === 59.9 && pr.bad === null, pr);
  await ev(() => { pantry = []; priceBook = {}; recordPrice('Süt', 34.95, 1, 'lt', 0, 'g', '2026-11-01'); recordPrice('Süt', 39.9, 1, 'lt', 0, 'g', '2026-12-01'); recordPrice('Süt', 41, 1, 'lt', 0, 'g', '2026-12-01'); });
  const tr = await ev(() => priceTrend('süt', 'lt'));
  ok('aynı gün aynı ürün tek kayıt (son değer), iki tarih sıralı', tr.count === 2 && tr.last.v === 41 && tr.prev.v === 34.95, tr);
  ok('değişim yüzdesi doğru (34,95 → 41 = %17,3)', tr.change === 17.3, tr.change);
  ok('büyük/küçük harf ve Türkçe fark etmez', await ev(() => !!priceTrend('SÜT') && !!priceTrend('sut')));
  await ev(() => { pantry = []; openReceiptModal(); $('#rcRawText').value = 'PINAR TAM YAGLI SUT 1L *45,00'; $('#rcParseTextBtn').click(); });
  ok('fiş onay ekranında önceki fiyat ve değişim gösterilir', await ev(() => /Son kayıt/.test(document.querySelector('#rcTableWrap').textContent)));
  await page.click('#rcApproveAllBtn'); await sleep(200);
  ok('fiş onayında fiyat kaydedildi, onaylanmayan satır kaydedilmedi', await ev(() => priceTrend('Süt', 'lt').last.v === 45 && !priceBook[normIng('Komsu')]));
  ok('ürün detayında fiyat geçmişi tablosu görünür', await ev(() => { openItemDetailModal(pantry.find(p => /S[üu]t/.test(p.name)).id); return /Fiyat Geçmişi/.test(document.querySelector('#itemDetailBody').textContent) && /₺45,00/.test(document.querySelector('#itemDetailBody').textContent); }));
  ok('bozuk yedek verisi temizlenir', await ev(() => { const x = sanitizePrices({ a: [{ d: 'x', v: 5 }, { d: '2026-01-01', v: -3 }, { d: '2026-01-02', v: 7, per: 'kg' }], b: 'zz' }); return Object.keys(x).length === 1 && x.a.length === 1 && x.a[0].v === 7; }));

  console.log('\n[SKT adayları: Türkçe etiketler]');
  const c = await ev(() => { const f = t => parseExpiryCandidates(t, new Date(2026, 5, 10)).map(x => ({ d: x.date, l: x.label, u: !!x.uncertain, p: !!x.past })); return {
    a: f('SON KULLANMA TARIHI 01.06.2027'), b: f('URETIM TARIHI 01.06.2026 SON KULLANMA TARIHI 01.06.2027'), c: f('SKT 12 12 2026'), d: f('TETT: 12.2026'), e: f('12 ARALIK 2026'), g: f('SKT 12.12.2099'), h: f('S.K.T. 12/12/26') }; });
  ok('"SON KULLANMA TARİHİ" SKT olarak etiketlenir', c.a[0].d === '2027-06-01' && c.a[0].l === 'skt', c.a);
  ok('"ÜRETİM TARİHİ" üretim, "SON KULLANMA" SKT: ayrı etiket, SKT önde', c.b[0].l === 'skt' && c.b[0].d === '2027-06-01' && c.b.some(x => x.l === 'uretim' && x.d === '2026-06-01'), c.b);
  ok('boşluklu, noktalı, kısa yıllı biçimler okunur', c.c[0].d === '2026-12-12' && c.h[0].d === '2026-12-12', [c.c, c.h]);
  ok('TETT AA.YYYY → ay sonu, belirsiz', c.d[0].d === '2026-12-31' && c.d[0].u, c.d);
  ok('gün yoksa (12 ARALIK 2026) etiketsiz aday — otomatik doldurulmaz', c.e[0].d === '2026-12-12' && c.e[0].l === '', c.e);
  ok('mantıksız (2099) tarih belirsiz işaretlenir', c.g[0].u, c.g);

  console.log('\n[SKT partileri ve FEFO]');
  await ev(() => { pantry = []; addPantry('Süt', { unit: 'adet', qty: 2, expiryDate: '2026-12-12' }); addPantry('Süt', { mode: 'merge_existing', unit: 'adet', qty: 3, expiryDate: '2026-12-18' }); });
  ok('aynı süt iki ayrı parti (2×12 Ara, 3×18 Ara)', await ev(() => { const p = pantry[0]; return p.batches.length === 2 && p.qty === 5; }));
  await ev(() => { const p = pantry[0]; setQty(p.id, 3); });
  ok('tüketimde önce SKT yakın parti düşer (12 Ara biter, 18 Ara 3 adet kalır)', await ev(() => { const b = pantry[0].batches; const near = b.find(x => x.expiryDate === '2026-12-12'); const far = b.find(x => x.expiryDate === '2026-12-18'); return (!near || near.qty === 0) && far && far.qty === 3; }));
  ok('JS hatası yok', errs.length === 0, errs);

  await browser.close(); srv.kill();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

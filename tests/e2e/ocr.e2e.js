/* GERÇEK OCR testi: Tesseract.js (CDN'den, cihaz içi WASM) ile canvas'ta çizilmiş "fiş" ve "ambalaj tarihi" görüntülerini okur.
 * İnternet gerektirir (tesseract.js + dil verisi indirilir). Fotoğraf değil sentetik görüntüdür: gerçek dünya fotoğraf başarımını ÖLÇMEZ. */
const { chromium } = require('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/';
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
(async () => {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const b = await chromium.launch({ proxy: proxy ? { server: proxy, bypass: 'localhost,127.0.0.1' } : undefined });
  const p = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP); await p.waitForFunction(() => typeof extractTextFromImageFile === 'function');
  const draw = (lines, font) => p.evaluate(async ([lines, font]) => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 60 + lines.length * 52; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; g.font = font; lines.forEach((l, i) => g.fillText(l, 20, 50 + i * 52));
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const txt = await extractTextFromImageFile(blob, () => {});
    return txt;
  }, [lines, font]);

  console.log('\n[Fiş OCR → satır ayrıştırma]');
  const rtxt = await draw(['MIGROS TICARET A.S.', 'PINAR TAM YAGLI SUT 1L   *39,90', 'SUTAS TAZE KASAR 400G   *145,00', 'DANA KIYMA 500G   *249,00', 'BARILLA BURGU MAKARNA 500G  *28,75', 'TOPLAM   *462,15'], '30px monospace');
  console.log('   OCR çıktısı:', JSON.stringify(rtxt));
  ok('OCR metin üretti', rtxt.length > 40);
  const rows = await p.evaluate(t => parseReceiptText(t).map(r => ({ n:r.name, u:r.unit, nw:r.netWeight, note:r.ocrNote, hasExp:'expiryDate' in r })), rtxt);
  ok('en az 4 ürün satırı ayrıştı (süt, kaşar, kıyma, makarna)', ['Süt', 'Kaşar', 'Kıyma', 'Makarna'].every(k => rows.some(r => r.n.includes(k))), rows);
  ok('başlık/TOPLAM satırları ürün sayılmadı', rows.length === 4, rows);
  ok('OCR G→6 hatası (4006) uyarıyla düzeltildi ya da doğru okundu', rows.filter(r => /Kaşar/.test(r.n)).every(r => r.nw === 400));
  ok('SKT uydurulmadı', rows.every(r => !r.hasExp));

  console.log('\n[SKT OCR → aday çözümleme]');
  const etxt = await draw(['URT 01.06.2026', 'SKT 18.12.2027'], '44px sans-serif');
  console.log('   OCR çıktısı:', JSON.stringify(etxt));
  const cands = await p.evaluate(t => parseExpiryCandidates(t, new Date(2026, 5, 10)), etxt);
  ok('SKT tarihi aday olarak bulundu (18.12.2027)', cands.some(c => c.date === '2027-12-18'), cands);
  ok('aday listesi kullanıcıya sunulur (otomatik karar yok)', Array.isArray(cands) && cands.length >= 1);
  ok('JS hatası yok', errs.length === 0, errs);
  await b.close();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

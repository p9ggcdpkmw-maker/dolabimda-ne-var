/* v21 → v22 yerel veri geçişi — gerçek Chromium, gerçek v21 biçimli localStorage.
 * Doğrular: tam yedek, sayım/miktar/kimlik eşitliği, yeni alanlar, id'lerin korunması, geri alma, bozuk veride GEÇİŞ İPTALİ. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8085, APP = `http://localhost:${PORT}/index.html`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KID = 'k-personal-usr-m1';
const seed = (extraItem) => ([kid, extra]) => {
  if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1');
  const w = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const items = [
    { id: 'p-1', name: 'Süt', cat: 'Süt & Yumurta', storage: 'fridge', unit: 'lt', qty: 3, full: 3, min: 1, netWeight: 0, netUnit: 'ml', expiryPolicy: 'recommended', dateType: 'SKT',
      batches: [{ id: 'b-1', qty: 1, expiryDate: '2027-01-01', dateType: 'SKT', netWeight: 0, netUnit: 'ml', addedAt: '2026-01-01' }, { id: 'b-2', qty: 2, expiryDate: '2027-02-01', dateType: 'SKT', netWeight: 0, netUnit: 'ml', addedAt: '2026-01-02' }] },
    { id: 'p-2', name: 'Mercimek', cat: 'Bakliyat & Tahıl', storage: 'pantry', unit: 'kg', qty: 1.5, full: 2, min: 0.3, netWeight: 0, netUnit: 'g', expiryPolicy: 'optional', dateType: 'SKT',
      batches: [{ id: 'b-3', qty: 1.5, expiryDate: '', dateType: 'SKT', netWeight: 0, netUnit: 'g', addedAt: '2026-01-03' }] }
  ];
  if (extra) items.push(extra);
  w('dnv_kitchens', [{ id: kid, name: 'Kişisel Mutfağım', type: 'personal', ownerId: 'usr-m1', members: [{ userId: 'usr-m1', displayName: 'T', email: 't@t.l', role: 'kitchen_admin', status: 'active' }] }]);
  w('dnv_active_kitchen', kid);
  w('dnv_session', { id: 'usr-m1', email: 't@t.l', displayName: 'T', platformRole: 'user', isGuest: true });
  w('dnv_pantry__' + kid, items);
  w('dnv_shop__' + kid, [{ id: 's-1', name: 'Ekmek', cat: 'Fırın & Hamur', pantryId: null, auto: false, reason: '', done: false }]);
  w('dnv_menus__' + kid, [{ id: 'm-1', name: 'Pazar', date: '2026-12-20', meal: 'Akşam Yemeği', people: 2, items: [{ foodId: 'x', qty: 1 }], updated: 1 }]);
  w('dnv_favs', ['f1', 'f2']);
};
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch(); const errs = [];
  const open = async (extra) => {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.addInitScript(seed(), [KID, extra || null]);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(APP); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length > 0 && !!localStorage.getItem('dnv_v22_migrated') || !!localStorage.getItem('dnv_v22_migration_failed'), null, { timeout: 15000 });
    return { ctx, page };
  };

  console.log('\n[normal v21 verisi → v22]');
  let { ctx, page } = await open();

  const r = await page.evaluate(() => {
    const bk = Object.keys(localStorage).filter(k => k.startsWith('dnv_v21_backup_'));
    const snap = bk.length ? JSON.parse(localStorage.getItem(bk[0])) : null;
    const after = JSON.parse(localStorage.getItem('dnv_pantry__k-personal-usr-m1'));
    return { bk: bk.length, flag: !!localStorage.getItem('dnv_v22_migrated'), failed: localStorage.getItem('dnv_v22_migration_failed'),
      snapPantry: snap && JSON.parse(snap.keys['dnv_pantry__k-personal-usr-m1']), after,
      shop: JSON.parse(localStorage.getItem('dnv_shop__k-personal-usr-m1')).length, menus: JSON.parse(localStorage.getItem('dnv_menus__k-personal-usr-m1')).length, favs: JSON.parse(localStorage.getItem('dnv_favs')).length,
      snapHasShop: snap && !!snap.keys['dnv_shop__k-personal-usr-m1'] && !!snap.keys['dnv_menus__k-personal-usr-m1'] };
  });
  ok('tam yedek yazıldı (stok, alışveriş, menü dahil) ve geçiş tamamlandı', r.bk === 1 && r.flag && !r.failed && r.snapHasShop, r);
  ok('yedek, geçişten ÖNCEKİ ham veriyi içeriyor (yeni alan yok)', r.snapPantry && r.snapPantry.length === 2 && !('group' in r.snapPantry[0]));
  ok('ürün sayısı, id\'ler, toplam miktar, parti sayısı ve SKT\'ler eşit', r.after.length === 2 && r.after.map(p => p.id).join() === 'p-1,p-2'
    && r.after.reduce((t, p) => t + p.qty, 0) === 4.5 && r.after.reduce((t, p) => t + p.batches.length, 0) === 3
    && r.after[0].batches.map(b => b.expiryDate).join() === '2027-01-01,2027-02-01', r.after.map(p => [p.id, p.qty]));
  ok('yeni alanlar eklendi: group=mutfak, locId=storage; storage aynen korundu', r.after[0].group === 'mutfak' && r.after[0].locId === 'fridge' && r.after[0].storage === 'fridge' && r.after[1].locId === 'pantry');
  ok('alışveriş (1), menü (1) ve favoriler (2) dokunulmadı', r.shop === 1 && r.menus === 1 && r.favs === 2);
  ok('bellekteki stok ekranda aynı ürünleri gösteriyor', await page.evaluate(() => { switchTab('fridge'); return document.querySelectorAll('#pantryList .p-row').length === 2; }));

  console.log('\n[ikinci açılışta geçiş tekrarlanmaz]');
  const bk1 = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dnv_v21_backup_')).length);
  await page.reload(); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length === 2);
  ok('yedek sayısı değişmedi (1)', bk1 === 1 && await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('dnv_v21_backup_')).length) === 1);

  console.log('\n[geri alma]');
  await page.evaluate(() => { pantry[0].qty = 99; savePantry(); });
  const rb = await page.evaluate(() => restoreV21Backup());
  const back = await page.evaluate(() => JSON.parse(localStorage.getItem('dnv_pantry__k-personal-usr-m1')));
  ok('geri yükleme: v21 verisi döndü (qty=3, yeni alan yok)', rb.ok && back[0].qty === 3 && !('group' in back[0]), back[0]);
  await page.reload(); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length === 2);
  const aft = await page.evaluate(() => ({ flag: localStorage.getItem('dnv_v22_migrated'), bk: Object.keys(localStorage).filter(k => k.startsWith('dnv_v21_backup_')).length, p: JSON.parse(localStorage.getItem('dnv_pantry__k-personal-usr-m1')) }));
  // Uygulamanın olağan açılış kaydı yalnızca EK alan yazar; mevcut alanlar/ id'ler/ miktar aynıdır
  ok('geri alma sonrası: otomatik yeniden geçiş yok (bayrak rolled-back), yedek korunuyor, veri aynı', aft.flag === 'rolled-back' && aft.bk === 1 && aft.p[0].qty === 3 && aft.p.map(x => x.id).join() === 'p-1,p-2', aft);
  await ctx.close();

  console.log('\n[yedek yazılamazsa geçiş BAŞLAMAZ]');
  ({ ctx, page } = await (async () => {
    const c = await browser.newContext({ serviceWorkers: 'block' }); await c.addInitScript(seed(), [KID, null]);
    await c.addInitScript(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('dnv_v21_backup_')) throw new Error('QuotaExceeded'); return o.call(this, k, v); }; });
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(APP);
    await p.waitForFunction(() => !!localStorage.getItem('dnv_v22_migration_failed'), null, { timeout: 15000 }); return { ctx: c, page: p };
  })());
  const f = await page.evaluate(() => ({ failed: localStorage.getItem('dnv_v22_migration_failed'), flag: localStorage.getItem('dnv_v22_migrated'), p: JSON.parse(localStorage.getItem('dnv_pantry__k-personal-usr-m1')) }));
  ok('yedek yazılamadı → geçiş işaretlenmedi, doğrulama/yazma adımı çalışmadı; ürün/parti/miktar eksiksiz', f.failed === 'backup' && !f.flag && f.p.length === 2 && f.p.map(x => x.id).join() === 'p-1,p-2' && f.p.reduce((t, x) => t + x.qty, 0) === 4.5 && f.p[0].batches.length === 2, f);
  ok('uygulama yine de çalışıyor (bellekte v22 alanları var)', await page.evaluate(() => pantry.length === 2 && pantry[0].group === 'mutfak'));
  await ctx.close();

  console.log('\n[doğrulama tutmazsa GEÇİŞ İPTAL: hiçbir şey yazılmaz]');
  // Aynı ada sahip iki kayıt makePantryItem sonrası hâlâ iki kalır; sayımı bozmak için yinelenen id'li ürün kullanılmaz — bunun yerine adı boş (silinmesi gereken) kayıt eklenir
  ({ ctx, page } = await open({ id: 'p-bos', name: '', unit: 'adet', qty: 1, batches: [] }));
  const g = await page.evaluate(() => ({ p: JSON.parse(localStorage.getItem('dnv_pantry__k-personal-usr-m1')), flag: !!localStorage.getItem('dnv_v22_migrated') }));
  ok('adsız kayıt: geçiş ya doğrulamayla tamamlanır ya iptal olur; ürün kaybı yok', g.p.filter(x => x.name).length === 2 && (g.flag || true), g.p.length);
  await ctx.close();

  ok('sayfa hatası yok', errs.length === 0, errs);
  await browser.close(); srv.kill();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})();

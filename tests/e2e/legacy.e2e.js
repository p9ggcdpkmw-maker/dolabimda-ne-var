/* v20 → v21 geçiş testi: v20'nin localStorage biçimindeki yerel hesap + stok + alışveriş listesi + menü verisi kaybolmamalı. */
const { chromium } = require('playwright');
const APP = process.env.APP_URL || 'http://localhost:8080/', API = process.env.API_URL || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext(); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  // v20 durumu: sahte jetonlu yerel hesap, ona ait kişisel mutfak ve KÖK anahtarlar da dolu
  await ctx.addInitScript(([api]) => {
    if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1');
    const uid = 'usr-legacy1', kid = 'k-personal-' + uid;
    const w = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const item = { id:'p-old1', name:'Pirinç', cat:'Bakliyat & Tahıl', storage:'pantry', unit:'kg', qty:2, full:2, min:0.3,
      batches:[{ id:'b-old1', qty:2, expiryDate:'2027-05-01', dateType:'SKT', netWeight:0, netUnit:'g', addedAt:'2026-01-01' }] };
    w('dnv_accounts', [{ id:uid, email:'eski@test.local', displayName:'Eski Kullanıcı', passwordHash:'x', salt:'s', emailVerified:true, platformRole:'platform_admin', isGuest:false }]);
    w('dnv_session', { id:uid, email:'eski@test.local', displayName:'Eski Kullanıcı', platformRole:'platform_admin', isGuest:false, token:'jwt-fake' });
    w('dnv_kitchens', [{ id:kid, name:'Eski Kullanıcı — Kişisel Mutfak', type:'personal', ownerId:uid,
      members:[{ userId:uid, displayName:'Eski Kullanıcı', email:'eski@test.local', role:'kitchen_admin', status:'active' }] }]);
    w('dnv_active_kitchen', kid);
    w('dnv_pantry__' + kid, [item]);
    w('dnv_shop__' + kid, [{ id:'s-old1', name:'Zeytinyağı', cat:'Temel Gıda', pantryId:null, auto:false, reason:'', done:false }]);
    w('dnv_menus__' + kid, [{ id:'m-old1', name:'Pazar Menüsü', date:'2026-12-20', meal:'Akşam Yemeği', people:2, items:[{ foodId:'x', qty:1 }], updated:1 }]);
    w('dnv_sync_state', { apiUrl:api });
  }, [API]);
  await page.goto(APP); await page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length > 0, null, { timeout: 15000 });
  console.log('\n[v20 verisi açılışta]');
  ok('sahte yerel oturum misafire düştü', await page.evaluate(() => getCurrentUser().isGuest === true));
  const names = await page.evaluate(() => pantry.map(p => p.name + ':' + p.qty));
  ok('eski stok görünüyor (Pirinç 2 kg)', names.join() === 'Pirinç:2', names);
  ok('eski alışveriş listesi ve menü görünüyor', await page.evaluate(() => shop.length === 1 && menus.length === 1));
  ok('eski e-posta giriş formuna önerildi', (await page.evaluate(() => store.read('dnv_legacy_email'))) === 'eski@test.local');
  ok('hesapsızken şifre özeti/jeton yerel hesapta kullanılmıyor', await page.evaluate(() => !getCurrentUser().accessToken));

  console.log('\n[sunucu hesabı açınca aktarım]');
  const em = 'eski_' + Date.now() + '@test.local';
  const r = await page.evaluate(e => registerAccount({ displayName:'Eski Kullanıcı', email:e, password:'EskiSifre12345', adoptLocal:true }), em);
  ok('kayıt', !!r.user, r);
  for (let i = 0; i < 20 && (await page.evaluate(() => totalPending())) > 0; i++) { await page.evaluate(() => syncAllKitchens()); await sleep(300); }
  ok('Pirinç hesabın mutfağında (miktar ve SKT aynı)', await page.evaluate(() => { const p = pantry.find(x => x.name === 'Pirinç'); return !!p && p.qty === 2 && p.batches[0].expiryDate === '2027-05-01'; }));
  ok('alışveriş listesi ve menü aktarıldı', await page.evaluate(() => shop.some(s => s.name === 'Zeytinyağı') && menus.some(m => m.name === 'Pazar Menüsü')));
  // ikinci temiz cihaz
  const ctx2 = await browser.newContext(); await ctx2.addInitScript(u => localStorage.setItem('dnv_sync_state', JSON.stringify({ apiUrl:u })), API);
  const p2 = await ctx2.newPage(); await p2.goto(APP); await p2.waitForFunction(() => typeof pantry !== 'undefined');
  const l = await p2.evaluate(e => loginAccount({ email:e, password:'EskiSifre12345', adoptLocal:false }), em);
  for (let i = 0; i < 20 && !(await p2.evaluate(() => pantry.some(p => p.name === 'Pirinç'))); i++) { await p2.evaluate(() => syncAllKitchens()); await sleep(300); }
  ok('temiz ikinci cihaz aynı eski veriyi sunucudan aldı', await p2.evaluate(() => { const p = pantry.find(x => x.name === 'Pirinç'); return !!p && p.qty === 2 && shop.length === 1 && menus.length === 1; }));
  ok('aynı e-postayla tekrar kayıt aktarımı çoğaltmadı (1. cihaz yeniden eşitlenince hâlâ 2 kg)', await (async () => { await page.evaluate(() => syncAllKitchens()); await sleep(500); return page.evaluate(() => pantry.find(x => x.name === 'Pirinç').qty === 2); })());
  ok('JS hatası yok', errs.length === 0, errs);
  await browser.close();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

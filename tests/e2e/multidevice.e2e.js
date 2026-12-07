/* Çoklu cihaz uçtan uca testi: GERÇEK tarayıcı (Playwright/Chromium) + GERÇEK Worker (wrangler dev --local, workerd + yerel D1).
 * E-posta servisi sahte bir yerel sunucuyla (MAIL_API_URL) yakalanır; gerçek Resend ile TEST EDİLMEZ.
 * Çalıştırma: bkz. tests/README.md   (APP_URL, API_URL, MAILS ortam değişkenleriyle ayarlanır)
 */
const { chromium } = require('playwright');
const fs = require('fs');
const APP = process.env.APP_URL || 'http://localhost:8080/';
const API = process.env.API_URL || 'http://localhost:8787';
const MAILS = process.env.MAILS || '/tmp/mails.jsonl';
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond){ pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗ FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mails = () => fs.existsSync(MAILS) ? fs.readFileSync(MAILS, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const lastCode = (to, kind) => {
  const m = mails().filter(x => (x.body.to || []).includes(to) && x.body.text.includes(kind)).pop();
  return m ? (m.body.text.match(/\b(\d{6})\b/) || [])[1] : null;
};
const EMAIL = n => `e2e_${n}_${Date.now()}@test.local`;

async function newDevice(browser, label){
  const ctx = await browser.newContext();
  await ctx.addInitScript(u => { if(!localStorage.getItem('dnv_sync_state')) localStorage.setItem('dnv_sync_state', JSON.stringify({ apiUrl: u, lastSyncedAt: null })); }, API);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(APP); await page.waitForFunction(() => typeof loadPantry === 'function' && document.querySelector('#footStats').textContent);
  return { ctx, page, errs, label };
}
const ev = (d, fn, arg) => d.page.evaluate(fn, arg);
const pantryOf = d => ev(d, () => pantry.map(p => ({ name:p.name, qty:p.qty, unit:p.unit, batches:p.batches.map(b => ({ qty:b.qty, exp:b.expiryDate })) })));
/* Eşitleme bitene kadar bekler (başka bir eşitleme sürüyorsa syncAllKitchens atlar; o yüzden boşalana dek yeniden dener) */
const sync = async d => {
  for(let i = 0; i < 30; i++){
    const r = await ev(d, async () => { await syncAllKitchens(); return { busy: Object.values(syncBusy).some(Boolean), pending: totalPending() }; });
    if(!r.busy && r.pending === 0) return 0;
    await sleep(300);
  }
  return ev(d, () => totalPending());
};
const pend = d => ev(d, () => totalPending());

(async () => {
  const browser = await chromium.launch();
  const A = await newDevice(browser, 'A'), B = await newDevice(browser, 'B');
  const mailA = EMAIL('a'), mailB = EMAIL('b'), mailC = EMAIL('c');

  console.log('\n[1] Misafir verisi + kayıt (eski yerel veri korunuyor, sunucuya aktarılıyor)');
  await ev(A, () => { addPantry('Süt', { qty:2, unit:'lt', storage:'fridge', mode:'' }); addPantry('Mercimek', { qty:1000, unit:'g', storage:'pantry' }); });
  ok('misafir stok yerelde', (await pantryOf(A)).length === 2);
  const reg = await ev(A, async e => registerAccount({ displayName:'Ayşe E2E', email:e, password:'GucluSifre123', adoptLocal:true }), mailA);
  ok('kayıt başarılı, e-posta servisine gitti', reg.user && reg.verification === 'sent', reg);
  const vc0 = lastCode(mailA, 'Doğrulama');
  ok('kod yanıtta/ekranda/yerel depoda yok', !!vc0 && !JSON.stringify(reg).includes(vc0) && !(await A.page.content()).includes('>' + vc0 + '<') && !(await ev(A, () => JSON.stringify(localStorage))).includes(vc0));
  ok('oturumda jeton var, şifre yok', await ev(A, () => { const s = store.read(KEYS.session); return !!s.accessToken && !!s.refreshToken && !JSON.stringify(localStorage).includes('GucluSifre123'); }));
  await sync(A);
  ok('eski yerel veri hesabın kişisel mutfağına aktarıldı', (await pantryOf(A)).map(p => p.name).sort().join() === 'Mercimek,Süt', await pantryOf(A));
  ok('kuyruk boşaldı', (await pend(A)) === 0);
  const vcode = lastCode(mailA, 'Doğrulama');
  ok('doğrulama kodu e-postayla geldi', /^\d{6}$/.test(vcode || ''));
  ok('yanlış kod reddedilir', !!(await ev(A, () => verifyUserEmail('000000'))).error);
  ok('doğru kod ile doğrulandı', (await ev(A, c => verifyUserEmail(c), vcode)).ok === true);

  console.log('\n[2] İkinci cihazda giriş, yanlış şifre');
  await ev(B, async e => registerAccount({ displayName:'x', email:e, password:'baskaSifre1234' }), mailB); // B için ayrı hesap (aşağıda)
  await ev(B, () => logoutAccount());
  const bad = await ev(B, e => loginAccount({ email:e, password:'yanlisYanlis1' }), mailA);
  ok('yanlış şifre reddedildi', !!bad.error && !bad.user, bad);
  const good = await ev(B, e => loginAccount({ email:e, password:'GucluSifre123', adoptLocal:false }), mailA);
  ok('ikinci cihaz girişi', !!good.user);
  await sync(B);
  ok('ikinci cihazda stok göründü', (await pantryOf(B)).map(p => p.name).sort().join() === 'Mercimek,Süt', await pantryOf(B));

  console.log('\n[3] Aynı anda ekleme (iki cihaz da +1 lt süt) — veri kaybı olmamalı');
  await Promise.all([A, B].map(d => ev(d, () => { const p = pantry.find(x => x.name === 'Süt'); setQty(p.id, p.qty + 1); })));
  await Promise.all([sync(A), sync(B)]); await sync(A); await sync(B);
  const sA = (await pantryOf(A)).find(p => p.name === 'Süt'), sB = (await pantryOf(B)).find(p => p.name === 'Süt');
  ok('iki cihazda da toplam 4 lt', sA.qty === 4 && sB.qty === 4, { sA: sA.qty, sB: sB.qty });

  console.log('\n[4] Çevrimdışı ekleme ve otomatik gönderim');
  await A.ctx.setOffline(true);
  await ev(A, () => { addPantry('Yumurta', { qty:10, unit:'adet', storage:'fridge' }); const p = pantry.find(x => x.name === 'Süt'); setQty(p.id, p.qty - 1); });
  await sleep(1500);
  ok('çevrimdışıyken kuyrukta bekliyor', (await pend(A)) >= 2, await pend(A));
  ok('rozet çevrimdışı gösteriyor', (await A.page.textContent('#syncStatusBtn')).includes('Çevrimdışı'));
  await sync(B);
  ok('B henüz yumurtayı görmüyor', !(await pantryOf(B)).some(p => p.name === 'Yumurta'));
  await A.ctx.setOffline(false);
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  for(let i = 0; i < 20 && (await pend(A)) > 0; i++) await sleep(500);
  ok('bağlantı gelince kuyruk otomatik boşaldı', (await pend(A)) === 0);
  await sync(B);
  const bp = await pantryOf(B);
  ok('B yumurtayı ve düşen sütü gördü', bp.some(p => p.name === 'Yumurta' && p.qty === 10) && bp.find(p => p.name === 'Süt').qty === 3, bp);
  ok('sayfa yeniden yüklenince (sunucuya ulaşılamazken) kuyruk/veri korunuyor', await (async () => {
    const block = r => r.abort('connectionrefused');
    await A.ctx.route(API + '/**', block);      // uygulama dosyaları yüklenir, yalnızca API erişilemez (SW'li çevrimdışı açılış ayrıca test edilir)
    await ev(A, () => addPantry('Tuz', { qty:1, unit:'paket', storage:'pantry' })); await sleep(300);
    await A.page.reload(); await A.page.waitForFunction(() => typeof pantry !== 'undefined' && pantry.length);
    const has = (await pantryOf(A)).some(p => p.name === 'Tuz'); const q = await pend(A);
    await A.ctx.unroute(API + '/**', block); return has && q >= 1;
  })());
  await sync(A);

  console.log('\n[5] Eşzamanlı farklı düzenleme + SKT partileri');
  await Promise.all([
    ev(A, () => addPantry('Süt', { qty:1, unit:'lt', mode:'new_batch', expiryDate:'2027-01-10' })),
    ev(B, () => addPantry('Süt', { qty:2, unit:'lt', mode:'new_batch', expiryDate:'2027-01-20' }))
  ]);
  await Promise.all([sync(A), sync(B)]); await sync(A); await sync(B);
  const milk = (await pantryOf(A)).find(p => p.name === 'Süt');
  ok('farklı SKT\'li partiler ayrı kaldı, toplam 6', milk.qty === 6 && milk.batches.some(b => b.exp === '2027-01-10' && b.qty === 1) && milk.batches.some(b => b.exp === '2027-01-20' && b.qty === 2), milk);

  console.log('\n[6] Şifre sıfırlama, çıkış ve oturum iptali');
  const tokenBeforeLogout = await ev(B, () => getCurrentUser().accessToken);
  await ev(B, () => logoutAccount());
  const r401 = await ev(B, async ({ t, api }) => (await fetch(api + '/api/auth/me', { headers:{ Authorization:'Bearer ' + t } })).status, { t: tokenBeforeLogout, api: API });
  ok('çıkıştan sonra eski jeton sunucuda geçersiz', r401 === 401, r401);
  ok('çıkışta önbellek temizlendi (kuyruğu yoksa)', await ev(B, () => !getAllKitchens().some(k => k.remote) && !JSON.stringify(localStorage).includes('Mercimek')));
  const fr = await ev(B, e => requestPasswordReset(e), mailA);
  ok('sıfırlama isteği kabul', fr.ok);
  const rcode = lastCode(mailA, 'sıfırlama');
  ok('sıfırlama kodu e-postayla geldi', /^\d{6}$/.test(rcode || ''));
  ok('yanlış kodla sıfırlanmaz', !!(await ev(B, e => confirmPasswordReset({ email:e, code:'111111', newPassword:'YeniSifre12345' }), mailA)).error);
  ok('doğru kodla sıfırlanır', (await ev(B, ({ e, c }) => confirmPasswordReset({ email:e, code:c, newPassword:'YeniSifre12345' }), { e: mailA, c: rcode })).ok === true);
  ok('eski şifre artık çalışmaz', !!(await ev(B, e => loginAccount({ email:e, password:'GucluSifre123' }), mailA)).error);
  await ev(A, () => { addPantry('Zeytin', { qty:1, unit:'paket', storage:'pantry' }); });   // oturum kaybından hemen önce yapılan değişiklik
  ok('A\'nın oturumu şifre sıfırlamada kapandı (yenileme jetonu reddedildi → yerel moda döndü)', await (async () => {
    await ev(A, () => { currentSession.accessExp = 0; store.write(KEYS.session, currentSession); });
    await ev(A, () => syncAllKitchens()); await sleep(800);
    return await ev(A, () => getCurrentUser().isGuest === true);
  })());
  ok('oturum kaybında gönderilmemiş değişiklik cihazda duruyor (silinmedi)', await ev(A, () => Object.keys(localStorage).some(k => k.startsWith('dnv_squeue__') && JSON.parse(localStorage[k]).length > 0)));

  console.log('\n[7] Ortak mutfak, davet, gizlilik');
  const login2 = await ev(B, e => loginAccount({ email:e, password:'YeniSifre12345', adoptLocal:false }), mailA);
  ok('B (Ayşe hesabı) yeni şifreyle girdi', !!login2.user);
  await ev(B, async c => verifyUserEmail(c), null).catch(() => {});
  // B = ayşe (doğrulanmış). C = başka kullanıcı.
  const C = await newDevice(browser, 'C');
  await ev(C, async e => registerAccount({ displayName:'Cem E2E', email:e, password:'CemSifre12345', adoptLocal:false }), mailC);
  await ev(C, c => verifyUserEmail(c), lastCode(mailC, 'Doğrulama'));
  const sk = await ev(B, () => createKitchen({ name:'Aile Mutfağı', type:'shared' }));
  ok('ortak mutfak oluşturuldu', !!sk.kitchen, sk);
  const inv = await ev(B, kid => createKitchenInvite({ kitchenId:kid, expiresInDays:7, requiresApproval:true }), sk.kitchen && sk.kitchen.id);
  ok('davet kodu üretildi (DNV-XXXXXXXX)', /^DNV-[A-Z0-9]{8}$/.test((inv.invite || {}).code || ''), inv);
  const join = await ev(C, c => joinKitchenByCode(c), inv.invite.code);
  ok('C katılma isteği onay bekliyor', join.status === 'pending', join);
  ok('onaysız C mutfağı senkronlayamaz/göremez', await ev(C, async kid => { const r = await apiRequest('/api/kitchens/' + kid + '/sync', { method:'POST', body:{ rev:-1, ops:[] } }).then(() => 'OK', e => e.status); return r; }, sk.kitchen.id) === 403);
  await ev(B, async ({ kid }) => { await refreshKitchensFromServer(); const k = getAllKitchens().find(x => x.id === kid); const pend = k.members.find(m => m.status === 'pending'); return updateKitchenMemberStatus(kid, pend.userId, 'approve'); }, { kid: sk.kitchen.id });
  await ev(C, () => refreshKitchensFromServer());
  ok('onaydan sonra C üye', await ev(C, kid => !!getUserAccessibleKitchens().find(k => k.id === kid), sk.kitchen.id));
  await ev(C, kid => switchActiveKitchen(kid), sk.kitchen.id);
  await ev(B, kid => switchActiveKitchen(kid), sk.kitchen.id);
  await ev(B, () => addPantry('Ekmek', { qty:2, unit:'adet' }));
  await sync(B); await sync(C);
  ok('üye ortak mutfaktaki stoku gördü', (await pantryOf(C)).some(p => p.name === 'Ekmek'), await pantryOf(C));
  ok('C\'nin kişisel mutfağında B\'nin kişisel verisi YOK', await ev(C, () => { const k = getUserAccessibleKitchens().find(k => k.type === 'personal'); return !JSON.stringify(store.read(kitchenScopedKey(KEYS.pantry, k.id), [])).includes('Mercimek'); }));
  const kidsB = await ev(B, () => getUserAccessibleKitchens().map(k => k.id));
  ok('C, Ayşe\'nin kişisel mutfağına erişemez (403)', await (async () => {
    const personal = await ev(B, () => getUserAccessibleKitchens().find(k => k.type === 'personal').id);
    return (await ev(C, async kid => apiRequest('/api/kitchens/' + kid + '/sync', { method:'POST', body:{ rev:-1, ops:[] } }).then(() => 'OK', e => e.status), personal)) === 403;
  })());
  await ev(B, async ({ kid }) => { const k = getAllKitchens().find(x => x.id === kid); }, { kid: sk.kitchen.id });

  console.log('\n[8] Mutfaklar arası taşıma / kopyalama');
  await ev(B, async () => { const pk = getUserAccessibleKitchens().find(k => k.type === 'personal'); switchActiveKitchen(pk.id); });
  await ev(B, () => { addPantry('Peynir', { qty:3, unit:'adet', mode:'new_batch', expiryDate:'2027-02-01' }); });
  const items = await ev(B, () => pantry.find(p => p.name === 'Peynir').id);
  const shared = sk.kitchen.id;
  const personalId = await ev(B, () => getActiveKitchenId());
  const tooMuch = await ev(B, ({ i, s, p }) => transferProductBetweenKitchens({ itemId:i, sourceKitchenId:p, targetKitchenId:s, transferType:'move', amount:99 }), { i:items, s:shared, p:personalId });
  ok('yetersiz stokta taşıma engellendi', !!tooMuch.error, tooMuch);
  const tooMuchCopy = await ev(B, ({ i, s, p }) => transferProductBetweenKitchens({ itemId:i, sourceKitchenId:p, targetKitchenId:s, transferType:'copy', amount:99 }), { i:items, s:shared, p:personalId });
  ok('yetersiz stokta kopyalama da engellendi', !!tooMuchCopy.error);
  const cp = await ev(B, ({ i, s, p }) => transferProductBetweenKitchens({ itemId:i, sourceKitchenId:p, targetKitchenId:s, transferType:'copy', amount:1 }), { i:items, s:shared, p:personalId });
  ok('kopyalama başarılı', !!cp.ok, cp);
  ok('kopyalamada kaynak değişmedi (3)', (await pantryOf(B)).find(p => p.name === 'Peynir').qty === 3);
  const mv = await ev(B, ({ i, s, p }) => transferProductBetweenKitchens({ itemId:i, sourceKitchenId:p, targetKitchenId:s, transferType:'move', amount:2 }), { i:items, s:shared, p:personalId });
  ok('taşıma başarılı', !!mv.ok, mv);
  ok('taşımada kaynaktan düştü (3→1)', (await pantryOf(B)).find(p => p.name === 'Peynir').qty === 1);
  await sync(B);
  await ev(B, kid => switchActiveKitchen(kid), shared); await sync(B);
  const sp = (await pantryOf(B)).find(p => p.name === 'Peynir');
  ok('hedefte tek kayıt, aynı SKT\'li partiler birleşti, toplam 3', sp && sp.qty === 3 && sp.batches.length === 1 && sp.batches[0].exp === '2027-02-01', sp);
  await sync(C);
  ok('C (üye) hedef stoğu gördü', ((await pantryOf(C)).find(p => p.name === 'Peynir') || {}).qty === 3);

  console.log('\n[9] Sayfa hataları');
  [A, B, C].forEach(d => ok(`cihaz ${d.label}: yakalanmamış JS hatası yok`, d.errs.length === 0, d.errs));

  await browser.close();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

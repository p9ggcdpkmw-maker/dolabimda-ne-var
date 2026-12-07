/* v22 F1: tasarım sistemi + kabuk (alt gezinme / yan çubuk) testi — gerçek Chromium, gerçek uygulama dosyaları.
 * Kapsam: mobil/tablet/masaüstü yerleşim, yatay taşma yok, dokunma hedefleri, Tarifler grubu, Tara sayfası,
 * varsayılan açık tema, kullanıcı verisinin gezinirken DEĞİŞMEMESİ, konsol hatası yok. */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..'), PORT = 8082, APP = `http://localhost:${PORT}/index.html`;
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? (pass++, console.log('  ✓', n)) : (fail++, console.log('  ✗ FAIL', n, x !== undefined ? JSON.stringify(x) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const VIEWS = ['home', 'fridge', 'shop', 'recipes', 'menu', 'saved'];

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], { stdio: 'ignore' });
  await sleep(1200);
  const browser = await chromium.launch();
  const errs = [];
  const open = async (vp, opts = {}) => {
    const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(APP); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0, null, { timeout: 15000 });
    return { ctx, page };
  };
  const go = async (page, v) => { await page.evaluate(v => switchTab(v), v); await sleep(250); };

  /* ---------- MOBİL 390 ---------- */
  console.log('\n[Mobil 390 px: alt sabit gezinme]');
  let { ctx, page } = await open({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  const nav = await page.evaluate(() => {
    const n = document.querySelector('nav.tabs'), r = n.getBoundingClientRect();
    return { pos: getComputedStyle(n).position, bottom: Math.round(r.bottom), ih: innerHeight, labels: [...n.querySelectorAll('.tab .tl')].map(e => e.textContent.trim()),
      svg: n.querySelectorAll('.tab svg').length, emoji: /[\u{1F300}-\u{1FAFF}☀-➿]/u.test(n.textContent), hasSide: getComputedStyle(n.querySelector('.side-brand')).display };
  });
  ok('gezinme ekranın altında sabit', nav.pos === 'fixed' && Math.abs(nav.bottom - nav.ih) <= 1, nav);
  ok('5 sekme, doğru sıra: Özet, Envanter, Tara, Alışveriş, Tarifler', JSON.stringify(nav.labels) === JSON.stringify(['Özet', 'Envanter', 'Tara', 'Alışveriş', 'Tarifler']), nav.labels);
  ok('gezinme ikonları SVG, emoji yok', nav.svg === 5 && !nav.emoji, nav);
  ok('yan çubuk markası mobilde gizli', nav.hasSide === 'none');
  const tap = await page.evaluate(() => {
    const small = [];
    document.querySelectorAll('nav.tabs .tab, header.top button, header.top select').forEach(e => {
      const r = e.getBoundingClientRect(); if(r.width && (r.height < 44 || r.width < 44)) small.push((e.id || e.className) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    return small;
  });
  ok('gezinme ve üst alan dokunma hedefleri ≥ 44 px', tap.length === 0, tap);
  const scan = await page.evaluate(() => { const r = document.querySelector('#scanTab .ti').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), navTop: Math.round(document.querySelector('nav.tabs').getBoundingClientRect().top) }; });
  ok('Tara düğmesi büyük ve yükseltilmiş (≥ 60 px, çubuğun üstüne taşar)', scan.w >= 60 && scan.top < scan.navTop, scan);

  console.log('\n[Yatay taşma: her görünüm × 390/768/1280]');
  for(const [w, h] of [[390, 844], [768, 1024], [1280, 800]]){
    const c = w === 390 ? { ctx, page } : await open({ width: w, height: h });
    const bad = [];
    for(const v of VIEWS){ await go(c.page, v); const o = await c.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth })); if(o.sw > o.iw) bad.push(`${v}:${o.sw}>${o.iw}`); }
    ok(`${w} px: 6 görünümde yatay kaydırma yok`, bad.length === 0, bad);
    if(w !== 390) await c.ctx.close();
  }

  console.log('\n[Tarifler grubu: Menü Oluştur ve Menülerim artık Tarifler içinde]');
  await go(page, 'menu');
  let st = await page.evaluate(() => ({ tab: document.querySelector('.tab.active')?.dataset.view, sub: document.querySelector('#view-menu .subtab.active')?.dataset.view, view: document.querySelector('.view.active').id }));
  ok('Menü Oluştur açıkken alt çubukta "Tarifler" etkin', st.tab === 'recipes' && st.sub === 'menu' && st.view === 'view-menu', st);
  await page.click('#view-menu .subtab[data-view="saved"]'); await sleep(250);
  st = await page.evaluate(() => ({ tab: document.querySelector('.tab.active')?.dataset.view, view: document.querySelector('.view.active').id }));
  ok('alt sekmeyle Menülerim açıldı, "Tarifler" etkin kaldı', st.tab === 'recipes' && st.view === 'view-saved', st);
  await page.click('#view-saved .subtab[data-view="recipes"]'); await sleep(250);
  ok('alt sekmeyle Tarifler listesine dönüldü', (await page.evaluate(() => document.querySelector('.view.active').id)) === 'view-recipes');
  await page.click('nav .tab[data-view="fridge"]'); await sleep(250);
  ok('Envanter sekmesi mevcut Dolap & Kiler görünümünü açar', (await page.evaluate(() => document.querySelector('.view.active').id)) === 'view-fridge');

  console.log('\n[Tara sayfası: mevcut tarama özelliklerini tetikler]');
  await page.click('#scanTab'); await sleep(300);
  const sheet = await page.evaluate(() => ({ shown: document.querySelector('#scanSheet').classList.contains('show'), btns: [...document.querySelectorAll('#scanSheet .sheet-btn b')].map(b => b.textContent), minH: Math.min(...[...document.querySelectorAll('#scanSheet .sheet-btn')].map(b => b.getBoundingClientRect().height)) }));
  ok('Tara sayfası açıldı: Fiş tara, Barkod okut, SKT oku, Elle ekle', sheet.shown && sheet.btns.join('|') === 'Fiş tara|Barkod okut|SKT oku|Elle ekle', sheet);
  ok('eylem düğmeleri büyük (≥ 70 px)', sheet.minH >= 70, sheet.minH);
  await page.keyboard.press('Escape'); await sleep(200);
  ok('Escape ile kapanır', !(await page.evaluate(() => document.querySelector('#scanSheet').classList.contains('show'))));
  await page.click('#scanTab'); await sleep(200); await page.click('#scanSheet [data-scan="scanReceiptBtn"]'); await sleep(500);
  const rc = await page.evaluate(() => ({ sheet: document.querySelector('#scanSheet').classList.contains('show'), receipt: document.querySelector('#receiptModal').classList.contains('show') }));
  ok('"Fiş tara" tara penceresini kapatıp mevcut fiş tarama penceresini açar', !rc.sheet && rc.receipt, rc);
  await page.evaluate(() => closeAllModals());
  await page.click('#scanTab'); await sleep(200); await page.click('#scanSheet [data-scan="manual"]'); await sleep(300);
  const man = await page.evaluate(() => ({ view: document.querySelector('.view.active').id, focus: document.activeElement && document.activeElement.id }));
  ok('"Elle ekle" Envanter\'e geçip ürün adı alanına odaklanır', man.view === 'view-fridge' && man.focus === 'pName', man);

  console.log('\n[Kullanıcı verisi gezinmeyle DEĞİŞMEZ]');
  await page.evaluate(() => { addPantry('Kabuk Test Sütü', { qty: 2, unit: 'lt', storage: 'fridge' }); addShop('Kabuk Test Deterjanı'); renderShop(); });
  const snap = () => page.evaluate(() => { const o = {}; for(let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if(k.startsWith('dnv_') && !/theme|sync|squeue|srej|sbase/.test(k)) o[k] = localStorage.getItem(k); } return JSON.stringify(o); });
  const before = await snap();
  for(const v of [...VIEWS, 'home']) await go(page, v);
  await page.click('#scanTab'); await sleep(200); await page.keyboard.press('Escape');
  const after = await snap();
  ok('tüm sekmeleri ve Tara sayfasını gezmek yerel veriyi değiştirmedi', before === after && before.length > 20);
  const badge = await page.evaluate(() => { const b = document.querySelector('#shopBadge'); return { hidden: b.hidden, text: b.textContent, inNav: !!b.closest('nav.tabs') }; });
  ok('Alışveriş sekmesindeki rozet mevcut mantıkla güncelleniyor (1 ürün)', !badge.hidden && badge.text === '1' && badge.inNav, badge);
  await ctx.close();

  /* ---------- TEMA ---------- */
  console.log('\n[Tema: açık varsayılan]');
  ({ ctx, page } = await open({ width: 390, height: 844 }, { colorScheme: 'dark' }));
  const th = await page.evaluate(() => ({ t: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, meta: document.querySelector('meta[name="theme-color"]').content }));
  ok('sistem koyu modda olsa bile açık tema açılır', th.t === 'light' && th.bg === 'rgb(247, 242, 232)' && th.meta === '#F7F2E8', th);
  await page.click('#themeBtn'); await sleep(200);
  const th2 = await page.evaluate(() => ({ t: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, saved: localStorage.getItem('dnv_theme') }));
  ok('kullanıcı koyuyu seçerse uygulanır ve hatırlanır', th2.t === 'dark' && th2.bg === 'rgb(19, 26, 21)' && /dark/.test(th2.saved), th2);
  await page.reload(); await page.waitForFunction(() => typeof baseFoods !== 'undefined' && baseFoods.length > 0);
  ok('yeniden yüklemede seçim korunur', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await ctx.close();

  /* ---------- MASAÜSTÜ 1280 ---------- */
  console.log('\n[Masaüstü 1280 px: sol yan çubuk]');
  ({ ctx, page } = await open({ width: 1280, height: 800 }));
  const d = await page.evaluate(() => {
    const n = document.querySelector('nav.tabs'), r = n.getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect();
    return { pos: getComputedStyle(n).position, left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), ih: innerHeight, mainLeft: Math.round(m.left), brand: getComputedStyle(n.querySelector('.side-brand')).display,
      dir: getComputedStyle(n.querySelector('.tabs-inner')).flexDirection, headBrand: getComputedStyle(document.querySelector('header.top .brand')).display };
  });
  ok('yan çubuk solda, sabit ve tam yükseklikte', d.pos === 'sticky' && d.left === 0 && d.w === 264 && d.h === d.ih, d);
  ok('içerik yan çubuğun sağında', d.mainLeft >= 264, d);
  ok('sekmeler dikey, marka yan çubukta (üstte tekrar yok)', d.dir === 'column' && d.brand === 'flex' && d.headBrand === 'none', d);
  await go(page, 'fridge'); await page.evaluate(() => window.scrollTo(0, 400)); await sleep(300);
  ok('sayfa kaydırılırken yan çubuk yerinde kalır', (await page.evaluate(() => Math.round(document.querySelector('nav.tabs').getBoundingClientRect().top))) === 0);
  await ctx.close();

  ok('sayfa/konsol hatası yok', errs.length === 0, errs.slice(0, 5));
  await browser.close(); srv.kill();
  console.log(`\nSONUÇ: ${pass} geçti, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST ÇÖKTÜ', e); process.exit(2); });

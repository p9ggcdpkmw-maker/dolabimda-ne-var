/* Dolabımda Ne Var — servis çalışanı (çevrimdışı kullanım)
 * SÜRÜM: uygulama sürümüyle (js/config.js APP_VERSION) AYNI olmalıdır → tests/consistency.test.js bunu denetler.
 * Strateji:
 *  - Uygulama kabuğu (HTML/JS/CSS/JSON): AĞ ÖNCELİKLİ (kısa zaman aşımı) → çevrimiçiyken hep güncel ve tutarlı dosya gelir (eski JS sunulmaz);
 *    ağ yoksa/yavaşsa önbellekteki aynı sürüm dosyası kullanılır (çevrimdışı açılış).
 *  - İkonlar: önbellek öncelikli.
 *  - Başka siteler (Cloudflare Worker API, Open Food Facts, OCR CDN) ve POST istekleri servis çalışanından GEÇMEZ.
 *  - Eski sürüm önbellekleri yeni sürüm etkinleşince silinir (yalnızca "dnv-" ile başlayanlar).
 */
const VERSION = 'dnv-v24';
const NET_TIMEOUT_MS = 4000;
const CORE = [
 "./",
 "index.html",
 "manifest.json",
 "css/design.css",
 "css/screens-v22.css",
 "css/style.css",
 "css/tokens.css",
 "data/index.json",
 "data/tips.json",
 "data/recipes/ana-yemek.json",
 "data/recipes/ara-sicak.json",
 "data/recipes/balik-deniz.json",
 "data/recipes/baslangic-meze.json",
 "data/recipes/corba.json",
 "data/recipes/ekmek-unlu.json",
 "data/recipes/hamur-isi.json",
 "data/recipes/icecek.json",
 "data/recipes/kahvalti.json",
 "data/recipes/pilav-makarna.json",
 "data/recipes/saglikli-fit.json",
 "data/recipes/salata.json",
 "data/recipes/tatli.json",
 "data/recipes/zeytinyagli.json",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "js/api.js",
 "js/migrate-v22.js",
 "js/my-photos.js",
 "js/homemeta.js",
 "js/varieties.js",
 "js/receipt-v23.js",
 "js/prices.js",
 "js/harcama.js",
 "js/bulk-exp.js",
 "js/home-v22.js",
 "js/app.js",
 "js/auth.js",
 "js/backup.js",
 "js/catalog.js",
 "js/config.js",
 "js/cook.js",
 "js/israf.js",
 "js/data.js",
 "js/fridge.js",
 "js/dondurucu.js",
 "js/kitchen-core.js",
 "js/kitchen.js",
 "js/menu.js",
 "js/haftalik-plan.js",
 "js/online.js",
 "js/pantry.js",
 "js/yeniden-alma.js",
 "js/print.js",
 "js/recipe-form.js",
 "js/recipe-modal.js",
 "js/recipes.js",
 "js/sesli-ekleme.js",
 "js/scanner.js",
 "js/shoplist.js",
 "js/suggest.js",
 "js/sync.js",
 "js/ortak-hareketler.js",
 "js/tips.js",
 "js/ui.js",
 "js/utils.js"
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('dnv-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function networkFirst(req){
  return new Promise(resolve => {
    let settled = false;
    const fallback = () => caches.match(req, { ignoreSearch:true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : null));
    const timer = setTimeout(() => { fallback().then(hit => { if(hit && !settled){ settled = true; resolve(hit); } }); }, NET_TIMEOUT_MS);
    fetch(req).then(res => {
      clearTimeout(timer);
      if(res && res.ok){ const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      if(!settled){ settled = true; resolve(res); }
    }).catch(() => {
      clearTimeout(timer);
      fallback().then(hit => { if(!settled){ settled = true; resolve(hit || Response.error()); } });
    });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin !== location.origin) return;
  if(/\/icons\//.test(url.pathname)){
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if(res.ok){ const c = res.clone(); caches.open(VERSION).then(ch => ch.put(req, c)); } return res; })));
    return;
  }
  e.respondWith(networkFirst(req));
});

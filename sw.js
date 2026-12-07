/* Dolabımda Ne Var — servis çalışanı (çevrimdışı kullanım) */
const VERSION = 'dnv-v17';
const CORE = [
 "./",
 "css/style.css",
 "data/index.json",
 "data/recipes/ana-yemek.json",
 "data/recipes/ara-sicak.json",
 "data/recipes/saglikli-fit.json",
 "data/recipes/balik-deniz.json",
 "data/recipes/baslangic-meze.json",
 "data/recipes/corba.json",
 "data/recipes/ekmek-unlu.json",
 "data/recipes/hamur-isi.json",
 "data/recipes/icecek.json",
 "data/recipes/kahvalti.json",
 "data/recipes/pilav-makarna.json",
 "data/recipes/salata.json",
 "data/recipes/tatli.json",
 "data/recipes/zeytinyagli.json",
 "data/tips.json",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "index.html",
 "js/app.js",
 "js/auth.js",
 "js/kitchen.js",
 "js/backup.js",
 "js/catalog.js",
 "js/config.js",
 "js/cook.js",
 "js/data.js",
 "js/fridge.js",
 "js/menu.js",
 "js/online.js",
 "js/pantry.js",
 "js/print.js",
 "js/recipe-form.js",
 "js/recipe-modal.js",
 "js/recipes.js",
 "js/shoplist.js",
 "js/suggest.js",
 "js/sync.js",
 "js/tips.js",
 "js/ui.js",
 "js/utils.js",
 "manifest.json"
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Aynı siteden gelen dosyalar: önce önbellek, arkadan güncelle. Dış siteler (Vikikitap, TheMealDB) hiç önbelleğe alınmaz. */
self.addEventListener('fetch', e => {
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin !== location.origin) return;

  e.respondWith(
    caches.match(req, { ignoreSearch:true }).then(hit => {
      const net = fetch(req).then(res => {
        if(res && res.ok){ const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    }).then(res => res || (req.mode === 'navigate' ? caches.match('./') : res))
  );
});

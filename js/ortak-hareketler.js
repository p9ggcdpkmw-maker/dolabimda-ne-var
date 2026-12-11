/* Ortak mutfak hareketleri: kim neyi ekledi, kullandı, sildi.
   Mutfak penceresinde, sunucuyla eşitlenen ortak mutfaklar için "Son hareketler" kartı gösterir.
   Veri: GET /api/kitchens/:id/activity (worker, kitchen_ops tablosundaki item_key/detail kolonları). */
(function(){
  'use strict';
  if(typeof window === 'undefined') return;

  const CACHE_MS = 60000;
  const cache = {};       // kid -> { at, list, needsMigration, error }
  const loading = {};

  const css = `
  .oh-card .oh-row{display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-top:1px solid var(--line, rgba(0,0,0,.08))}
  .oh-card .oh-row:first-of-type{border-top:0}
  .oh-card .oh-who{font-weight:600}
  .oh-card .oh-time{margin-left:auto;white-space:nowrap;font-size:12px;opacity:.7}
  .oh-card .oh-dot{width:8px;height:8px;border-radius:50%;margin-top:6px;flex:0 0 8px;background:var(--accent, #5b8a72)}
  .oh-card .oh-dot.me{background:var(--muted, #999)}
  .oh-card .oh-more{margin-top:8px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const esc2 = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const norm = s => (typeof normIng === 'function' ? normIng(s) : String(s || '').toLowerCase().trim());

  function itemName(key, d){
    if(d && d.n) return d.n;
    const k = String(key || '');
    const bare = k.replace(/^[pn]:/, '');
    try{
      if(typeof pantry !== 'undefined' && Array.isArray(pantry)){
        const p = pantry.find(x => x && x.name && norm(x.name) === bare);
        if(p) return p.name;
      }
      if(typeof shop !== 'undefined' && Array.isArray(shop)){
        const s = shop.find(x => x && x.name && norm(x.name) === bare);
        if(s) return s.name;
      }
    }catch(e){}
    return bare ? bare.charAt(0).toLocaleUpperCase('tr-TR') + bare.slice(1) : 'bir ürün';
  }

  function fmtQty(q, u){
    if(q == null || !isFinite(q)) return '';
    const n = Math.round(Math.abs(q) * 100) / 100;
    return String(n).replace('.', ',') + (u ? ' ' + u : '');
  }

  function verb(a){
    const d = a.d || {};
    const name = '<b>' + esc2(itemName(a.key, d)) + '</b>';
    const f = Array.isArray(d.f) ? d.f : [];
    switch(a.type){
      case 'batch.add': { const q = fmtQty(d.q, d.u); return (q ? esc2(q) + ' ' : '') + name + ' ekledi'; }
      case 'batch.delta': {
        if(typeof d.d === 'number' && d.d > 0) return name + ' miktarını artırdı';
        const q = typeof d.d === 'number' && d.u ? fmtQty(d.d, d.u) : '';
        return (q ? esc2(q) + ' ' : '') + name + ' kullandı';
      }
      case 'batch.remove': return name + ' partisini sildi';
      case 'batch.set':
        if(f.includes('expiryDate')) return name + ' son tarihini değiştirdi';
        if(f.includes('qty')) return name + ' miktarını düzeltti';
        return name + ' bilgisini güncelledi';
      case 'item.add': return name + ' ekledi';
      case 'item.remove': return name + ' sildi';
      case 'item.set':
        if(f.includes('storage') || f.includes('location')) return name + ' yerini değiştirdi';
        if(f.includes('full') || f.includes('level')) return name + ' seviyesini güncelledi';
        if(f.includes('name')) return name + ' adını değiştirdi';
        return name + ' bilgisini güncelledi';
      case 'shop.add': return 'listeye ' + name + ' ekledi';
      case 'shop.set':
        if(d.done === true) return name + ' aldı olarak işaretledi';
        if(d.done === false) return name + ' alınmadı olarak geri aldı';
        return 'listede ' + name + ' güncelledi';
      case 'shop.remove': return 'listeden ' + name + ' çıkardı';
      default: return name + ' üzerinde değişiklik yaptı';
    }
  }

  function relTime(iso){
    const t = Date.parse(iso); if(!isFinite(t)) return '';
    const diff = Date.now() - t;
    if(diff < 60000) return 'az önce';
    if(diff < 3600000) return Math.round(diff / 60000) + ' dk önce';
    const dt = new Date(t), now = new Date();
    const hm = dt.toLocaleTimeString('tr-TR', { hour:'2-digit', minute:'2-digit' });
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dd = Math.round((day(now) - day(dt)) / 86400000);
    if(dd === 0) return 'bugün ' + hm;
    if(dd === 1) return 'dün ' + hm;
    if(dd < 7) return dd + ' gün önce';
    return dt.toLocaleDateString('tr-TR', { day:'numeric', month:'short' });
  }

  /* Aynı kişi, aynı ürün, aynı tür hareket ve 2 dakika içinde: tek satır */
  function group(list){
    const out = [];
    for(const a of list){
      const last = out[out.length - 1];
      if(last && last.userId === a.userId && last.key === a.key && last.type === a.type &&
         Math.abs(Date.parse(last.at) - Date.parse(a.at)) < 120000){
        if(a.type === 'batch.delta' && last.d && a.d && typeof last.d.d === 'number' && typeof a.d.d === 'number'){
          last.d = Object.assign({}, last.d, { d: last.d.d + a.d.d });
        }
        if(a.type === 'batch.add' && last.d && a.d && typeof last.d.q === 'number' && typeof a.d.q === 'number'){
          last.d = Object.assign({}, last.d, { q: last.d.q + a.d.q });
        }
        continue;
      }
      out.push(Object.assign({}, a, { d: Object.assign({}, a.d || {}) }));
    }
    return out;
  }

  function load(kid, force){
    const c = cache[kid];
    if(!force && c && Date.now() - c.at < CACHE_MS) return Promise.resolve(c);
    if(loading[kid]) return loading[kid];
    if(typeof apiRequest !== 'function') return Promise.resolve(null);
    loading[kid] = apiRequest('/api/kitchens/' + encodeURIComponent(kid) + '/activity?limit=80')
      .then(r => (cache[kid] = { at: Date.now(), list: Array.isArray(r && r.activity) ? r.activity : [], needsMigration: !!(r && r.needsMigration) }))
      .catch(e => (cache[kid] = { at: Date.now(), list: [], error: (e && e.message) || 'Hareketler alınamadı.' }))
      .finally(() => { delete loading[kid]; });
    return loading[kid];
  }

  let showAll = false;

  function cardHtml(kid){
    const c = cache[kid];
    let body;
    if(!c) body = '<p class="muted">Yükleniyor…</p>';
    else if(c.error) body = '<p class="muted">' + esc2(c.error) + '</p>';
    else if(c.needsMigration) body = '<p class="muted">Hareket geçmişi sunucuda henüz açılmadı. Sunucu güncellemesi yapılınca burada görünecek.</p>';
    else{
      const rows = group(c.list);
      if(!rows.length) body = '<p class="muted">Henüz kayıtlı hareket yok. Bundan sonra eklenen, kullanılan ve silinen ürünler burada görünecek.</p>';
      else{
        const shown = showAll ? rows : rows.slice(0, 12);
        body = shown.map(a => `
          <div class="oh-row">
            <span class="oh-dot${a.me ? ' me' : ''}"></span>
            <div><span class="oh-who">${esc2(a.me ? 'Sen' : (a.userName || 'Bir üye'))}</span> ${verb(a)}</div>
            <span class="oh-time">${esc2(relTime(a.at))}</span>
          </div>`).join('') +
          (rows.length > 12 ? `<button class="btn ghost sm oh-more" data-oh="more">${showAll ? 'Daha az göster' : 'Tümünü göster (' + rows.length + ')'}</button>` : '');
      }
    }
    return `
      <div class="row spread" style="margin-bottom:6px">
        <b>Son hareketler</b>
        <button class="btn ghost sm" data-oh="refresh">Yenile</button>
      </div>
      <p class="muted" style="margin:0 0 6px;font-size:13px">Bu mutfakta kimin neyi eklediği, kullandığı ve sildiği. Son 90 gün.</p>
      ${body}`;
  }

  function paint(kid){
    const box = document.getElementById('kitchenBody'); if(!box) return;
    let card = box.querySelector('.oh-card');
    if(!card){
      card = document.createElement('div');
      card.className = 'card pad oh-card';
      card.style.marginBottom = '14px';
      // Üyeler kartının hemen arkasına; yoksa en alta
      const cards = Array.from(box.querySelectorAll(':scope > .card'));
      const members = cards.find(x => /Üyeleri ve Yetkiler/.test(x.textContent));
      if(members && members.nextSibling) box.insertBefore(card, members.nextSibling);
      else box.appendChild(card);
      card.addEventListener('click', ev => {
        const b = ev.target.closest('[data-oh]'); if(!b) return;
        if(b.dataset.oh === 'more'){ showAll = !showAll; paint(kid); }
        if(b.dataset.oh === 'refresh'){ b.disabled = true; load(kid, true).then(() => paint(kid)); }
      });
    }
    card.dataset.kid = kid;
    card.innerHTML = cardHtml(kid);
  }

  function activeRemoteKitchen(){
    try{
      const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
      if(!u || u.isGuest) return null;
      const k = typeof getActiveKitchen === 'function' ? getActiveKitchen() : null;
      if(!k || typeof isRemoteKitchen !== 'function' || !isRemoteKitchen(k.id) || k.accessLost) return null;
      return k;
    }catch(e){ return null; }
  }

  const orig = window.renderKitchenModalContent;
  if(typeof orig !== 'function') return;
  window.renderKitchenModalContent = function(){
    const r = orig.apply(this, arguments);
    const k = activeRemoteKitchen();
    if(k){
      paint(k.id);
      if(navigator.onLine !== false) load(k.id).then(() => { const c = document.querySelector('#kitchenBody .oh-card'); if(c && c.dataset.kid === k.id) paint(k.id); });
    }
    return r;
  };

  window.DNVActivity = { group, verb, relTime, load };
})();

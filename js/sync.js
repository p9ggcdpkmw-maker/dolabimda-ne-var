/* Senkronizasyon motoru (v21) — TEK protokol: js/kitchen-core.js işlemleri ↔ POST /api/kitchens/:id/sync
 *
 * Mantık ("taban + kuyruk"):
 *   base  = sunucudan gelen son kesinleşmiş mutfak durumu (dnv_sbase__<mutfak>)
 *   queue = henüz sunucuya ulaşmamış yerel işlemler          (dnv_squeue__<mutfak>)
 *   yerelde görünen durum = replay(base, queue)
 * Yerel her kayıt (savePantry/saveShop/saveMenus) → trackKitchenChange() → fark (diff) işlemlere dönüşür, kuyruğa eklenir.
 * İnternet varken kuyruk gönderilir; sunucu kabul ettiği (acked) işlemleri kuyruktan siler, reddedilenleri günlüğe yazar,
 * başarısız olanları KUYRUKTA tutar (kaybolmaz). Her işlemin opId'si vardır; aynı işlem iki kez gönderilse sunucu bir kez uygular.
 * Stok değişiklikleri FARK (delta) olarak gider → iki kullanıcı aynı anda değiştirse veri kaybı olmaz.
 */
const SYNC_STATE_KEY = 'dnv_sync_state';
const SYNC_POLL_MS = 30000;
const SYNC_BATCH = 100;

const syncBusy = {};          // mutfak → eşitleme sürüyor mu
const syncInFlight = new Set();   // gönderimdeki opId'ler (bunlara dokunulmaz / birleştirilmez)
let syncFlushTimer = null;
let syncLoopTimer = null;
let syncBackoffUntil = 0;
let syncLastError = '';
let syncAccessLostNotified = {};

const baseKey  = kid => `dnv_sbase__${kid}`;
const queueKey = kid => `dnv_squeue__${kid}`;
const rejKey   = kid => `dnv_srej__${kid}`;

function getSyncState(){
  const st = store.read(SYNC_STATE_KEY, null);
  return Object.assign({ apiUrl:'', lastSyncedAt:null }, (st && typeof st === 'object') ? st : {});
}
function saveSyncState(st){ return store.write(SYNC_STATE_KEY, st); }

function readBase(kid){
  const b = store.read(baseKey(kid), null);
  if(b && typeof b === 'object' && b.state) return { rev: Number.isInteger(b.rev) ? b.rev : -1, state: DNVCore.normalizeState(b.state), at: b.at || 0 };
  return { rev: -1, state: DNVCore.emptyState(), at: 0 };
}
function writeBase(kid, b){ store.write(baseKey(kid), b); }
function readQueue(kid){ const q = store.read(queueKey(kid), []); return Array.isArray(q) ? q : []; }
function writeQueue(kid, q){ store.write(queueKey(kid), q); }
function readRejected(kid){ const r = store.read(rejKey(kid), []); return Array.isArray(r) ? r : []; }

function isRemoteKitchen(kid){
  const k = getAllKitchens().find(x => x.id === kid);
  return !!(k && k.remote);
}
function remoteKitchensForUser(){
  const u = getCurrentUser();
  if(!u || u.isGuest) return [];
  return getUserAccessibleKitchens(u.id).filter(k => k.remote && !k.accessLost);
}
function pendingCountFor(kid){ return readQueue(kid).length; }
function totalPending(){ return remoteKitchensForUser().reduce((n, k) => n + pendingCountFor(k.id), 0); }

/* ---------- yerel veri ↔ kanonik durum ---------- */
function readLocalKitchen(kid){
  const arr = v => Array.isArray(v) ? v : [];
  return {
    pantry: arr(store.read(kitchenScopedKey(KEYS.pantry, kid), [])).map(makePantryItem).filter(p => p.name),
    shop:   arr(store.read(kitchenScopedKey(KEYS.shop, kid), [])),
    menus:  arr(store.read(kitchenScopedKey(KEYS.menus, kid), [])),
    meta:   store.read(kitchenScopedKey(KEYS.meta, kid), null)
  };
}
function toCanonical(local){
  const keyById = new Map(local.pantry.map(p => [p.id, DNVCore.normKey(p.name)]));
  return DNVCore.normalizeState({
    items: local.pantry,
    shop: local.shop.map(s => Object.assign({}, s, { pantryKey: s.pantryId && keyById.get(s.pantryId) ? keyById.get(s.pantryId) : '' })),
    menus: local.menus,
    meta: local.meta
  });
}

/* Sunucu/kuyruk durumunu yerel depoya (ve açık mutfaksa belleğe) yazar. Yerel kayıt kancasını TETİKLEMEZ. */
function applyCanonicalToLocal(kid, canon){
  const items = canon.items.map(it => makePantryItem(Object.assign({}, it)));
  const keyToId = new Map(items.map(p => [DNVCore.normKey(p.name), p.id]));
  const shopList = canon.shop.map(e => ({ id:e.id, name:e.name, cat:e.cat, pantryId: e.pantryKey ? (keyToId.get(e.pantryKey) || null) : null, auto:!!e.auto, reason:e.reason || '', done:!!e.done }));
  const menuList = canon.menus.map(m => Object.assign({}, m));
  const metaVal = canon.meta || { groups: [], locations: [] };

  const before = JSON.stringify(toCanonical({ pantry: store.read(kitchenScopedKey(KEYS.pantry, kid), []).map(makePantryItem), shop: store.read(kitchenScopedKey(KEYS.shop, kid), []), menus: store.read(kitchenScopedKey(KEYS.menus, kid), []), meta: store.read(kitchenScopedKey(KEYS.meta, kid), null) }));
  store.write(kitchenScopedKey(KEYS.pantry, kid), items);
  store.write(kitchenScopedKey(KEYS.shop, kid), shopList);
  store.write(kitchenScopedKey(KEYS.menus, kid), menuList);
  store.write(kitchenScopedKey(KEYS.meta, kid), metaVal);
  store.write(kitchenScopedKey(KEYS.fridge, kid), fridgeNames(items));
  const changed = before !== JSON.stringify(DNVCore.normalizeState(canon));

  if(kid === getActiveKitchenId()){
    // Açık pencerelerdeki nesne başvuruları bozulmasın diye diziler yerinde güncellenir
    const reconcile = (target, source) => {
      const byId = new Map(target.map(t => [t.id, t]));
      const out = source.map(s => {
        const ex = byId.get(s.id);
        if(!ex) return s;
        Object.keys(ex).forEach(k => delete ex[k]);
        return Object.assign(ex, s);
      });
      target.length = 0; out.forEach(o => target.push(o));
    };
    reconcile(pantry, items); reconcile(shop, shopList); reconcile(menus, menuList);
    homeMeta = JSON.parse(JSON.stringify(metaVal));
    fridge = fridgeNames(pantry);
    if(changed){
      if(typeof refreshPantryViews === 'function') refreshPantryViews();
      if(typeof renderSaved === 'function') renderSaved();
      if(typeof renderMenuItems === 'function') renderMenuItems();
    }
  }
  return changed;
}

function rebuildLocalFromBase(kid){
  return applyCanonicalToLocal(kid, DNVCore.replay(readBase(kid).state, readQueue(kid)));
}

/* ---------- yerel değişikliği işleme çevir ---------- */
function appendOps(kid, ops){
  const q = readQueue(kid);
  const now = Date.now();
  ops.forEach(op => {
    op.ts = now;
    if(op.type === 'batch.delta'){
      const same = q.find(o => !syncInFlight.has(o.opId) && o.type === 'batch.delta' && o.key === op.key && o.batchId === op.batchId);
      if(same){
        same.delta = DNVCore.r3(same.delta + op.delta);
        if(op.batch) same.batch = op.batch;
        if(same.delta === 0) q.splice(q.indexOf(same), 1);
        return;
      }
      const add = q.find(o => !syncInFlight.has(o.opId) && o.type === 'batch.add' && o.key === op.key && o.batch && o.batch.id === op.batchId);
      if(add){                                   // henüz gönderilmemiş parti eklemesine eklenen/düşülen miktarı doğrudan işle
        add.batch.qty = DNVCore.r3(add.batch.qty + op.delta);
        if(add.batch.qty <= 0) q.splice(q.indexOf(add), 1);
        return;
      }
    }
    if(op.type === 'menu.set'){
      const same = q.find(o => !syncInFlight.has(o.opId) && o.type === 'menu.set' && o.menu && o.menu.id === op.menu.id);
      if(same){ same.menu = op.menu; return; }
    }
    q.push(op);
  });
  writeQueue(kid, q.slice(-2000));
}

function trackKitchenChange(kid){
  kid = kid || (typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null);
  if(!kid || !isRemoteKitchen(kid)) return;
  try{
    const expected = DNVCore.replay(readBase(kid).state, readQueue(kid));
    const current = toCanonical(readLocalKitchen(kid));
    const ops = DNVCore.diffStates(expected, current);
    if(!ops.length) return;
    appendOps(kid, ops);
    renderSyncBadge();
    scheduleSync(800);
  }catch(e){ console.error('trackKitchenChange', e); }
}

/* ---------- gönderim ---------- */
function stripOp(o){
  const c = Object.assign({}, o); delete c.sent; return c;
}

async function syncKitchenNow(kid){
  if(syncBusy[kid] || !navigator.onLine || !apiEnabled()) return { ok:false, skipped:true };
  const user = getCurrentUser();
  if(!user || user.isGuest || !isRemoteKitchen(kid)) return { ok:false, skipped:true };
  syncBusy[kid] = true; renderSyncBadge();
  try{
    for(let round = 0; round < 25; round++){
      const base = readBase(kid);
      // Geçersiz biçimli yerel işlemleri (bozuk veri) sunucuya gitmeden ayıkla ve günlüğe yaz — sessizce kaybolmasın
      let queue = readQueue(kid);
      const bad = queue.filter(o => DNVCore.validateOp(o).error);
      if(bad.length){
        logRejected(kid, bad.map(o => ({ opId:o.opId, error:'Yerelde geçersiz işlem' })), bad);
        queue = queue.filter(o => !DNVCore.validateOp(o).error); writeQueue(kid, queue);
      }
      const batch = queue.slice(0, SYNC_BATCH);
      batch.forEach(o => syncInFlight.add(o.opId));
      let data;
      try{
        data = await apiRequest(`/api/kitchens/${encodeURIComponent(kid)}/sync`, { method:'POST', body:{ rev: base.rev, schema: DNVCore.SCHEMA_VERSION, ops: batch.map(stripOp) } });
      }catch(e){
        batch.forEach(o => syncInFlight.delete(o.opId));
        return handleSyncError(kid, e);
      }
      batch.forEach(o => syncInFlight.delete(o.opId));

      const acked = new Set(data.acked || []);
      const rejected = Array.isArray(data.rejected) ? data.rejected : [];
      const done = new Set([...acked, ...rejected.map(r => r.opId)]);
      queue = readQueue(kid).filter(o => !done.has(o.opId));     // gönderim sırasında eklenen yeni işlemler korunur
      writeQueue(kid, queue);
      if(rejected.length) logRejected(kid, rejected, batch);
      writeBase(kid, { rev: data.rev, state: data.state ? DNVCore.normalizeState(data.state) : base.state, at: Date.now() });
      rebuildLocalFromBase(kid);
      if(!queue.length || (!acked.size && !rejected.length)) break;
    }
    const st = getSyncState(); st.lastSyncedAt = new Date().toISOString(); saveSyncState(st);
    syncLastError = '';
    return { ok:true };
  }finally{
    syncBusy[kid] = false; renderSyncBadge();
  }
}

function logRejected(kid, rejected, sentOps){
  const log = readRejected(kid);
  rejected.forEach(r => {
    const op = (sentOps || []).find(o => o.opId === r.opId) || {};
    log.unshift({ opId:r.opId, type:op.type || '', error:r.error || 'Reddedildi', at:new Date().toISOString() });
  });
  store.write(rejKey(kid), log.slice(0, 50));
  if(typeof toast === 'function') toast(`${rejected.length} işlem sunucu tarafından reddedildi (Senkron ekranında ayrıntı var).`);
}

function handleSyncError(kid, e){
  if(e && e.offline){ syncLastError = 'offline'; return { ok:false, offline:true }; }
  syncLastError = (e && e.message) || 'Hata';
  if(e && e.status === 401){ return { ok:false, auth:true }; }
  if(e && e.status === 426){                                                   // bu ev v22'ye geçti, bu istemci eski: işlemler cihazda kalır
    if(!syncAccessLostNotified['upgrade']){ syncAccessLostNotified['upgrade'] = true; toast('Bu ev uygulamanın yeni sürümüne geçti. Lütfen sayfayı yenileyin / uygulamayı güncelleyin. Bekleyen işlemler cihazda saklanıyor.'); }
    return { ok:false, upgrade:true };
  }                 // oturumu api.js ele alır
  if(e && e.status === 403){
    const all = getAllKitchens(); const k = all.find(x => x.id === kid);
    if(k && !syncAccessLostNotified[kid]){
      syncAccessLostNotified[kid] = true;
      toast(`"${k.name}" mutfağına erişiminiz kalmamış görünüyor. Bekleyen işlemler cihazda saklanıyor.`);
      if(typeof refreshKitchensFromServer === 'function') refreshKitchensFromServer().catch(() => {});
    }
    return { ok:false, forbidden:true };
  }
  if(e && (e.status === 429 || e.status === 409 || e.status >= 500)) syncBackoffUntil = Date.now() + 15000;
  return { ok:false, error:syncLastError };
}

async function syncAllKitchens(){
  if(!navigator.onLine || !apiEnabled() || Date.now() < syncBackoffUntil) return;
  const user = getCurrentUser(); if(!user || user.isGuest) return;
  const act = getActiveKitchenId();
  const list = remoteKitchensForUser().sort((a, b) => (a.id === act ? -1 : 0) - (b.id === act ? -1 : 0));
  for(const k of list) await syncKitchenNow(k.id);
  renderSyncBadge();
  if(typeof syncMyPhotos === 'function') syncMyPhotos().catch(() => {});   // tariflere eklenen fotoğraflar
}

function scheduleSync(ms = 800){
  clearTimeout(syncFlushTimer);
  syncFlushTimer = setTimeout(() => { syncAllKitchens().catch(() => {}); }, ms);
}

function startSyncLoop(){
  clearInterval(syncLoopTimer);
  syncLoopTimer = setInterval(() => { if(!document.hidden) syncAllKitchens().catch(() => {}); }, SYNC_POLL_MS);
}

/* ---------- arayüz ---------- */
function renderSyncBadge(){
  const btn = $('#syncStatusBtn'); if(!btn) return;
  const user = getCurrentUser();
  const pending = totalPending();
  const busy = Object.values(syncBusy).some(Boolean);
  if(!user || user.isGuest){
    btn.innerHTML = uiIcon('save') + ' Yerel'; btn.title = 'Veriler yalnızca bu cihazda. Cihazlar arası eşitleme için hesap açın.'; return;
  }
  if(!navigator.onLine){ btn.innerHTML = uiIcon('wifi-off') + ` Çevrimdışı${pending ? ` (${pending})` : ''}`; btn.title = 'İnternet yok. İşlemler cihazda bekliyor, bağlantı gelince otomatik gönderilecek.'; return; }
  if(busy){ btn.innerHTML = uiIcon('refresh-cw') + ' Eşitleniyor...'; return; }
  if(pending){ btn.innerHTML = uiIcon('cloud') + ` ${pending} bekliyor`; btn.title = syncLastError ? 'Son deneme: ' + syncLastError : 'Gönderilmeyi bekleyen işlemler var.'; return; }
  btn.innerHTML = uiIcon('cloud') + ' Güncel'; btn.title = 'Tüm veriler eşitlendi.';
}

function openSyncModal(){
  const box = $('#syncBody'); if(!box) return;
  const st = getSyncState();
  const user = getCurrentUser();
  const logged = user && !user.isGuest;
  const ks = logged ? remoteKitchensForUser() : [];
  const rows = ks.map(k => {
    const q = readQueue(k.id), rej = readRejected(k.id);
    return `<div class="p-row"><div class="p-main"><b>${esc(k.name)}</b>
      <div class="p-sub">Bekleyen işlem: <b>${q.length}</b> · Sunucu sürümü: ${readBase(k.id).rev}${rej.length ? ` · <span style="color:var(--danger)">${rej.length} reddedilen</span>` : ''}</div>
      ${rej.slice(0, 3).map(r => `<div class="p-sub">${uiIcon('triangle-alert')} ${esc(r.type)}: ${esc(r.error)}</div>`).join('')}</div>
      <span class="st ${q.length ? 'st-batch' : 'st-ok'}">${q.length ? uiIcon('hourglass') + ' Kuyrukta' : '✓ Güncel'}</span></div>`;
  }).join('');
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('cloud')} Senkronizasyon &amp; Çevrimdışı Kuyruk</h2>
    <p class="muted" style="margin-bottom:12px">
      İnternet yokken yaptığınız stok ve alışveriş değişiklikleri cihazda saklanır, bağlantı gelince <b>otomatik</b> gönderilir.
      Aynı işlem iki kez gönderilse bile sunucu bir kez uygular; iki kişi aynı ürünü değiştirirse miktarlar toplanır (veri kaybı olmaz).
    </p>
    <div class="card pad" style="background:var(--soft);margin-bottom:14px">
      <div class="row spread">
        <div>
          <b>Bağlantı:</b> ${navigator.onLine ? '<span class="st st-ok">' + uiIcon('circle-check') + ' Çevrimiçi</span>' : '<span class="st st-warn">' + uiIcon('circle-alert') + ' Çevrimdışı</span>'}
          <div class="muted" style="margin-top:4px">Hesap: <b>${logged ? esc(user.email) : 'Giriş yapılmadı (yerel mod)'}</b></div>
          <div class="muted">Son başarılı eşitleme: <b>${st.lastSyncedAt ? new Date(st.lastSyncedAt).toLocaleString('tr-TR') : '—'}</b></div>
          ${syncLastError && syncLastError !== 'offline' ? `<div style="color:var(--danger);font-size:12px">Son hata: ${esc(syncLastError)}</div>` : ''}
        </div>
        <div class="row"><button type="button" class="btn sm" id="syncNowBtn" ${logged ? '' : 'disabled'}>${uiIcon('refresh-cw')} Şimdi Eşitle</button></div>
      </div>
    </div>
    ${logged ? `<div class="card pad" style="margin-bottom:14px"><b>${uiIcon('house')} Mutfaklar</b><div style="margin-top:8px">${rows || '<p class="muted">Eşitlenecek mutfak yok.</p>'}</div></div>` : `
    <div class="card pad" style="margin-bottom:14px">
      <b>Hesap gerekli</b>
      <p class="muted" style="margin:4px 0 8px">Cihazlar arası eşitleme ve ortak mutfaklar için önce giriş yapın veya hesap oluşturun.</p>
      <button type="button" class="btn sm" id="syncGoAuthBtn">${uiIcon('user')} Giriş / Kayıt</button>
    </div>`}
    <details class="card pad">
      <summary style="cursor:pointer;font-weight:700">${uiIcon('settings')} Gelişmiş: Bulut sunucu adresi</summary>
      <p class="muted" style="margin:6px 0 8px">Kendi Cloudflare Worker adresinizi girin (örn. https://dolabimda-ne-var-api.kullanici.workers.dev). Gizli anahtarlar istemciye asla girilmez.</p>
      <div class="add-row">
        <input id="syncApiUrlInp" value="${esc(st.apiUrl || '')}" placeholder="${esc(DNV_CONFIG.apiBase || 'https://...workers.dev')}">
        <button type="button" class="btn ghost sm" id="syncSaveApiBtn">Kaydet</button>
        <button type="button" class="btn ghost sm" id="syncTestApiBtn">Bağlantıyı Test Et</button>
      </div>
      <div id="syncApiMsg" class="muted" style="margin-top:6px"></div>
    </details>`;
  openModal('syncModal');

  if($('#syncNowBtn')) $('#syncNowBtn').onclick = async () => {
    syncBackoffUntil = 0;
    await syncAllKitchens();
    toast(syncLastError && syncLastError !== 'offline' ? 'Eşitleme tamamlanamadı: ' + syncLastError : 'Eşitleme kontrol edildi ✓');
    openSyncModal();
  };
  if($('#syncGoAuthBtn')) $('#syncGoAuthBtn').onclick = () => { closeModal('syncModal'); openAuthModal('auto'); };
  $('#syncSaveApiBtn').onclick = () => {
    const v = $('#syncApiUrlInp').value.trim();
    if(v && !/^https:\/\/[^\s/]+(\/.*)?$/i.test(v) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(v)){
      $('#syncApiMsg').textContent = 'Adres https:// ile başlamalıdır.'; return;
    }
    const s = getSyncState(); s.apiUrl = v.replace(/\/+$/, ''); saveSyncState(s);
    toast(s.apiUrl ? 'Bulut adresi kaydedildi ✓' : 'Varsayılan adres kullanılacak.');
    openSyncModal();
  };
  $('#syncTestApiBtn').onclick = async () => {
    const msg = $('#syncApiMsg'); msg.textContent = 'Test ediliyor...';
    try{
      const base = ($('#syncApiUrlInp').value.trim() || getApiBase()).replace(/\/+$/, '');
      const r = await fetch(base + '/api/health', { cache:'no-store' });
      const d = await r.json();
      msg.textContent = d && d.ok ? `Bağlandı (sürüm ${d.version}). ${d.configured && d.configured.mail ? '' : 'E-posta servisi yapılandırılmamış. '}${d.configured && d.configured.cors ? '' : 'ALLOWED_ORIGINS boş.'}` : 'Beklenmeyen yanıt.';
    }catch(e){ msg.textContent = 'Ulaşılamadı (adres, CORS veya internet).'; }
  };
}

function initSync(){
  if($('#syncStatusBtn')) $('#syncStatusBtn').addEventListener('click', openSyncModal);
  if($('#syncClose')) $('#syncClose').addEventListener('click', () => closeModal('syncModal'));
  if($('#syncModal')) $('#syncModal').addEventListener('click', e => { if(e.target.id === 'syncModal') closeModal('syncModal'); });

  addEventListener('online', () => {
    renderSyncBadge();
    if(totalPending()) toast('İnternet geldi. Bekleyen işlemler gönderiliyor...');
    syncBackoffUntil = 0; scheduleSync(300);
  });
  addEventListener('offline', () => {
    renderSyncBadge();
    if(remoteKitchensForUser().length) toast('Çevrimdışı mod: işlemleriniz cihazda güvenle saklanıyor.');
  });
  document.addEventListener('visibilitychange', () => { if(!document.hidden) scheduleSync(200); });
  addEventListener('focus', () => scheduleSync(500));

  // Başka sekmede yapılan değişiklikleri yakala
  addEventListener('storage', e => {
    if(!e.key) return;
    const kid = getActiveKitchenId();
    if(e.key === KEYS.session || e.key === KEYS.activeKitchen || e.key === KEYS.kitchens ||
       (kid && (e.key === kitchenScopedKey(KEYS.pantry, kid) || e.key === kitchenScopedKey(KEYS.shop, kid) || e.key === kitchenScopedKey(KEYS.menus, kid)))){
      if(typeof reloadActiveUserAndKitchenData === 'function') reloadActiveUserAndKitchenData();
      renderSyncBadge();
    }
  });

  renderSyncBadge();
  startSyncLoop();
  // açılışta: oturum/mutfak listesini tazele, sonra bekleyen kuyruğu gönder ve güncel durumu çek
  refreshAccountState().catch(() => {}).finally(() => scheduleSync(300));
}

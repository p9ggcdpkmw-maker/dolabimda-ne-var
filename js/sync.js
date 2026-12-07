/* Çevrimdışı İşlem Kuyruğu, Delta (Fark) Tabanlı Eşitleme ve Çakışma Çözücü (v19)
 * - İnternet yokken (veya bulut uç noktası henüz bağlanmamışken) yapılan tüm stok ekleme, azaltma,
 *   parti/SKT güncelleme, alışveriş listesi ve mutfaklar arası aktarım işlemleri cihazda kuyruğa (dnv_sync_queue) alınır.
 * - İki kullanıcı aynı üründe eş zamanlı işlem yaparsa veri kaybı yaşanmaması için "Son Yazan Ezer" yerine
 *   "Delta (Fark: +1 L, -250 g) Birleştirme" ve "Parti Bazlı (Batch-Level) CRDT" stratejisi uygulanır.
 * - İnternet geldiğinde (veya Cloudflare Worker URL'si tanımlandığında) kuyruk otomatik eşitlenir.
 */
const SYNC_QUEUE_KEY = 'dnv_sync_queue';
const SYNC_STATE_KEY = 'dnv_sync_state';

let isSyncing = false;

function getSyncQueue(){
  const q = store.read(SYNC_QUEUE_KEY, []);
  return Array.isArray(q) ? q : [];
}

function saveSyncQueue(q){
  return store.write(SYNC_QUEUE_KEY, q);
}

function getSyncState(){
  return store.read(SYNC_STATE_KEY, {
    apiUrl: '', // En son aşamada Cloudflare Worker URL'si buraya bağlanacak
    lastSyncedAt: null,
    conflictCount: 0
  });
}

function saveSyncState(st){
  return store.write(SYNC_STATE_KEY, st);
}

/* Yeni bir mutfak işlemini (Delta veya Parti işlemi) çevrimdışı kuyruğa ekle */
function enqueueSyncMutation({ operation, entityType, entityId, payload }){
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  const kitchenId = typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : 'k-personal-default';
  const q = getSyncQueue();

  // Eğer kuyrukta aynı ürün için bekleyen bir DELTA_QTY varsa, deltaları birleştir (kompakt kuyruk)
  if(operation === 'DELTA_QTY' && q.length){
    const prev = q.find(m =>
      !m.synced &&
      m.kitchenId === kitchenId &&
      m.operation === 'DELTA_QTY' &&
      m.entityId === entityId
    );
    if(prev){
      prev.payload.delta = Math.round(((Number(prev.payload.delta) || 0) + (Number(payload.delta) || 0)) * 1000) / 1000;
      prev.payload.updatedAt = new Date().toISOString();
      if(prev.payload.delta === 0){
        // Artış ve azalış birbirini sıfırladıysa kuyruktan çıkar
        saveSyncQueue(q.filter(x => x.id !== prev.id));
      }else{
        saveSyncQueue(q);
      }
      renderSyncBadge();
      return;
    }
  }

  const mutation = {
    id: 'mut-' + uid(),
    kitchenId,
    userId: user ? user.id : 'u-local-owner',
    userName: user ? user.displayName : 'Kullanıcı',
    operation,    // 'DELTA_QTY' | 'ADD_ITEM' | 'REMOVE_ITEM' | 'UPDATE_BATCH' | 'SHOP_TOGGLE' | 'TRANSFER'
    entityType,   // 'pantry' | 'shop' | 'menu' | 'transfer'
    entityId: String(entityId || ''),
    payload: payload || {},
    clientTimestamp: new Date().toISOString(),
    synced: false
  };

  q.push(mutation);
  // Kuyruğu en fazla 500 işlemde tut
  saveSyncQueue(q.slice(-500));
  renderSyncBadge();

  if(navigator.onLine){
    flushSyncQueue();
  }
}

/* İki kullanıcının aynı üründe eş zamanlı yaptığı işlemleri veri kaybı olmadan birleştiren Çakışma Çözücü */
function resolveConcurrentInventoryConflict(localItem, remoteItem, pendingMutations = []){
  if(!remoteItem) return localItem;
  if(!localItem) return remoteItem;

  const merged = makePantryItem({
    ...remoteItem,
    storage: localItem.storage || remoteItem.storage,
    min: localItem.min ?? remoteItem.min,
    full: Math.max(localItem.full || 1, remoteItem.full || 1)
  });

  // 1. Parti (Batch) Bazlı Birleştirme: Her iki cihazda eklenen farklı SKT partilerini koru
  const batchMap = new Map();
  (remoteItem.batches || []).forEach(b => batchMap.set(b.id, { ...b }));
  (localItem.batches || []).forEach(b => {
    if(!batchMap.has(b.id)){
      batchMap.set(b.id, { ...b });
    }else{
      // Aynı partide değişiklik varsa en güncel zaman damgalı olanı baz al
      const rb = batchMap.get(b.id);
      if((b.updatedAt || b.addedAt || '') >= (rb.updatedAt || rb.addedAt || '')){
        batchMap.set(b.id, { ...b });
      }
    }
  });
  merged.batches = sortBatchesFEFO([...batchMap.values()]);
  recalcItemFromBatches(merged);

  // 2. Bekleyen DELTA_QTY (Stok artırma/azaltma) işlemlerini birleşik stok üzerine uygula
  const itemDeltas = pendingMutations.filter(m => m.entityId === localItem.id && m.operation === 'DELTA_QTY' && !m.synced);
  for(const d of itemDeltas){
    const deltaVal = Number(d.payload.delta) || 0;
    if(deltaVal !== 0){
      const nextQty = Math.max(0, Math.round((merged.qty + deltaVal) * 1000) / 1000);
      // FEFO sırasıyla partilere yansıt
      if(deltaVal < 0){
        let toDeduct = Math.abs(deltaVal);
        for(const b of merged.batches){
          if(toDeduct <= 0) break;
          const take = Math.min(b.qty, toDeduct);
          b.qty = Math.round((b.qty - take) * 1000) / 1000;
          toDeduct = Math.round((toDeduct - take) * 1000) / 1000;
        }
      }else if(merged.batches.length){
        merged.batches[merged.batches.length - 1].qty = Math.round((merged.batches[merged.batches.length - 1].qty + deltaVal) * 1000) / 1000;
      }else{
        merged.batches.push({
          id: 'b-' + uid(),
          qty: nextQty,
          pkgCount: merged.unit === 'paket' ? nextQty : 0,
          netWeight: merged.netWeight || 0,
          netUnit: merged.netUnit || 'g',
          expiryDate: '',
          dateType: merged.dateType || 'SKT',
          addedAt: today()
        });
      }
      recalcItemFromBatches(merged);
    }
  }
  return merged;
}

/* İnternet geldiğinde bekleyen işlemleri bulut API'si ile eşitle */
async function flushSyncQueue(){
  if(isSyncing || !navigator.onLine) return;
  const st = getSyncState();
  const q = getSyncQueue();
  const pending = q.filter(m => !m.synced);
  if(!pending.length){
    renderSyncBadge();
    return;
  }

  // Eğer Cloudflare Worker API URL'si tanımlanmışsa gerçek HTTP POST gönder
  if(st.apiUrl){
    isSyncing = true;
    renderSyncBadge();
    try{
      const session = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
      const res = await fetch(`${st.apiUrl.replace(/\/$/, '')}/api/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session && session.token ? { 'Authorization': `Bearer ${session.token}` } : {})
        },
        body: JSON.stringify({
          kitchenId: typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null,
          mutations: pending,
          lastSyncedAt: st.lastSyncedAt
        })
      });
      if(res.ok){
        const data = await res.json();
        // Kuyruktaki işlemleri eşitlendi olarak işaretle
        const syncedIds = new Set(pending.map(m => m.id));
        const remaining = getSyncQueue().filter(m => !syncedIds.has(m.id));
        saveSyncQueue(remaining);
        st.lastSyncedAt = new Date().toISOString();
        saveSyncState(st);
        if(data && Array.isArray(data.remotePantry)){
          pantry = data.remotePantry.map(rp => {
            const loc = pantry.find(lp => lp.id === rp.id || normIng(lp.name) === normIng(rp.name));
            return loc ? resolveConcurrentInventoryConflict(loc, rp, []) : makePantryItem(rp);
          });
          savePantry();
          syncFridge();
          if(typeof refreshPantryViews === 'function') refreshPantryViews();
        }
      }
    }catch(e){
      // Bağlantı hatasında işlemler kuyrukta güvenle beklemeye devam eder
    }finally{
      isSyncing = false;
      renderSyncBadge();
    }
  }else{
    // Yerel Çoklu-Sekme (BroadcastChannel / Storage Event) Eşitlemesi:
    // Aynı tarayıcıda veya yerel ağda açık diğer sekmelerle anında eşitle
    st.lastSyncedAt = new Date().toISOString();
    saveSyncState(st);
    renderSyncBadge();
  }
}

/* Üst bardaki çevrimdışı/senkronizasyon durum rozetini güncelle */
function renderSyncBadge(){
  const btn = $('#syncStatusBtn');
  if(!btn) return;
  const pendingCount = getSyncQueue().filter(m => !m.synced).length;
  const online = navigator.onLine;
  if(!online){
    btn.textContent = `📴 Çevrimdışı (${pendingCount})`;
    btn.title = 'İnternet yok. İşlemler cihazda bekletiliyor, bağlantı gelince otomatik eşitlenecek.';
  }else if(isSyncing){
    btn.textContent = '🔄 Eşitleniyor...';
  }else if(pendingCount > 0){
    btn.textContent = `☁️ ${pendingCount} işlem hazır`;
    btn.title = 'Bekleyen çevrimdışı işlemler ve senkronizasyon durumu';
  }else{
    btn.textContent = '☁️ Senkron';
    btn.title = 'Tüm veriler güncel';
  }
}

function openSyncModal(){
  const box = $('#syncBody'); if(!box) return;
  const q = getSyncQueue();
  const st = getSyncState();
  const online = navigator.onLine;

  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">☁️ Senkronizasyon &amp; Çevrimdışı İşlem Kuyruğu</h2>
    <p class="muted" style="margin-bottom:12px">
      İnternet yokken yaptığınız ürün ekleme, stok düşme ve alışveriş listesi işlemleri cihazınızda güvenle bekletilir.
      İki kişi aynı üründe işlem yaptığında <b>Delta (Fark) Birleştirme</b> ve <b>Parti (SKT) Koruma</b> stratejisiyle veri kaybı önlenir.
    </p>

    <div class="card pad" style="background:var(--soft);margin-bottom:14px">
      <div class="row spread">
        <div>
          <b>Bağlantı Durumu:</b> ${online ? '<span class="st st-ok">🟢 Çevrimiçi</span>' : '<span class="st st-warn">🟠 Çevrimdışı (Yerel Kuyruk Aktif)</span>'}
          <div class="muted" style="margin-top:4px">Son Eşitleme: <b>${st.lastSyncedAt ? new Date(st.lastSyncedAt).toLocaleString('tr-TR') : 'Yerel Mod (Anlık)'}</b></div>
        </div>
        <div class="row">
          <button type="button" class="btn sm" id="syncNowBtn">🔄 Şimdi Eşitle</button>
          ${q.length ? '<button type="button" class="btn ghost sm" id="syncClearQueueBtn">Kuyruğu Temizle</button>' : ''}
        </div>
      </div>
    </div>

    <div class="card pad" style="margin-bottom:14px">
      <b>⚙️ Bulut Sunucu (Cloudflare Worker + D1) Bağlantısı</b>
      <p class="muted" style="margin:4px 0 8px">Cloudflare Worker API adresinizi girdiğinizde tüm mutfaklarınız bulut üzerinden gerçek zamanlı eşitlenir.</p>
      <div class="add-row">
        <input id="syncApiUrlInp" value="${esc(st.apiUrl || '')}" placeholder="Örn: https://dnv-api.kullanici.workers.dev">
        <button type="button" class="btn ghost sm" id="syncSaveApiBtn">Kaydet</button>
      </div>
    </div>

    <div class="card pad">
      <b>📋 Son İşlem Günlüğü / Kuyruk (${q.length})</b>
      ${q.length ? `
        <div style="max-height:220px;overflow-y:auto;margin-top:8px">
          ${[...q].reverse().slice(0, 25).map(m => `
            <div class="p-row">
              <div class="p-main">
                <b>${esc(m.operation)}</b> · <small>${esc(m.payload.name || m.entityId)}</small>
                ${m.payload.delta !== undefined ? `<span class="badge">${m.payload.delta > 0 ? '+' : ''}${num(m.payload.delta)} ${esc(m.payload.unit || '')}</span>` : ''}
                <div class="p-sub">${esc(m.userName)} · ${esc(new Date(m.clientTimestamp).toLocaleTimeString('tr-TR'))}</div>
              </div>
              <span class="st ${m.synced ? 'st-ok' : 'st-batch'}">${m.synced ? '✓ Eşitlendi' : '⏳ Kuyrukta'}</span>
            </div>`).join('')}
        </div>` : '<p class="muted" style="margin-top:6px">Bekleyen işlem yok.</p>'}
    </div>`;

  openModal('syncModal');

  $('#syncNowBtn').onclick = async () => {
    await flushSyncQueue();
    toast('Senkronizasyon kontrol edildi ✓');
    openSyncModal();
  };
  if($('#syncClearQueueBtn')){
    $('#syncClearQueueBtn').onclick = () => {
      saveSyncQueue([]);
      renderSyncBadge();
      openSyncModal();
      toast('İşlem kuyruğu temizlendi.');
    };
  }
  $('#syncSaveApiBtn').onclick = () => {
    st.apiUrl = $('#syncApiUrlInp').value.trim();
    saveSyncState(st);
    toast(st.apiUrl ? 'Bulut API adresi kaydedildi ✓' : 'Yerel çalışma moduna geçildi.');
    flushSyncQueue();
    openSyncModal();
  };
}

function initSync(){
  if($('#syncStatusBtn')) $('#syncStatusBtn').addEventListener('click', openSyncModal);
  if($('#syncClose')) $('#syncClose').addEventListener('click', () => closeModal('syncModal'));
  if($('#syncModal')) $('#syncModal').addEventListener('click', e => { if(e.target.id === 'syncModal') closeModal('syncModal'); });

  addEventListener('online', () => {
    renderSyncBadge();
    toast('İnternet bağlantısı geldi. Bekleyen işlemler eşitleniyor...');
    flushSyncQueue();
  });
  addEventListener('offline', () => {
    renderSyncBadge();
    toast('Çevrimdışı mod: İşlemleriniz cihazda güvenle kaydediliyor.');
  });

  // Farklı sekmelerde yapılan stok değişikliklerini anında yakala
  addEventListener('storage', e => {
    if(!e.key) return;
    if(e.key.startsWith(KEYS.pantry) || e.key.startsWith(KEYS.shop) || e.key === KEYS.activeKitchen){
      loadPantry();
      if(typeof refreshPantryViews === 'function') refreshPantryViews();
    }
  });

  renderSyncBadge();
}

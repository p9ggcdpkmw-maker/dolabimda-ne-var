/* Çoklu Mutfak (Ortak & Kişisel), Davetler, Roller ve Mutfaklar Arası Aktarım (v21)
 * - Hesaplı kullanıcıda mutfaklar, üyelikler ve davetler SUNUCUDA tutulur (yetki kontrolü Worker'da); burada yalnızca önbellek vardır.
 * - Misafir (hesapsız) modda yalnızca bu cihaza özel kişisel mutfak vardır; ortak mutfak ve davet hesap gerektirir.
 * - Her mutfağın stok / alışveriş / menü verisi birbirinden izoledir (kitchenScopedKey).
 * - Aktarım: 'copy' kaynağı değiştirmez, 'move' kaynaktan düşer; yetersiz stokta ikisi de engellenir.
 */
let activeKitchenId = null;

function getAllKitchens(){
  const list = store.read(KEYS.kitchens, []);
  return Array.isArray(list) ? list : [];
}
function saveAllKitchens(list){ return store.write(KEYS.kitchens, list); }
function getAllTransfers(){
  const list = store.read(KEYS.transfers, []);
  return Array.isArray(list) ? list : [];
}
function saveAllTransfers(list){ return store.write(KEYS.transfers, list); }

/* Kullanıcının aktif üye olduğu mutfaklar (başkasının mutfağına izinsiz erişilemez; asıl denetim sunucudadır) */
function getUserAccessibleKitchens(userId = null){
  const cu = getCurrentUser();
  const uidToCheck = userId || (cu ? cu.id : GUEST_ID);
  return getAllKitchens().filter(k =>
    !k.accessLost && Array.isArray(k.members) && k.members.some(m => m.userId === uidToCheck && m.status === 'active'));
}
function getUserKitchenRole(kitchenId, userId = null){
  const cu = getCurrentUser();
  const uidToCheck = userId || (cu ? cu.id : GUEST_ID);
  const k = getAllKitchens().find(x => x.id === kitchenId);
  if(!k || !Array.isArray(k.members)) return null;
  const mem = k.members.find(m => m.userId === uidToCheck && m.status === 'active');
  return mem ? mem.role : null;
}
function getActiveKitchenId(){ return activeKitchenId; }
function getActiveKitchen(){
  const list = getUserAccessibleKitchens();
  return list.find(k => k.id === activeKitchenId) || list[0] || null;
}
function getPendingJoins(){
  const cu = getCurrentUser(); if(!cu || cu.isGuest) return [];
  return getAllKitchens().filter(k => k.remote && (k.members || []).some(m => m.userId === cu.id && m.status === 'pending'));
}

/* Açılışta etkin mutfağı seç; misafir için varsayılan yerel kişisel mutfağı oluştur */
function ensureUserKitchens(user){
  if(!user || !user.id) return;
  let all = getAllKitchens();
  let accessible = all.filter(k => !k.accessLost && Array.isArray(k.members) && k.members.some(m => m.userId === user.id && m.status === 'active'));

  if(!accessible.length){
    // Misafir: yerel kişisel mutfak. Hesaplı ama mutfaklar henüz sunucudan alınamadıysa: geçici yerel kişisel mutfak (sunucu mutfağı gelince o seçilir).
    const personalId = user.isGuest ? 'k-personal-default' : 'k-personal-' + user.id;
    const personalKitchen = {
      id: personalId,
      name: user.isGuest ? 'Kişisel Mutfağım' : `${user.displayName} — Kişisel Mutfak`,
      type: 'personal',
      ownerId: user.id,
      members: [{ userId:user.id, displayName:user.displayName, email:user.email, role:'kitchen_admin', status:'active', joinedAt:new Date().toISOString() }],
      createdAt: new Date().toISOString()
    };
    if(!all.some(k => k.id === personalId)){ all.push(personalKitchen); saveAllKitchens(all); }
    else{ const ex = all.find(k => k.id === personalId); ex.members = personalKitchen.members; ex.accessLost = false; saveAllKitchens(all); }
    accessible = [all.find(k => k.id === personalId)];

    // v16–v17'den kalan kök anahtarlar yalnızca varsayılan misafir mutfağına bir kez taşınır
    if(user.isGuest){
      const rootPantry = store.read(KEYS.pantry, null);
      const scopedPantryKey = `${KEYS.pantry}__${personalId}`;
      if(rootPantry && store.read(scopedPantryKey, null) === null){
        store.write(scopedPantryKey, rootPantry);
        store.write(`${KEYS.shop}__${personalId}`, store.read(KEYS.shop, []));
        store.write(`${KEYS.menus}__${personalId}`, store.read(KEYS.menus, []));
      }
    }
  }
  const savedActive = store.read(KEYS.activeKitchen, null);
  if(savedActive && accessible.some(k => k.id === savedActive)) activeKitchenId = savedActive;
  else{ activeKitchenId = accessible[0].id; store.write(KEYS.activeKitchen, activeKitchenId); }
}

/* v17–v20 yerel hesabın mutfaklarını, bu cihazın misafir sahibine bağla (veri kaybolmaz) */
function rebindLegacyKitchensToGuest(legacyUserId){
  const all = getAllKitchens();
  all.forEach(k => {
    if(k.remote) return;
    if(k.ownerId === legacyUserId) k.ownerId = GUEST_ID;
    (k.members || []).forEach(m => { if(m.userId === legacyUserId){ m.userId = GUEST_ID; m.displayName = 'Mutfağım (Kişisel)'; m.email = 'kisisel@dolabimda.local'; } });
    // aynı kullanıcı birden fazla kez üye görünmesin
    const seen = new Set();
    k.members = (k.members || []).filter(m => { const key = m.userId; if(seen.has(key)) return false; seen.add(key); return true; });
  });
  saveAllKitchens(all);
}

/* ---------- sunucu ↔ yerel mutfak listesi ---------- */
async function refreshKitchensFromServer(){
  const user = getCurrentUser();
  if(!user || user.isGuest || !apiEnabled()) return;
  const d = await apiRequest('/api/kitchens');
  const serverList = Array.isArray(d.kitchens) ? d.kitchens : [];
  const prevRemote = new Map(getAllKitchens().filter(k => k.remote).map(k => [k.id, k]));
  const local = getAllKitchens().filter(k => !k.remote);
  const out = [...local];
  const seen = new Set();
  serverList.forEach(sk => {
    seen.add(sk.id);
    const prev = prevRemote.get(sk.id);
    if(sk.status !== 'active'){
      out.push({ id:sk.id, name:sk.name, type:sk.type, remote:true, ownerId:'', createdAt: prev ? prev.createdAt : new Date().toISOString(),
        members:[{ userId:user.id, displayName:user.displayName, email:user.email, role:'member', status:sk.status }] });
      return;
    }
    out.push({ id:sk.id, name:sk.name, type:sk.type, remote:true, ownerId:sk.ownerId, rev:sk.rev,
      createdAt: prev ? prev.createdAt : new Date().toISOString(), invites: sk.invites || [],
      members: (sk.members || []).map(m => ({ userId:m.userId, displayName:m.displayName, email:m.email || '', role:m.role, status:m.status, joinedAt:m.joinedAt })) });
  });
  // Sunucuda artık görünmeyen (çıkarılmış) mutfaklar: bekleyen işlem varsa veri cihazda korunur ama erişim kapatılır
  prevRemote.forEach((k, id) => {
    if(seen.has(id)) return;
    if(typeof pendingCountFor === 'function' && pendingCountFor(id) > 0) out.push(Object.assign({}, k, { accessLost:true, members:[] }));
    else purgeKitchenCache(id);
  });
  saveAllKitchens(out);
  // Etkin mutfak hâlâ geçerli mi?
  if(typeof ensureUserKitchens === 'function') ensureUserKitchens(user);
  if(typeof renderTopBarKitchenAndAuth === 'function') renderTopBarKitchenAndAuth();
}

function purgeKitchenCache(kid){
  [KEYS.pantry, KEYS.shop, KEYS.menus, KEYS.fridge].forEach(b => localStorage.removeItem(`${b}__${kid}`));
  ['dnv_sbase__', 'dnv_squeue__', 'dnv_srej__'].forEach(b => localStorage.removeItem(b + kid));
}

/* Çıkış / oturum kaybında sunucu mutfaklarını listeden kaldır. Bekleyen işlemi olmayanların yerel önbelleği de silinir. */
function detachRemoteKitchens(){
  const all = getAllKitchens();
  all.filter(k => k.remote).forEach(k => {
    if(typeof pendingCountFor === 'function' && pendingCountFor(k.id) > 0) return;     // gönderilmemiş işlem varsa önbellek korunur
    purgeKitchenCache(k.id);
  });
  saveAllKitchens(all.filter(k => !k.remote));
  store.write(KEYS.activeKitchen, null);
  activeKitchenId = null;
}

function ensureStubPersonalKitchen(kid){
  const user = getCurrentUser(); if(!kid || !user) return;
  const all = getAllKitchens();
  if(all.some(k => k.id === kid)) return;
  all.push({ id:kid, name:`${user.displayName} — Kişisel Mutfak`, type:'personal', remote:true, ownerId:user.id, createdAt:new Date().toISOString(),
    members:[{ userId:user.id, displayName:user.displayName, email:user.email, role:'kitchen_admin', status:'active' }], invites:[] });
  saveAllKitchens(all);
}

/* ---------- misafir/eski yerel verinin hesaba aktarılması ---------- */
function localGuestKitchens(){
  return getAllKitchens().filter(k => !k.remote && !k.adopted && (k.members || []).some(m => m.userId === GUEST_ID));
}
function hasLocalGuestData(){
  return localGuestKitchens().some(k => {
    const l = readLocalKitchen(k.id);
    return l.pantry.length || l.shop.length || l.menus.length;
  });
}
/* Yerel verileri sunucudaki kişisel mutfağa EKLER (sunucudaki hiçbir şeyi silmez/ezmez); bekleyen işlem olarak kuyruğa girer. */
function adoptLocalDataIntoAccount(){
  const user = getCurrentUser(); if(!user || user.isGuest) return 0;
  const target = getAllKitchens().find(k => k.remote && k.type === 'personal' && k.ownerId === user.id && !k.accessLost);
  if(!target) return 0;
  let added = 0;
  const all = getAllKitchens();
  localGuestKitchens().forEach(lk => {
    if(lk.type !== 'personal') return;     // yerel ortak mutfaklar yerinde kalır (hesapsız moda dönünce görünür)
    const local = toCanonical(readLocalKitchen(lk.id));
    if(!local.items.length && !local.shop.length && !local.menus.length){ return; }
    const expected = DNVCore.replay(readBase(target.id).state, readQueue(target.id));
    const merged = DNVCore.cloneState(expected);
    local.items.forEach(it => {
      const ex = merged.items.find(x => x.key === it.key);
      if(!ex){ merged.items.push(DNVCore.cloneState({ items:[it], shop:[], menus:[] }).items[0]); added++; return; }
      if(ex.unit !== it.unit) return;     // birim uyuşmuyorsa karıştırma
      it.batches.forEach(b => { ex.batches.push(Object.assign({}, b, { id: 'b-' + DNVCore.genId() })); added++; });
      DNVCore.recalcItem(ex);
    });
    local.shop.forEach(sh => { if(!merged.shop.some(x => x.key === sh.key)) merged.shop.push(sh); });
    local.menus.forEach(m => { if(!merged.menus.some(x => x.id === m.id)) merged.menus.push(m); });
    const ops = DNVCore.diffStates(expected, merged);
    if(ops.length) appendOps(target.id, ops);
    const rec = all.find(k => k.id === lk.id); if(rec) rec.adopted = true;
  });
  saveAllKitchens(all);
  rebuildLocalFromBase(target.id);
  if(added && typeof toast === 'function') toast(`Bu cihazdaki ${added} stok kaydı hesabınıza eklendi, eşitleniyor...`);
  return added;
}

/* ---------- mutfak oluştur / geç ---------- */
async function createKitchen({ name, type = 'shared' }){
  const user = getCurrentUser();
  if(!user) return { error:'Oturum bulunamadı.' };
  name = String(name || '').trim();
  if(name.length < 2) return { error:'Mutfak adı en az 2 karakter olmalı.' };
  const kType = type === 'personal' ? 'personal' : 'shared';

  if(user.isGuest){
    if(kType === 'shared') return { error:'Ortak mutfak için önce hesap oluşturup giriş yapın (Giriş / Kayıt).' };
    const newK = { id:'k-' + uid(), name, type:'personal', ownerId:user.id, createdAt:new Date().toISOString(),
      members:[{ userId:user.id, displayName:user.displayName, email:user.email, role:'kitchen_admin', status:'active', joinedAt:new Date().toISOString() }] };
    const all = getAllKitchens(); all.push(newK); saveAllKitchens(all);
    store.write(`${KEYS.pantry}__${newK.id}`, []); store.write(`${KEYS.shop}__${newK.id}`, []); store.write(`${KEYS.menus}__${newK.id}`, []);
    switchActiveKitchen(newK.id);
    return { kitchen:newK };
  }
  try{
    const d = await apiRequest('/api/kitchens', { method:'POST', body:{ name, type:kType } });
    await refreshKitchensFromServer();
    switchActiveKitchen(d.kitchen.id);
    return { kitchen:d.kitchen };
  }catch(e){ return { error: e.offline ? 'Mutfak oluşturmak için internet bağlantısı gerekir.' : e.message }; }
}

function switchActiveKitchen(kitchenId){
  const accessible = getUserAccessibleKitchens();
  const target = accessible.find(k => k.id === kitchenId);
  if(!target){ toast('Bu mutfağa erişim yetkiniz yok.'); return false; }
  activeKitchenId = target.id;
  store.write(KEYS.activeKitchen, activeKitchenId);
  loadKitchenMenus(activeKitchenId);
  loadPantry();
  renderTopBarKitchenAndAuth();
  if(typeof renderMenuItems === 'function') renderMenuItems();
  if(typeof renderSaved === 'function') renderSaved();
  if(typeof refreshPantryViews === 'function') refreshPantryViews();
  if(typeof syncKitchenNow === 'function' && target.remote) syncKitchenNow(target.id).catch(() => {});
  toast(`Aktif mutfak: ${target.name} ✓`);
  return true;
}

/* ---------- davet / katılım / üyelik (hepsi sunucuda doğrulanır) ---------- */
async function createKitchenInvite({ kitchenId, expiresInDays = 7, requiresApproval = true }){
  const user = getCurrentUser();
  if(!user || user.isGuest) return { error:'Davet için hesapla giriş yapmalısınız.' };
  try{
    const d = await apiRequest(`/api/kitchens/${encodeURIComponent(kitchenId)}/invites`, { method:'POST', body:{ expiresInDays, requiresApproval } });
    await refreshKitchensFromServer();
    return { invite: d.invite, link: `${location.origin}${location.pathname}?invite=${encodeURIComponent(d.invite.code)}` };
  }catch(e){ return { error: e.offline ? 'İnternet bağlantısı gerekir.' : e.message }; }
}
async function revokeKitchenInvite(kitchenId, code){
  try{
    await apiRequest(`/api/kitchens/${encodeURIComponent(kitchenId)}/invites/${encodeURIComponent(code)}`, { method:'DELETE' });
    await refreshKitchensFromServer();
    return { ok:true };
  }catch(e){ return { error: e.offline ? 'İnternet bağlantısı gerekir.' : e.message }; }
}
async function joinKitchenByCode(code){
  const user = getCurrentUser();
  if(!user || user.isGuest) return { error:'Önce giriş yapmalısınız.' };
  const clean = String(code || '').trim().toUpperCase();
  if(!clean) return { error:'Davet kodu girin.' };
  try{
    const d = await apiRequest('/api/invites/join', { method:'POST', body:{ code: clean } });
    await refreshKitchensFromServer();
    if(d.status === 'active'){
      switchActiveKitchen(d.kitchenId);
      if(typeof syncKitchenNow === 'function') syncKitchenNow(d.kitchenId).catch(() => {});
    }
    return { ok:true, status:d.status, kitchenName:d.kitchenName, already:!!d.already };
  }catch(e){ return { error: e.offline ? 'İnternet bağlantısı gerekir.' : e.message }; }
}
async function updateKitchenMemberStatus(kitchenId, targetUserId, action){
  try{
    await apiRequest(`/api/kitchens/${encodeURIComponent(kitchenId)}/members/${encodeURIComponent(targetUserId)}`, { method:'POST', body:{ action } });
    await refreshKitchensFromServer();
    return { ok:true };
  }catch(e){ return { error: e.offline ? 'İnternet bağlantısı gerekir.' : e.message }; }
}
async function leaveKitchen(kitchenId){
  try{
    await apiRequest(`/api/kitchens/${encodeURIComponent(kitchenId)}/leave`, { method:'POST', body:{} });
    purgeKitchenCache(kitchenId);
    await refreshKitchensFromServer();
    await reloadActiveUserAndKitchenData();
    return { ok:true };
  }catch(e){ return { error: e.offline ? 'İnternet bağlantısı gerekir.' : e.message }; }
}

/* Davet bağlantısıyla gelindiyse (misafirse önce giriş istenir, kod saklanır) */
async function consumePendingInvite(){
  const code = store.read('dnv_pending_invite', null);
  const user = getCurrentUser();
  if(!code || !user || user.isGuest) return;
  store.write('dnv_pending_invite', null);
  const r = await joinKitchenByCode(code);
  if(r.error) toast(r.error);
  else toast(r.status === 'pending' ? `${r.kitchenName} için katılım isteğiniz yöneticiye iletildi.` : `${r.kitchenName} mutfağına katıldınız ✓`);
  renderTopBarKitchenAndAuth();
}

/* ============================================================================
 * 4. MUTFAKLAR ARASI ÜRÜN AKTARIMI (KOPYALAMA VE TAŞIMA)
 * - Seçenekler: 'copy' (Kopyalama: kaynak değişmez) | 'move' (Taşıma: kaynaktan düşülür)
 * - Miktar, birim, paket/net ağırlık, SKT ve stok partisi bilgileri korunur.
 * - Kaynak stok yetersizse taşıma engellenir.
 * - Hedef mutfakta aynı ürün varsa yinelenen kayıt açılmaz, partiler birleştirilir.
 * - Aktarım geçmişi (log): işlemi yapan kullanıcı ve tarih kaydedilir.
 * ============================================================================ */
function transferProductBetweenKitchens({ itemId, sourceKitchenId, targetKitchenId, transferType, amount, batchId = 'auto' }){
  const user = getCurrentUser();
  if(!user) return { error:'Oturum bulunamadı.' };
  if(sourceKitchenId === targetKitchenId) return { error:'Kaynak ve hedef mutfak aynı olamaz.' };
  if(transferType !== 'move' && transferType !== 'copy') return { error:'Geçersiz aktarım türü.' };

  const accessible = getUserAccessibleKitchens(user.id);
  const srcK = accessible.find(k => k.id === sourceKitchenId);
  const dstK = accessible.find(k => k.id === targetKitchenId);
  if(!srcK || !dstK) return { error:'Her iki mutfakta da aktif üye olmalısınız.' };

  const srcPantryKey = kitchenScopedKey(KEYS.pantry, sourceKitchenId);
  const dstPantryKey = kitchenScopedKey(KEYS.pantry, targetKitchenId);
  const srcIsActive = sourceKitchenId === activeKitchenId;
  const srcItems = srcIsActive ? pantry : (store.read(srcPantryKey, []) || []).map(makePantryItem);
  const dstItems = (store.read(dstPantryKey, []) || []).map(makePantryItem);

  const srcItem = srcItems.find(x => x.id === itemId);
  if(!srcItem) return { error:'Kaynak mutfakta ürün bulunamadı.' };
  const qtyToTransfer = Math.round((Number(amount) || 0) * 1000) / 1000;
  if(qtyToTransfer <= 0) return { error:'Aktarılacak miktar 0\'dan büyük olmalıdır.' };

  // Kopyalamada da taşımada da kaynakta olandan fazlası aktarılamaz (stok yoktan var edilemez)
  const sorted = sortBatchesFEFO((srcItem.batches || []).map(b => Object.assign({}, b)));
  const available = sorted.reduce((t, b) => t + b.qty, 0) || srcItem.qty;
  if(qtyToTransfer > available + 1e-9) return { error:`Yetersiz stok! Kaynak mutfakta yalnızca ${fmtStock(srcItem)} bulunuyor.` };

  // Hedefte aynı ürün varsa birimler uyuşmalı (g ile adet toplanamaz)
  const dstExisting = dstItems.find(x => normIng(x.name) === normIng(srcItem.name));
  if(dstExisting && dstExisting.unit !== srcItem.unit){
    return { error:`Hedef mutfakta "${dstExisting.name}" farklı birimde (${dstExisting.unit}) kayıtlı; kaynak birimi ${srcItem.unit}. Birimleri aynı yapmadan aktarılamaz.` };
  }

  // Hangi partilerden ne kadar alınacak (FEFO ya da seçilen parti)
  const takes = [];   // { batch (kaynaktaki özgün), take }
  if(batchId !== 'auto' && sorted.some(b => b.id === batchId)){
    const chosen = sorted.find(b => b.id === batchId);
    if(qtyToTransfer > chosen.qty + 1e-9) return { error:`Seçilen stok partisinde yalnızca ${num(chosen.qty)} ${srcItem.unit} bulunuyor.` };
    takes.push({ batch: chosen, take: qtyToTransfer });
  }else if(sorted.length){
    let rem = qtyToTransfer;
    for(const b of sorted){
      if(rem <= 1e-9) break;
      const take = Math.min(b.qty, rem);
      takes.push({ batch: b, take });
      rem = Math.round((rem - take) * 1000) / 1000;
    }
  }else{
    takes.push({ batch: { netWeight: srcItem.netWeight || 0, netUnit: srcItem.netUnit || 'g', expiryDate:'', dateType: srcItem.dateType || 'SKT' }, take: qtyToTransfer });
  }

  const transferredBatches = takes.map(({ batch, take }) => ({
    id: 'b-' + uid(), qty: take, pkgCount: srcItem.unit === 'paket' ? take : 0,
    netWeight: batch.netWeight || srcItem.netWeight || 0, netUnit: batch.netUnit || srcItem.netUnit || 'g',
    expiryDate: batch.expiryDate || '', dateType: batch.dateType || srcItem.dateType || 'SKT', addedAt: today()
  }));

  // TAŞIMA: kaynaktan düş (kopyalamada kaynağa dokunulmaz)
  if(transferType === 'move'){
    takes.forEach(({ batch, take }) => {
      const real = (srcItem.batches || []).find(b => b.id === batch.id);
      if(real) real.qty = Math.round((real.qty - take) * 1000) / 1000;
    });
    if(!(srcItem.batches || []).length) srcItem.qty = Math.max(0, Math.round((srcItem.qty - qtyToTransfer) * 1000) / 1000);
    srcItem.batches = (srcItem.batches || []).filter(b => b.qty > 0);
    recalcItemFromBatches(srcItem);
    if(srcIsActive) afterStockChange(srcItem);
    else store.write(srcPantryKey, srcItems);
  }

  // Hedef: aynı ürün varsa yinelenen kayıt açma; aynı SKT + aynı net ağırlıkta parti varsa birleştir, farklı SKT ayrı parti kalır
  if(dstExisting){
    if(!Array.isArray(dstExisting.batches)) dstExisting.batches = [];
    transferredBatches.forEach(tb => {
      const same = dstExisting.batches.find(eb => (eb.expiryDate || '') === (tb.expiryDate || '') && Number(eb.netWeight || 0) === Number(tb.netWeight || 0));
      if(same){
        same.qty = Math.round((same.qty + tb.qty) * 1000) / 1000;
        if(dstExisting.unit === 'paket') same.pkgCount = same.qty;
      }else dstExisting.batches.push(tb);
    });
    recalcItemFromBatches(dstExisting);
  }else{
    const created = makePantryItem({
      name: srcItem.name, cat: srcItem.cat, storage: srcItem.storage, unit: srcItem.unit, qty: qtyToTransfer,
      full: Math.max(srcItem.full || qtyToTransfer, qtyToTransfer), min: srcItem.min, netWeight: srcItem.netWeight, netUnit: srcItem.netUnit,
      expiryPolicy: srcItem.expiryPolicy, dateType: srcItem.dateType, batches: transferredBatches
    });
    recalcItemFromBatches(created);
    dstItems.push(created);
  }
  store.write(dstPantryKey, dstItems);
  store.write(kitchenScopedKey(KEYS.fridge, targetKitchenId), fridgeNames(dstItems));

  // Eşitleme: iki mutfaktaki değişiklik kendi kuyruğuna işlenir (çevrimdışıysa sonra gider)
  if(typeof trackKitchenChange === 'function'){ trackKitchenChange(targetKitchenId); if(!srcIsActive) trackKitchenChange(sourceKitchenId); }

  const logEntry = {
    id: 'tr-' + uid(), sourceKitchenId: srcK.id, sourceKitchenName: srcK.name, targetKitchenId: dstK.id, targetKitchenName: dstK.name,
    transferType, itemName: srcItem.name, qty: qtyToTransfer, unit: srcItem.unit, netWeight: srcItem.netWeight || 0, netUnit: srcItem.netUnit || 'g',
    expiryDates: transferredBatches.map(b => b.expiryDate).filter(Boolean), performedByUserId: user.id, performedByName: user.displayName,
    createdAt: new Date().toISOString()
  };
  const logs = getAllTransfers(); logs.unshift(logEntry); saveAllTransfers(logs.slice(0, 200));
  return { ok:true, log: logEntry };
}

/* Üst Bar: Aktif Mutfak Seçici ve Kullanıcı Hesap Düğmesini Güncelle */
function renderTopBarKitchenAndAuth(){
  const user = getCurrentUser();
  const kitchens = getUserAccessibleKitchens();
  const active = getActiveKitchen();

  const sel = $('#kitchenSwitcher');
  if(sel && active){
    sel.innerHTML = kitchens.map(k => {
      return `<option value="${esc(k.id)}" ${k.id === active.id ? 'selected' : ''}>${esc(k.name)}${k.type === 'shared' ? ' (Ortak)' : ''}</option>`;
    }).join('');
  }

  const authBtn = $('#authBtn');
  if(authBtn && user){
    authBtn.innerHTML = user.isGuest
      ? uiIcon('user') + ' Giriş / Kayıt'
      : `${uiIcon('user')} ${esc(user.displayName.split(' ')[0])}`;
  }
}

/* Mutfak Yönetimi, Davetler ve Aktarım Geçmişi Modalı */
function openKitchenModal(){
  renderKitchenModalContent();
  openModal('kitchenModal');
  // Üyelik / davet bilgisi sunucudan tazelenir (yönetici onayı, yeni üye vb.)
  const u = getCurrentUser();
  if(u && !u.isGuest && navigator.onLine) refreshKitchensFromServer().then(renderKitchenModalContent).catch(() => {});
}

function renderKitchenModalContent(){
  const user = getCurrentUser();
  const box = $('#kitchenBody'); if(!box || !user) return;
  const kitchens = getUserAccessibleKitchens(user.id);
  const active = getActiveKitchen();
  const role = active ? getUserKitchenRole(active.id, user.id) : null;
  const invites = (active && active.invites) ? active.invites : [];
  const pendingJoins = getPendingJoins();
  const logs = getAllTransfers().filter(l =>
    kitchens.some(k => k.id === l.sourceKitchenId || k.id === l.targetKitchenId)
  ).slice(0, 15);

  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('house')} Mutfaklarım, Davetler &amp; Aktarım Geçmişi</h2>
    <p class="muted" style="margin-bottom:14px">Ortak aile mutfağı veya kişisel mutfak oluşturabilir, davet koduyla eşini/aileni ekleyebilirsin.</p>

    <!-- 1. MUTFAKLARIM LİSTESİ VE HIZLI GEÇİŞ -->
    <div class="card pad" style="margin-bottom:14px">
      <div class="row spread" style="margin-bottom:10px">
        <b>Üye Olduğum Mutfaklar (${kitchens.length})</b>
        <span class="muted">Aktif: <b>${esc(active ? active.name : '—')}</b></span>
      </div>
      <div class="k-list">
        ${kitchens.map(k => {
          const isAct = active && k.id === active.id;
          const myRole = getUserKitchenRole(k.id, user.id);
          const typeBadge = k.type === 'shared'
            ? '<span class="st st-batch">' + uiIcon('users') + ' Ortak Mutfak</span>'
            : '<span class="st st-ok">' + uiIcon('lock') + ' Kişisel Mutfak</span>';
          const roleBadge = myRole === 'kitchen_admin' ? '<span class="badge">Yönetici</span>' : '<span class="badge">Üye</span>';
          const activeMembers = (k.members || []).filter(m => m.status === 'active').length;
          return `<div class="p-row ${isAct ? 'k-active-row' : ''}">
            <div class="p-main">
              <div class="p-title-line"><b>${esc(k.name)}</b> ${typeBadge} ${roleBadge}</div>
              <div class="p-sub">${activeMembers} aktif üye${k.remote ? ' · ' + uiIcon('cloud') + ' eşitleniyor' : ' · ' + uiIcon('save') + ' yalnızca bu cihaz'}</div>
            </div>
            <div class="p-ctl">
              ${isAct ? '<span class="st st-ok">' + uiIcon('circle-check') + ' Seçili</span>' : `<button type="button" class="btn sm" data-kswitch="${esc(k.id)}">Geçiş Yap</button>`}
              ${k.remote && k.ownerId !== user.id ? `<button type="button" class="btn ghost sm" data-kleave="${esc(k.id)}">Ayrıl</button>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>

      <!-- Yeni Mutfak Oluştur -->
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
        <b style="font-size:14px">${uiIcon('plus')} Yeni Mutfak Oluştur</b>
        <div class="cols" style="margin-top:8px">
          <label class="field"><span>Mutfak Adı</span>
            <input id="newKName" placeholder="Örn: Necat &amp; Deniz Ortak Mutfak">
          </label>
          <label class="field"><span>Mutfak Türü</span>
            <select id="newKType">
              <option value="shared">Ortak Mutfak (Aile / Eşler)</option>
              <option value="personal">Kişisel Mutfak (Sadece Bana Özel)</option>
            </select>
          </label>
          <div class="field" style="justify-content:flex-end">
            <button type="button" class="btn sm" id="createKBtn">Oluştur</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. DAVET KODUYLA MUTFAĞA KATIL -->
    <div class="card pad" style="margin-bottom:14px;background:var(--soft)">
      <b>${uiIcon('ticket')} Davet Kodu ile Bir Mutfağa Katıl</b>
      ${user.isGuest ? '<p class="muted" style="margin:4px 0 0">Davetle katılmak ve ortak mutfak kullanmak için önce hesap oluşturup giriş yapın.</p>' : ''}
      ${pendingJoins.length ? `<p class="muted" style="margin:6px 0 0">${uiIcon('hourglass')} Onay bekleyen isteğiniz: ${pendingJoins.map(k => esc(k.name)).join(', ')}</p>` : ''}
      <div class="add-row" style="margin-top:8px">
        <input id="joinKCodeInp" placeholder="Davet Kodu (Örn: DNV-AB12CD34)" ${user.isGuest ? 'disabled' : ''}>
        <button type="button" class="btn sm" id="joinKBtn">Katıl</button>
      </div>
    </div>

    <!-- 3. AKTİF MUTFAK ÜYELERİ VE DAVET YÖNETİMİ -->
    ${active ? `
    <div class="card pad" style="margin-bottom:14px">
      <div class="row spread" style="margin-bottom:8px">
        <b>${uiIcon('users')} "${esc(active.name)}" Üyeleri ve Yetkiler</b>
        <small class="muted">${active.type === 'personal' ? 'Kişisel Mutfak (Özel)' : 'Ortak Mutfak'}</small>
      </div>
      <div>
        ${(active.members || []).map(m => `
          <div class="p-row">
            <div class="p-main">
              <b>${esc(m.displayName)}</b> ${m.email ? `<small class="muted">(${esc(m.email)})</small>` : ''}
              <span class="badge">${m.role === 'kitchen_admin' ? 'Mutfak Yöneticisi' : 'Mutfak Üyesi'}</span>
              ${m.status === 'pending' ? '<span class="st st-warn">' + uiIcon('hourglass') + ' Onay Bekliyor</span>' : '<span class="st st-ok">Aktif</span>'}
            </div>
            <div class="p-ctl">
              ${role === 'kitchen_admin' && m.status === 'pending' ? `<button type="button" class="btn sm" data-mapprove="${esc(m.userId)}">Onayla</button>` : ''}
              ${role === 'kitchen_admin' && m.userId !== active.ownerId ? `<button type="button" class="btn danger sm" data-mremove="${esc(m.userId)}">Çıkar</button>` : ''}
            </div>
          </div>`).join('')}
      </div>

      ${active.type === 'shared' && role === 'kitchen_admin' ? `
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
        <b style="font-size:14px">${uiIcon('link')} Yeni Davet Bağlantısı / Kodu Oluştur</b>
        <div class="cols" style="margin-top:8px">
          <label class="field"><span>Geçerlilik Süresi</span>
            <select id="invExpDays">
              <option value="1">1 Gün</option>
              <option value="7" selected>7 Gün</option>
              <option value="30">30 Gün</option>
            </select>
          </label>
          <label class="field"><span>Katılım Onayı</span>
            <select id="invReqApp">
              <option value="1" selected>Yönetici Onayı Gereksin</option>
              <option value="0">Kodu Olan Doğrudan Katılsın</option>
            </select>
          </label>
          <div class="field" style="justify-content:flex-end">
            <button type="button" class="btn ghost sm" id="createInvBtn">+ Davet Kodu Üret</button>
          </div>
        </div>
        ${invites.length ? `
          <div style="margin-top:10px">
            ${invites.map(inv => {
              const link = `${location.origin}${location.pathname}?invite=${encodeURIComponent(inv.code)}`;
              return `<div class="p-row" style="background:var(--soft)">
                <div class="p-main">
                  <b>Kod: ${esc(inv.code)}</b>
                  <div class="p-sub">Bitiş: ${esc(fmtDate(String(inv.expiresAt).slice(0,10)))} · ${inv.requiresApproval ? 'Onaylı' : 'Doğrudan'} · Kullanım: ${inv.uses || 0}/${inv.maxUses || '∞'}</div>
                </div>
                <div class="p-ctl">
                  <button type="button" class="btn ghost sm" data-copyinv="${esc(inv.code)}">${uiIcon('clipboard-list')} Kodu Kopyala</button>
                  <button type="button" class="btn ghost sm" data-copylink="${esc(link)}">${uiIcon('link')} Linki Kopyala</button>
                  <button type="button" class="btn danger sm" data-revinv="${esc(inv.code)}">İptal Et</button>
                </div>
              </div>`;
            }).join('')}
          </div>` : ''}
      </div>` : ''}
    </div>` : ''}

    <!-- 4. MUTFAKLAR ARASI AKTARIM GEÇMİŞİ (LOG) -->
    <div class="card pad">
      <b>${uiIcon('refresh-cw')} Mutfaklar Arası Ürün Aktarım Geçmişi</b>
      ${logs.length ? `
        <div style="margin-top:8px">
          ${logs.map(l => `
            <div class="p-row">
              <div class="p-main">
                <b>${esc(l.itemName)}</b> — <b>${num(l.qty)} ${esc(l.unit)}</b>
                <span class="badge">${l.transferType === 'move' ? uiIcon('truck') + ' Taşıma' : uiIcon('clipboard-list') + ' Kopyalama'}</span>
                <div class="p-sub">${esc(l.sourceKitchenName)} → ${esc(l.targetKitchenName)} · Yapan: ${esc(l.performedByName)} · ${esc(new Date(l.createdAt).toLocaleString('tr-TR'))}</div>
              </div>
            </div>`).join('')}
        </div>` : '<p class="muted" style="margin-top:6px">Henüz mutfaklar arası ürün aktarımı yapılmadı.</p>'}
    </div>`;

  // Event bağlamaları (sunucu işlemleri asenkron; hata mesajı gösterilir, sessizce yutulmaz)
  const rerender = () => renderKitchenModalContent();
  box.querySelectorAll('[data-kswitch]').forEach(b => { b.onclick = () => { switchActiveKitchen(b.dataset.kswitch); rerender(); }; });
  box.querySelectorAll('[data-kleave]').forEach(b => {
    b.onclick = async () => {
      if(!confirm('Bu mutfaktan ayrılmak istediğinize emin misiniz? Bu cihazdaki kopyası silinir.')) return;
      const r = await leaveKitchen(b.dataset.kleave);
      toast(r.error || 'Mutfaktan ayrıldınız.'); rerender();
    };
  });
  $('#createKBtn').onclick = async () => {
    const res = await createKitchen({ name: $('#newKName').value, type: $('#newKType').value });
    if(res.error){ toast(res.error); return; }
    toast(`"${res.kitchen.name}" oluşturuldu ✓`); rerender();
  };
  $('#joinKBtn').onclick = async () => {
    const res = await joinKitchenByCode($('#joinKCodeInp').value);
    if(res.error){ toast(res.error); return; }
    toast(res.already ? `${res.kitchenName} mutfağında zaten kaydınız var.` : res.status === 'pending' ? `${res.kitchenName} için katılma isteğiniz yönetici onayına gönderildi.` : `${res.kitchenName} mutfağına katıldınız ✓`);
    rerender();
  };
  if($('#createInvBtn')){
    $('#createInvBtn').onclick = async () => {
      const res = await createKitchenInvite({ kitchenId: active.id, expiresInDays: Number($('#invExpDays').value) || 7, requiresApproval: $('#invReqApp').value === '1' });
      if(res.error){ toast(res.error); return; }
      toast(`Davet kodu oluşturuldu: ${res.invite.code}`); rerender();
    };
  }
  box.querySelectorAll('[data-copyinv]').forEach(b => { b.onclick = () => { if(navigator.clipboard) navigator.clipboard.writeText(b.dataset.copyinv); toast(`Davet kodu kopyalandı: ${b.dataset.copyinv}`); }; });
  box.querySelectorAll('[data-copylink]').forEach(b => { b.onclick = () => { if(navigator.clipboard) navigator.clipboard.writeText(b.dataset.copylink); toast('Davet bağlantısı kopyalandı ✓'); }; });
  box.querySelectorAll('[data-revinv]').forEach(b => {
    b.onclick = async () => { const r = await revokeKitchenInvite(active.id, b.dataset.revinv); toast(r.error || 'Davet iptal edildi.'); rerender(); };
  });
  box.querySelectorAll('[data-mapprove]').forEach(b => {
    b.onclick = async () => { const r = await updateKitchenMemberStatus(active.id, b.dataset.mapprove, 'approve'); toast(r.error || 'Üye onaylandı ✓'); rerender(); };
  });
  box.querySelectorAll('[data-mremove]').forEach(b => {
    b.onclick = async () => {
      if(!confirm('Bu üyeyi mutfaktan çıkarmak istediğinize emin misiniz?')) return;
      const r = await updateKitchenMemberStatus(active.id, b.dataset.mremove, 'remove'); toast(r.error || 'Üye mutfaktan çıkarıldı.'); rerender();
    };
  });
}

/* Mutfaklar Arası Ürün Aktarım Modalı (Kopyalama veya Taşıma) */
function openTransferModal(itemId){
  const p = pantry.find(x => x.id === itemId); if(!p) return;
  const active = getActiveKitchen();
  const otherKitchens = getUserAccessibleKitchens().filter(k => !active || k.id !== active.id);
  const box = $('#transferBody'); if(!box) return;

  if(!otherKitchens.length){
    box.innerHTML = `
      <h2 style="font-size:20px;margin-bottom:8px">${uiIcon('refresh-cw')} Mutfaklar Arası Ürün Aktarımı</h2>
      <div class="empty">
        <span class="big">${uiIcon('house')}</span>
        Ürünü aktarabileceğiniz ikinci bir mutfağınız henüz yok.<br>
        <small>Önce "Mutfaklarım" ekranından bir Ortak Mutfak veya Kişisel Mutfak oluşturun.</small>
      </div>
      <div class="center" style="margin-top:12px">
        <button type="button" class="btn sm" id="trGoKitchensBtn">${uiIcon('house')} Mutfak Oluştur / Yönet</button>
      </div>`;
    openModal('transferModal');
    $('#trGoKitchensBtn').onclick = () => { closeModal('transferModal'); openKitchenModal(); };
    return;
  }

  const batches = sortBatchesFEFO(p.batches || []);
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('refresh-cw')} "${esc(p.name)}" Ürününü Başka Mutfağa Aktar</h2>
    <p class="muted" style="margin-bottom:14px">
      Kaynak Mutfak: <b>${esc(active.name)}</b> · Mevcut Stok: <b>${esc(fmtStock(p))}</b>
    </p>
    <div class="form-grid">
      <div class="cols">
        <label class="field"><span>Hedef Mutfak</span>
          <select id="trTargetK">
            ${otherKitchens.map(k => `<option value="${esc(k.id)}">${esc(k.name)}${k.type === 'shared' ? ' (Ortak)' : ''}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>İşlem Türü</span>
          <select id="trType">
            <option value="move">Taşıma (Bu mutfaktan düşülür, hedefe eklenir)</option>
            <option value="copy">Kopyalama (Bu mutfakta kalır, hedefe de eklenir)</option>
          </select>
        </label>
      </div>
      <div class="cols">
        <label class="field"><span>Aktarılacak Miktar (${esc(p.unit)})</span>
          <input type="number" id="trQty" min="0.1" max="${p.qty}" step="${stepFor(p)}" value="${p.qty}">
        </label>
        <label class="field"><span>Stok Partisi / SKT Seçimi</span>
          <select id="trBatch">
            <option value="auto">Otomatik (Önce SKT'si yakın partiden)</option>
            ${batches.map((b, i) => `<option value="${esc(b.id)}">Parti #${i+1}: ${num(b.qty)} ${esc(p.unit)} ${b.expiryDate ? `(SKT: ${fmtDate(b.expiryDate)})` : '(Tarihsiz)'}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="card pad" style="background:var(--soft);font-size:13px">
        ${uiIcon('circle-check')} Ürünün birimi (<b>${esc(p.unit)}</b>), paket net ağırlığı (${p.netWeight ? `${p.netWeight}${esc(p.netUnit)}` : 'standart'}) ve SKT/parti bilgileri korunarak aktarılır.
      </div>
      <div class="recipe-actions">
        <button type="button" class="btn sm" id="trSubmitBtn">${uiIcon('circle-check')} Aktarımı Tamamla</button>
        <button type="button" class="btn ghost sm" id="trCancelBtn">Vazgeç</button>
      </div>
    </div>`;

  openModal('transferModal');

  $('#trSubmitBtn').onclick = () => {
    const res = transferProductBetweenKitchens({
      itemId: p.id,
      sourceKitchenId: active.id,
      targetKitchenId: $('#trTargetK').value,
      transferType: $('#trType').value,
      amount: parseFloat($('#trQty').value) || 0,
      batchId: $('#trBatch').value
    });
    if(res.error){ toast(res.error); return; }
    closeModal('transferModal');
    afterFridgeChange();
    const actionWord = res.log.transferType === 'move' ? 'taşındı' : 'kopyalandı';
    toast(`${res.log.itemName} (${num(res.log.qty)} ${res.log.unit}) → ${res.log.targetKitchenName} mutfağına ${actionWord} ✓`);
  };
  $('#trCancelBtn').onclick = () => closeModal('transferModal');
}

function initKitchen(){
  if($('#kitchenSwitcher')){
    $('#kitchenSwitcher').addEventListener('change', e => {
      switchActiveKitchen(e.target.value);
    });
  }
  if($('#kitchenManageBtn')){
    $('#kitchenManageBtn').addEventListener('click', openKitchenModal);
  }
  ['kitchenModal', 'transferModal'].forEach(mid => {
    const el = $('#' + mid);
    if(el) el.addEventListener('click', e => { if(e.target.id === mid) closeModal(mid); });
  });
  if($('#kitchenClose')) $('#kitchenClose').addEventListener('click', () => closeModal('kitchenModal'));
  if($('#transferClose')) $('#transferClose').addEventListener('click', () => closeModal('transferModal'));

  renderTopBarKitchenAndAuth();

  // URL'de ?invite=DNV-XXXX varsa: giriş yapılmışsa katıl, yapılmamışsa kodu sakla ve giriş iste
  const params = new URLSearchParams(location.search);
  const invCode = params.get('invite');
  if(invCode){
    history.replaceState(null, '', location.pathname + location.hash);
    store.write('dnv_pending_invite', invCode.slice(0, 40));
    const u = getCurrentUser();
    if(u && !u.isGuest) consumePendingInvite();
    else{ toast('Davete katılmak için giriş yapın veya hesap oluşturun.'); if(typeof openAuthModal === 'function') openAuthModal('login'); }
  }
}

/* Çoklu Mutfak (Ortak & Kişisel), Davet Sistemi, Rol Yetkileri ve Mutfaklar Arası Ürün Aktarımı (v17)
 * - Ortak Mutfak ('shared') ve Kişisel Mutfak ('personal') ayrımı
 * - Her mutfağın stok, alışveriş listesi ve menü verileri birbirinden tamamen izoledir.
 * - Davet bağlantısı ve davet kodu oluşturma, süre belirleme, iptal etme, katılma isteklerini onaylama, üye çıkarma.
 * - Mutfaklar arası ürün Kopyalama ('copy') ve Taşıma ('move'):
 *   miktar, birim, paket/net ağırlık, SKT ve stok partileri korunur, aktarım geçmişi (log) tutulur.
 */
let activeKitchenId = null;

function getAllKitchens(){
  const list = store.read(KEYS.kitchens, []);
  return Array.isArray(list) ? list : [];
}

function saveAllKitchens(list){
  return store.write(KEYS.kitchens, list);
}

function getAllInvites(){
  const list = store.read(KEYS.invites, []);
  return Array.isArray(list) ? list : [];
}

function saveAllInvites(list){
  return store.write(KEYS.invites, list);
}

function getAllTransfers(){
  const list = store.read(KEYS.transfers, []);
  return Array.isArray(list) ? list : [];
}

function saveAllTransfers(list){
  return store.write(KEYS.transfers, list);
}

/* Kullanıcının aktif üye olduğu mutfakları döndürür (Başkasının mutfağına izinsiz erişilemez!) */
function getUserAccessibleKitchens(userId = null){
  const uidToCheck = userId || (getCurrentUser() ? getCurrentUser().id : 'u-local-owner');
  return getAllKitchens().filter(k =>
    Array.isArray(k.members) && k.members.some(m => m.userId === uidToCheck && m.status === 'active')
  );
}

/* Kullanıcının belirli bir mutfaktaki rolünü döndürür ('kitchen_admin' | 'member' | null) */
function getUserKitchenRole(kitchenId, userId = null){
  const uidToCheck = userId || (getCurrentUser() ? getCurrentUser().id : 'u-local-owner');
  const k = getAllKitchens().find(x => x.id === kitchenId);
  if(!k || !Array.isArray(k.members)) return null;
  const mem = k.members.find(m => m.userId === uidToCheck && m.status === 'active');
  return mem ? mem.role : null;
}

function getActiveKitchenId(){
  return activeKitchenId;
}

function getActiveKitchen(){
  const list = getUserAccessibleKitchens();
  return list.find(k => k.id === activeKitchenId) || list[0] || null;
}

/* Kullanıcı ilk kez girdiğinde Kişisel Mutfağını oluştur ve mevcut v15/v16 verilerini içine bağla */
function ensureUserKitchens(user){
  if(!user || !user.id) return;
  let all = getAllKitchens();
  let accessible = all.filter(k => Array.isArray(k.members) && k.members.some(m => m.userId === user.id && m.status === 'active'));

  if(!accessible.length){
    const personalId = user.isGuest ? 'k-personal-default' : 'k-personal-' + user.id;
    const personalKitchen = {
      id: personalId,
      name: user.isGuest ? 'Kişisel Mutfağım' : `${user.displayName} — Kişisel Mutfak`,
      type: 'personal',
      ownerId: user.id,
      members: [{
        userId: user.id,
        displayName: user.displayName,
        email: user.email,
        role: 'kitchen_admin',
        status: 'active',
        joinedAt: new Date().toISOString()
      }],
      createdAt: new Date().toISOString()
    };
    all.push(personalKitchen);
    saveAllKitchens(all);
    accessible = [personalKitchen];

    // Eğer kök dnv_pantry verisi varsa ve bu mutfağın henüz özel anahtarı yoksa kopyala
    const rootPantry = store.read(KEYS.pantry, null);
    const scopedPantryKey = `${KEYS.pantry}__${personalId}`;
    if(rootPantry && store.read(scopedPantryKey, null) === null){
      store.write(scopedPantryKey, rootPantry);
      store.write(`${KEYS.shop}__${personalId}`, store.read(KEYS.shop, []));
      store.write(`${KEYS.menus}__${personalId}`, store.read(KEYS.menus, []));
    }
  }

  const savedActive = store.read(KEYS.activeKitchen, null);
  if(savedActive && accessible.some(k => k.id === savedActive)){
    activeKitchenId = savedActive;
  }else{
    activeKitchenId = accessible[0].id;
    store.write(KEYS.activeKitchen, activeKitchenId);
  }
}

/* Misafir oturumdan gerçek hesaba geçildiğinde kişisel mutfağı yeni kullanıcıya devret */
function migrateGuestKitchenToUser(guestId, newUser){
  const all = getAllKitchens();
  all.forEach(k => {
    if(k.ownerId === guestId) k.ownerId = newUser.id;
    if(k.id === 'k-personal-default' && k.type === 'personal'){
      k.name = `${newUser.displayName} — Kişisel Mutfak`;
    }
    (k.members || []).forEach(m => {
      if(m.userId === guestId){
        m.userId = newUser.id;
        m.displayName = newUser.displayName;
        m.email = newUser.email;
      }
    });
  });
  saveAllKitchens(all);
}

/* Yeni Mutfak Oluştur (Ortak Mutfak veya Kişisel Mutfak) */
function createKitchen({ name, type = 'shared' }){
  const user = getCurrentUser();
  if(!user) return { error:'Oturum bulunamadı.' };
  name = String(name || '').trim();
  if(!name) return { error:'Mutfak adı gerekli.' };
  const kType = type === 'personal' ? 'personal' : 'shared';

  const newK = {
    id: 'k-' + uid(),
    name,
    type: kType,
    ownerId: user.id,
    members: [{
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      role: 'kitchen_admin',
      status: 'active',
      joinedAt: new Date().toISOString()
    }],
    createdAt: new Date().toISOString()
  };

  const all = getAllKitchens();
  all.push(newK);
  saveAllKitchens(all);

  // Boş izole stok ve alışveriş listesi başlat
  store.write(`${KEYS.pantry}__${newK.id}`, []);
  store.write(`${KEYS.shop}__${newK.id}`, []);
  store.write(`${KEYS.menus}__${newK.id}`, []);

  switchActiveKitchen(newK.id);
  return { kitchen: newK };
}

/* Mutfaklar Arası Hızlı Geçiş */
function switchActiveKitchen(kitchenId){
  const accessible = getUserAccessibleKitchens();
  const target = accessible.find(k => k.id === kitchenId);
  if(!target){
    toast('Bu mutfağa erişim yetkiniz yok.');
    return false;
  }
  activeKitchenId = target.id;
  store.write(KEYS.activeKitchen, activeKitchenId);
  loadKitchenMenus(activeKitchenId);
  loadPantry();
  renderTopBarKitchenAndAuth();
  if(typeof renderMenuItems === 'function') renderMenuItems();
  if(typeof renderSaved === 'function') renderSaved();
  if(typeof refreshPantryViews === 'function') refreshPantryViews();
  toast(`Aktif mutfak: ${target.name} ✓`);
  return true;
}

/* Davet Kodu ve Davet Bağlantısı Oluşturma (Sadece Mutfak Yöneticisi) */
function createKitchenInvite({ kitchenId, expiresInDays = 7, requiresApproval = true }){
  const user = getCurrentUser();
  if(!user) return { error:'Oturum açmalısınız.' };
  const role = getUserKitchenRole(kitchenId, user.id);
  if(role !== 'kitchen_admin') return { error:'Sadece mutfak yöneticisi davet oluşturabilir.' };

  const k = getAllKitchens().find(x => x.id === kitchenId);
  if(!k) return { error:'Mutfak bulunamadı.' };
  if(k.type === 'personal') return { error:'Kişisel mutfaklara üye davet edilemez. Ortak mutfak oluşturun.' };

  const code = 'DNV-' + Math.random().toString(36).slice(2, 6).toUpperCase() + Math.floor(10 + Math.random() * 89);
  const token = uid() + uid();
  const expDate = new Date();
  expDate.setDate(expDate.getDate() + (Number(expiresInDays) || 7));

  const inv = {
    id: 'inv-' + uid(),
    kitchenId: k.id,
    kitchenName: k.name,
    code,
    token,
    requiresApproval: !!requiresApproval,
    createdBy: user.id,
    expiresAt: expDate.toISOString(),
    revoked: false,
    createdAt: new Date().toISOString()
  };

  const invites = getAllInvites();
  invites.unshift(inv);
  saveAllInvites(invites);
  return { invite: inv, link: `${location.origin}${location.pathname}?invite=${encodeURIComponent(code)}` };
}

/* Daveti İptal Et */
function revokeKitchenInvite(inviteId){
  const user = getCurrentUser();
  const invites = getAllInvites();
  const inv = invites.find(i => i.id === inviteId);
  if(!inv) return { error:'Davet bulunamadı.' };
  if(getUserKitchenRole(inv.kitchenId, user?.id) !== 'kitchen_admin'){
    return { error:'Yetkiniz yok.' };
  }
  inv.revoked = true;
  saveAllInvites(invites);
  return { ok:true };
}

/* Davet Kodu veya Bağlantısıyla Mutfağa Katılma */
function joinKitchenByCode(codeOrToken){
  const user = getCurrentUser();
  if(!user) return { error:'Önce giriş yapmalısınız.' };
  const clean = String(codeOrToken || '').trim().toUpperCase();
  if(!clean) return { error:'Davet kodu girin.' };

  const invites = getAllInvites();
  const inv = invites.find(i => !i.revoked && (i.code.toUpperCase() === clean || i.token.toUpperCase() === clean));
  if(!inv) return { error:'Geçersiz veya iptal edilmiş davet kodu.' };
  if(new Date(inv.expiresAt) < new Date()) return { error:'Bu davetin süresi dolmuş.' };

  const all = getAllKitchens();
  const k = all.find(x => x.id === inv.kitchenId);
  if(!k) return { error:'Mutfak bulunamadı.' };

  const existing = (k.members || []).find(m => m.userId === user.id);
  if(existing && existing.status === 'active'){
    switchActiveKitchen(k.id);
    return { error:'Zaten bu mutfağın üyesisiniz.' };
  }

  const newStatus = inv.requiresApproval ? 'pending' : 'active';
  if(existing){
    existing.status = newStatus;
    existing.joinedAt = new Date().toISOString();
  }else{
    k.members.push({
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      role: 'member',
      status: newStatus,
      joinedAt: new Date().toISOString()
    });
  }
  saveAllKitchens(all);
  if(newStatus === 'active') switchActiveKitchen(k.id);
  return { ok:true, status: newStatus, kitchenName: k.name };
}

/* Katılma İsteğini Onayla veya Üyeyi Mutfaktan Çıkar (Mutfak Yöneticisi) */
function updateKitchenMemberStatus(kitchenId, targetUserId, action){
  const user = getCurrentUser();
  if(getUserKitchenRole(kitchenId, user?.id) !== 'kitchen_admin'){
    return { error:'Bu işlem için mutfak yöneticisi olmalısınız.' };
  }
  const all = getAllKitchens();
  const k = all.find(x => x.id === kitchenId);
  if(!k) return { error:'Mutfak bulunamadı.' };
  if(targetUserId === k.ownerId && action === 'remove'){
    return { error:'Mutfak kurucusu çıkarılamaz.' };
  }
  const mem = (k.members || []).find(m => m.userId === targetUserId);
  if(!mem) return { error:'Üye bulunamadı.' };

  if(action === 'approve') mem.status = 'active';
  else if(action === 'make_admin') mem.role = 'kitchen_admin';
  else if(action === 'remove') k.members = k.members.filter(m => m.userId !== targetUserId);

  saveAllKitchens(all);
  return { ok:true };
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

  const accessible = getUserAccessibleKitchens(user.id);
  const srcK = accessible.find(k => k.id === sourceKitchenId);
  const dstK = accessible.find(k => k.id === targetKitchenId);
  if(!srcK || !dstK) return { error:'Her iki mutfakta da aktif üye olmalısınız.' };

  // Kaynak mutfağın güncel stoğunu oku
  const srcPantryKey = kitchenScopedKey(KEYS.pantry, sourceKitchenId);
  const dstPantryKey = kitchenScopedKey(KEYS.pantry, targetKitchenId);

  const srcItems = (sourceKitchenId === activeKitchenId)
    ? pantry
    : (store.read(srcPantryKey, []) || []).map(makePantryItem);
  const dstItems = (store.read(dstPantryKey, []) || []).map(makePantryItem);

  const srcItem = srcItems.find(x => x.id === itemId);
  if(!srcItem) return { error:'Kaynak mutfakta ürün bulunamadı.' };

  const qtyToTransfer = Math.round((Number(amount) || 0) * 1000) / 1000;
  if(qtyToTransfer <= 0) return { error:'Aktarılacak miktar 0\'dan büyük olmalıdır.' };

  if(transferType === 'move' && qtyToTransfer > srcItem.qty){
    return { error:`Yetersiz stok! Kaynak mutfakta yalnızca ${fmtStock(srcItem)} bulunuyor.` };
  }

  // Aktarılacak partileri (SKT ve paket/net ağırlık bilgisiyle) hazırla
  const sortedBatches = sortBatchesFEFO(srcItem.batches || []);
  let transferredBatches = [];

  if(batchId !== 'auto' && sortedBatches.some(b => b.id === batchId)){
    const chosen = sortedBatches.find(b => b.id === batchId);
    if(transferType === 'move' && qtyToTransfer > chosen.qty){
      return { error:`Seçilen stok partisinde yalnızca ${num(chosen.qty)} ${srcItem.unit} bulunuyor.` };
    }
    transferredBatches.push({
      id: 'b-' + uid(),
      qty: qtyToTransfer,
      pkgCount: srcItem.unit === 'paket' ? qtyToTransfer : 0,
      netWeight: chosen.netWeight || srcItem.netWeight || 0,
      netUnit: chosen.netUnit || srcItem.netUnit || 'g',
      expiryDate: chosen.expiryDate || '',
      dateType: chosen.dateType || srcItem.dateType || 'SKT',
      addedAt: today()
    });
    if(transferType === 'move'){
      chosen.qty = Math.round((chosen.qty - qtyToTransfer) * 1000) / 1000;
    }
  }else{
    // Otomatik FEFO (Önce SKT'si yakın olan partilerden) aktarım
    let rem = qtyToTransfer;
    if(sortedBatches.length){
      for(const b of sortedBatches){
        if(rem <= 0) break;
        const take = transferType === 'move' ? Math.min(b.qty, rem) : rem;
        transferredBatches.push({
          id: 'b-' + uid(),
          qty: take,
          pkgCount: srcItem.unit === 'paket' ? take : 0,
          netWeight: b.netWeight || srcItem.netWeight || 0,
          netUnit: b.netUnit || srcItem.netUnit || 'g',
          expiryDate: b.expiryDate || '',
          dateType: b.dateType || srcItem.dateType || 'SKT',
          addedAt: today()
        });
        if(transferType === 'move'){
          b.qty = Math.round((b.qty - take) * 1000) / 1000;
        }
        rem = Math.round((rem - take) * 1000) / 1000;
        if(transferType === 'copy') break;
      }
    }else{
      transferredBatches.push({
        id: 'b-' + uid(),
        qty: qtyToTransfer,
        pkgCount: srcItem.unit === 'paket' ? qtyToTransfer : 0,
        netWeight: srcItem.netWeight || 0,
        netUnit: srcItem.netUnit || 'g',
        expiryDate: '',
        dateType: srcItem.dateType || 'SKT',
        addedAt: today()
      });
    }
  }

  // Taşıma ('move') ise kaynak mutfaktaki miktarı düşür ve kaydet
  if(transferType === 'move'){
    srcItem.batches = sortedBatches.filter(b => b.qty > 0);
    recalcItemFromBatches(srcItem);
    if(sourceKitchenId === activeKitchenId){
      afterStockChange(srcItem);
    }else{
      store.write(srcPantryKey, srcItems);
    }
  }

  // Hedef mutfakta aynı ürün var mı kontrol et (Gereksiz yinelenen kayıt oluşturma!)
  let dstExisting = dstItems.find(x => normIng(x.name) === normIng(srcItem.name));
  if(dstExisting){
    if(!Array.isArray(dstExisting.batches)) dstExisting.batches = [];
    transferredBatches.forEach(tb => {
      // Aynı SKT ve aynı net ağırlığa sahip parti varsa birleştir, yoksa yeni parti olarak ekle
      const sameBatch = dstExisting.batches.find(eb =>
        eb.expiryDate === tb.expiryDate && Number(eb.netWeight || 0) === Number(tb.netWeight || 0)
      );
      if(sameBatch && dstExisting.unit === srcItem.unit){
        sameBatch.qty = Math.round((sameBatch.qty + tb.qty) * 1000) / 1000;
        if(dstExisting.unit === 'paket') sameBatch.pkgCount = sameBatch.qty;
      }else{
        dstExisting.batches.push(tb);
      }
    });
    recalcItemFromBatches(dstExisting);
  }else{
    const created = makePantryItem({
      name: srcItem.name,
      cat: srcItem.cat,
      storage: srcItem.storage,
      unit: srcItem.unit,
      qty: qtyToTransfer,
      full: Math.max(srcItem.full || qtyToTransfer, qtyToTransfer),
      min: srcItem.min,
      netWeight: srcItem.netWeight,
      netUnit: srcItem.netUnit,
      expiryPolicy: srcItem.expiryPolicy,
      dateType: srcItem.dateType,
      batches: transferredBatches
    });
    recalcItemFromBatches(created);
    dstItems.push(created);
  }

  store.write(dstPantryKey, dstItems);
  // Hedef mutfağın türetilmiş fridge listesini de güncelle
  store.write(kitchenScopedKey(KEYS.fridge, targetKitchenId), dstItems.filter(p => p.qty > 0).map(p => p.name));

  // Aktarım geçmişine (log) kaydet
  const logEntry = {
    id: 'tr-' + uid(),
    sourceKitchenId: srcK.id,
    sourceKitchenName: srcK.name,
    targetKitchenId: dstK.id,
    targetKitchenName: dstK.name,
    transferType, // 'copy' | 'move'
    itemName: srcItem.name,
    qty: qtyToTransfer,
    unit: srcItem.unit,
    netWeight: srcItem.netWeight || 0,
    netUnit: srcItem.netUnit || 'g',
    expiryDates: transferredBatches.map(b => b.expiryDate).filter(Boolean),
    performedByUserId: user.id,
    performedByName: user.displayName,
    createdAt: new Date().toISOString()
  };
  const logs = getAllTransfers();
  logs.unshift(logEntry);
  saveAllTransfers(logs.slice(0, 200));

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
      const icon = k.type === 'shared' ? '👨‍👩‍👧‍👦' : '🔒';
      return `<option value="${esc(k.id)}" ${k.id === active.id ? 'selected' : ''}>${icon} ${esc(k.name)}</option>`;
    }).join('');
  }

  const authBtn = $('#authBtn');
  if(authBtn && user){
    authBtn.innerHTML = user.isGuest
      ? '👤 Giriş / Kayıt'
      : `👤 ${esc(user.displayName.split(' ')[0])}`;
  }
}

/* Mutfak Yönetimi, Davetler ve Aktarım Geçmişi Modalı */
function openKitchenModal(){
  renderKitchenModalContent();
  openModal('kitchenModal');
}

function renderKitchenModalContent(){
  const user = getCurrentUser();
  const box = $('#kitchenBody'); if(!box || !user) return;
  const kitchens = getUserAccessibleKitchens(user.id);
  const active = getActiveKitchen();
  const role = active ? getUserKitchenRole(active.id, user.id) : null;
  const invites = getAllInvites().filter(i => active && i.kitchenId === active.id && !i.revoked);
  const logs = getAllTransfers().filter(l =>
    kitchens.some(k => k.id === l.sourceKitchenId || k.id === l.targetKitchenId)
  ).slice(0, 15);

  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🏠 Mutfaklarım, Davetler &amp; Aktarım Geçmişi</h2>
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
            ? '<span class="st st-batch">👨‍👩‍👧‍👦 Ortak Mutfak</span>'
            : '<span class="st st-ok">🔒 Kişisel Mutfak</span>';
          const roleBadge = myRole === 'kitchen_admin' ? '<span class="badge">Yönetici</span>' : '<span class="badge">Üye</span>';
          const activeMembers = (k.members || []).filter(m => m.status === 'active').length;
          return `<div class="p-row ${isAct ? 'k-active-row' : ''}">
            <div class="p-main">
              <div class="p-title-line"><b>${esc(k.name)}</b> ${typeBadge} ${roleBadge}</div>
              <div class="p-sub">${activeMembers} aktif üye</div>
            </div>
            <div class="p-ctl">
              ${isAct ? '<span class="st st-ok">✅ Seçili</span>' : `<button type="button" class="btn sm" data-kswitch="${esc(k.id)}">Geçiş Yap</button>`}
            </div>
          </div>`;
        }).join('')}
      </div>

      <!-- Yeni Mutfak Oluştur -->
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
        <b style="font-size:14px">➕ Yeni Mutfak Oluştur</b>
        <div class="cols" style="margin-top:8px">
          <label class="field"><span>Mutfak Adı</span>
            <input id="newKName" placeholder="Örn: Necat &amp; Deniz Ortak Mutfak">
          </label>
          <label class="field"><span>Mutfak Türü</span>
            <select id="newKType">
              <option value="shared">👨‍👩‍👧‍👦 Ortak Mutfak (Aile / Eşler)</option>
              <option value="personal">🔒 Kişisel Mutfak (Sadece Bana Özel)</option>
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
      <b>🎟️ Davet Kodu ile Bir Mutfağa Katıl</b>
      <div class="add-row" style="margin-top:8px">
        <input id="joinKCodeInp" placeholder="Davet Kodu (Örn: DNV-AB12)">
        <button type="button" class="btn sm" id="joinKBtn">Katıl</button>
      </div>
    </div>

    <!-- 3. AKTİF MUTFAK ÜYELERİ VE DAVET YÖNETİMİ -->
    ${active ? `
    <div class="card pad" style="margin-bottom:14px">
      <div class="row spread" style="margin-bottom:8px">
        <b>👥 "${esc(active.name)}" Üyeleri ve Yetkiler</b>
        <small class="muted">${active.type === 'personal' ? 'Kişisel Mutfak (Özel)' : 'Ortak Mutfak'}</small>
      </div>
      <div>
        ${(active.members || []).map(m => `
          <div class="p-row">
            <div class="p-main">
              <b>${esc(m.displayName)}</b> <small class="muted">(${esc(m.email || '')})</small>
              <span class="badge">${m.role === 'kitchen_admin' ? 'Mutfak Yöneticisi' : 'Mutfak Üyesi'}</span>
              ${m.status === 'pending' ? '<span class="st st-warn">⏳ Onay Bekliyor</span>' : '<span class="st st-ok">Aktif</span>'}
            </div>
            <div class="p-ctl">
              ${role === 'kitchen_admin' && m.status === 'pending' ? `<button type="button" class="btn sm" data-mapprove="${esc(m.userId)}">Onayla</button>` : ''}
              ${role === 'kitchen_admin' && m.userId !== active.ownerId ? `<button type="button" class="btn danger sm" data-mremove="${esc(m.userId)}">Çıkar</button>` : ''}
            </div>
          </div>`).join('')}
      </div>

      ${active.type === 'shared' && role === 'kitchen_admin' ? `
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
        <b style="font-size:14px">🔗 Yeni Davet Bağlantısı / Kodu Oluştur</b>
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
                  <div class="p-sub">Bitiş: ${esc(fmtDate(inv.expiresAt.slice(0,10)))} · ${inv.requiresApproval ? 'Onaylı' : 'Doğrudan'}</div>
                </div>
                <div class="p-ctl">
                  <button type="button" class="btn ghost sm" data-copyinv="${esc(inv.code)}">📋 Kodu Kopyala</button>
                  <button type="button" class="btn ghost sm" data-copylink="${esc(link)}">🔗 Linki Kopyala</button>
                  <button type="button" class="btn danger sm" data-revinv="${esc(inv.id)}">İptal Et</button>
                </div>
              </div>`;
            }).join('')}
          </div>` : ''}
      </div>` : ''}
    </div>` : ''}

    <!-- 4. MUTFAKLAR ARASI AKTARIM GEÇMİŞİ (LOG) -->
    <div class="card pad">
      <b>🔄 Mutfaklar Arası Ürün Aktarım Geçmişi</b>
      ${logs.length ? `
        <div style="margin-top:8px">
          ${logs.map(l => `
            <div class="p-row">
              <div class="p-main">
                <b>${esc(l.itemName)}</b> — <b>${num(l.qty)} ${esc(l.unit)}</b>
                <span class="badge">${l.transferType === 'move' ? '🚚 Taşıma' : '📋 Kopyalama'}</span>
                <div class="p-sub">${esc(l.sourceKitchenName)} → ${esc(l.targetKitchenName)} · Yapan: ${esc(l.performedByName)} · ${esc(new Date(l.createdAt).toLocaleString('tr-TR'))}</div>
              </div>
            </div>`).join('')}
        </div>` : '<p class="muted" style="margin-top:6px">Henüz mutfaklar arası ürün aktarımı yapılmadı.</p>'}
    </div>`;

  // Event bağlamaları
  box.querySelectorAll('[data-kswitch]').forEach(b => {
    b.onclick = () => {
      switchActiveKitchen(b.dataset.kswitch);
      renderKitchenModalContent();
    };
  });

  $('#createKBtn').onclick = () => {
    const res = createKitchen({ name: $('#newKName').value, type: $('#newKType').value });
    if(res.error){ toast(res.error); return; }
    toast(`"${res.kitchen.name}" oluşturuldu ✓`);
    renderKitchenModalContent();
  };

  $('#joinKBtn').onclick = () => {
    const res = joinKitchenByCode($('#joinKCodeInp').value);
    if(res.error){ toast(res.error); return; }
    toast(res.status === 'pending' ? `${res.kitchenName} için katılma isteğiniz yönetici onayına gönderildi.` : `${res.kitchenName} mutfağına katıldınız ✓`);
    renderKitchenModalContent();
  };

  if($('#createInvBtn')){
    $('#createInvBtn').onclick = () => {
      const res = createKitchenInvite({
        kitchenId: active.id,
        expiresInDays: Number($('#invExpDays').value) || 7,
        requiresApproval: $('#invReqApp').value === '1'
      });
      if(res.error){ toast(res.error); return; }
      toast(`Davet kodu oluşturuldu: ${res.invite.code}`);
      renderKitchenModalContent();
    };
  }

  box.querySelectorAll('[data-copyinv]').forEach(b => {
    b.onclick = () => {
      if(navigator.clipboard) navigator.clipboard.writeText(b.dataset.copyinv);
      toast(`Davet kodu kopyalandı: ${b.dataset.copyinv}`);
    };
  });
  box.querySelectorAll('[data-copylink]').forEach(b => {
    b.onclick = () => {
      if(navigator.clipboard) navigator.clipboard.writeText(b.dataset.copylink);
      toast('Davet bağlantısı kopyalandı ✓');
    };
  });
  box.querySelectorAll('[data-revinv]').forEach(b => {
    b.onclick = () => {
      revokeKitchenInvite(b.dataset.revinv);
      toast('Davet iptal edildi.');
      renderKitchenModalContent();
    };
  });
  box.querySelectorAll('[data-mapprove]').forEach(b => {
    b.onclick = () => {
      updateKitchenMemberStatus(active.id, b.dataset.mapprove, 'approve');
      toast('Üye onaylandı ✓');
      renderKitchenModalContent();
    };
  });
  box.querySelectorAll('[data-mremove]').forEach(b => {
    b.onclick = () => {
      if(!confirm('Bu üyeyi mutfaktan çıkarmak istediğinize emin misiniz?')) return;
      updateKitchenMemberStatus(active.id, b.dataset.mremove, 'remove');
      toast('Üye mutfaktan çıkarıldı.');
      renderKitchenModalContent();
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
      <h2 style="font-size:20px;margin-bottom:8px">🔄 Mutfaklar Arası Ürün Aktarımı</h2>
      <div class="empty">
        <span class="big">🏠</span>
        Ürünü aktarabileceğiniz ikinci bir mutfağınız henüz yok.<br>
        <small>Önce "Mutfaklarım" ekranından bir Ortak Mutfak veya Kişisel Mutfak oluşturun.</small>
      </div>
      <div class="center" style="margin-top:12px">
        <button type="button" class="btn sm" id="trGoKitchensBtn">🏠 Mutfak Oluştur / Yönet</button>
      </div>`;
    openModal('transferModal');
    $('#trGoKitchensBtn').onclick = () => { closeModal('transferModal'); openKitchenModal(); };
    return;
  }

  const batches = sortBatchesFEFO(p.batches || []);
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🔄 "${esc(p.name)}" Ürününü Başka Mutfağa Aktar</h2>
    <p class="muted" style="margin-bottom:14px">
      Kaynak Mutfak: <b>${esc(active.name)}</b> · Mevcut Stok: <b>${esc(fmtStock(p))}</b>
    </p>
    <div class="form-grid">
      <div class="cols">
        <label class="field"><span>Hedef Mutfak</span>
          <select id="trTargetK">
            ${otherKitchens.map(k => `<option value="${esc(k.id)}">${k.type === 'shared' ? '👨‍👩‍👧‍👦' : '🔒'} ${esc(k.name)}</option>`).join('')}
          </select>
        </label>
        <label class="field"><span>İşlem Türü</span>
          <select id="trType">
            <option value="move">🚚 Taşıma (Bu mutfaktan düşülür, hedefe eklenir)</option>
            <option value="copy">📋 Kopyalama (Bu mutfakta kalır, hedefe de eklenir)</option>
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
        ✅ Ürünün birimi (<b>${esc(p.unit)}</b>), paket net ağırlığı (${p.netWeight ? `${p.netWeight}${esc(p.netUnit)}` : 'standart'}) ve SKT/parti bilgileri korunarak aktarılır.
      </div>
      <div class="recipe-actions">
        <button type="button" class="btn sm" id="trSubmitBtn">✅ Aktarımı Tamamla</button>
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

  // URL'de ?invite=DNV-XXXX parametresi varsa davet katılma akışını tetikle
  const params = new URLSearchParams(location.search);
  const invCode = params.get('invite');
  if(invCode){
    history.replaceState(null, '', location.pathname + location.hash);
    const r = joinKitchenByCode(invCode);
    if(r.error) toast(r.error);
    else toast(r.status === 'pending' ? `${r.kitchenName} için katılım isteğiniz iletildi.` : `${r.kitchenName} mutfağına katıldınız ✓`);
    renderTopBarKitchenAndAuth();
  }
}

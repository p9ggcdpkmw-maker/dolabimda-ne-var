/* Yedek alma, yükleme ve sıfırlama (v17 - Çoklu Mutfak ve Şema Doğrulama Destekli) */
function exportBackup(){
  const activeK = typeof getActiveKitchen === 'function' ? getActiveKitchen() : null;
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  const data = {
    app: 'dolabimda-ne-var',
    version: 22,
    appVersion: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '',
    exported: new Date().toISOString(),
    kitchen: activeK ? { id: activeK.id, name: activeK.name, type: activeK.type } : null,
    exportedBy: user ? user.displayName : 'Kullanıcı',
    userFoods,
    favs: [...favs],
    menus,
    fridge,
    pantry,
    shop,
    prices: typeof priceBook !== 'undefined' ? priceBook : {},
    meta: typeof homeMeta !== 'undefined' ? homeMeta : { groups: [], locations: [] },
    transfers: typeof getAllTransfers === 'function' ? getAllTransfers() : []
  };
  const kSlug = activeK ? normIng(activeK.name).replace(/\s+/g, '-') : 'mutfak';
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type:'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `dolabimda-ne-var-${kSlug}-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Mutfak yedeği indirildi ✓');
}

function sanitizeShopItem(s){
  if(!s || typeof s !== 'object') return null;
  const name = String(s.name || '').trim();
  if(!name) return null;
  return {
    id: String(s.id || 's-' + uid()),
    name,
    cat: PANTRY_CATS.includes(s.cat) ? s.cat : guessCat(name),
    pantryId: s.pantryId ? String(s.pantryId) : null,
    auto: !!s.auto,
    reason: String(s.reason || ''),
    done: !!s.done
  };
}

function sanitizeMenuItem(m){
  if(!m || typeof m !== 'object') return null;
  return {
    id: String(m.id || uid()),
    name: String(m.name || 'İsimsiz Menü').trim(),
    date: String(m.date || today()),
    meal: String(m.meal || 'Akşam Yemeği'),
    people: Math.max(1, parseInt(m.people) || 1),
    items: Array.isArray(m.items) ? m.items.map(it => ({
      foodId: String(it.foodId || ''),
      qty: Math.max(0.5, Number(it.qty) || 1)
    })).filter(it => it.foodId) : [],
    updated: Number(m.updated) || Date.now()
  };
}

function importBackup(file){
  const rd = new FileReader();
  rd.onerror = () => toast('Dosya okunamadı.');
  rd.onload = ev => {
    try{
      const d = JSON.parse(ev.target.result);
      const list = d.userFoods || d.foods;     // eski sürüm yedeği de açılsın
      if(!Array.isArray(list)) throw new Error('Geçersiz yedek dosyası.');
      const activeK = typeof getActiveKitchen === 'function' ? getActiveKitchen() : null;
      const kLabel = activeK ? `"${activeK.name}" mutfağının` : 'Mevcut mutfağının';
      const shared = activeK && activeK.remote && activeK.type === 'shared' ? ' DİKKAT: Bu ortak mutfaktır; değişiklik tüm üyelere eşitlenir.' : '';
      if(!confirm(`${kLabel} stokları, menüleri ve kişisel tariflerin bu yedekle değiştirilecek.${shared} Devam edilsin mi?`)) return;

      userFoods = list.map(f => ({ ...normalizeFood(f), user:true }));
      favs = new Set(Array.isArray(d.favs) ? d.favs.map(String) : []);
      menus = Array.isArray(d.menus) ? d.menus.map(sanitizeMenuItem).filter(Boolean) : [];
      fridge = Array.isArray(d.fridge) ? d.fridge.map(String) : [];
      pantry = Array.isArray(d.pantry)
        ? d.pantry.map(makePantryItem).filter(p => p.name)
        : fridge.map(n => makePantryItem({ name:n, unit:'seviye', qty:4 }));
      shop = Array.isArray(d.shop) ? d.shop.map(sanitizeShopItem).filter(Boolean) : [];
      homeMeta = DNVCore.normalizeState({ meta: d.meta }).meta; saveHomeMeta();
      if(d.prices && typeof sanitizePrices === 'function'){ priceBook = sanitizePrices(d.prices); savePrices(); }

      saveUser(); saveFavs(); saveMenus(); savePantry(); saveShop(); syncFridge();
      renderFilters(); refreshLists(); renderMenuItems(); renderSaved(); refreshPantryViews();
      toast('Yedek başarıyla yüklendi ✓');
    }catch(err){ toast('Yedek yüklenemedi: ' + err.message); }
  };
  rd.readAsText(file);
}

function resetUserData(){
  const activeK = typeof getActiveKitchen === 'function' ? getActiveKitchen() : null;
  const kLabel = activeK ? `"${activeK.name}" mutfağındaki` : 'Mutfaktaki';
  if(!confirm(`${kLabel} tüm stoklar, alışveriş listesi ve menüler sıfırlanacak. Hazır tarifler korunur. Devam edilsin mi?`)) return;
  menus = []; pantry = []; shop = [];
  saveMenus(); savePantry(); saveShop(); syncFridge();
  startMenu({});
  renderFilters(); refreshLists(); renderSaved(); refreshPantryViews();
  toast('Aktif mutfak verileri sıfırlandı.');
}

function initBackup(){
  $('#exportBtn').addEventListener('click', exportBackup);
  $('#importBtn').addEventListener('click', () => $('#importInput').click());
  $('#importInput').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if(f) importBackup(f); });
  $('#resetBtn').addEventListener('click', resetUserData);
  $('#v21BackupBtn').addEventListener('click', downloadV21Backup);
  $('#v21RestoreBtn').addEventListener('click', () => {
    if(!confirm('Verilerin v22 geçişinden ÖNCEKİ haline döndürülecek (bu cihazdaki değişiklikler geri alınır). Devam edilsin mi?')) return;
    const r = restoreV21Backup();
    if(r.ok) location.reload(); else toast('Geri yükleme yapılamadı: ' + r.reason);
  });
}

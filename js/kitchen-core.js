/* Dolabımda Ne Var — ortak mutfak çekirdeği (v21)
 *
 * Bu dosya HEM tarayıcıda (klasik <script>) HEM Cloudflare Worker'da (import) çalışır.
 * İstemci ile sunucunun AYNI veri biçimini ve AYNI işlem (operation) kurallarını kullanmasını sağlayan
 * tek doğruluk kaynağıdır. Burada ağ, depolama veya arayüz kodu yoktur; yalnızca saf fonksiyonlar vardır.
 *
 * KANONİK MUTFAK DURUMU (sunucudaki state_json ve istemcideki "base" kopyası):
 *   { items:[ {id,key,name,cat,storage,unit,full,min,netWeight,netUnit,expiryPolicy,dateType,qty,
 *              batches:[{id,qty,pkgCount,netWeight,netUnit,expiryDate,dateType,addedAt}]} ],
 *     shop: [ {id,key,name,cat,pantryKey,auto,reason,done} ],
 *     menus:[ {id,name,date,meal,people,items:[{foodId,qty}],updated} ] }
 *
 * İŞLEMLER (op): { opId, type, ...yük }
 *   item.upsert  {item}                       ürün yoksa (partisiz) oluştur
 *   batch.add    {key,item,batch}             parti ekle (ürün yoksa şablondan oluştur)
 *   batch.delta  {key,batchId,delta[,batch]}  parti miktarını ± değiştir  (değişmeli / toplamsal)
 *   batch.set    {key,batchId,fields}         parti SKT / tarih türü / net ağırlık güncelle
 *   item.set     {key,fields}                 saklama alanı, eşik, kapasite vb.
 *   item.remove  {key,batchIds}               ürünü (yalnızca bilinen partilerle) sil
 *   shop.add / shop.set / shop.remove         alışveriş listesi
 *   menu.set / menu.remove                    kayıtlı menüler
 *
 * Stok değişiklikleri mutlak değer değil FARK (delta) olarak taşındığı için iki kullanıcı aynı partide
 * eşzamanlı işlem yapsa bile toplam doğru kalır (son yazan ezer sorunu yoktur).
 */
(function(root, factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.DNVCore = api;
})(typeof self !== 'undefined' ? self : this, function(){
  'use strict';

  const SCHEMA_VERSION = 2;
  /* v2: ev kategorisi (group), konum (locId), marka/barkod/görsel/not, parti no (lot) ve kullanıcı kategorileri/konumları (state.meta).
   * Yerleşik kategori ve konumlar sabit kimliklidir, silinemez. Eski (v1) durum bellekte kayıpsız v2'ye çevrilir. */
  const BUILTIN_GROUPS = [
    { id: 'mutfak', name: 'Mutfak', icon: '🍽️' }, { id: 'temizlik', name: 'Temizlik', icon: '🧽' },
    { id: 'banyo', name: 'Banyo', icon: '🛁' }, { id: 'kisisel', name: 'Kişisel Bakım', icon: '🧴' },
    { id: 'evcil', name: 'Evcil Hayvan', icon: '🐾' }, { id: 'diger', name: 'Diğer', icon: '📦' }
  ];
  const BUILTIN_LOCS = [{ id: 'fridge', name: 'Buzdolabı' }, { id: 'pantry', name: 'Kiler' }];
  const BUILTIN_GROUP_IDS = BUILTIN_GROUPS.map(g => g.id), BUILTIN_LOC_IDS = BUILTIN_LOCS.map(l => l.id);
  const MAX_USER_GROUPS = 30, MAX_USER_LOCS = 50;
  const LIMITS = {
    maxItems: 2000, maxBatchesPerItem: 60, maxShop: 1000, maxMenus: 500, maxMenuItems: 80,
    maxOpsPerSync: 200, maxStateBytes: 900000, maxStr: 120, maxQty: 1e7
  };
  const UNITS = ['seviye','adet','kg','g','lt','ml','paket'];
  const STORAGES = ['fridge','pantry'];
  const DATE_TYPES = ['SKT','TETT','NONE'];
  const POLICIES = ['recommended','optional'];
  const OP_TYPES = ['item.upsert','batch.add','batch.delta','batch.set','item.set','item.remove',
    'shop.add','shop.set','shop.remove','menu.set','menu.remove',
    'meta.group.set','meta.group.remove','meta.loc.set','meta.loc.remove'];

  /* ---------- Küçük yardımcılar ---------- */
  function fold(s){
    return String(s == null ? '' : s).toLocaleLowerCase('tr-TR').replace(/ı/g, 'i')
      .normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  }
  /* Ürün kimliği: "Süt", "SÜT " ve "sut" aynı ürün sayılır (istemcideki normIng ile birebir aynı) */
  function normKey(name){ return fold(name).replace(/[.,;()]/g, ' ').replace(/\s+/g, ' ').trim(); }

  const r3 = n => Math.round(n * 1000) / 1000;
  function str(v, max){ return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max || LIMITS.maxStr); }
  function numIn(v, min, max, def){
    const n = Number(v);
    if(!isFinite(n)) return def;
    return Math.min(max, Math.max(min, n));
  }
  function dateStr(v){
    const s = String(v == null ? '' : v).trim();
    if(!s) return '';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    const d = new Date(s + 'T12:00:00Z');
    return isNaN(d.getTime()) ? '' : s;
  }
  function idStr(v){
    const s = String(v == null ? '' : v);
    return /^[A-Za-z0-9_.:-]{1,64}$/.test(s) ? s : '';
  }
  let idCounter = 0;
  function genId(prefix){
    idCounter = (idCounter + 1) % 1679616;
    let rnd = '';
    try{
      const a = new Uint32Array(2);
      (typeof crypto !== 'undefined' ? crypto : self.crypto).getRandomValues(a);
      rnd = a[0].toString(36) + a[1].toString(36);
    }catch(e){ rnd = Math.random().toString(36).slice(2, 10); }
    return prefix + rnd.slice(0, 10) + idCounter.toString(36);
  }

  function emptyState(){ return { v: SCHEMA_VERSION, items: [], shop: [], menus: [], meta: { groups: [], locations: [] } }; }
  function sanitizeGroup(g){
    if(!g || typeof g !== 'object') return null;
    const id = idStr(g.id), name = str(g.name, 40);
    if(!id || !name || BUILTIN_GROUP_IDS.includes(id)) return null;
    return { id, name, icon: str(g.icon, 8) || '📦' };
  }
  function sanitizeLoc(l){
    if(!l || typeof l !== 'object') return null;
    const id = idStr(l.id), name = str(l.name, 40);
    if(!id || !name || BUILTIN_LOC_IDS.includes(id)) return null;
    return { id, name, groupHint: BUILTIN_GROUP_IDS.includes(l.groupHint) || idStr(l.groupHint) ? String(l.groupHint) : '' };
  }
  /* storage (tarif/FEFO kodunun okuduğu uyumluluk alanı) ile locId tutarlı kalır */
  function reconcileLoc(it){
    if(it.locId === 'fridge') it.storage = 'fridge';
    else if(it.locId === 'pantry') it.storage = 'pantry';
    else if(!it.locId) it.locId = it.storage;
    return it;
  }
  function cleanBarcode(v){ const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 8 && d.length <= 14 ? d : ''; }
  function cleanUrl(v){ const u = String(v == null ? '' : v).trim(); return /^https:\/\/[^\s"'<>]{4,290}$/.test(u) ? u : ''; }
  function cloneState(s){ return JSON.parse(JSON.stringify(s || emptyState())); }

  /* ---------- Temizleyiciler (sunucu istemciye güvenmez) ---------- */
  function sanitizeBatch(b, unit){
    if(!b || typeof b !== 'object') return null;
    const id = idStr(b.id);
    if(!id) return null;
    const qty = r3(numIn(b.qty, 0, LIMITS.maxQty, 0));
    const dt = DATE_TYPES.includes(b.dateType) ? b.dateType : 'SKT';
    return {
      id, qty,
      pkgCount: unit === 'paket' ? qty : 0,
      netWeight: numIn(b.netWeight, 0, LIMITS.maxQty, 0),
      netUnit: ['g','ml','adet','kg','lt'].includes(b.netUnit) ? b.netUnit : 'g',
      expiryDate: dateStr(b.expiryDate),
      dateType: dt,
      lot: str(b.lot, 40),
      addedAt: dateStr(b.addedAt) || dateStr(new Date().toISOString().slice(0, 10))
    };
  }

  function sanitizeItemMeta(o){
    if(!o || typeof o !== 'object') return null;
    const name = str(o.name, 80);
    if(!name) return null;
    const unit = UNITS.includes(o.unit) ? o.unit : 'adet';
    return reconcileLoc({
      id: idStr(o.id) || genId('p-'),
      key: normKey(name),
      name,
      cat: str(o.cat, 40) || 'Diğer',
      storage: STORAGES.includes(o.storage) ? o.storage : 'pantry',
      unit,
      full: numIn(o.full, 0, LIMITS.maxQty, 1),
      min: numIn(o.min, 0, LIMITS.maxQty, 0),
      netWeight: numIn(o.netWeight, 0, LIMITS.maxQty, 0),
      netUnit: ['g','ml','adet','kg','lt'].includes(o.netUnit) ? o.netUnit : 'g',
      expiryPolicy: POLICIES.includes(o.expiryPolicy) ? o.expiryPolicy : 'optional',
      dateType: DATE_TYPES.includes(o.dateType) ? o.dateType : 'SKT',
      group: BUILTIN_GROUP_IDS.includes(o.group) ? o.group : (idStr(o.group) || 'mutfak'),
      locId: idStr(o.locId),
      brand: str(o.brand, 60), barcode: cleanBarcode(o.barcode), imageUrl: cleanUrl(o.imageUrl),
      notes: str(o.notes, 300), lastPurchase: dateStr(o.lastPurchase)
    });
  }

  function itemQty(item){
    const sum = (item.batches || []).reduce((s, b) => s + (Number(b.qty) || 0), 0);
    return item.unit === 'seviye' ? Math.min(4, Math.max(0, Math.round(sum))) : Math.max(0, r3(sum));
  }
  function recalcItem(item){
    item.batches = (item.batches || []).filter(b => b.qty > 0).map(b => {
      b.qty = r3(b.qty);
      b.pkgCount = item.unit === 'paket' ? b.qty : 0;
      return b;
    });
    item.qty = itemQty(item);
    if(item.unit !== 'seviye' && item.qty > item.full) item.full = item.qty;
    return item;
  }

  function sanitizeShopEntry(e){
    if(!e || typeof e !== 'object') return null;
    const name = str(e.name, 80);
    if(!name) return null;
    const pantryKey = e.pantryKey ? normKey(e.pantryKey) : '';
    return {
      id: idStr(e.id) || genId('s-'),
      key: pantryKey ? 'p:' + pantryKey : 'n:' + normKey(name),
      name,
      cat: str(e.cat, 40) || 'Diğer',
      pantryKey,
      auto: !!e.auto,
      reason: str(e.reason, 30),
      done: !!e.done
    };
  }

  function sanitizeMenu(m){
    if(!m || typeof m !== 'object') return null;
    const id = idStr(m.id);
    if(!id) return null;
    return {
      id,
      name: str(m.name, 80) || 'İsimsiz Menü',
      date: dateStr(m.date) || '',
      meal: str(m.meal, 30) || 'Akşam Yemeği',
      people: Math.round(numIn(m.people, 1, 1000, 1)),
      items: (Array.isArray(m.items) ? m.items : []).slice(0, LIMITS.maxMenuItems).map(it => ({
        foodId: str(it && it.foodId, 80),
        qty: numIn(it && it.qty, 0.5, 1000, 1)
      })).filter(it => it.foodId),
      updated: Math.round(numIn(m.updated, 0, 9e15, Date.now()))
    };
  }

  /* Dışarıdan gelen tüm durumu (yedek, sunucu, istemci) kanonik biçime getirir */
  function normalizeState(s){
    const out = emptyState();
    if(!s || typeof s !== 'object') return out;
    const gSeen = new Set();
    (s.meta && Array.isArray(s.meta.groups) ? s.meta.groups : []).forEach(raw => {
      const g = sanitizeGroup(raw); if(g && !gSeen.has(g.id) && out.meta.groups.length < MAX_USER_GROUPS){ gSeen.add(g.id); out.meta.groups.push(g); }
    });
    const lSeen = new Set();
    (s.meta && Array.isArray(s.meta.locations) ? s.meta.locations : []).forEach(raw => {
      const l = sanitizeLoc(raw); if(l && !lSeen.has(l.id) && out.meta.locations.length < MAX_USER_LOCS){ lSeen.add(l.id); out.meta.locations.push(l); }
    });
    const seen = new Set();
    // v20 Worker'ının yazdığı eski biçim: { fridge:[...], shopping:[...] } → kanonik biçime kayıpsız dönüştürülür
    const srcItems = Array.isArray(s.items) ? s.items : (Array.isArray(s.fridge) ? s.fridge : []);
    const srcShop = Array.isArray(s.shop) ? s.shop : (Array.isArray(s.shopping) ? s.shopping : []);
    const slug = k => k.replace(/[^a-z0-9]/g, '').slice(0, 40) || 'x';
    srcItems.forEach(raw => {
      // Kimliği olmayan (eski biçim) ürün/partiler için KARARLI kimlik üret: her okumada değişmesin, veri düşmesin
      if(raw && typeof raw === 'object' && !idStr(raw.id)) raw = Object.assign({}, raw, { id: 'p-' + slug(normKey(raw.name)) });
      if(raw && Array.isArray(raw.batches)) raw = Object.assign({}, raw, { batches: raw.batches.map((b, i) =>
        (b && typeof b === 'object' && !idStr(b.id)) ? Object.assign({}, b, { id: 'b-' + slug(normKey(raw.name)) + '-' + i }) : b) });
      const meta = sanitizeItemMeta(raw);
      if(!meta || seen.has(meta.key) || out.items.length >= LIMITS.maxItems) return;
      seen.add(meta.key);
      const ids = new Set();
      meta.batches = (Array.isArray(raw.batches) ? raw.batches : []).map(b => sanitizeBatch(b, meta.unit))
        .filter(b => b && !ids.has(b.id) && ids.add(b.id)).slice(0, LIMITS.maxBatchesPerItem);
      // Silinmiş/bilinmeyen kategori ve konum: ürün kaybolmaz, 'diger' / storage'a düşer
      if(!BUILTIN_GROUP_IDS.includes(meta.group) && !gSeen.has(meta.group)) meta.group = 'diger';
      if(!BUILTIN_LOC_IDS.includes(meta.locId) && !lSeen.has(meta.locId)) meta.locId = meta.storage;
      recalcItem(meta);
      out.items.push(meta);
    });
    const shopKeys = new Set();
    srcShop.forEach(raw => {
      if(raw && typeof raw === 'object' && !idStr(raw.id)) raw = Object.assign({}, raw, { id: 's-' + slug(normKey(raw.name)) });
      const e = sanitizeShopEntry(raw);
      if(!e || shopKeys.has(e.key) || out.shop.length >= LIMITS.maxShop) return;
      shopKeys.add(e.key); out.shop.push(e);
    });
    const menuIds = new Set();
    (Array.isArray(s.menus) ? s.menus : []).forEach(raw => {
      const m = sanitizeMenu(raw);
      if(!m || menuIds.has(m.id) || out.menus.length >= LIMITS.maxMenus) return;
      menuIds.add(m.id); out.menus.push(m);
    });
    return out;
  }

  /* ---------- Op doğrulama (sunucu: reddet, istemci: kuyruğa almadan önce) ---------- */
  function validateOp(op){
    if(!op || typeof op !== 'object') return { error: 'Geçersiz işlem.' };
    const opId = idStr(op.opId);
    if(!opId) return { error: 'opId geçersiz.' };
    if(!OP_TYPES.includes(op.type)) return { error: 'Bilinmeyen işlem türü: ' + str(op.type, 30) };
    const out = { opId, type: op.type };
    const needKey = () => { const k = normKey(op.key); if(!k) throw new Error('key zorunlu.'); return k; };
    try{
      switch(op.type){
        case 'item.upsert': {
          const item = sanitizeItemMeta(op.item); if(!item) throw new Error('item geçersiz.');
          out.item = item; break;
        }
        case 'batch.add': {
          const item = sanitizeItemMeta(op.item); if(!item) throw new Error('item geçersiz.');
          const batch = sanitizeBatch(op.batch, item.unit); if(!batch || batch.qty <= 0) throw new Error('batch geçersiz.');
          out.key = item.key; out.item = item; out.batch = batch; break;
        }
        case 'batch.delta': {
          out.key = needKey();
          out.batchId = idStr(op.batchId); if(!out.batchId) throw new Error('batchId geçersiz.');
          const d = Number(op.delta);
          if(!isFinite(d) || Math.abs(d) > LIMITS.maxQty || d === 0) throw new Error('delta geçersiz.');
          out.delta = r3(d);
          if(op.batch){
            const unit = UNITS.includes(op.unit) ? op.unit : 'adet';
            const b = sanitizeBatch(op.batch, unit);
            if(b){ out.batch = b; out.unit = unit; }
          }
          break;
        }
        case 'batch.set': {
          out.key = needKey();
          out.batchId = idStr(op.batchId); if(!out.batchId) throw new Error('batchId geçersiz.');
          const f = op.fields || {}; out.fields = {};
          if('expiryDate' in f) out.fields.expiryDate = dateStr(f.expiryDate);
          if('dateType' in f && DATE_TYPES.includes(f.dateType)) out.fields.dateType = f.dateType;
          if('netWeight' in f) out.fields.netWeight = numIn(f.netWeight, 0, LIMITS.maxQty, 0);
          if('netUnit' in f && ['g','ml','adet','kg','lt'].includes(f.netUnit)) out.fields.netUnit = f.netUnit;
          if('lot' in f) out.fields.lot = str(f.lot, 40);
          if(!Object.keys(out.fields).length) throw new Error('fields boş.');
          break;
        }
        case 'item.set': {
          out.key = needKey();
          const f = op.fields || {}; out.fields = {};
          if('cat' in f) out.fields.cat = str(f.cat, 40) || 'Diğer';
          if('storage' in f && STORAGES.includes(f.storage)) out.fields.storage = f.storage;
          if('unit' in f && UNITS.includes(f.unit)) out.fields.unit = f.unit;
          if('full' in f) out.fields.full = numIn(f.full, 0, LIMITS.maxQty, 1);
          if('min' in f) out.fields.min = numIn(f.min, 0, LIMITS.maxQty, 0);
          if('netWeight' in f) out.fields.netWeight = numIn(f.netWeight, 0, LIMITS.maxQty, 0);
          if('netUnit' in f && ['g','ml','adet','kg','lt'].includes(f.netUnit)) out.fields.netUnit = f.netUnit;
          if('expiryPolicy' in f && POLICIES.includes(f.expiryPolicy)) out.fields.expiryPolicy = f.expiryPolicy;
          if('dateType' in f && DATE_TYPES.includes(f.dateType)) out.fields.dateType = f.dateType;
          if('group' in f && idStr(f.group)) out.fields.group = f.group;
          if('locId' in f && idStr(f.locId)) out.fields.locId = f.locId;
          if('brand' in f) out.fields.brand = str(f.brand, 60);
          if('barcode' in f) out.fields.barcode = cleanBarcode(f.barcode);
          if('imageUrl' in f) out.fields.imageUrl = cleanUrl(f.imageUrl);
          if('notes' in f) out.fields.notes = str(f.notes, 300);
          if('lastPurchase' in f) out.fields.lastPurchase = dateStr(f.lastPurchase);
          if(!Object.keys(out.fields).length) throw new Error('fields boş.');
          break;
        }
        case 'meta.group.set': { const g = sanitizeGroup(op.group); if(!g) throw new Error('group geçersiz (yerleşik kategori değiştirilemez).'); out.group = g; break; }
        case 'meta.group.remove': { const id = idStr(op.id); if(!id || BUILTIN_GROUP_IDS.includes(id)) throw new Error('Yerleşik kategori silinemez.'); out.id = id; break; }
        case 'meta.loc.set': { const l = sanitizeLoc(op.loc); if(!l) throw new Error('konum geçersiz (yerleşik konum değiştirilemez).'); out.loc = l; break; }
        case 'meta.loc.remove': { const id = idStr(op.id); if(!id || BUILTIN_LOC_IDS.includes(id)) throw new Error('Yerleşik konum silinemez.'); out.id = id; break; }
        case 'item.remove': {
          out.key = needKey();
          out.batchIds = (Array.isArray(op.batchIds) ? op.batchIds : []).map(idStr).filter(Boolean).slice(0, LIMITS.maxBatchesPerItem * 2);
          break;
        }
        case 'shop.add': {
          const e = sanitizeShopEntry(op.entry); if(!e) throw new Error('entry geçersiz.');
          out.entry = e; break;
        }
        case 'shop.set': {
          out.key = str(op.key, 120); if(!/^[pn]:/.test(out.key)) throw new Error('key geçersiz.');
          const f = op.fields || {}; out.fields = {};
          if('done' in f) out.fields.done = !!f.done;
          if('reason' in f) out.fields.reason = str(f.reason, 30);
          if('cat' in f) out.fields.cat = str(f.cat, 40) || 'Diğer';
          if(!Object.keys(out.fields).length) throw new Error('fields boş.');
          break;
        }
        case 'shop.remove': {
          out.key = str(op.key, 120); if(!/^[pn]:/.test(out.key)) throw new Error('key geçersiz.');
          break;
        }
        case 'menu.set': {
          const m = sanitizeMenu(op.menu); if(!m) throw new Error('menu geçersiz.');
          out.menu = m; break;
        }
        case 'menu.remove': {
          out.id = idStr(op.id); if(!out.id) throw new Error('id geçersiz.'); break;
        }
      }
    }catch(e){ return { error: e.message }; }
    return { op: out };
  }

  /* ---------- Op uygulama (sunucu ve istemci aynı kodu kullanır) ---------- */
  function findItem(state, key){ return state.items.find(i => i.key === key) || null; }

  function applyOp(state, op){
    switch(op.type){
      case 'item.upsert': {
        if(findItem(state, op.item.key)) return true;
        if(state.items.length >= LIMITS.maxItems) return false;
        const it = Object.assign({}, op.item, { batches: [], qty: 0 });
        state.items.push(recalcItem(it)); return true;
      }
      case 'batch.add': {
        let it = findItem(state, op.key);
        if(!it){
          if(state.items.length >= LIMITS.maxItems) return false;
          it = Object.assign({}, op.item, { batches: [], qty: 0 });
          state.items.push(it);
        }
        if(it.batches.some(b => b.id === op.batch.id)) return true;       // idempotent
        if(it.batches.length >= LIMITS.maxBatchesPerItem) return false;
        it.batches.push(Object.assign({}, op.batch, { pkgCount: it.unit === 'paket' ? op.batch.qty : 0 }));
        recalcItem(it); return true;
      }
      case 'batch.delta': {
        const it = findItem(state, op.key);
        if(!it) return true;                       // ürün başka cihazda silinmiş: sessizce yok say
        const b = it.batches.find(x => x.id === op.batchId);
        if(b){ b.qty = Math.max(0, r3(b.qty + op.delta)); }
        else if(op.delta > 0 && op.batch && it.batches.length < LIMITS.maxBatchesPerItem){
          // Parti bu arada tükenip silinmişse, eklenen miktarı SKT'siyle birlikte yeniden oluştur
          it.batches.push(Object.assign({}, op.batch, { qty: op.delta }));
        }
        recalcItem(it); return true;
      }
      case 'batch.set': {
        const it = findItem(state, op.key); if(!it) return true;
        const b = it.batches.find(x => x.id === op.batchId); if(!b) return true;
        Object.assign(b, op.fields); return true;
      }
      case 'item.set': {
        const it = findItem(state, op.key); if(!it) return true;
        const f = Object.assign({}, op.fields);
        // storage ile locId birlikte gelirse locId kazanır; yalnız storage gelirse yerleşik konuma çekilir
        if('storage' in f && !('locId' in f) && BUILTIN_LOC_IDS.includes(it.locId)) f.locId = f.storage;
        Object.assign(it, f); reconcileLoc(it);
        if(!BUILTIN_GROUP_IDS.includes(it.group) && !state.meta.groups.some(g => g.id === it.group)) it.group = 'diger';
        if(!BUILTIN_LOC_IDS.includes(it.locId) && !state.meta.locations.some(l => l.id === it.locId)) it.locId = it.storage;
        recalcItem(it); return true;
      }
      case 'meta.group.set': {
        const i = state.meta.groups.findIndex(g => g.id === op.group.id);
        if(i >= 0) state.meta.groups[i] = op.group;
        else { if(state.meta.groups.length >= MAX_USER_GROUPS) return false; state.meta.groups.push(op.group); }
        return true;
      }
      case 'meta.group.remove': {
        state.meta.groups = state.meta.groups.filter(g => g.id !== op.id);
        state.items.forEach(i => { if(i.group === op.id) i.group = 'diger'; }); return true;
      }
      case 'meta.loc.set': {
        const i = state.meta.locations.findIndex(l => l.id === op.loc.id);
        if(i >= 0) state.meta.locations[i] = op.loc;
        else { if(state.meta.locations.length >= MAX_USER_LOCS) return false; state.meta.locations.push(op.loc); }
        return true;
      }
      case 'meta.loc.remove': {
        state.meta.locations = state.meta.locations.filter(l => l.id !== op.id);
        state.items.forEach(i => { if(i.locId === op.id) i.locId = i.storage; }); return true;
      }
      case 'item.remove': {
        const it = findItem(state, op.key); if(!it) return true;
        const known = new Set(op.batchIds);
        // Silme yalnızca silen kişinin BİLDİĞİ partileri kaldırır; başka cihazda bu arada eklenen parti korunur
        it.batches = it.batches.filter(b => !known.has(b.id));
        if(!it.batches.length) state.items = state.items.filter(x => x !== it);
        else recalcItem(it);
        return true;
      }
      case 'shop.add': {
        const dup = state.shop.find(s => s.key === op.entry.key && !s.done);
        if(dup) return true;
        state.shop = state.shop.filter(s => s.key !== op.entry.key);
        if(state.shop.length >= LIMITS.maxShop) return false;
        state.shop.push(Object.assign({}, op.entry)); return true;
      }
      case 'shop.set': {
        const s = state.shop.find(x => x.key === op.key); if(s) Object.assign(s, op.fields); return true;
      }
      case 'shop.remove': { state.shop = state.shop.filter(s => s.key !== op.key); return true; }
      case 'menu.set': {
        const i = state.menus.findIndex(m => m.id === op.menu.id);
        if(i > -1) state.menus[i] = op.menu;
        else if(state.menus.length < LIMITS.maxMenus) state.menus.unshift(op.menu);
        return true;
      }
      case 'menu.remove': { state.menus = state.menus.filter(m => m.id !== op.id); return true; }
    }
    return false;
  }

  /* Kuyruktaki işlemleri taban (sunucu) durumu üzerine uygular → yerelde görünmesi gereken durum */
  function replay(base, ops){
    const st = normalizeState(base);
    (ops || []).forEach(op => { const v = validateOp(op); if(v.op) applyOp(st, v.op); });
    return st;
  }

  /* ---------- Fark (diff): yerel değişikliği idempotent işlemlere çevirir ---------- */
  const ITEM_META = ['cat','storage','unit','full','min','netWeight','netUnit','expiryPolicy','dateType','group','locId','brand','barcode','imageUrl','notes','lastPurchase'];
  const BATCH_META = ['expiryDate','dateType','netWeight','netUnit','lot'];

  function metaOf(item){
    return { id: item.id, name: item.name, cat: item.cat, storage: item.storage, unit: item.unit, full: item.full, min: item.min,
      netWeight: item.netWeight, netUnit: item.netUnit, expiryPolicy: item.expiryPolicy, dateType: item.dateType,
      group: item.group, locId: item.locId, brand: item.brand, barcode: item.barcode, imageUrl: item.imageUrl, notes: item.notes, lastPurchase: item.lastPurchase };
  }

  function diffStates(prevIn, nextIn){
    const prev = normalizeState(prevIn), next = normalizeState(nextIn);
    const ops = [];
    const push = o => { o.opId = genId('op-'); ops.push(o); };
    /* Kullanıcı kategorileri ve konumları (kimlik: id) */
    [['groups', 'group', 'meta.group.set', 'meta.group.remove'], ['locations', 'loc', 'meta.loc.set', 'meta.loc.remove']].forEach(([arr, fld, setT, remT]) => {
      const po = new Map(prev.meta[arr].map(x => [x.id, x])), nn = new Set(next.meta[arr].map(x => x.id));
      next.meta[arr].forEach(x => { const o = po.get(x.id); if(!o || JSON.stringify(o) !== JSON.stringify(x)) push({ type: setT, [fld]: x }); });
      prev.meta[arr].forEach(x => { if(!nn.has(x.id)) push({ type: remT, id: x.id }); });
    });

    const pMap = new Map(prev.items.map(i => [i.key, i]));
    const nKeys = new Set(next.items.map(i => i.key));

    next.items.forEach(n => {
      const meta = metaOf(n);
      const p = pMap.get(n.key);
      if(!p){
        if(!n.batches.length) push({ type: 'item.upsert', item: meta });
        else n.batches.forEach(b => push({ type: 'batch.add', key: n.key, item: meta, batch: b }));
        return;
      }
      const fields = {};
      ITEM_META.forEach(f => { if(n[f] !== p[f]) fields[f] = n[f]; });
      if(Object.keys(fields).length) push({ type: 'item.set', key: n.key, fields });

      const pb = new Map(p.batches.map(b => [b.id, b]));
      n.batches.forEach(b => {
        const o = pb.get(b.id);
        if(!o){ push({ type: 'batch.add', key: n.key, item: meta, batch: b }); return; }
        const d = r3(b.qty - o.qty);
        if(d !== 0){
          const op = { type: 'batch.delta', key: n.key, batchId: b.id, delta: d };
          if(d > 0){ op.batch = b; op.unit = n.unit; }
          push(op);
        }
        const bf = {};
        BATCH_META.forEach(f => { if(b[f] !== o[f]) bf[f] = b[f]; });
        if(Object.keys(bf).length) push({ type: 'batch.set', key: n.key, batchId: b.id, fields: bf });
      });
      const nb = new Set(n.batches.map(b => b.id));
      p.batches.forEach(o => { if(!nb.has(o.id) && o.qty > 0) push({ type: 'batch.delta', key: n.key, batchId: o.id, delta: -o.qty }); });
    });
    prev.items.forEach(p => {
      if(!nKeys.has(p.key)) push({ type: 'item.remove', key: p.key, batchIds: p.batches.map(b => b.id) });
    });

    /* Alışveriş listesi (anahtar: p:<ürün> veya n:<ad>) */
    const psh = new Map(prev.shop.map(s => [s.key, s]));
    const nsh = new Map(next.shop.map(s => [s.key, s]));
    next.shop.forEach(n => {
      const p = psh.get(n.key);
      if(!p){ push({ type: 'shop.add', entry: n }); return; }
      const f = {};
      ['done','reason','cat'].forEach(k => { if(n[k] !== p[k]) f[k] = n[k]; });
      if(Object.keys(f).length) push({ type: 'shop.set', key: n.key, fields: f });
    });
    prev.shop.forEach(p => { if(!nsh.has(p.key)) push({ type: 'shop.remove', key: p.key }); });

    /* Menüler (kimlik: id) */
    const pm = new Map(prev.menus.map(m => [m.id, m]));
    const nm = new Set(next.menus.map(m => m.id));
    next.menus.forEach(m => {
      const o = pm.get(m.id);
      if(!o || JSON.stringify(o) !== JSON.stringify(m)) push({ type: 'menu.set', menu: m });
    });
    prev.menus.forEach(m => { if(!nm.has(m.id)) push({ type: 'menu.remove', id: m.id }); });
    return ops;
  }

  /* Kuyruk sıkıştırma: aynı parti için art arda gelen delta'ları tek işlemde toplar */
  function compactOps(ops){
    const out = [];
    ops.forEach(op => {
      if(op.type === 'batch.delta'){
        const prev = out.find(o => o.type === 'batch.delta' && o.key === op.key && o.batchId === op.batchId && !o.sent);
        if(prev){
          prev.delta = r3(prev.delta + op.delta);
          if(op.batch) prev.batch = op.batch;
          return;
        }
      }
      out.push(Object.assign({}, op));
    });
    return out.filter(o => !(o.type === 'batch.delta' && o.delta === 0));
  }

  return {
    SCHEMA_VERSION, BUILTIN_GROUPS, BUILTIN_LOCS, LIMITS, UNITS, OP_TYPES, normKey, fold, genId, r3,
    emptyState, cloneState, normalizeState, sanitizeItemMeta, sanitizeBatch, sanitizeShopEntry, sanitizeMenu,
    validateOp, applyOp, replay, diffStates, compactOps, recalcItem, itemQty
  };
});

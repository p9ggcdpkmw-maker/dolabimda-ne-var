/* Kiler & Buzdolabı Stok Motoru (v16)
 * - Buzdolabı ('fridge') ve Kiler ('pantry') saklama alanı ayrımı
 * - Stok Partileri (batches) ve SKT / TETT tarih takibi (FEFO - Önce SKT'si yaklaşan tüketilir)
 * - Paket sayısı ve Net Ağırlık (g/ml) ayrımı
 * - Ürün bazlı stok eşikleri (Bitti, Az, Yarım, Çok, Dolu)
 * - Yinelenen ürün kontrolü (Mevcut partiye ekle / Yeni SKT partisi aç)
 * - v15 verileri için kayıpsız otomatik geçiş (migration)
 */
const PANTRY_CATS = ['Et & Tavuk & Balık','Süt & Yumurta','Sebze & Meyve','Bakliyat & Tahıl','Temel Gıda','Baharat & Sos','Fırın & Hamur','İçecek','Diğer'];
const PANTRY_ICON = {'Et & Tavuk & Balık':'beef','Süt & Yumurta':'milk','Sebze & Meyve':'carrot','Bakliyat & Tahıl':'bean','Temel Gıda':'wheat','Baharat & Sos':'flame','Fırın & Hamur':'croissant','İçecek':'cup-soda','Diğer':'package'};
const pantryIcon = c => uiIcon(PANTRY_ICON[c] || 'shopping-cart');
const LEVELS = ['Bitti','Az','Yarım','Çok','Dolu'];
const P_UNITS = ['seviye','adet','kg','g','lt','ml','paket'];
const DEF_MIN = { seviye:1, adet:2, kg:0.3, g:200, lt:0.3, ml:250, paket:0.5 };
const STORAGE_LABELS = { fridge:'Buzdolabı', pantry:'Kiler' };

let pantry = [];   // [{id, name, cat, storage, unit, qty, full, min, netWeight, netUnit, expiryPolicy, dateType, batches: [{id, qty, pkgCount, netWeight, netUnit, expiryDate, dateType, addedAt}]}]
let shop = [];     // [{id, name, cat, pantryId, auto, reason, done}]
/* v22: aktif evin kullanıcı kategorileri/konumları (yerleşikler DNVCore.BUILTIN_GROUPS / BUILTIN_LOCS'tadır) */
let homeMeta = { groups: [], locations: [] };
const saveHomeMeta = () => { const ok = store.write(kitchenScopedKey(KEYS.meta), homeMeta); if(typeof trackKitchenChange === 'function') trackKitchenChange(); return ok; };
function loadHomeMeta(){
  const raw = store.read(kitchenScopedKey(KEYS.meta), null);
  homeMeta = DNVCore.normalizeState({ meta: raw }).meta;
}

/* Kayıt: yalnızca aktif mutfağın kendi anahtarına yazılır (kök anahtar yazımı v21'de kaldırıldı; yalnızca eski sürümden okunur).
   Hesaplı mutfaklarda değişiklik farktan işlemlere çevrilip eşitleme kuyruğuna eklenir (js/sync.js). */
const savePantry = () => { const ok = store.write(kitchenScopedKey(KEYS.pantry), pantry); if(typeof trackKitchenChange === 'function') trackKitchenChange(); return ok; };
const saveShop   = () => { const ok = store.write(kitchenScopedKey(KEYS.shop), shop); if(typeof trackKitchenChange === 'function') trackKitchenChange(); return ok; };

/* Tarif eşleşmesi buzdolabı/kiler listesini kullanıyor; stoğu olanlardan türetilir */
function syncFridge(){
  fridge = fridgeNames(pantry);
  saveFridge();
}

/* Adından kategori tahmini */
function guessCat(name){
  const c = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
  if(c) return c.cat;
  const n = normIng(name);
  const T = [
    ['Et & Tavuk & Balık', /kiyma|et$|^et |tavuk|pilic|balik|hamsi|somon|levrek|cipura|sucuk|sosis|salam|kofte|biftek|antrikot|kemik|ton |karides/],
    ['Süt & Yumurta', /sut|yumurta|peynir|kasar|tulum|mozzarella|parmesan|yogurt|tereyag|krema|ayran|labne|lor|kaymak/],
    ['Sebze & Meyve', /domates|salatalik|biber|sogan|sarimsak|patates|havuc|kabak|patlican|mantar|marul|maydanoz|limon|elma|muz|portakal|ispanak|pirasa|lahana|karnabahar|brokoli|dereotu|nane|roka|avokado|meyve|armut|cilek|uzum|fasulye|bamya|bezelye/],
    ['Bakliyat & Tahıl', /mercimek|nohut|kuru fasulye|bulgur|pirinc|makarna|spagetti|yulaf|misir|barbunya|arpa|eriste|sehriye|irmik|tarhana/],
    ['Baharat & Sos', /kimyon|kekik|pul|tarcin|salca|sirke|ketcap|mayonez|hardal|baharat|sos|nar eksisi|karabiber|soya/],
    ['Fırın & Hamur', /ekmek|un$|^un |yufka|maya|kabartma|simit|galeta|nisasta|lavas|milfoy|pide/],
    ['İçecek', /cay|kahve|su$|meyve suyu|gazoz|kola|salgam|soda|salep|boza/],
    ['Temel Gıda', /seker|tuz|yag|zeytinyag|zeytin|bal|recel|tahin|pekmez|helva|cikolata|kakao|findik|ceviz|badem|tursu/]
  ];
  for(const [catName, re] of T) if(re.test(n)) return catName;
  return 'Diğer';
}

/* Ürün için önerilen saklama alanını ('fridge' veya 'pantry') döndürür */
function guessStorage(name, cat){
  const c = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
  if(c && c.storage) return c.storage;
  const n = normIng(name);
  if(/patates|kuru sogan|^sogan$|sarimsak|muz|ton baligi|konserve|ekmek/.test(n)) return 'pantry';
  if(/salca|zeytin|tursu|yufka|milfoy|mayonez/.test(n)) return 'fridge';
  const resolvedCat = cat || guessCat(name);
  if(['Et & Tavuk & Balık', 'Süt & Yumurta', 'Sebze & Meyve'].includes(resolvedCat)) return 'fridge';
  return 'pantry';
}

/* SKT politikası ('recommended' veya 'optional') ve tarih türü ('SKT' | 'TETT' | 'NONE') */
function guessExpiryMeta(name, cat){
  const c = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
  if(c) return { expiryPolicy: c.expiryPolicy || 'optional', dateType: c.dateType || 'TETT' };
  const resolvedCat = cat || guessCat(name);
  if(['Et & Tavuk & Balık', 'Süt & Yumurta'].includes(resolvedCat)){
    return { expiryPolicy: 'recommended', dateType: 'SKT' };
  }
  return { expiryPolicy: 'optional', dateType: 'TETT' };
}

/* SKT durumunu hesapla: 'expired' (geçmiş), 'soon' (3 gün içinde), 'warn' (7 gün içinde), 'ok' */
function expiryStatus(dateStr){
  if(!dateStr) return { state:'none', days:null, label:'' };
  const now = new Date(today() + 'T00:00:00');
  const exp = new Date(dateStr + 'T00:00:00');
  if(isNaN(exp)) return { state:'none', days:null, label:'' };
  const days = Math.round((exp - now) / 86400000);
  if(days < 0) return { state:'expired', days, label:`${Math.abs(days)} gün geçti!` };
  if(days === 0) return { state:'expired', days:0, label:'Bugün son gün!' };
  if(days <= 3) return { state:'soon', days, label:`${days} gün kaldı` };
  if(days <= 7) return { state:'warn', days, label:`${days} gün kaldı` };
  return { state:'ok', days, label:fmtDate(dateStr) };
}

/* Partileri önce SKT'si yaklaşana göre sırala (FEFO: First Expired, First Out) */
function sortBatchesFEFO(batches){
  return [...(batches || [])].filter(b => b.qty > 0).sort((a, b) => {
    if(a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate);
    if(a.expiryDate) return -1;
    if(b.expiryDate) return 1;
    return (a.addedAt || '').localeCompare(b.addedAt || '');
  });
}

/* Partilerin toplamından ana ürün miktarını yeniden hesapla */
function recalcItemFromBatches(item){
  if(!Array.isArray(item.batches)) item.batches = [];
  item.batches = sortBatchesFEFO(item.batches.map(b => ({
    ...b,
    qty: Math.max(0, Math.round((Number(b.qty) || 0) * 1000) / 1000)
  })).filter(b => b.qty > 0));

  if(item.unit === 'seviye'){
    const sum = item.batches.reduce((s, b) => s + b.qty, 0);
    item.qty = Math.min(4, Math.max(0, Math.round(sum)));
  }else{
    const sum = item.batches.reduce((s, b) => s + b.qty, 0);
    item.qty = Math.max(0, Math.round(sum * 1000) / 1000);
    if(item.qty > item.full) item.full = item.qty;
  }
  return item;
}

/* Standart Kiler/Buzdolabı ürün nesnesi oluşturucu (v15 verilerini de otomatik normalize eder) */
function makePantryItem(o){
  const name = String(o.name || '').trim();
  const catItem = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
  const cat = PANTRY_CATS.includes(o.cat) ? o.cat : (catItem ? catItem.cat : guessCat(name));
  let storage = (o.storage === 'fridge' || o.storage === 'pantry') ? o.storage : guessStorage(name, cat);
  if(o.locId === 'fridge' || o.locId === 'pantry') storage = o.locId;   // storage ile locId tutarlı kalır
  const expMeta = guessExpiryMeta(name, cat);
  const unit = P_UNITS.includes(o.unit) ? o.unit : (catItem && catItem.unit ? catItem.unit : 'seviye');

  const defTh = (catItem && catItem.thresholds) ? catItem.thresholds : null;
  const defaultMin = o.min !== undefined ? Number(o.min) : (defTh ? defTh.low : (DEF_MIN[unit] ?? 1));
  const defaultFull = unit === 'seviye' ? 4 : Math.max(0.1, Number(o.full ?? (defTh ? defTh.full : o.qty)) || 1);
  const rawQty = unit === 'seviye'
    ? Math.min(4, Math.max(0, Math.round(Number(o.qty ?? 4))))
    : Math.max(0, Math.round((Number(o.qty) || 0) * 1000) / 1000);

  const netWeight = Number(o.netWeight ?? (catItem && catItem.netWeight) ?? 0) || 0;
  const netUnit = String(o.netUnit || (catItem && catItem.netUnit) || (unit === 'lt' || unit === 'ml' ? 'ml' : 'g'));

  let batches = [];
  if(Array.isArray(o.batches) && o.batches.length){
    batches = o.batches.map(b => ({
      id: String(b.id || 'b-' + uid()),
      qty: Math.max(0, Number(b.qty) || 0),
      pkgCount: Number(b.pkgCount ?? (unit === 'paket' ? b.qty : 0)) || 0,
      netWeight: Number(b.netWeight ?? netWeight) || 0,
      netUnit: String(b.netUnit || netUnit),
      expiryDate: String(b.expiryDate || ''),
      dateType: String(b.dateType || o.dateType || expMeta.dateType || 'SKT'),
      lot: String(b.lot || ''),
      addedAt: String(b.addedAt || today())
    })).filter(b => b.qty > 0);
  }else if(rawQty > 0){
    batches = [{
      id: 'b-' + uid(),
      qty: rawQty,
      pkgCount: unit === 'paket' ? rawQty : 0,
      netWeight,
      netUnit,
      expiryDate: String(o.expiryDate || ''),
      dateType: String(o.dateType || expMeta.dateType || 'SKT'),
      addedAt: today()
    }];
  }

  const item = {
    id: String(o.id || 'p-' + uid()),
    name,
    cat,
    storage,
    unit,
    qty: rawQty,
    full: Math.max(defaultFull, rawQty || defaultFull),
    min: defaultMin,
    netWeight,
    netUnit,
    expiryPolicy: o.expiryPolicy || expMeta.expiryPolicy,
    dateType: o.dateType || expMeta.dateType,
    // v22: ek alanlar (eski veride boş/varsayılan; hiçbir mevcut alan değişmez)
    group: String(o.group || 'mutfak'),
    locId: String(o.locId || storage),
    brand: String(o.brand || ''), barcode: String(o.barcode || ''), imageUrl: String(o.imageUrl || ''),
    notes: String(o.notes || ''), lastPurchase: String(o.lastPurchase || ''),
    batches: sortBatchesFEFO(batches)
  };
  return item;
}

/* Mutfakta yalnız tam ürün adı eşleşmesi (Dana kıyma ile Dana kuşbaşı birbirine karışmaz) */
function findExactPantryItem(name){
  const n = normIng(name);
  if(!n) return null;
  return pantry.find(p => normIng(p.name) === n) || null;
}

/* Tarif malzemesi için stokta eşleşen ürünü bul */
function findPantry(name){
  const n = normIng(name); if(!n) return null;
  const exact = findExactPantryItem(name);
  if(exact) return exact;
  return pantry.find(p => isFoodItem(p) && phraseMatch(n, normIng(p.name))) || null;
}

/* Ürünün toplam net gram/ml karşılığını hesapla (Tarif miktar karşılaştırması ve paket dönüşümü için) */
function getItemTotalGramsOrMl(p){
  if(!p || p.qty <= 0) return { amount:0, baseUnit:null };
  if(p.unit === 'kg') return { amount: p.qty * 1000, baseUnit:'g' };
  if(p.unit === 'g')  return { amount: p.qty, baseUnit:'g' };
  if(p.unit === 'lt') return { amount: p.qty * 1000, baseUnit:'ml' };
  if(p.unit === 'ml') return { amount: p.qty, baseUnit:'ml' };
  if(p.unit === 'adet') return { amount: p.qty, baseUnit:'adet' };
  if(p.unit === 'paket'){
    // Partilerde net ağırlık varsa topla
    let totalNet = 0;
    const bList = (p.batches && p.batches.length) ? p.batches : [{ qty:p.qty, netWeight:p.netWeight, netUnit:p.netUnit }];
    bList.forEach(b => {
      const nw = Number(b.netWeight || p.netWeight) || 0;
      if(nw > 0) totalNet += b.qty * nw;
    });
    if(totalNet > 0) return { amount: totalNet, baseUnit: p.netUnit || 'g' };
    return { amount: p.qty, baseUnit:'paket' };
  }
  return { amount: p.qty, baseUnit:'seviye' };
}

/* Yeni ürün ekle (Yinelenen ürün kontrolü UI tarafından veya merge seçeneğiyle yönetilir) */
function addPantry(name, o = {}){
  name = String(name || '').trim();
  if(!name) return null;
  const old = findExactPantryItem(name);
  if(old){   // aynı ürün tekrar taranınca barkod/marka bilgisi eksikse tamamlanır (var olan değer ezilmez)
    if(o.barcode && !old.barcode) old.barcode = String(o.barcode).replace(/\D/g, '');
    if(o.brand && !old.brand) old.brand = String(o.brand).slice(0, 60);
  }
  if(old && !o.mode){
    // Eğer doğrudan çağrıldıysa ve birleştirme modu belirtilmediyse mevcut ürüne parti/miktar ekleme modalını tetikle
    if(typeof openDuplicateModal === 'function'){
      openDuplicateModal(old, o);
      return null;
    }
    toast(`"${old.name}" zaten ${STORAGE_LABELS[old.storage] || 'mutfakta'} bulunuyor.`);
    return null;
  }

  if(old && o.mode === 'merge_existing'){
    // Mevcut en yakın/son partiye miktar ekle
    const addQ = Number(o.qty) || (old.unit === 'seviye' ? 1 : 1);
    if(o.storage) old.storage = o.storage;
    if(!old.batches || !old.batches.length){
      old.batches = [{
        id: 'b-' + uid(),
        qty: old.qty + addQ,
        pkgCount: old.unit === 'paket' ? old.qty + addQ : 0,
        netWeight: Number(o.netWeight || old.netWeight) || 0,
        netUnit: o.netUnit || old.netUnit || 'g',
        expiryDate: o.expiryDate || '',
        dateType: o.dateType || old.dateType || 'SKT',
        addedAt: today()
      }];
    }else{
      // Yalnızca AYNI SKT'li (ya da ikisi de tarihsiz) partiyle birleşir; farklı SKT ayrı parti olur (FEFO bozulmasın)
      const wantExp = String(o.expiryDate || '');
      const target = old.batches.find(b => String(b.expiryDate || '') === wantExp);
      if(target){
        target.qty = Math.round((target.qty + addQ) * 1000) / 1000;
        if(old.unit === 'paket') target.pkgCount = target.qty;
        if(o.netWeight) target.netWeight = Number(o.netWeight);
      }else{
        old.batches.push({
          id: 'b-' + uid(), qty: addQ, pkgCount: old.unit === 'paket' ? addQ : 0,
          netWeight: Number(o.netWeight || old.netWeight) || 0, netUnit: o.netUnit || old.netUnit || 'g',
          expiryDate: wantExp, dateType: o.dateType || old.dateType || 'SKT', addedAt: today()
        });
      }
    }
    recalcItemFromBatches(old);
    afterStockChange(old);
    return old;
  }

  if(old && o.mode === 'new_batch'){
    // Aynı ürün altında farklı SKT veya paketle YENİ STOK PARTİSİ oluştur
    const addQ = Number(o.qty) || 1;
    if(o.storage) old.storage = o.storage;
    if(old.unit === 'seviye' && o.unit && o.unit !== 'seviye'){
      old.unit = o.unit;
    }
    if(!Array.isArray(old.batches)) old.batches = [];
    old.batches.push({
      id: 'b-' + uid(),
      qty: addQ,
      pkgCount: old.unit === 'paket' ? addQ : 0,
      netWeight: Number(o.netWeight || old.netWeight) || 0,
      netUnit: o.netUnit || old.netUnit || 'g',
      expiryDate: String(o.expiryDate || ''),
      dateType: String(o.dateType || old.dateType || 'SKT'),
      addedAt: today()
    });
    recalcItemFromBatches(old);
    afterStockChange(old);
    return old;
  }

  // v22: yeni ürün — kategori önerisi (kullanıcı seçmediyse) ve gıda dışı ürün için SKT zorunlu değil
  const grp = (o.group && o.group !== 'auto') ? o.group : guessGroup(name);
  const extra = { group: grp };
  if(grp !== 'mutfak'){ extra.cat = 'Diğer'; extra.expiryPolicy = 'optional'; extra.dateType = o.expiryDate ? (o.dateType || 'SKT') : 'NONE'; }
  const item = makePantryItem({ ...o, ...extra, name });
  pantry.push(item);
  afterStockChange(item);
  return item;
}

/* Stok miktarını değiştirirken FEFO (Önce SKT'si yaklaşan partiden düş) uygula */
function setQty(id, q){
  const p = pantry.find(x => x.id === id); if(!p) return;
  const target = p.unit === 'seviye' ? Math.min(4, Math.max(0, Math.round(q))) : Math.max(0, Math.round(q * 1000) / 1000);
  const diff = target - p.qty;

  if(target <= 0){
    p.qty = 0;
    p.batches = [];
  }else if(diff < 0){
    // Stok azaltılıyor: Önce SKT'si en yakın partiden (FEFO) düş
    let toDeduct = Math.abs(diff);
    p.batches = sortBatchesFEFO(p.batches);
    for(const b of p.batches){
      if(toDeduct <= 0) break;
      const take = Math.min(b.qty, toDeduct);
      b.qty = Math.round((b.qty - take) * 1000) / 1000;
      if(p.unit === 'paket') b.pkgCount = b.qty;
      toDeduct = Math.round((toDeduct - take) * 1000) / 1000;
    }
    recalcItemFromBatches(p);
  }else if(diff > 0){
    // Stok artırılıyor: Mevcut son partiye ekle veya parti yoksa oluştur
    if(!p.batches || !p.batches.length){
      p.batches = [{
        id: 'b-' + uid(),
        qty: target,
        pkgCount: p.unit === 'paket' ? target : 0,
        netWeight: p.netWeight || 0,
        netUnit: p.netUnit || 'g',
        expiryDate: '',
        dateType: p.dateType || 'SKT',
        addedAt: today()
      }];
    }else{
      const last = p.batches[p.batches.length - 1];
      last.qty = Math.round((last.qty + diff) * 1000) / 1000;
      if(p.unit === 'paket') last.pkgCount = last.qty;
    }
    recalcItemFromBatches(p);
  }
  afterStockChange(p);
}

/* Belirli bir stok partisini (batch) güncelle veya sil */
function updateBatch(itemId, batchId, patch){
  const p = pantry.find(x => x.id === itemId); if(!p || !p.batches) return;
  const b = p.batches.find(x => x.id === batchId); if(!b) return;
  if(patch.qty !== undefined) b.qty = Math.max(0, Number(patch.qty) || 0);
  if(patch.expiryDate !== undefined) b.expiryDate = String(patch.expiryDate || '');
  if(patch.dateType !== undefined) b.dateType = String(patch.dateType || 'SKT');
  if(patch.netWeight !== undefined) b.netWeight = Math.max(0, Number(patch.netWeight) || 0);
  recalcItemFromBatches(p);
  afterStockChange(p);
}

function stepFor(p){
  if(p.unit === 'seviye') return 1;
  if(p.unit === 'kg' || p.unit === 'lt') return 0.25;
  if(p.unit === 'g' || p.unit === 'ml') return 100;
  return 1;
}
const changeQty = (id, dir) => { const p = pantry.find(x => x.id === id); if(p) setQty(id, p.qty + dir * stepFor(p)); };

/* Saklama alanını değiştir (Buzdolabı <-> Kiler) */
function toggleItemStorage(id){
  const p = pantry.find(x => x.id === id); if(!p) return null;
  p.storage = p.storage === 'fridge' ? 'pantry' : 'fridge';
  p.locId = p.storage;
  savePantry();
  return p;
}

function removePantry(id){
  pantry = pantry.filter(p => p.id !== id);
  shop = shop.filter(s => s.pantryId !== id || !s.auto);
  savePantry(); saveShop(); syncFridge();
}

/* Ürün türüne ve eşiklere göre stok durumu: 'out' | 'low' | 'ok' */
const stockState = p => p.qty <= 0 ? 'out' : p.qty <= p.min ? 'low' : 'ok';

/* Ürün türüne göre 5 kademeli seviye etiketi: Bitti, Az, Yarım, Çok, Dolu */
function stockLevelLabel(p){
  if(p.qty <= 0) return 'Bitti';
  if(p.unit === 'seviye') return LEVELS[Math.min(4, Math.max(0, Math.round(p.qty)))];
  if(p.qty <= p.min) return 'Az';
  const full = Math.max(p.full || 1, p.min * 2);
  const ratio = p.qty / full;
  if(ratio < 0.65) return 'Yarım';
  if(ratio < 0.95) return 'Çok';
  return 'Dolu';
}

function fmtStock(p){
  if(p.unit === 'seviye') return LEVELS[Math.min(4, Math.max(0, Math.round(p.qty)))];
  const base = num(p.qty) + ' ' + p.unit;
  if(p.unit === 'paket' && p.netWeight > 0){
    const totalNet = Math.round(p.qty * p.netWeight);
    return `${base} (${p.netWeight}${p.netUnit}/pkt · Top. ${totalNet >= 1000 && p.netUnit === 'g' ? num(totalNet/1000) + ' kg' : totalNet + ' ' + p.netUnit})`;
  }
  return `${base} · ${stockLevelLabel(p)}`;
}

/* Stok değişince: biten/azalan alışveriş listesine, yenilenen listeden çıksın */
function afterStockChange(p){
  const st = stockState(p);
  const cur = shop.find(s => s.pantryId === p.id && s.auto);
  if(st === 'ok'){ if(cur) shop = shop.filter(s => s !== cur); }
  else{
    const reason = st === 'out' ? 'bitti' : 'azaldı';
    if(cur){ cur.reason = reason; cur.done = false; }
    else if(!shop.some(s => s.pantryId === p.id && !s.done)) shop.push({ id:'s-' + uid(), name:p.name, cat:p.cat, pantryId:p.id, auto:true, reason, done:false });
  }
  savePantry(); saveShop(); syncFridge();
}

/* Elle alışveriş listesine ekle */
function addShop(name, cat){
  name = String(name || '').trim(); if(!name) return false;
  if(shop.some(s => normIng(s.name) === normIng(name) && !s.done)){ toast(`"${name}" zaten listede.`); return false; }
  const p = findPantry(name);
  shop.push({ id:'s-' + uid(), name, cat: cat || (p ? p.cat : guessCat(name)), pantryId: p ? p.id : null, auto:false, reason:'', done:false });
  saveShop(); return true;
}
function removeShop(id){ shop = shop.filter(s => s.id !== id); saveShop(); }
function toggleShopDone(id){ const s = shop.find(x => x.id === id); if(s){ s.done = !s.done; saveShop(); } }

/* Marketten aldım: katalogdaki gerçek birim, paket ve saklama alanıyla mutfağa geri koy */
function markBought(id){
  const s = shop.find(x => x.id === id); if(!s) return;
  let p = s.pantryId ? pantry.find(x => x.id === s.pantryId) : findExactPantryItem(s.name);
  const catItem = typeof findCatalogExact === 'function' ? findCatalogExact(s.name) : null;
  if(p){
    const targetQty = p.unit === 'seviye' ? 4 : Math.max(p.full, p.min * 2, catItem ? catItem.qty : 1);
    setQty(p.id, targetQty);
  }else{
    p = makePantryItem({
      name: catItem ? catItem.name : s.name,
      cat: s.cat || (catItem ? catItem.cat : guessCat(s.name)),
      storage: catItem ? catItem.storage : guessStorage(s.name, s.cat),
      unit: catItem ? catItem.unit : 'adet',
      qty: catItem ? catItem.qty : 1,
      netWeight: catItem && catItem.netWeight ? catItem.netWeight : 0,
      netUnit: catItem && catItem.netUnit ? catItem.netUnit : 'g'
    });
    pantry.push(p);
    afterStockChange(p);
  }
  shop = shop.filter(x => x.id !== id);
  saveShop();
}
function buyAllDone(){ shop.filter(s => s.done).map(s => s.id).forEach(markBought); }

/* Açılışta: kayıtları oku; v15 yedeğini al ve kayıpsız v16 yapısına yükselt */
function loadPantry(){
  const arr = v => Array.isArray(v) ? v : [];
  const scopedPKey = typeof kitchenScopedKey === 'function' ? kitchenScopedKey(KEYS.pantry) : KEYS.pantry;
  const scopedSKey = typeof kitchenScopedKey === 'function' ? kitchenScopedKey(KEYS.shop) : KEYS.shop;
  let rawPantry = store.read(scopedPKey, null);
  if(rawPantry === null && isRootFallbackKitchen()){
    rawPantry = store.read(KEYS.pantry, null);
  }
  // v15 verisi varsa ve henüz v16 yedeği alınmadıysa tam yedek al
  if(rawPantry && !localStorage.getItem('dnv_v15_backup')){
    try{
      localStorage.setItem('dnv_v15_backup', JSON.stringify({
        backedUpAt: new Date().toISOString(),
        pantry: rawPantry,
        fridge: store.read(KEYS.fridge, []),
        shop: store.read(KEYS.shop, [])
      }));
    }catch(e){}
  }
  loadHomeMeta(); if(typeof loadPrices === 'function') loadPrices();
  const had = rawPantry !== null;
  pantry = arr(rawPantry || []).map(makePantryItem).filter(p => p.name);
  shop = arr(store.read(scopedSKey, isRootFallbackKitchen() ? store.read(KEYS.shop, []) : []));
  if(!had && fridge.length){
    pantry = fridge.map(n => {
      const c = typeof findCatalogExact === 'function' ? findCatalogExact(n) : null;
      return makePantryItem({
        name: c ? c.name : n,
        unit: c ? c.unit : 'seviye',
        qty: c ? c.qty : 4,
        storage: c ? c.storage : guessStorage(n)
      });
    });
  }
  savePantry();
  syncFridge();
}

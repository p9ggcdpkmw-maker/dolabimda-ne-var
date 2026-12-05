/* Kiler: stok, seviye ve otomatik alışveriş listesi (veri + mantık, ekran yok) */
const PANTRY_CATS = ['Et & Tavuk & Balık','Süt & Yumurta','Sebze & Meyve','Bakliyat & Tahıl','Temel Gıda','Baharat & Sos','Fırın & Hamur','İçecek','Diğer'];
const PANTRY_EMOJI = {'Et & Tavuk & Balık':'🥩','Süt & Yumurta':'🥛','Sebze & Meyve':'🥬','Bakliyat & Tahıl':'🫘','Temel Gıda':'🧂','Baharat & Sos':'🌶️','Fırın & Hamur':'🍞','İçecek':'🥤','Diğer':'📦'};
const LEVELS = ['Bitti','Az','Yarım','Çok','Dolu'];
const P_UNITS = ['seviye','adet','kg','lt','paket'];
const DEF_MIN = { seviye:1, adet:2, kg:0.5, lt:0.5, paket:1 };

let pantry = [];   // {id,name,cat,unit,qty,full,min}
let shop = [];     // {id,name,cat,pantryId,auto,reason,done}

const savePantry = () => store.write(KEYS.pantry, pantry);
const saveShop   = () => store.write(KEYS.shop, shop);

/* Tarif eşleşmesi buzdolabı listesini kullanıyor; kilerde stoğu olanlardan türetilir */
function syncFridge(){
  fridge = pantry.filter(p => p.qty > 0).map(p => p.name);
  saveFridge();
}

function makePantryItem(o){
  const unit = P_UNITS.includes(o.unit) ? o.unit : 'seviye';
  const full = unit === 'seviye' ? 4 : Math.max(0.1, Number(o.full ?? o.qty) || 1);
  const qty = unit === 'seviye' ? Math.min(4, Math.max(0, Math.round(Number(o.qty ?? 4)))) : Math.max(0, Number(o.qty) || 0);
  return {
    id: String(o.id || 'p-' + uid()), name: String(o.name || '').trim(),
    cat: PANTRY_CATS.includes(o.cat) ? o.cat : guessCat(o.name),
    unit, qty, full, min: Number(o.min ?? DEF_MIN[unit])
  };
}

/* Adından kategori tahmini (kullanıcı sonra değiştirebilir) */
function guessCat(name){
  const n = normIng(name);
  const T = [
    ['Et & Tavuk & Balık', /kiyma|et$|^et |tavuk|piliç|pilic|balik|hamsi|somon|sucuk|sosis|salam|kofte|biftek|kemik|ton /],
    ['Süt & Yumurta', /sut|yumurta|peynir|kasar|yogurt|tereyag|krema|ayran|labne|lor|kaymak/],
    ['Sebze & Meyve', /domates|salatalik|biber|sogan|sarimsak|patates|havuc|kabak|patlican|mantar|marul|maydanoz|limon|elma|muz|portakal|ispanak|pirasa|lahana|karnabahar|dereotu|nane taze|roka|avokado|meyve|armut|cilek|uzum/],
    ['Bakliyat & Tahıl', /mercimek|nohut|fasulye|bulgur|pirinc|makarna|yulaf|misir|bezelye|barbunya|arpa|eriste|sehriye/],
    ['Baharat & Sos', /biber|kimyon|kekik|pul|tarcin|salca|sirke|ketcap|mayonez|hardal|baharat|sos|nar eksisi|karabiber/],
    ['Fırın & Hamur', /ekmek|un$|^un |yufka|maya|kabartma|simit|galeta|nisasta|lavas|tost/],
    ['İçecek', /cay|kahve|su$|meyve suyu|gazoz|kola|salgam|soda/],
    ['Temel Gıda', /seker|tuz|yag|zeytin|bal|recel|tahin|pekmez|helva|cikolata|bisku|findik|ceviz|badem|kuru/]
  ];
  for(const [c, re] of T) if(re.test(n)) return c;
  return 'Diğer';
}

function findPantry(name){
  const n = normIng(name); if(!n) return null;
  return pantry.find(p => normIng(p.name) === n) || pantry.find(p => phraseMatch(n, normIng(p.name))) || null;
}

function addPantry(name, o = {}){
  name = String(name || '').trim();
  if(!name) return null;
  const old = pantry.find(p => normIng(p.name) === normIng(name));
  if(old){ toast(`"${old.name}" zaten kilerde.`); return null; }
  const item = makePantryItem({ ...o, name });
  pantry.push(item);
  afterStockChange(item);
  return item;
}

function setQty(id, q){
  const p = pantry.find(x => x.id === id); if(!p) return;
  p.qty = p.unit === 'seviye' ? Math.min(4, Math.max(0, Math.round(q))) : Math.max(0, Math.round(q * 100) / 100);
  if(p.unit !== 'seviye' && p.qty > p.full) p.full = p.qty;
  afterStockChange(p);
}
const stepFor = p => p.unit === 'seviye' ? 1 : (p.unit === 'kg' || p.unit === 'lt') ? 0.5 : 1;
const changeQty = (id, dir) => { const p = pantry.find(x => x.id === id); if(p) setQty(id, p.qty + dir * stepFor(p)); };

function removePantry(id){
  pantry = pantry.filter(p => p.id !== id);
  shop = shop.filter(s => s.pantryId !== id || !s.auto);
  savePantry(); saveShop(); syncFridge();
}

const stockState = p => p.qty <= 0 ? 'out' : p.qty <= p.min ? 'low' : 'ok';
function fmtStock(p){
  if(p.unit === 'seviye') return LEVELS[p.qty];
  return num(p.qty) + ' ' + p.unit;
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

/* Marketten aldım: kilere geri koy (listede varsa stoğu doldurur, yoksa yeni kiler kaydı açar) */
function markBought(id){
  const s = shop.find(x => x.id === id); if(!s) return;
  let p = s.pantryId ? pantry.find(x => x.id === s.pantryId) : findPantry(s.name);
  if(p){ p.qty = p.unit === 'seviye' ? 4 : Math.max(p.full, p.min * 2, 1); }
  else{ p = makePantryItem({ name:s.name, cat:s.cat, unit:'seviye', qty:4 }); pantry.push(p); }
  shop = shop.filter(x => x.id !== id);
  afterStockChange(p);
}
function buyAllDone(){ shop.filter(s => s.done).map(s => s.id).forEach(markBought); }

/* Açılışta: kayıtları oku; eski buzdolabı listesi varsa kilere taşı (bir kez) */
function loadPantry(){
  const arr = v => Array.isArray(v) ? v : [];
  const had = localStorage.getItem(KEYS.pantry) !== null;
  pantry = arr(store.read(KEYS.pantry, [])).map(makePantryItem).filter(p => p.name);
  shop = arr(store.read(KEYS.shop, []));
  if(!had && fridge.length){
    pantry = fridge.map(n => makePantryItem({ name:n, unit:'seviye', qty:4 }));
    savePantry();
  }
  syncFridge();
}

function findCatalogExact(q){ return matchCatalogExact(q); }
function catalogTermsFor(name){ const c = matchCatalogExact(name); return c ? c.tokens.join(' ') : normIng(name); }

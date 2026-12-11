/* Veri: tarifleri yükleme, kayıt, çoklu-mutfak izolasyonu ve ortak durum (v17) */
const KEYS = {
  user: 'dnv_user',             // Kullanıcının eklediği özel tarifler (geriye dönük uyumlu)
  favs: 'dnv_favs',             // Kişisel favori tarifler
  menus: 'dnv_menus',           // Aktif mutfağın menüleri (varsayılan yedek anahtar)
  fridge: 'dnv_fridge',         // Aktif mutfağın türetilmiş ürün isimleri
  theme: 'dnv_theme',           // Kişisel tema tercihi
  pantry: 'dnv_pantry',         // Aktif mutfağın stokları (varsayılan yedek anahtar)
  shop: 'dnv_shop',             // Aktif mutfağın alışveriş listesi (varsayılan yedek anahtar)
  accounts: 'dnv_accounts',     // (v20 kalıntısı: yalnızca okunmaz, silinmez — kullanıcı verisi korunur)
  session: 'dnv_session',       // Aktif oturum: { id, email, displayName, accessToken, refreshToken, accessExp, ... } (misafirde jeton yok)
  kitchens: 'dnv_kitchens',     // Mutfaklar ve üyelikler listesi
  activeKitchen: 'dnv_active_kitchen', // Seçili mutfak ID'si
  invites: 'dnv_invites',       // (v20 kalıntısı; davetler artık sunucuda — silinmez)
  transfers: 'dnv_transfers',   // Mutfaklar arası ürün aktarım geçmişi (log)
  meta: 'dnv_meta'              // v22: aktif evin kullanıcı kategorileri ve konumları { groups:[], locations:[] }
};

const store = {
  read(key, def){
    try{ const v = JSON.parse(localStorage.getItem(key)); return v ?? def; }
    catch(e){ return def; }
  },
  write(key, val){
    try{ localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch(e){ toast('Depolama dolu. Bazı fotoğrafları silin.'); return false; }
  }
};

/* Eski sürümlerin kök (mutfaksız) anahtarları yalnızca varsayılan misafir mutfağı için geçerli yedektir */
function isRootFallbackKitchen(){
  const kid = typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null;
  return !kid || kid === 'k-personal-default';
}

/* Aktif mutfağa özel izole depolama anahtarı üretir */
function kitchenScopedKey(baseKey, kitchenId = null){
  const kid = kitchenId || (typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null);
  if(!kid) return baseKey;
  return `${baseKey}__${kid}`;
}

let baseFoods = [];   // data/recipes/*.json içindeki hazır tarifler
let userFoods = [];   // kullanıcının eklediği veya internetten aldığı tarifler
let favs = new Set();
let menus = [];
let fridge = [];
let tips = [];
let loadError = null;

const allFoods = () => [...userFoods, ...baseFoods];
const getFood = id => userFoods.find(f => f.id === id) || baseFoods.find(f => f.id === id);

/* Gelen tarifi her zaman aynı biçime getir (eski veya eksik veriye karşı) */
function normalizeFood(f){
  const ings = Array.isArray(f.ingredients) ? f.ingredients : [];
  return {
    id: String(f.id || 'u-' + uid()),
    name: String(f.name || 'İsimsiz'),
    cat: CATS.includes(f.cat) ? f.cat : 'Diğer',
    cuisine: CUISINES.includes(f.cuisine) ? f.cuisine : 'Diğer',
    cal: Number(f.cal) || 0,
    price: Number(f.price) || 0,
    prepTime: Number(f.prepTime) || 0,
    cookTime: Number(f.cookTime) || 0,
    servings: Math.max(1, Number(f.servings) || 1),
    difficulty: DIFFS.includes(f.difficulty) ? f.difficulty : 'Kolay',
    tags: Array.isArray(f.tags) ? f.tags : [],
    ingredients: ings.map(i => typeof i === 'string' ? { name:i, amount:'' } : { name:String(i.name || ''), amount:String(i.amount || '') }).filter(i => i.name),
    steps: Array.isArray(f.steps) ? f.steps.map(String).filter(Boolean) : [],
    tip: String(f.tip || ''),
    photo: String(f.photo || ''),
    photoCredit: String(f.photoCredit || ''),
    photoPage: /^https:\/\/(commons\.wikimedia\.org|www\.flickr\.com)\//.test(String(f.photoPage || '')) ? String(f.photoPage) : '',
    source: String(f.source || ''),
    user: !!f.user
  };
}

async function fetchJSON(url){
  const r = await fetch(url);
  if(!r.ok) throw new Error(url + ' yüklenemedi (' + r.status + ')');
  return r.json();
}

async function loadBase(){
  const idx = await fetchJSON('data/index.json');
  const parts = await Promise.all(idx.files.map(e => fetchJSON('data/recipes/' + e.file)));
  baseFoods = parts.flat().map(normalizeFood);
}

/* Aktif mutfağın menülerini yükle */
function loadKitchenMenus(kitchenId = null){
  const arr = v => Array.isArray(v) ? v : [];
  const kKey = kitchenScopedKey(KEYS.menus, kitchenId);
  const raw = store.read(kKey, null);
  if(raw !== null){
    menus = arr(raw);
  }else{
    // Eski sürümün kök anahtarı yalnızca varsayılan misafir mutfağına bir kez devralınır; diğer mutfaklar boş başlar (izolasyon)
    const kid = kitchenId || (typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null);
    menus = (!kid || kid === 'k-personal-default') ? arr(store.read(KEYS.menus, [])) : [];
    store.write(kKey, menus);
  }
}

async function loadData(){
  const arr = v => Array.isArray(v) ? v : [];
  // Önce oturum ve mutfak sistemini başlat (varsayılan mutfak hazır olsun)
  if(typeof bootstrapAuthAndKitchens === 'function'){
    bootstrapAuthAndKitchens();
  }
  const session = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  const userFavKey = session ? `${KEYS.favs}__${session.id}` : KEYS.favs;
  const userRecipeKey = session ? `${KEYS.user}__${session.id}` : KEYS.user;

  const savedUserFoods = store.read(userRecipeKey, null) ?? store.read(KEYS.user, []);
  const savedFavs = store.read(userFavKey, null) ?? store.read(KEYS.favs, []);

  userFoods = arr(savedUserFoods).map(f => ({ ...normalizeFood(f), user:true }));
  favs = new Set(arr(savedFavs));
  loadKitchenMenus();
  fridge = arr(store.read(kitchenScopedKey(KEYS.fridge), isRootFallbackKitchen() ? store.read(KEYS.fridge, []) : [])).map(String);

  try{ await loadBase(); }catch(e){ loadError = e; console.error(e); }
  if(typeof loadMyPhotos === 'function') await loadMyPhotos();
  try{ tips = arr(await fetchJSON('data/tips.json')); }catch(e){ tips = []; }
  loadPantry();
}

const saveUser = () => {
  const session = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if(session) store.write(`${KEYS.user}__${session.id}`, userFoods);
  return store.write(KEYS.user, userFoods);
};
const saveFavs = () => {
  const session = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if(session) store.write(`${KEYS.favs}__${session.id}`, [...favs]);
  return store.write(KEYS.favs, [...favs]);
};
const saveMenus = () => {
  const ok = store.write(kitchenScopedKey(KEYS.menus), menus);
  if(typeof trackKitchenChange === 'function') trackKitchenChange();
  return ok;
};
const saveFridge = () => store.write(kitchenScopedKey(KEYS.fridge), fridge);

function toggleFav(id){
  favs.has(id) ? favs.delete(id) : favs.add(id);
  saveFavs();
  return favs.has(id);
}

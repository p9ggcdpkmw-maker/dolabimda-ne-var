/* Veri: tarifleri yükleme, kayıt ve ortak durum */
const KEYS = { user:'dnv_user', favs:'dnv_favs', menus:'dnv_menus', fridge:'dnv_fridge', theme:'dnv_theme', pantry:'dnv_pantry', shop:'dnv_shop' };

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

async function loadData(){
  const arr = (v) => Array.isArray(v) ? v : [];
  userFoods = arr(store.read(KEYS.user, [])).map(f => ({ ...normalizeFood(f), user:true }));
  favs = new Set(arr(store.read(KEYS.favs, [])));
  menus = arr(store.read(KEYS.menus, []));
  fridge = arr(store.read(KEYS.fridge, [])).map(String);
  try{ await loadBase(); }catch(e){ loadError = e; console.error(e); }
  try{ tips = arr(await fetchJSON('data/tips.json')); }catch(e){ tips = []; }
  loadPantry();
}

const saveUser   = () => store.write(KEYS.user, userFoods);
const saveFavs   = () => store.write(KEYS.favs, [...favs]);
const saveMenus  = () => store.write(KEYS.menus, menus);
const saveFridge = () => store.write(KEYS.fridge, fridge);

function toggleFav(id){
  favs.has(id) ? favs.delete(id) : favs.add(id);
  saveFavs();
  return favs.has(id);
}

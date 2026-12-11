/* Tariflere eklenen kendi fotoğrafların.
 * - Hesapla açılmış (bulut) mutfakta fotoğraf sunucuda, mutfağa bağlı saklanır: hesabın diğer cihazlarında ve
 *   ortak mutfağın öbür üyelerinde de görünür. Cihazda bir kopyası (IndexedDB) tutulur; internet yokken de görünür,
 *   gönderilemeyen ekleme/kaldırma internet gelince gönderilir.
 * - Misafir ya da yerel mutfakta fotoğraf yalnızca bu cihazda kalır. Daha önce yalnızca cihazda saklanan fotoğraflar,
 *   oturum açıkken ilk eşitlemede açık olan bulut mutfağına taşınır.
 * IndexedDB anahtarları: "<tarif id>" = yalnızca cihazdaki fotoğraf; "k:<mutfak>:<tarif id>" = sunucudaki fotoğrafın kopyası. */
const MYPHOTO_DB = 'dnv-myphotos';
const MYPHOTO_STORE = 'photos';
const MYPHOTO_MAX = 900;               // en uzun kenar (px); JPEG %80 → genelde 80–200 KB
const MYPHOTO_SERVER_MAX = 440 * 1024; // sunucu sınırı 450 KB; aşarsa daha düşük kaliteyle yeniden sıkıştırılır
const MYPHOTO_SYNC_GAP = 25000;
const myPhotos = new Map();            // IndexedDB anahtarı → { data, mine, updatedAt, pending }
let myPhotoSyncAt = 0, myPhotoSyncing = false, myPhotoServerOff = false;

const myPhotoKey = (kid, id) => kid ? `k:${kid}:${id}` : String(id);

function myPhotoDB(){
  return new Promise((resolve, reject) => {
    if(typeof indexedDB === 'undefined') return reject(new Error('Bu tarayıcı fotoğraf saklamayı desteklemiyor.'));
    const r = indexedDB.open(MYPHOTO_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MYPHOTO_STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function myPhotoWrite(fn){
  const db = await myPhotoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MYPHOTO_STORE, 'readwrite');
    fn(tx.objectStore(MYPHOTO_STORE));
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || new Error('Fotoğraf kaydedilemedi.')); };
  });
}
async function myPhotoPut(key, entry){ await myPhotoWrite(st => st.put(entry, key)); myPhotos.set(key, entry); }
async function myPhotoDrop(key){ await myPhotoWrite(st => st.delete(key)); myPhotos.delete(key); }

async function loadMyPhotos(){
  try{
    const db = await myPhotoDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(MYPHOTO_STORE, 'readonly');
      const cur = tx.objectStore(MYPHOTO_STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result; if(!c) return;
        const v = c.value || {};
        if((typeof v.data === 'string' && v.data.startsWith('data:image/')) || v.pending === 'del') myPhotos.set(String(c.key), v);
        c.continue();
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }catch(e){ console.warn('Kendi fotoğrafların yüklenemedi:', e); }
}

/* Fotoğrafların sunucuda tutulduğu mutfak: oturum açık ve açık mutfak buluttaysa onun kimliği, değilse null */
function myPhotoKitchen(){
  if(typeof apiEnabled !== 'function' || !apiEnabled()) return null;
  const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if(!u || u.isGuest) return null;
  const kid = typeof getActiveKitchenId === 'function' ? getActiveKitchenId() : null;
  return kid && typeof isRemoteKitchen === 'function' && isRemoteKitchen(kid) ? kid : null;
}

function myPhotoEntry(id){
  const kid = myPhotoKitchen();
  if(kid){
    const e = myPhotos.get(myPhotoKey(kid, id));
    if(e) return e.pending === 'del' ? null : e;
  }
  const local = myPhotos.get(String(id));   // yalnızca cihazdaki (henüz taşınmamış) fotoğraf
  return local && local.data ? Object.assign({ mine:true }, local) : null;
}
const myPhotoFor = id => { const e = myPhotoEntry(id); return (e && e.data) || ''; };
const myPhotoIsMine = id => { const e = myPhotoEntry(id); return !!(e && e.mine !== false); };

/* Fotoğrafı sunucu sınırına sığdır: önce 900 px / %80, büyükse kaliteyi ve boyutu düşür */
async function myPhotoCompress(file){
  let data = await resizeImage(file, MYPHOTO_MAX);
  const bytes = d => Math.floor((d.length - d.indexOf(',') - 1) * 3 / 4);
  for(const [max, q] of [[900, 0.65], [720, 0.6], [600, 0.55]]){
    if(bytes(data) <= MYPHOTO_SERVER_MAX) break;
    data = await myPhotoReencode(data, max, q);
  }
  return data;
}
function myPhotoReencode(src, max, quality){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.src = src;
  });
}

const myPhotoUrl = (kid, id) => `/api/kitchens/${encodeURIComponent(kid)}/photos/${encodeURIComponent(id)}`;
const myPhotoRetryable = e => !!(e && (e.offline || e.status === 429 || e.status >= 500 || e.status === 401));

async function myPhotoUpload(kid, id, entry){
  const r = await apiRequest(myPhotoUrl(kid, id), { method:'PUT', body:{ data: entry.data } });
  await myPhotoPut(myPhotoKey(kid, id), { data: entry.data, mine:true, updatedAt: r.updatedAt || '', at: Date.now() });
}

/* Ekle / değiştir. Sonuç: 'server' (sunucuya kaydedildi), 'pending' (internet gelince gönderilecek), 'local' (yalnızca cihazda) */
async function setMyPhoto(id, file){
  if(!file || !file.type.startsWith('image/')) throw new Error('Lütfen bir fotoğraf seç.');
  const data = await myPhotoCompress(file);
  const kid = myPhotoKitchen();
  if(!kid){ await myPhotoPut(String(id), { data, at: Date.now() }); return 'local'; }
  const entry = { data, mine:true, updatedAt:'', pending:'put', at: Date.now() };
  await myPhotoPut(myPhotoKey(kid, id), entry);
  if(myPhotos.has(String(id))) await myPhotoDrop(String(id)).catch(() => {});
  if(myPhotoServerOff) return 'pending';
  try{ await myPhotoUpload(kid, id, entry); return 'server'; }
  catch(e){
    if(e && e.code === 'needs_migration'){ myPhotoServerOff = true; return 'pending'; }
    if(myPhotoRetryable(e)) return 'pending';
    await myPhotoDrop(myPhotoKey(kid, id)).catch(() => {});   // sunucu kabul etmedi (biçim, boyut, sınır): geri al
    throw e;
  }
}

async function removeMyPhoto(id){
  const kid = myPhotoKitchen();
  if(myPhotos.has(String(id))) await myPhotoDrop(String(id));
  if(!kid) return 'local';
  const key = myPhotoKey(kid, id);
  await myPhotoPut(key, { data:'', pending:'del', at: Date.now() });
  if(myPhotoServerOff){ await myPhotoDrop(key).catch(() => {}); return 'local'; }
  try{ await apiRequest(myPhotoUrl(kid, id), { method:'DELETE' }); await myPhotoDrop(key); return 'server'; }
  catch(e){
    if(e && e.code === 'needs_migration'){ myPhotoServerOff = true; await myPhotoDrop(key).catch(() => {}); return 'local'; }
    if(myPhotoRetryable(e)) return 'pending';
    await myPhotoDrop(key).catch(() => {});
    throw e;
  }
}

/* Açık bulut mutfağının fotoğraflarını sunucuyla eşitle: bekleyenleri gönder, yenileri indir, silinenleri kaldır,
 * yalnızca cihazda kalmış eski fotoğrafları sunucuya taşı. Eşitleme döngüsünden çağrılır. */
async function syncMyPhotos(force = false){
  const kid = myPhotoKitchen();
  if(!kid || myPhotoServerOff || myPhotoSyncing || !navigator.onLine) return;
  if(!force && Date.now() - myPhotoSyncAt < MYPHOTO_SYNC_GAP) return;
  myPhotoSyncing = true; myPhotoSyncAt = Date.now();
  let changed = false;
  const prefix = `k:${kid}:`;
  try{
    // 1) Bu cihazda bekleyen ekleme/kaldırmalar
    for(const [key, e] of [...myPhotos]){
      if(!key.startsWith(prefix) || !e.pending) continue;
      const id = key.slice(prefix.length);
      try{
        if(e.pending === 'put') await myPhotoUpload(kid, id, e);
        else { await apiRequest(myPhotoUrl(kid, id), { method:'DELETE' }); await myPhotoDrop(key); }
      }catch(err){
        if(err && err.code === 'needs_migration'){ myPhotoServerOff = true; return; }
        if(myPhotoRetryable(err)) return;
        await myPhotoDrop(key).catch(() => {}); changed = true;   // kalıcı ret: bekleyeni bırak
      }
    }
    // 2) Sunucudaki liste
    const list = await apiRequest(`/api/kitchens/${encodeURIComponent(kid)}/photos`);
    if(list.needsMigration){ myPhotoServerOff = true; return; }
    const server = new Map((list.photos || []).map(p => [String(p.recipeId), p]));
    for(const [id, p] of server){
      const key = myPhotoKey(kid, id), have = myPhotos.get(key);
      if(have && (have.pending || have.updatedAt === p.updatedAt)){
        if(!have.pending && have.mine !== p.mine) await myPhotoPut(key, Object.assign({}, have, { mine: p.mine }));
        continue;
      }
      try{
        const d = await apiRequest(myPhotoUrl(kid, id));
        if(typeof d.data === 'string' && d.data.startsWith('data:image/')){
          await myPhotoPut(key, { data: d.data, mine: p.mine, updatedAt: d.updatedAt || p.updatedAt, at: Date.now() });
          changed = true;
        }
      }catch(err){ if(myPhotoRetryable(err)) break; }
    }
    // 3) Başka cihazda ya da başka üyede kaldırılanlar
    for(const [key, e] of [...myPhotos]){
      if(key.startsWith(prefix) && !e.pending && !server.has(key.slice(prefix.length))){ await myPhotoDrop(key); changed = true; }
    }
    // 4) Yalnızca cihazda kalmış eski fotoğrafları bu mutfağa taşı
    for(const [key, e] of [...myPhotos]){
      if(key.startsWith('k:') || !e.data) continue;
      if(server.has(key) || myPhotos.has(myPhotoKey(kid, key))) continue;
      try{ await myPhotoUpload(kid, key, e); await myPhotoDrop(key); changed = true; }
      catch(err){ if(myPhotoRetryable(err) || (err && err.code === 'photo_limit')) break; }
    }
  }catch(e){
    if(e && e.code === 'needs_migration') myPhotoServerOff = true;
  }finally{
    myPhotoSyncing = false;
    if(changed && typeof refreshLists === 'function') refreshLists();
  }
}

/* Tarif penceresindeki butonlar */
function myPhotoControlsHTML(f){
  const has = !!myPhotoFor(f.id);
  return `<div class="myphoto-ctl">
      <button type="button" class="btn ghost sm" id="rmPhotoCam">${uiIcon('camera')} ${has ? 'Yeni fotoğraf çek' : 'Fotoğraf çek'}</button>
      <button type="button" class="btn ghost sm" id="rmPhotoPick">${uiIcon('image')} ${has ? 'Galeriden değiştir' : 'Galeriden seç'}</button>
      ${has ? `<button type="button" class="btn ghost sm" id="rmPhotoDel">${uiIcon('trash-2')} ${myPhotoIsMine(f.id) ? 'Fotoğrafımı kaldır' : 'Fotoğrafı kaldır'}</button>` : ''}
      <input type="file" accept="image/*" capture="environment" id="rmPhotoCamIn" hidden>
      <input type="file" accept="image/*" id="rmPhotoPickIn" hidden>
    </div>`;
}

function bindMyPhotoControls(f){
  const after = msg => { toast(msg); openRecipe(f.id); if(typeof refreshLists === 'function') refreshLists(); };
  const onFile = async e => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if(!file) return;
    try{
      const r = await setMyPhoto(f.id, file);
      after(r === 'pending' ? 'Fotoğrafın eklendi. Bağlantı kurulunca mutfağına kaydedilecek.' : 'Fotoğrafın eklendi');
    }catch(err){
      toast(err && err.message && !(err instanceof DOMException) ? err.message : 'Fotoğraf eklenemedi. Telefonda yer kalmamış olabilir.');
    }
  };
  const cam = $('#rmPhotoCamIn'), pick = $('#rmPhotoPickIn');
  if(!cam || !pick) return;
  cam.onchange = onFile; pick.onchange = onFile;
  $('#rmPhotoCam').onclick = () => cam.click();
  $('#rmPhotoPick').onclick = () => pick.click();
  const del = $('#rmPhotoDel');
  if(del) del.onclick = async () => {
    if(!confirm('Bu tarifin fotoğrafı kaldırılsın mı?')) return;
    try{ await removeMyPhoto(f.id); after('Fotoğraf kaldırıldı'); }
    catch(err){ toast('Fotoğraf kaldırılamadı.'); }
  };
}

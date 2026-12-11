/* Kendi tarif fotoğrafların: yalnızca bu cihazda (IndexedDB) saklanır,
 * hazır fotoğrafın ya da çizimin yerine gösterilir. Sunucuya gönderilmez. */
const MYPHOTO_DB = 'dnv-myphotos';
const MYPHOTO_STORE = 'photos';
const MYPHOTO_MAX = 900;      // en uzun kenar (px); JPEG %80 → genelde 80–200 KB
const myPhotos = new Map();   // tarif id → data:image/jpeg URL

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

async function loadMyPhotos(){
  try{
    const db = await myPhotoDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(MYPHOTO_STORE, 'readonly');
      const cur = tx.objectStore(MYPHOTO_STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result; if(!c) return;
        const d = c.value && c.value.data;
        if(typeof d === 'string' && d.startsWith('data:image/')) myPhotos.set(String(c.key), d);
        c.continue();
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  }catch(e){ console.warn('Kendi fotoğrafların yüklenemedi:', e); }
}

const myPhotoFor = id => myPhotos.get(String(id)) || '';

async function setMyPhoto(id, file){
  if(!file || !file.type.startsWith('image/')) throw new Error('Lütfen bir fotoğraf seç.');
  const data = await resizeImage(file, MYPHOTO_MAX);
  await myPhotoWrite(st => st.put({ data, at: Date.now() }, String(id)));
  myPhotos.set(String(id), data);
}

async function removeMyPhoto(id){
  await myPhotoWrite(st => st.delete(String(id)));
  myPhotos.delete(String(id));
}

/* Tarif penceresindeki butonlar */
function myPhotoControlsHTML(f){
  const mine = !!myPhotoFor(f.id);
  return `<div class="myphoto-ctl">
      <button type="button" class="btn ghost sm" id="rmPhotoCam">${uiIcon('camera')} ${mine ? 'Yeni fotoğraf çek' : 'Fotoğraf çek'}</button>
      <button type="button" class="btn ghost sm" id="rmPhotoPick">${uiIcon('image')} ${mine ? 'Galeriden değiştir' : 'Galeriden seç'}</button>
      ${mine ? `<button type="button" class="btn ghost sm" id="rmPhotoDel">${uiIcon('trash-2')} Fotoğrafımı kaldır</button>` : ''}
      <input type="file" accept="image/*" capture="environment" id="rmPhotoCamIn" hidden>
      <input type="file" accept="image/*" id="rmPhotoPickIn" hidden>
    </div>`;
}

function bindMyPhotoControls(f){
  const after = msg => { toast(msg); openRecipe(f.id); if(typeof refreshLists === 'function') refreshLists(); };
  const onFile = async e => {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if(!file) return;
    try{ await setMyPhoto(f.id, file); after('Fotoğrafın eklendi'); }
    catch(err){ toast(err && err.message && !(err instanceof DOMException) ? err.message : 'Fotoğraf eklenemedi. Telefonda yer kalmamış olabilir.'); }
  };
  const cam = $('#rmPhotoCamIn'), pick = $('#rmPhotoPickIn');
  if(!cam || !pick) return;
  cam.onchange = onFile; pick.onchange = onFile;
  $('#rmPhotoCam').onclick = () => cam.click();
  $('#rmPhotoPick').onclick = () => pick.click();
  const del = $('#rmPhotoDel');
  if(del) del.onclick = async () => {
    if(!confirm('Bu tarife eklediğin fotoğraf kaldırılsın mı?')) return;
    try{ await removeMyPhoto(f.id); after('Fotoğrafın kaldırıldı'); }
    catch(err){ toast('Fotoğraf kaldırılamadı.'); }
  };
}

/* v21 → v22 yerel veri geçişi.
 * Sıra: (1) tüm dnv_* anahtarlarının tam yedeği (yazıldı + geri okunup doğrulandı, yoksa GEÇİŞ BAŞLAMAZ),
 * (2) her evin stoğu bellekte v22 biçimine çevrilir ve sayım/miktar/kimlik eşitliği doğrulanır (tutmazsa HİÇBİR ŞEY yazılmaz),
 * (3) yazılır, geri okunur; tutmazsa yedekten geri yüklenir. Hiçbir ürün/parti/alışveriş/menü silinmez, id'ler korunur.
 * Geri alma: restoreV21Backup(). Yedek dosyası: downloadV21Backup(). */
const V22_FLAG = 'dnv_v22_migrated', V22_BACKUP_PREFIX = 'dnv_v21_backup_';

function v22LocalKeys(){
  const out = [];
  for(let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if(k && k.startsWith('dnv_') && !k.startsWith(V22_BACKUP_PREFIX) && k !== V22_FLAG && k !== 'dnv_v22_migration_failed') out.push(k);
  }
  return out;
}
function v22Summary(arr){
  const items = arr.filter(p => p && String(p.name || '').trim());
  return {
    n: items.length,
    ids: items.map(p => String(p.id || p.name)).sort().join('|'),
    qty: Math.round(items.reduce((t, p) => t + (Number(p.qty) || 0), 0) * 1000) / 1000
  };
}
function v22Backups(){
  const out = [];
  for(let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if(k && k.startsWith(V22_BACKUP_PREFIX)) out.push(k); }
  return out.sort();
}

/* ADIM 1 — start() içinde, uygulama HİÇBİR ŞEY yazmadan önce çağrılır (açılış kodu stoğu yeniden kaydedebilir). */
let v22Snap = null;
function v22TakeBackup(){
  if(localStorage.getItem(V22_FLAG)) return { skipped: true };
  const keys = v22LocalKeys();
  const snap = { app: 'dolabimda-ne-var', kind: 'v21-backup', at: new Date().toISOString(), keys: {} };
  keys.forEach(k => { snap.keys[k] = localStorage.getItem(k); });
  const json = JSON.stringify(snap), name = V22_BACKUP_PREFIX + Date.now();
  try{
    localStorage.setItem(name, json);
    if(localStorage.getItem(name) !== json) throw new Error('doğrulanamadı');
  }catch(e){
    try{ localStorage.removeItem(name); }catch(_){}
    localStorage.setItem('dnv_v22_migration_failed', 'backup');
    console.warn('v22 geçişi başlamadı: yedek yazılamadı', e);
    return { ok: false, reason: 'backup' };
  }
  v22Snap = { snap, name, keys };
  return { ok: true, backup: name };
}

/* ADIM 2 — veri yüklendikten sonra: doğrula ve yaz. */
function runV22Migration(){
  if(localStorage.getItem(V22_FLAG)) return { skipped: true };
  if(!v22Snap) return { ok: false, reason: v22TakeBackup().reason || 'no-backup' };
  const { snap, name, keys } = v22Snap;
  const plan = [];
  for(const k of keys.filter(x => x.startsWith('dnv_pantry__'))){
    let raw; try{ raw = JSON.parse(snap.keys[k]); }catch(e){ continue; }
    if(!Array.isArray(raw)) continue;
    const next = raw.map(makePantryItem).filter(p => p.name);
    const a = v22Summary(raw), b = v22Summary(next);
    if(a.n !== b.n || a.ids !== b.ids || a.qty !== b.qty){
      localStorage.setItem('dnv_v22_migration_failed', 'verify:' + k);
      console.warn('v22 geçişi iptal: sayım/miktar eşit değil', k, a, b);
      return { ok: false, reason: 'verify', key: k };      // hiçbir şey yazılmadı
    }
    plan.push([k, JSON.stringify(next)]);
  }
  try{
    plan.forEach(([k, v]) => { localStorage.setItem(k, v); if(localStorage.getItem(k) !== v) throw new Error('geri okuma uyuşmadı: ' + k); });
  }catch(e){
    keys.forEach(k => { try{ localStorage.setItem(k, snap.keys[k]); }catch(_){} });
    localStorage.setItem('dnv_v22_migration_failed', 'write');
    return { ok: false, reason: 'write' };
  }
  localStorage.setItem(V22_FLAG, new Date().toISOString());
  localStorage.removeItem('dnv_v22_migration_failed');
  return { ok: true, backup: name, homes: plan.length };
}

/* Yedeği geri yükler: yedekteki anahtarlar eski haline döner, v22'ye özgü anahtarlar (dnv_meta*) silinir. */
function restoreV21Backup(name){
  const bk = name || v22Backups().pop();
  if(!bk) return { ok: false, reason: 'no-backup' };
  let snap; try{ snap = JSON.parse(localStorage.getItem(bk)); }catch(e){ return { ok: false, reason: 'corrupt' }; }
  if(!snap || !snap.keys) return { ok: false, reason: 'corrupt' };
  v22LocalKeys().forEach(k => { if(!(k in snap.keys) && k.startsWith('dnv_meta')) localStorage.removeItem(k); });
  Object.keys(snap.keys).forEach(k => { if(snap.keys[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, snap.keys[k]); });
  localStorage.removeItem(V22_FLAG);
  localStorage.setItem('dnv_v22_rolled_back', new Date().toISOString());   // yeniden geçişi otomatik başlatmaz (aşağıda)
  localStorage.setItem(V22_FLAG, 'rolled-back');
  return { ok: true, backup: bk };
}

function downloadV21Backup(){
  const bk = v22Backups().pop();
  if(!bk){ toast('v21 yedeği bulunamadı.'); return; }
  const url = URL.createObjectURL(new Blob([localStorage.getItem(bk)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'dolabimda-ne-var-v21-yedek.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* Yeniden alma önerisi: bir ürünü kaç günde bir aldığını öğrenir, zamanı gelince alışveriş listesinin üstünde önerir.
 * Alış nereden anlaşılır: kilere yeni parti eklenmesi ya da bir partinin miktarının artması (fiş, barkod, elle ekleme,
 * alışveriş listesinden "stoğa ekle", ortak mutfaktan gelen ekleme). Aynı gün birden çok ekleme tek alış sayılır.
 * İlk açılışta mevcut partilerin eklenme tarihleri ve fiş fiyat geçmişindeki tarihler başlangıç verisi olarak alınır.
 * Öneri: en az 2 alış, aralıkların ortancası 3 ile 120 gün arası, tahmini tarihe 2 gün ya da daha az kalmışsa.
 * Listede zaten olan, stoğu "az/bitti" olan (onlar listeye kendiliğinden düşer) ya da stoğu dolu olan ürün önerilmez.
 * Saklama: bu cihaz + aktif mutfak (dnv_buy_log, dnv_buy_seen), sunucuya eşitlenmez. */
(function(){
  'use strict';
  const LOG = 'dnv_buy_log', SEEN = 'dnv_buy_seen';
  const MAX_DATES = 24, MAX_KEYS = 400, SOON = 2, SHOW = 6;
  const key = n => (typeof normIng === 'function' ? normIng(n) : DNVCore.normKey(n));
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const dayNum = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
  const fromDay = n => new Date(n * 864e5).toISOString().slice(0, 10);

  function readLog(){
    const raw = store.read(kitchenScopedKey(LOG), null);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  }
  function writeLog(log){
    const keys = Object.keys(log);
    if(keys.length > MAX_KEYS){
      keys.sort((a, b) => (last(log[a]) || '').localeCompare(last(log[b]) || ''));
      keys.slice(0, keys.length - MAX_KEYS).forEach(k => delete log[k]);
    }
    store.write(kitchenScopedKey(LOG), log);
  }
  const last = e => e && e.dates && e.dates.length ? e.dates[e.dates.length - 1] : '';

  function addDate(log, p, d){
    if(!isDate(d) || d > today()) return false;
    const k = key(p.name); if(!k) return false;
    const e = log[k] || (log[k] = { name: p.name, cat: p.cat || '', dates: [] });
    e.name = p.name; e.cat = p.cat || e.cat || '';
    if(e.dates.includes(d)) return false;
    e.dates.push(d); e.dates.sort();
    if(e.dates.length > MAX_DATES) e.dates = e.dates.slice(-MAX_DATES);
    return true;
  }

  /* Kileri tarar: yeni parti ya da artan miktar = alış */
  function scan(){
    if(typeof pantry === 'undefined' || !Array.isArray(pantry)) return;
    let log = readLog();
    const first = !log;
    if(first && !pantry.length) return;          // kiler henüz yüklenmedi ya da boş: başlangıç verisini sonra al
    if(first) log = {};
    const seenRaw = store.read(kitchenScopedKey(SEEN), {});
    const seen = seenRaw && typeof seenRaw === 'object' && !Array.isArray(seenRaw) ? seenRaw : {};
    const nextSeen = {};
    let changed = first;
    const d0 = today();
    pantry.forEach(p => (p.batches || []).forEach(b => {
      const q = Number(b.qty) || 0;
      nextSeen[b.id] = q;
      if(first){ if(addDate(log, p, b.addedAt)) changed = true; return; }
      if(!(b.id in seen)){ if(q > 0 && addDate(log, p, isDate(b.addedAt) ? b.addedAt : d0)) changed = true; }
      else if(q > (Number(seen[b.id]) || 0) + 1e-9){ if(addDate(log, p, d0)) changed = true; }
    }));
    if(first && typeof priceBook === 'object' && priceBook){
      // Fiş tarihleri: yalnız adı bilinen (kilerde olan) ürünler için
      pantry.forEach(p => (priceBook[key(p.name)] || []).forEach(r => { if(r && addDate(log, p, r.d)) changed = true; }));
    }
    store.write(kitchenScopedKey(SEEN), nextSeen);
    if(changed) writeLog(log);
  }

  /* ---------- Tahmin ---------- */
  function median(a){ const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function predict(e){
    if(!e || !e.dates || e.dates.length < 2) return null;
    const days = e.dates.map(dayNum);
    const gaps = []; for(let i = 1; i < days.length; i++) gaps.push(days[i] - days[i - 1]);
    const useful = gaps.filter(g => g >= 1);
    if(!useful.length) return null;
    const every = Math.round(median(useful.slice(-6)));
    if(every < 3 || every > 120) return null;
    const lastDay = days[days.length - 1], due = lastDay + every;
    return { every, last: e.dates[e.dates.length - 1], due: fromDay(due), left: due - dayNum(today()), count: e.dates.length };
  }

  function dismissed(){
    const raw = store.read(kitchenScopedKey(LOG + '_hide'), {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  function suggestions(){
    const log = readLog() || {}, hide = dismissed(), out = [];
    Object.keys(log).forEach(k => {
      const e = log[k], pr = predict(e); if(!pr) return;
      if(pr.left > SOON) return;
      if(pr.left < -Math.max(14, pr.every)) return;                 // çok gecikmiş: artık almıyor olabilir
      if(hide[k] && hide[k] >= pr.last) return;                      // bu dönem için gizlendi
      if(shop.some(s => !s.done && key(s.name) === k)) return;
      const p = pantry.find(x => key(x.name) === k);
      if(p){
        const st = stockState(p);
        if(st !== 'ok') return;                                      // az/bitti: zaten otomatik listeye düşer
        if(p.full > 0 && p.qty >= p.full) return;                     // stok dolu
      }
      out.push(Object.assign({ key: k, name: (p && p.name) || e.name, cat: (p && p.cat) || e.cat || '' }, pr));
    });
    return out.sort((a, b) => a.left - b.left || a.name.localeCompare(b.name, 'tr')).slice(0, SHOW);
  }

  /* ---------- Görünüm ---------- */
  function whenText(s){
    if(s.left < 0) return `${-s.left} gün geçti`;
    if(s.left === 0) return 'bugün';
    if(s.left === 1) return 'yarın';
    return `${s.left} gün içinde`;
  }
  function render(){
    const list = document.getElementById('shopList'); if(!list || !list.parentNode) return;
    let box = document.getElementById('rebuyBox');
    if(!box){ box = document.createElement('div'); box.id = 'rebuyBox'; list.parentNode.insertBefore(box, list); }
    let items = [];
    try{ items = suggestions(); }catch(e){ console.warn('yeniden-alma', e); }
    if(!items.length){ box.innerHTML = ''; return; }
    box.innerHTML = `<div class="rb-card">
      <div class="rb-head"><b>Yakında alman gerekebilir</b><small>Alış aralıklarına göre tahmin</small></div>
      ${items.map(s => `<div class="rb-row">
        <div class="rb-main"><span class="rb-name">${esc(s.name)}</span>
          <small>Genelde ${s.every} günde bir alıyorsun. Son alış ${esc(fmtDate(s.last))}, sıradaki ${whenText(s)}.</small></div>
        <div class="rb-acts">
          <button type="button" class="btn sm" data-rb-add="${esc(s.key)}">Listeye ekle</button>
          <button type="button" class="btn ghost sm" data-rb-hide="${esc(s.key)}" aria-label="${esc(s.name)} önerisini gizle">Gizle</button>
        </div></div>`).join('')}
    </div>`;
  }

  function onClick(e){
    const a = e.target.closest('[data-rb-add]'), h = e.target.closest('[data-rb-hide]');
    if(!a && !h) return;
    const k = (a || h).dataset[a ? 'rbAdd' : 'rbHide'];
    const log = readLog() || {}, ent = log[k]; if(!ent) return;
    if(a){
      const p = pantry.find(x => key(x.name) === k);
      if(addShop((p && p.name) || ent.name, (p && p.cat) || ent.cat || undefined)){ renderShop(); toast(`${(p && p.name) || ent.name} listeye eklendi`); }
    }else{
      const hide = dismissed(); hide[k] = last(ent);
      store.write(kitchenScopedKey(LOG + '_hide'), hide);
      render();
    }
  }

  const st = document.createElement('style');
  st.textContent = `
  #rebuyBox:not(:empty){margin:0 0 14px}
  .rb-card{padding:14px 16px; border-radius:var(--r, 16px); border:1px solid var(--line); background:var(--surface); color:var(--ink)}
  .rb-head{display:flex; flex-direction:column; gap:2px; margin-bottom:6px}
  .rb-head small{color:var(--muted); font-size:12.5px}
  .rb-row{display:flex; align-items:center; gap:10px; justify-content:space-between; padding:10px 0; border-top:1px solid var(--line)}
  .rb-main{display:flex; flex-direction:column; gap:2px; min-width:0}
  .rb-name{font-weight:600}
  .rb-main small{color:var(--muted); font-size:12.5px; line-height:1.35}
  .rb-acts{display:flex; gap:6px; flex:none}
  .rb-acts .btn{min-height:40px}
  @media (max-width:420px){ .rb-row{flex-direction:column; align-items:stretch} .rb-acts .btn{flex:1} }`;
  document.head.appendChild(st);

  ['renderPantry', 'renderShop'].forEach(n => {
    const orig = window[n]; if(typeof orig !== 'function') return;
    window[n] = function(){ const r = orig.apply(this, arguments); try{ scan(); render(); }catch(err){ console.warn('yeniden-alma', err); } return r; };
  });
  document.addEventListener('click', onClick);
  window.addEventListener('load', () => setTimeout(() => { try{ scan(); render(); }catch(_){} }, 0));
  window.DNVRebuy = { scan, predict, suggestions, readLog, render };
})();

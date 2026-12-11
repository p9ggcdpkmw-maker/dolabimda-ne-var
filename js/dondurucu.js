/* Dondurucu ve "Açtım": açılan ya da dondurulan ürünün son tarihini gerçeğe göre günceller.
 * - "Açtım" (ürün detayında, her partide): parti açıldı olarak işaretlenir, tarihi açıldıktan sonraki
 *   güvenli süreye kısalır (süt 3 gün, yoğurt 5 gün, peynir 7 gün...). Adet/paketli partide yalnız 1 tanesi ayrılıp açılır.
 * - "Dondurucuya koy": ürün "Dondurucu" konumuna taşınır (yoksa oluşturulur), tarihi dondurucu süresine uzar (et 90 gün, ekmek 30 gün...).
 * - "Çözdüm": ürün buzdolabına döner, tarihi 1-2 güne iner.
 * Tarih ve konum değişiklikleri normal ürün verisidir ve ortak mutfakla eşitlenir (sunucuda değişiklik gerekmez).
 * "Açıldı / dondurulma tarihi" etiketleri yalnız bu cihazda tutulur (dnv_batch_flags, aktif mutfağa özel). */
(function(){
  'use strict';
  const KEY = 'dnv_batch_flags';           // { [partiId]: { o: açılma tarihi, f: dondurulma tarihi } }
  const FREEZER_ID = 'l-dondurucu';
  const FREEZER_WORDS = ['dondurucu', 'derin dondurucu', 'buzluk', 'dondurucu cekmecesi'];

  /* Açıldıktan sonra buzdolabında güvenli süre (gün). İlk eşleşen kullanılır. */
  const OPEN_RULES = [
    [['ayran', 'kefir', 'sut'], 3],
    [['krema', 'kaymak'], 4],
    [['meyve suyu', 'nektar', 'limonata'], 4],
    [['yogurt'], 5],
    [['labne', 'lor', 'krem peynir', 'cokelek'], 5],
    [['sucuk', 'salam', 'sosis', 'jambon', 'fume', 'pastirma'], 5],
    [['peynir', 'kasar', 'tulum'], 7],
    [['ton baligi', 'konserve'], 2],
    [['salca'], 14],
    [['zeytin'], 14],
    [['ketcap', 'mayonez', 'hardal', 'sos', 'tursu', 'recel', 'pekmez', 'tahin'], 30]
  ];
  const OPEN_BY_CAT = { 'Et & Tavuk & Balık': 2, 'Süt & Yumurta': 5, 'İçecek': 5, 'Baharat & Sos': 30 };
  const FREEZE_BY_CAT = { 'Et & Tavuk & Balık': 90, 'Fırın & Hamur': 30, 'Sebze & Meyve': 120 };

  const fold = s => DNVCore.fold(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  function addDays(n){
    const d = new Date(); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const minDate = (a, b) => !a ? b : !b ? a : (a < b ? a : b);
  const maxDate = (a, b) => !a ? b : !b ? a : (a > b ? a : b);

  function openDays(p){
    const f = ' ' + fold(p.name) + ' ';
    for(const [words, days] of OPEN_RULES){
      if(words.some(w => f.includes(' ' + w))) return days;
    }
    return OPEN_BY_CAT[p.cat] || 5;
  }
  const freezeDays = p => FREEZE_BY_CAT[p.cat] || 60;
  const thawDays = p => p.cat === 'Et & Tavuk & Balık' ? 1 : 2;

  /* ---------- Bu cihazdaki etiketler ---------- */
  function readFlags(){
    const raw = store.read(kitchenScopedKey(KEY), {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }
  function writeFlags(flags){
    const live = new Set();
    pantry.forEach(p => (p.batches || []).forEach(b => live.add(b.id)));
    const out = {};
    Object.keys(flags).forEach(id => { if(live.has(id) && flags[id] && (flags[id].o || flags[id].f)) out[id] = flags[id]; });
    store.write(kitchenScopedKey(KEY), out);
  }

  /* ---------- Dondurucu konumu ---------- */
  function freezerLoc(){
    return homeMeta.locations.find(l => l.id === FREEZER_ID)
      || homeMeta.locations.find(l => FREEZER_WORDS.includes(fold(l.name)));
  }
  function ensureFreezerLoc(){
    let l = freezerLoc(); if(l) return l;
    if(homeMeta.locations.length >= 50) return null;
    l = { id: FREEZER_ID, name: 'Dondurucu', groupHint: '' };
    homeMeta.locations.push(l);
    saveHomeMeta();
    if(typeof fillGroupLocSelects === 'function') fillGroupLocSelects();
    if(typeof renderGroupTabs === 'function') renderGroupTabs();
    return l;
  }
  function isInFreezer(p){
    const l = freezerLoc();
    return !!(l && p.locId === l.id);
  }

  /* ---------- İşlemler ---------- */
  function afterChange(p, msg){
    recalcItemFromBatches(p);
    afterStockChange(p);
    openItemDetailModal(p.id);
    if(typeof afterFridgeChange === 'function') afterFridgeChange();
    if(msg) toast(msg);
  }

  function markOpened(itemId, batchId){
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    const b = (p.batches || []).find(x => x.id === batchId); if(!b || !(b.qty > 0)) return;
    const flags = readFlags();
    let target = b;
    // 6'lı yoğurtta yalnız açılan 1 tanesi ayrı parti olur, kalanların tarihi değişmez
    if((p.unit === 'adet' || p.unit === 'paket') && b.qty > 1){
      target = Object.assign({}, b, { id: 'b-' + uid(), qty: 1, pkgCount: p.unit === 'paket' ? 1 : 0, addedAt: b.addedAt || today() });
      b.qty = Math.round((b.qty - 1) * 1000) / 1000;
      if(p.unit === 'paket') b.pkgCount = b.qty;
      p.batches.push(target);
    }
    const days = openDays(p);
    const before = target.expiryDate;
    target.expiryDate = minDate(target.expiryDate, addDays(days));
    if(target.expiryDate !== before) target.dateType = 'SKT';
    flags[target.id] = Object.assign({}, flags[target.id], { o: today() });
    writeFlags(flags);
    const changed = target.expiryDate !== before;
    afterChange(p, changed
      ? `${p.name} açıldı. Son tarih ${fmtDate(target.expiryDate)} oldu (açıldıktan sonra ${days} gün). İstersen tarihi değiştirip kaydedebilirsin.`
      : `${p.name} açıldı olarak işaretlendi. Tarihi zaten ${fmtDate(target.expiryDate)}.`);
  }

  function freeze(itemId){
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    const loc = ensureFreezerLoc();
    if(!loc){ toast('Özel konum sınırı dolu, Dondurucu konumu eklenemedi.'); return; }
    const flags = readFlags(), until = addDays(freezeDays(p));
    p.locId = loc.id;
    (p.batches || []).forEach(b => {
      if(!(b.qty > 0)) return;
      const next = maxDate(b.expiryDate, until);
      if(next !== b.expiryDate){ b.expiryDate = next; b.dateType = 'TETT'; }
      flags[b.id] = Object.assign({}, flags[b.id], { f: today() });
    });
    writeFlags(flags);
    afterChange(p, `${p.name} dondurucuya kondu. Tavsiye edilen tarih ${fmtDate(until)}.`);
  }

  function thaw(itemId){
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    const flags = readFlags(), days = thawDays(p), until = addDays(days);
    p.locId = 'fridge'; p.storage = 'fridge';
    (p.batches || []).forEach(b => {
      if(!(b.qty > 0)) return;
      b.expiryDate = until; b.dateType = 'SKT';
      if(flags[b.id]) delete flags[b.id].f;
    });
    writeFlags(flags);
    afterChange(p, `${p.name} buzdolabına alındı. ${days === 1 ? 'Yarına' : '2 gün içinde'} kadar tüketmen iyi olur.`);
  }

  /* ---------- Ürün detayına düğmeler ---------- */
  function decorate(itemId){
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    const body = document.getElementById('itemDetailBody'); if(!body) return;
    if(typeof isFoodItem === 'function' && !isFoodItem(p)) return;
    const flags = readFlags();
    const frozen = isInFreezer(p);
    const live = (p.batches || []).filter(b => b.qty > 0);
    if(live.length){
      const since = live.map(b => flags[b.id] && flags[b.id].f).filter(Boolean).sort()[0];
      const bar = document.createElement('div');
      bar.className = 'dz-bar';
      bar.innerHTML = frozen
        ? `<div class="dz-txt"><b>Dondurucuda</b><small>${since ? fmtDate(since) + ' tarihinden beri. ' : ''}Çözünce buzdolabına döner, tarihi ${thawDays(p)} güne iner.</small></div>
           <button type="button" class="btn ghost sm" data-dz="thaw" data-dz-item="${esc(p.id)}">Çözdüm</button>`
        : `<div class="dz-txt"><b>Saklama</b><small>Dondurursan tarihi yaklaşık ${freezeDays(p)} güne uzar.</small></div>
           <button type="button" class="btn ghost sm" data-dz="freeze" data-dz-item="${esc(p.id)}">Dondurucuya koy</button>`;
      const hero = body.querySelector('.d-hero');
      if(hero && hero.nextSibling) hero.parentNode.insertBefore(bar, hero.nextSibling);
      else body.prepend(bar);
    }
    body.querySelectorAll('.batch-edit-row[data-bid]').forEach(row => {
      const bid = row.dataset.bid, head = row.querySelector('.b-head'); if(!head) return;
      const fl = flags[bid] || {};
      const el = document.createElement('span');
      el.className = 'dz-b';
      if(fl.o) el.innerHTML = `<span class="st st-warn">Açıldı: ${esc(fmtDate(fl.o))}</span>`;
      else if(!frozen) el.innerHTML = `<button type="button" class="btn ghost sm" data-dz="open" data-dz-item="${esc(p.id)}" data-dz-batch="${esc(bid)}" title="Açıldığını işaretle, tarihi açıldıktan sonraki süreye kısalt">Açtım</button>`;
      else return;
      const del = head.querySelector('[data-bdel]');
      head.insertBefore(el, del || null);
    });
  }

  /* ---------- Envanter listesinde "Açık" etiketi ---------- */
  function badgeList(){
    const box = document.getElementById('pantryList'); if(!box) return;
    const flags = readFlags();
    const opened = new Set();
    pantry.forEach(p => { if((p.batches || []).some(b => b.qty > 0 && flags[b.id] && flags[b.id].o)) opened.add(p.id); });
    if(!opened.size) return;
    box.querySelectorAll('[data-pdec]').forEach(btn => {
      if(!opened.has(btn.dataset.pdec)) return;
      const row = btn.closest('.p-row'); if(!row || row.querySelector('.dz-open')) return;
      const at = row.querySelector('.p-title-line') || row.querySelector('.p-card-main'); if(!at) return;
      const s = document.createElement('span'); s.className = 'st st-warn dz-open'; s.textContent = 'Açık';
      at.appendChild(s);
    });
  }

  function injectCss(){
    if(document.getElementById('dzCss')) return;
    const st = document.createElement('style'); st.id = 'dzCss';
    st.textContent = `
.dz-bar{display:flex;align-items:center;gap:12px;justify-content:space-between;margin:0 0 14px;padding:10px 12px;border-radius:12px;background:var(--soft);border:1px solid var(--line, rgba(0,0,0,.08))}
.dz-bar .dz-txt{display:flex;flex-direction:column;gap:2px;min-width:0}
.dz-bar .dz-txt small{color:var(--muted);font-size:12.5px;line-height:1.35}
.dz-bar .btn{flex:none}
.b-head .dz-b{margin-left:auto;margin-right:6px}
.b-head .dz-b + [data-bdel]{margin-left:0}
.p-title-line .dz-open,.p-card-main .dz-open{margin-left:6px}`;
    document.head.appendChild(st);
  }

  function init(){
    injectCss();
    const origDetail = window.openItemDetailModal;
    if(typeof origDetail === 'function'){
      window.openItemDetailModal = function(id){
        const r = origDetail.apply(this, arguments);
        try{ decorate(id); }catch(e){ console.error('dondurucu', e); }
        return r;
      };
    }
    const origRender = window.renderPantry;
    if(typeof origRender === 'function'){
      window.renderPantry = function(){
        const r = origRender.apply(this, arguments);
        try{ badgeList(); }catch(e){ console.error('dondurucu', e); }
        return r;
      };
    }
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-dz]'); if(!t) return;
      const id = t.dataset.dzItem, act = t.dataset.dz;
      if(act === 'open') markOpened(id, t.dataset.dzBatch);
      else if(act === 'freeze') freeze(id);
      else if(act === 'thaw') thaw(id);
    });
  }

  init();
  window.DNVFreezer = { openDays, freezeDays, readFlags, markOpened, freeze, thaw };
})();

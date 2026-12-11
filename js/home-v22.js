/* Ana sayfa — "Bugün" akışı (v25 düzeni).
 * Üstte 7 günlük SKT şeridi, altında ilgilenilmesi gereken ürünler (geçti / bugün / 3 gün / bu hafta).
 * Satırdaki "Kullandım" bir adım düşer (FEFO, mevcut setQty yolu), "Attım" en yakın SKT'li partiyi siler (mevcut updateBatch yolu).
 * Veri yalnızca bu iki düğmeyle, mevcut stok fonksiyonları üzerinden değişir; senkron ve alışveriş listesi mevcut akışla güncellenir. */
(function(){
  'use strict';
  let selDay = null;   // SKT şeridinde seçili gün: null = hepsi, -1 = geçti, 0..6 = bugünden itibaren
  let tossArm = null;  // "Attım" iki dokunuşla onaylanır
  function build(){
    const box = document.getElementById('homeV22'); if(!box || typeof pantry === 'undefined') return;
    const items = pantry.filter(p => stockState(p) !== 'out' || (p.batches && p.batches.length) || true);
    const exp = items.map(p => ({ p, e: itemNearestExpiry(p) }))
      .filter(x => x.e.state === 'expired' || x.e.state === 'soon' || x.e.state === 'warn')
      .sort((a, b) => (a.e.days ?? 9999) - (b.e.days ?? 9999) || 0);
    const low = pantry.filter(p => stockState(p) === 'low' || stockState(p) === 'out').length;
    const shopOpen = (typeof shop !== 'undefined' ? shop : []).filter(s => !s.done).length;
    const counts = {};
    pantry.forEach(p => { const c = (typeof isFoodItem === 'function' && !isFoodItem(p)) ? 'g:' + groupOf(p) : (p.cat || 'Diğer'); counts[c] = (counts[c] || 0) + 1; });
    // Süresi yaklaşan mutfak ürünleriyle yapılabilecek tarifler (israfı önler; mevcut tarif eşleştirmesini kullanır)
    const expNames = exp.filter(x => typeof isFoodItem !== 'function' || isFoodItem(x.p)).map(x => x.p.name);
    let cookNow = [];
    if(expNames.length && typeof allFoods === 'function'){
      try{
        cookNow = allFoods().filter(f => f.cat !== 'İçecek').map(f => ({ f, m: foodMatch(f, fridge) })).map(c => ({ ...c, use: c.m.matched.filter(i => expNames.some(n => normIng(n) === normIng(i) || normIng(i).includes(normIng(n)))) }))
          .filter(c => !c.m.noIng && c.use.length && c.m.missing.length <= 2).sort((a, b) => b.use.length - a.use.length || a.m.missing.length - b.m.missing.length).slice(0, 6);
      }catch(_){ cookNow = []; }
    }
    const catName = c => c.startsWith('g:') ? groupInfo(c.slice(2)).name : c;
    const catIcon = c => c.startsWith('g:') ? groupIcon(groupInfo(c.slice(2))) : pantryIcon(c);
    const stat = (n, l, go) => `<button type="button" class="hv-stat" data-go="${go}"><b>${n}</b><span>${l}</span></button>`;
    const catTiles = Object.keys(counts).map(c => `
      <button type="button" class="hv-cat" data-cat="${esc(c)}" data-go-cat="${esc(c)}">
        <span class="p-tile lg" data-cat="${esc(c.startsWith('g:') ? 'Diğer' : c)}" aria-hidden="true">${esc(catIcon(c))}</span>
        <b>${esc(catName(c))}</b><span class="hv-count">${counts[c]}</span>
      </button>`).join('');
    // 7 günlük SKT şeridi: her gün için o gün biten parti sayısı (gerçek parti tarihlerinden)
    const dayOff = d => { const st = expiryStatus(d); return st.days; };
    const perDay = {}; let overdue = 0;
    pantry.forEach(p => (p.batches || []).forEach(b => {
      if(!(b.qty > 0) || !b.expiryDate) return;
      const n = dayOff(b.expiryDate); if(n === null || n === undefined) return;
      if(n < 0) overdue++; else if(n <= 6) perDay[n] = (perDay[n] || 0) + 1;
    }));
    const DN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    const base = new Date(today() + 'T00:00:00');
    const dayBtn = (n, top, bottom, cnt, cls) => `<button type="button" class="tf-day ${cls}${selDay === n ? ' on' : ''}" data-tf-day="${n}" aria-pressed="${selDay === n}"><small>${top}</small><b>${bottom}</b><i>${cnt ? cnt : '·'}</i></button>`;
    let strip = dayBtn(-1, 'Geçti', '!', overdue, 'late');
    for(let n = 0; n <= 6; n++){
      const d = new Date(base.getTime() + n * 864e5);
      strip += dayBtn(n, n === 0 ? 'Bugün' : DN[d.getDay()], d.getDate(), perDay[n] || 0, n === 0 ? 'today' : (perDay[n] ? 'has' : ''));
    }
    // Akış: seçili gün varsa yalnız o gün, yoksa geçti / bugün / 3 gün / bu hafta grupları
    const pick = selDay === null ? exp : exp.filter(x => selDay === -1 ? x.e.days < 0 : x.e.days === selDay);
    const groups = selDay === null ? [
      ['Süresi geçti', x => x.e.days < 0],
      ['Bugün son gün', x => x.e.days === 0],
      ['3 gün içinde', x => x.e.days >= 1 && x.e.days <= 3],
      ['Bu hafta', x => x.e.days >= 4]
    ] : [[selDay === -1 ? 'Süresi geçti' : selDay === 0 ? 'Bugün son gün' : 'Seçili günde bitenler', () => true]];
    const row = ({ p, e }) => `
      <div class="tf-row hv-exp ${e.state}">
        <button type="button" class="tf-main" data-open="${esc(p.id)}">
          <span class="p-tile" data-cat="${esc(p.cat || 'Diğer')}" aria-hidden="true">${pantryIcon(p.cat)}</span>
          <span class="tf-txt"><b>${esc(p.name)}</b><small>${esc(fmtStock(p))}</small></span>
          <span class="st st-${e.state === 'expired' ? 'out' : e.state === 'soon' ? 'low' : 'warn'}">${esc(e.label)}</span>
        </button>
        <div class="tf-acts">
          <button type="button" class="tf-btn use" data-tf-use="${esc(p.id)}">Kullandım</button>
          <button type="button" class="tf-btn toss" data-tf-toss="${esc(p.id)}">Attım</button>
        </div>
      </div>`;
    const feed = pick.length ? groups.map(([t, f]) => { const g = pick.filter(f); return g.length ? `<h4 class="tf-group">${t} <span>${g.length}</span></h4>${g.map(row).join('')}` : ''; }).join('')
      : `<div class="tf-empty">${selDay === null ? 'Bu hafta süresi dolan ürün yok. Dolabın rahat.' : 'Seçili günde biten ürün yok.'}</div>`;
    const need = exp.filter(x => x.e.days <= 3).length;
    box.innerHTML = `
      <div class="tf-hero">
        <div><small>Bugün</small><h2>${need ? `${need} ürün ilgini bekliyor` : 'Her şey yolunda'}</h2></div>
        <button type="button" class="btn sm" data-tf-add>+ Ekle</button>
      </div>
      <div class="tf-strip" role="group" aria-label="Son kullanma takvimi, 7 gün">${strip}</div>
      ${selDay !== null ? '<button type="button" class="btn ghost sm tf-clear" data-tf-day="all">Tüm günleri göster</button>' : ''}
      <div class="tf-feed">${feed}</div>
      <div class="hv-stats">
        ${stat(pantry.length, 'Ürün', 'fridge')}
        ${stat(exp.length, 'SKT yaklaşan', 'fridge')}
        ${stat(low, 'Azalan / biten', 'fridge')}
        ${stat(shopOpen, 'Alınacak', 'shop')}
      </div>
      ${cookNow.length ? `<div class="hv-head"><h3>Bunları Önce Tüket</h3></div><div class="hv-cook">${cookNow.map(c => `<button type="button" class="hv-recipe" data-recipe="${esc(c.f.id)}"><span class="hv-thumb">${foodVisual(c.f)}</span><span class="hv-rtxt"><b>${esc(c.f.name)}</b><small>${esc(c.use.slice(0, 3).join(', '))} kullanır${c.m.missing.length ? ' · eksik: ' + esc(c.m.missing.join(', ')) : ' · eksik yok'}</small></span></button>`).join('')}</div>` : ''}
      ${pantry.length ? `<div class="hv-head"><h3>Dolabımdaki Kategoriler</h3></div><div class="hv-cats">${catTiles}</div>` : '<div class="empty"><span class="big">' + uiIcon('snowflake') + '</span>Mutfağın boş. Envanterden ürün ekleyerek başla.</div>'}`;
  }
  function refresh(){ if(typeof renderPantry === 'function') renderPantry(); else build(); if(typeof afterFridgeChange === 'function'){ try{ afterFridgeChange(); }catch(_){} } }
  document.addEventListener('click', e => {
    const box = document.getElementById('homeV22'); if(!box || !box.contains(e.target)) return;
    const day = e.target.closest('[data-tf-day]');
    if(day){ const v = day.dataset.tfDay; selDay = (v === 'all' || String(selDay) === v) ? null : Number(v); build(); return; }
    if(e.target.closest('[data-tf-add]')){ if(typeof openModal === 'function') openModal('scanSheet'); return; }
    const use = e.target.closest('[data-tf-use]');
    if(use){
      const p = pantry.find(x => x.id === use.dataset.tfUse); if(!p) return;
      const step = stepFor(p); changeQty(p.id, -1);
      toast(`${p.name}: ${p.unit === 'seviye' ? 'bir seviye' : num(step) + ' ' + p.unit} kullanıldı ✓`);
      refresh(); return;
    }
    const toss = e.target.closest('[data-tf-toss]');
    if(toss){
      const id = toss.dataset.tfToss, p = pantry.find(x => x.id === id); if(!p) return;
      if(tossArm !== id){ tossArm = id; toss.textContent = 'Emin misin?'; toss.classList.add('armed'); setTimeout(() => { if(tossArm === id){ tossArm = null; build(); } }, 3500); return; }
      tossArm = null;
      const b = sortBatchesFEFO(p.batches).find(x => x.expiryDate);
      if(b){ updateBatch(p.id, b.id, { qty: 0 }); toast(`${p.name}: süresi dolan parti atıldı`); }
      refresh(); return;
    }
    const rc = e.target.closest('[data-recipe]'); if(rc){ openRecipe(rc.dataset.recipe); return; }
    const o = e.target.closest('[data-open]'); if(o){ openItemDetailModal(o.dataset.open); return; }
    const c = e.target.closest('[data-go-cat]');
    if(c){ if(typeof groupTab !== 'undefined') groupTab = c.dataset.goCat.startsWith('g:') ? c.dataset.goCat.slice(2) : 'mutfak'; switchTab('fridge'); if(typeof renderPantry === 'function') renderPantry(); return; }
    const g = e.target.closest('[data-go]'); if(g) switchTab(g.dataset.go);
  });
  ['renderPantry', 'renderShop'].forEach(n => {
    const orig = window[n]; if(typeof orig !== 'function') return;
    window[n] = function(){ const r = orig.apply(this, arguments); try{ build(); }catch(_){} return r; };
  });
  window.addEventListener('load', () => setTimeout(() => { try{ build(); }catch(_){} }, 0));
})();

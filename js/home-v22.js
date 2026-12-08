/* v22 prototip — Özet bölümü: yalnızca mevcut pantry/shop verisini okur, hiçbir veri yazmaz. */
(function(){
  'use strict';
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
        cookNow = allFoods().map(f => ({ f, m: foodMatch(f, fridge) })).map(c => ({ ...c, use: c.m.matched.filter(i => expNames.some(n => normIng(n) === normIng(i) || normIng(i).includes(normIng(n)))) }))
          .filter(c => c.use.length && c.m.missing.length <= 2).sort((a, b) => b.use.length - a.use.length || a.m.missing.length - b.m.missing.length).slice(0, 3);
      }catch(_){ cookNow = []; }
    }
    const catName = c => c.startsWith('g:') ? groupInfo(c.slice(2)).name : c;
    const catIcon = c => c.startsWith('g:') ? groupInfo(c.slice(2)).icon : (PANTRY_EMOJI[c] || '🛒');
    const stat = (n, l, go) => `<button type="button" class="hv-stat" data-go="${go}"><b>${n}</b><span>${l}</span></button>`;
    const expCards = exp.length ? exp.slice(0, 8).map(({ p, e }) => `
      <button type="button" class="hv-exp ${e.state}" data-open="${esc(p.id)}">
        <span class="p-tile lg" data-cat="${esc(p.cat || 'Diğer')}" aria-hidden="true">${PANTRY_EMOJI[p.cat] || '🛒'}</span>
        <b>${esc(p.name)}</b><small>${esc(fmtStock(p))}</small>
        <span class="st st-${e.state === 'expired' ? 'out' : e.state === 'soon' ? 'low' : 'warn'}">${esc(e.label)}</span>
      </button>`).join('') : '<p class="muted">Yaklaşan son kullanma tarihi yok.</p>';
    const catTiles = Object.keys(counts).map(c => `
      <button type="button" class="hv-cat" data-cat="${esc(c)}" data-go-cat="${esc(c)}">
        <span class="p-tile lg" data-cat="${esc(c.startsWith('g:') ? 'Diğer' : c)}" aria-hidden="true">${esc(catIcon(c))}</span>
        <b>${esc(catName(c))}</b><span class="hv-count">${counts[c]}</span>
      </button>`).join('');
    box.innerHTML = `
      <div class="hv-stats">
        ${stat(pantry.length, 'Ürün', 'fridge')}
        ${stat(exp.length, 'SKT yaklaşan', 'fridge')}
        ${stat(low, 'Azalan / biten', 'fridge')}
        ${stat(shopOpen, 'Alınacak', 'shop')}
      </div>
      <div class="hv-head"><h3>Son Kullanma Yaklaşanlar</h3><button type="button" class="btn ghost sm" data-go="fridge">Tümü</button></div>
      <div class="hv-row">${expCards}</div>
      ${cookNow.length ? `<div class="hv-head"><h3>Bunları Önce Tüket</h3></div><div class="hv-cook">${cookNow.map(c => `<button type="button" class="hv-recipe" data-recipe="${esc(c.f.id)}"><b>${esc(c.f.name)}</b><small>${esc(c.use.slice(0, 3).join(', '))} kullanır${c.m.missing.length ? ' · eksik: ' + esc(c.m.missing.join(', ')) : ' · eksik yok'}</small></button>`).join('')}</div>` : ''}
      ${pantry.length ? `<div class="hv-head"><h3>Dolabımdaki Kategoriler</h3></div><div class="hv-cats">${catTiles}</div>` : '<div class="empty"><span class="big">❄️</span>Mutfağın boş. Envanterden ürün ekleyerek başla.</div>'}`;
  }
  document.addEventListener('click', e => {
    const box = document.getElementById('homeV22'); if(!box || !box.contains(e.target)) return;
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

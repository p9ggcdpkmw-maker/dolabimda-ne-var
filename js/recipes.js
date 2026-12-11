/* Tarif listesi, arama, filtreler ve ana sayfa */
const rf = { q:'', cat:'all', cuisine:'all', diff:'all', time:0, sort:'name', tag:'', favOnly:false, have:'all' };
// v25: evdekine göre eşleşme (tarif kimliği → foodMatch sonucu); her liste çiziminde yeniden hesaplanır
let haveCache = null;
const haveOf = f => haveCache && haveCache.get(f.id);
let shown = PAGE_SIZE;

function ingNames(f){ return f.ingredients.map(i => i.name); }

function matches(f){
  if(rf.cat !== 'all' && f.cat !== rf.cat) return false;
  if(rf.cuisine !== 'all' && f.cuisine !== rf.cuisine) return false;
  if(rf.diff !== 'all' && f.difficulty !== rf.diff) return false;
  if(rf.time && (totalTime(f) === 0 || totalTime(f) > rf.time)) return false;
  if(rf.tag && !f.tags.includes(rf.tag)) return false;
  if(rf.favOnly && !favs.has(f.id)) return false;
  if(rf.have !== 'all'){
    const m = haveOf(f); if(!m || m.noIng || f.cat === 'İçecek') return false;
    if(rf.have === 'now' && m.missing.length !== 0) return false;
    if(rf.have === 'few' && (m.missing.length < 1 || m.missing.length > 2)) return false;
  }
  if(rf.q){
    const hay = fold([f.name, f.cat, f.cuisine, ...ingNames(f), ...f.tags].join(' '));
    if(!fold(rf.q).split(/\s+/).every(w => hay.includes(w))) return false;
  }
  return true;
}

function sortFoods(list){
  const by = {
    name:  (a, b) => a.name.localeCompare(b.name, 'tr'),
    time:  (a, b) => (totalTime(a) || 999) - (totalTime(b) || 999),
    cal:   (a, b) => a.cal - b.cal,
    price: (a, b) => a.price - b.price
  }[rf.sort];
  return list.sort(by);
}

function foodCard(f){
  const img = foodVisual(f);
  const t = totalTime(f);
  const isFav = favs.has(f.id);
  const ings = ingNames(f).join(', ');
  return `
  <article class="food-card">
    <div class="img" data-open="${esc(f.id)}">
      ${img}
      ${t ? `<span class="img-badge">${uiIcon('clock')} ${fmtTime(t)}</span>` : ''}
      <button type="button" class="fav-btn ${isFav ? 'on' : ''}" data-fav="${esc(f.id)}" aria-label="Favori" title="Favorilere ekle / çıkar">${uiIcon('star')}</button>
    </div>
    <div class="body">
      <div class="row" style="gap:6px">
        <span class="badge">${esc(f.cat)}</span>
        <span class="diff-badge ${DIFF_CLASS[f.difficulty]}">${esc(f.difficulty)}</span>
        ${f.user ? '<span class="tag">Benim</span>' : ''}
      </div>
      <h3 data-open="${esc(f.id)}">${esc(f.name)}</h3>
      <div class="meta">
        <span>${uiIcon('flame')} <b>${Math.round(f.cal)}</b> kcal</span>
        <span>${uiIcon('wallet')} <b>${money(f.price)}</b></span>
        <span>${uiIcon('users')} <b>${f.servings}</b></span>
      </div>
      ${f.tags.length ? `<div class="tagline">${f.tags.slice(0, 3).map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
      <div class="ing-line" title="${esc(ings)}">${uiIcon('list')} ${esc(ings) || 'malzeme yok'}</div>
      ${haveLine(f)}
      <div class="card-actions">
        <button type="button" class="btn ghost sm" data-open="${esc(f.id)}">${uiIcon('book-open')} Tarif</button>
        <button type="button" class="btn ghost sm" data-addmenu="${esc(f.id)}" title="Menüye ekle">${uiIcon('plus')} Menü</button>
      </div>
    </div>
  </article>`;
}

/* v25: kartta evdekine göre durum — hepsi evde ya da eksikler + listeye ekle */
function haveLine(f){
  const m = haveOf(f); if(!m || m.noIng) return '';
  if(!m.missing.length) return `<div class="have-line ok">${uiIcon('check')} Malzemelerin hepsi evde</div>`;
  return `<div class="have-line"><span>${m.missing.length} eksik: ${esc(m.missing.slice(0, 3).join(', '))}${m.missing.length > 3 ? '…' : ''}</span><button type="button" class="btn ghost sm" data-addmissing="${esc(f.id)}">Eksikleri listeye ekle</button></div>`;
}

/* Kartlardaki tüm tıklamalar tek yerden */
document.addEventListener('click', e => {
  const fav = e.target.closest('[data-fav]');
  if(fav){
    e.preventDefault(); e.stopPropagation();
    const on = toggleFav(fav.dataset.fav);
    toast(on ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı');
    refreshLists();
    return;
  }
  const miss = e.target.closest('[data-addmissing]');
  if(miss){
    const f = allFoods().find(x => x.id === miss.dataset.addmissing), m = f && foodMatch(f, fridge);
    if(!m || !m.missing.length){ toast('Eksik malzeme yok.'); return; }
    let n = 0; m.missing.forEach(name => { if(addShop(name)) n++; });
    if(typeof renderShop === 'function') renderShop();
    toast(n ? `${n} malzeme alışveriş listesine eklendi ✓` : 'Eksikler zaten listede.');
    return;
  }
  const add = e.target.closest('[data-addmenu]');
  if(add){ addToMenu(add.dataset.addmenu); toast('Menüye eklendi ✓'); return; }
  const open = e.target.closest('[data-open]');
  if(open && !e.target.closest('#recipeModal')) openRecipe(open.dataset.open);
});

function renderRecipes(){
  haveCache = null;
  if(typeof foodMatch === 'function' && Array.isArray(fridge) && fridge.length){
    try{ haveCache = new Map(allFoods().map(f => [f.id, foodMatch(f, fridge)])); }catch(_){ haveCache = null; }
  }
  const haveBox = document.getElementById('rHave');
  if(haveBox){
    let now = 0, few = 0;
    if(haveCache) haveCache.forEach((m, id) => { const hf = getFood(id); if(m.noIng || (hf && hf.cat === 'İçecek')) return; if(!m.missing.length) now++; else if(m.missing.length <= 2) few++; });
    if(!haveCache) rf.have = 'all';
    haveBox.hidden = !haveCache;
    const nEl = document.getElementById('rHaveNow'), fEl = document.getElementById('rHaveFew');
    if(nEl) nEl.textContent = now;
    if(fEl) fEl.textContent = few;
    haveBox.querySelectorAll('[data-have]').forEach(b => { const on = b.dataset.have === rf.have; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  const list = sortFoods(allFoods().filter(matches));
  const wrap = $('#rList');
  $('#rCount').textContent = `${list.length} / ${allFoods().length} tarif`;
  if(loadError && !allFoods().length){
    wrap.innerHTML = `<div class="empty" style="grid-column:1/-1"><span class="big">${uiIcon('triangle-alert')}</span>Tarifler yüklenemedi.<br><small>Siteyi bir web sunucusu üzerinden açın (GitHub Pages gibi). Dosyaya çift tıklayarak açarsanız tarayıcı veri dosyalarını okumaz.</small></div>`;
    $('#rMore').hidden = true;
    return;
  }
  if(!list.length){
    wrap.innerHTML = `<div class="empty" style="grid-column:1/-1"><span class="big">${uiIcon('search')}</span>Aramanla eşleşen tarif yok.<br><small>Aşağıdan internette arayabilir veya kendi tarifini ekleyebilirsin.</small></div>`;
    $('#rMore').hidden = true;
    return;
  }
  wrap.innerHTML = list.slice(0, shown).map(foodCard).join('');
  $('#rMore').hidden = list.length <= shown;
  $('#rMore').textContent = `Daha fazla göster (${list.length - shown} tarif daha)`;
}

function renderFilters(){
  const foods = allFoods();
  const cats = CATS.filter(c => foods.some(f => f.cat === c));
  const cuis = CUISINES.filter(c => foods.some(f => f.cuisine === c));
  const opt = a => a.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  const fill = (id, head, arr, keep) => {
    const s = $(id), p = s.value;
    s.innerHTML = `<option value="all">${head}</option>${opt(arr)}`;
    s.value = arr.includes(p) ? p : 'all';
  };
  fill('#rCat', 'Tüm kategoriler', cats);
  fill('#rCuisine', 'Tüm mutfaklar', cuis);
  fill('#pickCat', 'Tümü', cats);
  $('#fCat').innerHTML = opt(CATS);
  $('#fCuisine').innerHTML = opt(CUISINES);
  const present = TAGS.filter(t => foods.some(f => f.tags.includes(t)));
  $('#rTags').innerHTML = present.map(t =>
    `<button type="button" class="chip ${rf.tag === t ? 'on' : ''}" data-rtag="${esc(t)}">${esc(t)}</button>`).join('');
}

function refreshLists(){
  renderRecipes(); renderHome(); renderPickers();
  if(typeof renderFridgeRecipes === 'function') renderFridgeRecipes();
}

/* ---------- Ana sayfa ---------- */
function pickDaily(n){
  const foods = allFoods().filter(f => f.steps.length);
  if(!foods.length) return [];
  const out = [], seen = new Set(), day = dayNumber();
  for(let i = 0; out.length < Math.min(n, foods.length) && i < n * 20; i++){
    const f = foods[(day * 7919 + i * 104729) % foods.length];
    if(!seen.has(f.id)){ seen.add(f.id); out.push(f); }
  }
  return out;
}

function renderHome(){
  const foods = allFoods();
  const turk = foods.filter(f => f.cuisine === 'Türk').length;
  $('#heroStats').textContent = foods.length
    ? `${foods.length} tarif hazır · ${turk} tanesi Türk mutfağından`
    : 'Tarifler yükleniyor...';
  $('#footStats').textContent = foods.length ? `${foods.length} tarif` : '';

  $('#catTiles').innerHTML = CATS.filter(c => foods.some(f => f.cat === c)).map(c => {
    const n = foods.filter(f => f.cat === c).length;
    return `<button type="button" class="cat-tile" data-gocat="${esc(c)}">
      <span class="em">${foodPlaceholder(c)}</span><b>${esc(c)}</b><small>${n} tarif</small></button>`;
  }).join('');

  $('#homeFeatured').innerHTML = pickDaily(6).map(foodCard).join('');
  const fl = foods.filter(f => favs.has(f.id));
  $('#homeFavWrap').hidden = !fl.length;
  $('#homeFavs').innerHTML = fl.slice(0, 6).map(foodCard).join('');
}

function goRecipes(patch = {}){
  Object.assign(rf, { q:'', cat:'all', cuisine:'all', diff:'all', time:0, tag:'', favOnly:false }, patch);
  syncFilterControls(); shown = PAGE_SIZE;
  renderRecipes(); renderFilters();
  switchTab('recipes');
}

function syncFilterControls(){
  $('#rSearch').value = rf.q; $('#rCat').value = rf.cat; $('#rCuisine').value = rf.cuisine;
  $('#rDiff').value = rf.diff; $('#rTime').value = String(rf.time); $('#rSort').value = rf.sort;
  $('#rFavOnly').classList.toggle('on', rf.favOnly);
}

function randomRecipe(){
  const foods = allFoods().filter(f => f.steps.length);
  if(!foods.length){ toast('Henüz tarif yok.'); return; }
  openRecipe(foods[Math.floor(Math.random() * foods.length)].id);
}

function initRecipes(){
  const upd = () => { shown = PAGE_SIZE; renderRecipes(); };
  $('#rSearch').addEventListener('input', debounce(e => { rf.q = e.target.value; upd(); }));
  const bind = (id, key, conv = v => v) => $(id).addEventListener('change', e => { rf[key] = conv(e.target.value); upd(); });
  bind('#rCat', 'cat'); bind('#rCuisine', 'cuisine'); bind('#rDiff', 'diff');
  bind('#rTime', 'time', Number); bind('#rSort', 'sort');
  $('#rTags').addEventListener('click', e => {
    const b = e.target.closest('[data-rtag]'); if(!b) return;
    rf.tag = rf.tag === b.dataset.rtag ? '' : b.dataset.rtag;
    renderFilters(); upd();
  });
  $('#rFavOnly').addEventListener('click', () => { rf.favOnly = !rf.favOnly; syncFilterControls(); upd(); });
  $('#rReset').addEventListener('click', () => {
    Object.assign(rf, { q:'', cat:'all', cuisine:'all', diff:'all', time:0, sort:'name', tag:'', favOnly:false, have:'all' });
    syncFilterControls(); renderFilters(); upd();
  });
  $('#rMore').addEventListener('click', () => { shown += PAGE_SIZE; renderRecipes(); });
  const haveBox = document.getElementById('rHave');
  if(haveBox) haveBox.addEventListener('click', e => { const b = e.target.closest('[data-have]'); if(!b) return; rf.have = b.dataset.have; shown = PAGE_SIZE; renderRecipes(); });
  // Stok değiştikten sonra Tarifler'e geçildiğinde "evde var / eksik" bilgisi güncel olsun
  if(typeof window.switchTab === 'function' && !window.switchTab.__haveWrap){
    const origSwitch = window.switchTab;
    window.switchTab = function(name){ const r = origSwitch.apply(this, arguments); if(name === 'recipes'){ try{ renderRecipes(); }catch(_){} } return r; };
    window.switchTab.__haveWrap = true;
  }

  const heroGo = () => { const q = $('#heroSearch').value.trim(); goRecipes({ q }); };
  $('#heroSearchBtn').addEventListener('click', heroGo);
  $('#heroSearch').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); heroGo(); } });
  $('#randomBtn').addEventListener('click', randomRecipe);
  $('#goFridgeBtn').addEventListener('click', () => switchTab('fridge'));
  $('#catTiles').addEventListener('click', e => {
    const b = e.target.closest('[data-gocat]'); if(b) goRecipes({ cat:b.dataset.gocat });
  });
  renderFilters(); renderRecipes(); renderHome();
}

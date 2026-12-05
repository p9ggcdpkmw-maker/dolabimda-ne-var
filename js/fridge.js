/* Buzdolabı: malzeme listesi ve eşleştirme */
let fridgeShown = 12;

function normIng(s){ return fold(s).replace(/[.,;()]/g, ' ').replace(/\s+/g, ' '); }
const PANTRY_SET = new Set(PANTRY.map(normIng));
const isPantry = ing => PANTRY_SET.has(normIng(ing));

/* "domates" ile "domates sosu" eşleşir; "süt" ile "sütü" eşleşmez (yanlış alarm olmasın) */
function tokenEq(a, b){
  if(a === b) return true;
  return Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
}
function phraseMatch(a, b){
  const ta = a.split(' '), tb = b.split(' ');
  const [s, l] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  return s.every(x => l.some(y => tokenEq(x, y)));
}
function ingAvailable(ing, list){
  if(isPantry(ing)) return true;
  const n = normIng(ing);
  if(!n) return true;
  return list.some(f => { const fn = normIng(f); return fn && phraseMatch(n, fn); });
}

function foodMatch(food, list){
  const ings = food.ingredients.map(i => i.name).filter(i => !isPantry(i));
  if(!ings.length) return { score:0.35, missing:[], matched:[], noIng:true };
  const missing = [], matched = [];
  ings.forEach(i => (ingAvailable(i, list) ? matched : missing).push(i));
  return { score: matched.length / ings.length, missing, matched, noIng:false };
}

let pFilter = 'all';

function pantryRowHTML(p){
  const st = stockState(p);
  const badge = st === 'out' ? '<span class="st st-out">Bitti</span>' : st === 'low' ? '<span class="st st-low">Azalıyor</span>' : '';
  const bar = p.unit === 'seviye'
    ? `<div class="lvl">${[1,2,3,4].map(i => `<i class="${p.qty >= i ? 'on ' + st : ''}"></i>`).join('')}</div>`
    : `<div class="lvl-text">${esc(fmtStock(p))}</div>`;
  return `<div class="p-row ${st}">
    <div class="p-main"><b>${esc(p.name)}</b>${badge}<div class="p-sub">${p.unit === 'seviye' ? esc(fmtStock(p)) : ''}</div></div>
    ${bar}
    <div class="p-ctl">
      <button type="button" data-pdec="${p.id}" aria-label="Azalt">−</button>
      <button type="button" data-pinc="${p.id}" aria-label="Artır">+</button>
      <button type="button" class="p-more" data-pdel="${p.id}" aria-label="Sil" title="Kilerden sil">🗑️</button>
    </div></div>`;
}

function renderPantry(){
  const list = pantry.filter(p => pFilter === 'all' || stockState(p) === pFilter);
  const box = $('#pantryList');
  if(!pantry.length){
    box.innerHTML = '<div class="empty"><span class="big">🧊</span>Kilerin boş. Yukarıdan ürün ekle ya da aşağıdaki hızlı düğmelere bas.</div>';
  }else if(!list.length){
    box.innerHTML = '<div class="empty"><span class="big">👍</span>Bu filtrede ürün yok.</div>';
  }else{
    box.innerHTML = PANTRY_CATS.map(c => {
      const items = list.filter(p => p.cat === c); if(!items.length) return '';
      return `<div class="p-group"><h4>${PANTRY_EMOJI[c]} ${esc(c)} <small>${items.length}</small></h4>${items.map(pantryRowHTML).join('')}</div>`;
    }).join('');
  }
  const low = pantry.filter(p => stockState(p) === 'low').length, out = pantry.filter(p => stockState(p) === 'out').length;
  $('#pantrySummary').innerHTML = pantry.length
    ? `<div><b>${pantry.length}</b><span>ürün</span></div><div class="${low ? 'warn' : ''}"><b>${low}</b><span>azalıyor</span></div><div class="${out ? 'bad' : ''}"><b>${out}</b><span>bitti</span></div>` : '';
  $('#pantryCount').textContent = pantry.length ? `${pantry.length} ürün` : '';
}

function renderFridgeChips(){
  const w = $('#fridgeChips'); if(!w) return;
  w.innerHTML = fridge.length
    ? fridge.slice(0, 40).map(it => `<span class="ing-chip">${esc(it)}</span>`).join('') + (fridge.length > 40 ? `<span class="muted">+${fridge.length - 40}</span>` : '')
    : '<span class="muted">Kilerde ürün yok. Önce ürün ekle.</span>';
  $('#fridgeCount').textContent = fridge.length ? `(${fridge.length} ürün)` : '';
}

function renderFridge(){
  renderPantry();
  renderFridgeChips();
  const left = QUICK.filter(q => !pantry.some(p => normIng(p.name) === normIng(q)));
  $('#quickAdd').innerHTML = left.length ? '<div class="muted" style="margin:14px 0 6px">Hızlı ekle:</div>' + left.map(q => `<button type="button" data-qadd="${esc(q)}">+ ${esc(q)}</button>`).join('') : '';
  if(typeof renderShop === 'function') renderShop();
}

function refreshPantryViews(){
  renderFridge(); renderFridgeRecipes();
  if(typeof renderShop === 'function') renderShop();
}

function afterFridgeChange(){
  renderFridge(); fridgeShown = 12; renderFridgeRecipes();
}

/* Elindekilerle yapılabilecek tarifler */
function fridgeCandidates(maxMissing = 99){
  return allFoods().map(f => ({ f, ...foodMatch(f, fridge) }))
    .filter(c => c.matched.length > 0 && c.missing.length <= maxMissing)
    .sort((a, b) => a.missing.length - b.missing.length || b.score - a.score || a.f.name.localeCompare(b.f.name, 'tr'));
}

function renderFridgeRecipes(){
  const wrap = $('#fridgeRecipes');
  if(!fridge.length){ wrap.innerHTML = ''; return; }
  const only = $('#sOnlyCookable').checked;
  const list = fridgeCandidates(only ? 2 : 99);
  if(!list.length){
    wrap.innerHTML = '<div class="empty"><span class="big">🍽️</span>Bu malzemelerle eşleşen tarif bulunamadı. Başka malzemeler eklemeyi dene.</div>';
    return;
  }
  const cards = list.slice(0, fridgeShown).map(c => {
    const pct = Math.round(c.score * 100);
    const extra = `<div class="meta"><b class="${scoreClass(pct)}">%${pct} uyum</b>
      ${c.missing.length ? `<span>${c.missing.length} eksik</span>` : '<span>🎉 hepsi var</span>'}</div>
      ${c.missing.length ? `<div class="miss">${c.missing.slice(0, 5).map(m => `<span>${esc(m)}</span>`).join('')}</div>` : ''}`;
    return foodCard(c.f).replace('<div class="card-actions">', extra + '<div class="card-actions">');
  }).join('');
  wrap.innerHTML = `<h3 class="section-title" style="margin-top:0">🍽️ Elindekilerle yapabileceklerin <span class="muted">(${list.length} tarif)</span></h3>
    <div class="food-grid">${cards}</div>
    ${list.length > fridgeShown ? '<div class="center" style="margin:16px 0"><button type="button" class="btn ghost" id="fridgeMore">Daha fazla göster</button></div>' : ''}`;
  const more = $('#fridgeMore');
  if(more) more.onclick = () => { fridgeShown += 12; renderFridgeRecipes(); };
}

function initFridge(){
  const addNew = () => {
    const name = $('#pName').value.trim(); if(!name) return;
    const unit = $('#pUnit').value;
    const qtyBox = $('#pQty');
    const o = { unit };
    if(unit !== 'seviye'){ o.qty = parseFloat(qtyBox.value) || 1; o.full = o.qty; }
    else o.qty = 4;
    const added = addPantry(name, o);
    $('#pName').value = ''; $('#pName').focus();
    if(added){ afterFridgeChange(); toast(`${added.name} kilere eklendi ✓`); }
  };
  $('#pAddBtn').addEventListener('click', addNew);
  $('#pName').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); addNew(); } });
  $('#pUnit').addEventListener('change', e => {
    const q = $('#pQty'); q.hidden = e.target.value === 'seviye';
    q.value = e.target.value === 'kg' || e.target.value === 'lt' ? 1 : 2;
  });
  $('#pFilter').addEventListener('click', e => {
    const b = e.target.closest('[data-pf]'); if(!b) return;
    pFilter = b.dataset.pf;
    $$('#pFilter .chip').forEach(x => x.classList.toggle('on', x === b));
    renderPantry();
  });
  $('#pantryList').addEventListener('click', e => {
    const t = e.target.closest('button'); if(!t) return;
    if(t.dataset.pinc){ changeQty(t.dataset.pinc, 1); afterFridgeChange(); }
    else if(t.dataset.pdec){ changeQty(t.dataset.pdec, -1); afterFridgeChange(); }
    else if(t.dataset.pdel){
      const p = pantry.find(x => x.id === t.dataset.pdel);
      if(p && confirm(`"${p.name}" kilerden silinsin mi?`)){ removePantry(p.id); afterFridgeChange(); }
    }
  });
  $('#quickAdd').addEventListener('click', e => {
    const b = e.target.closest('[data-qadd]'); if(!b) return;
    if(addPantry(b.dataset.qadd)) afterFridgeChange();
  });
  $('#fridgeClearBtn').addEventListener('click', () => {
    if(!pantry.length) return;
    if(!confirm('Kilerdeki tüm ürünler silinsin mi? (Alışveriş listen korunur.)')) return;
    pantry = []; shop = shop.filter(s => !s.auto); savePantry(); saveShop(); syncFridge();
    afterFridgeChange(); toast('Kiler boşaltıldı.');
  });
  $('#goPantryBtn').addEventListener('click', () => { window.scrollTo({ top:0, behavior:'smooth' }); $('#pName').focus(); });
  $('#sOnlyCookable').addEventListener('change', renderFridgeRecipes);
  renderFridge(); renderFridgeRecipes();
}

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

function renderFridge(){
  const wrap = $('#fridgeChips');
  wrap.innerHTML = fridge.length
    ? fridge.map((it, i) => `<span class="ing-chip">${esc(it)}<button type="button" data-fdel="${i}" aria-label="Kaldır">✕</button></span>`).join('')
    : '<span class="muted">Henüz malzeme yok. Aşağıdan hızlıca ekleyebilirsin.</span>';
  $('#fridgeCount').textContent = fridge.length ? `${fridge.length} malzeme` : '';
  const left = QUICK.filter(q => !fridge.some(f => normIng(f) === normIng(q)));
  $('#quickAdd').innerHTML = left.map(q => `<button type="button" data-qadd="${esc(q)}">+ ${esc(q)}</button>`).join('');
}

function addFridge(v){
  v = String(v || '').trim();
  if(!v) return false;
  if(fridge.some(f => normIng(f) === normIng(v))){ toast(`"${v}" zaten ekli.`); return false; }
  fridge.push(v);
  return true;
}
function afterFridgeChange(){
  saveFridge(); renderFridge(); fridgeShown = 12; renderFridgeRecipes();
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
  const add = () => {
    const inp = $('#fridgeInput');
    let any = false;
    inp.value.split(',').forEach(p => { if(addFridge(p)) any = true; });
    inp.value = ''; inp.focus();
    if(any) afterFridgeChange();
  };
  $('#fridgeAddBtn').addEventListener('click', add);
  $('#fridgeInput').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); add(); } });
  $('#fridgeChips').addEventListener('click', e => {
    const b = e.target.closest('[data-fdel]'); if(!b) return;
    fridge.splice(+b.dataset.fdel, 1); afterFridgeChange();
  });
  $('#quickAdd').addEventListener('click', e => {
    const b = e.target.closest('[data-qadd]'); if(!b) return;
    if(addFridge(b.dataset.qadd)) afterFridgeChange();
  });
  $('#fridgeClearBtn').addEventListener('click', () => {
    if(!fridge.length) return;
    if(!confirm('Buzdolabı listesi temizlensin mi?')) return;
    fridge = []; afterFridgeChange(); toast('Liste temizlendi.');
  });
  $('#sOnlyCookable').addEventListener('change', renderFridgeRecipes);
  renderFridge(); renderFridgeRecipes();
}

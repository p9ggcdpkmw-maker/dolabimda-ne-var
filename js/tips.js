/* Günün ipucu */
let tipFilter = 'all';
let tipOffset = 0;

function dayNumber(){
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}
const tipPool = () => tipFilter === 'all' ? tips : tips.filter(t => t.cat === tipFilter);

function currentTip(){
  const pool = tipPool();
  return pool.length ? pool[(dayNumber() + tipOffset) % pool.length] : null;
}

function renderTip(){
  const t = currentTip();
  $('#tipText').textContent = t ? t.text : 'İpuçları şu an yüklenemedi.';
  $('#tipCat').textContent = t ? t.cat : '';
  $('#tipCat').hidden = !t;
  const cats = ['all', ...new Set(tips.map(x => x.cat))];
  $('#tipFilters').innerHTML = tips.length ? cats.map(c =>
    `<button type="button" class="chip ${c === tipFilter ? 'on' : ''}" data-cat="${esc(c)}">${c === 'all' ? 'Hepsi' : esc(c)}</button>`
  ).join('') : '';
}

function initTips(){
  $('#tipNext').addEventListener('click', () => { tipOffset++; renderTip(); });
  $('#tipFilters').addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if(!b) return;
    tipFilter = b.dataset.cat; tipOffset = 0; renderTip();
  });
  renderTip();
}

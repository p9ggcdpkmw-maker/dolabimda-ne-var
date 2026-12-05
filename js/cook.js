/* "Yemek yaptım": kullanılan malzemeleri kilerden düş, biteni alışveriş listesine ekle */
let cookRows = [];

/* Tarif miktarını kilerdeki birime çevir (çevrilemezse null) */
function amountToUnit(amount, unit){
  const m = String(amount || '').toLocaleLowerCase('tr-TR').match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if(!m) return null;
  const v = parseFloat(m[1].replace(',', '.')), u = m[2];
  if(unit === 'adet' && (u === '' || /^(adet|dilim|diş|dal|tane)/.test(u))) return v;
  if(unit === 'kg'){ if(/^(kg|kilo)/.test(u)) return v; if(/^(gram|gr|g\b)/.test(u)) return v / 1000; }
  if(unit === 'lt'){ if(/^(lt|litre)/.test(u)) return v; if(/^ml/.test(u)) return v / 1000; if(/su bardağı/.test(u)) return v * 0.2; }
  if(unit === 'paket' && /^paket/.test(u)) return v;
  return null;
}

function openCook(foodId, servings){
  const f = getFood(foodId); if(!f) return;
  const k = servings && f.servings ? servings / f.servings : 1;
  cookRows = [];
  const skipped = [];
  f.ingredients.forEach(i => {
    if(isPantry(i.name)) return;
    const p = findPantry(i.name);
    if(!p){ skipped.push(i.name); return; }
    if(cookRows.some(r => r.p.id === p.id)) return;
    let use = 1;
    if(p.unit !== 'seviye'){
      const a = amountToUnit(i.amount, p.unit);
      use = a === null ? 0 : Math.round(a * k * 100) / 100;
    }
    cookRows.push({ p, ing:i, use });
  });
  const rows = cookRows.map((r, n) => {
    const p = r.p;
    const ctl = p.unit === 'seviye'
      ? `<select data-cuse="${n}">${[0,1,2,3,4].map(v => `<option value="${v}" ${v === r.use ? 'selected' : ''}>${v === 0 ? 'Kullanmadım' : v === 4 ? 'Hepsi bitti' : '−' + v + ' seviye'}</option>`).join('')}</select>`
      : `<input type="number" min="0" step="0.25" value="${r.use}" data-cuse="${n}"> <small>${esc(p.unit)}</small>`;
    return `<div class="c-row"><div><b>${esc(p.name)}</b><div class="p-sub">Tarif: ${esc(r.ing.amount || '—')} · Kilerde: ${esc(fmtStock(p))}</div></div><div class="c-ctl">${ctl}</div></div>`;
  }).join('');
  $('#cookBody').innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🍳 ${esc(f.name)} yapıldı</h2>
    <p class="muted" style="margin-bottom:14px">Kilerden ne kadar kullandığını ayarla. Biten veya azalan ürünler alışveriş listene eklenir.</p>
    ${rows || '<div class="empty"><span class="big">🧊</span>Bu tarifin malzemelerinden kilerinde kayıtlı olan yok.</div>'}
    ${skipped.length ? `<p class="muted" style="margin-top:10px">Kilerde kayıtlı olmayan: ${esc(skipped.join(', '))}</p>` : ''}
    <div class="recipe-actions">
      ${cookRows.length ? '<button type="button" class="btn sm" id="cookApply">✅ Kilerden düş</button>' : ''}
      <button type="button" class="btn ghost sm" id="cookCancel">Vazgeç</button>
    </div>`;
  openModal('cookModal');
  const ap = $('#cookApply'); if(ap) ap.onclick = applyCook;
  $('#cookCancel').onclick = () => closeModal('cookModal');
}

function applyCook(){
  const before = new Set(shop.map(s => s.id));
  $$('#cookBody [data-cuse]').forEach(el => {
    const r = cookRows[+el.dataset.cuse]; if(!r) return;
    const v = Math.max(0, parseFloat(el.value) || 0);
    if(v > 0) setQty(r.p.id, r.p.unit === 'seviye' ? (v >= 4 ? 0 : r.p.qty - v) : r.p.qty - v);
  });
  const added = shop.filter(s => !before.has(s.id)).map(s => s.name);
  closeModal('cookModal');
  refreshPantryViews();
  toast(added.length ? `Kilerden düşüldü. Listeye eklendi: ${added.slice(0, 4).join(', ')}${added.length > 4 ? '...' : ''}` : 'Kilerden düşüldü ✓');
}

function initCook(){
  $('#cookClose').addEventListener('click', () => closeModal('cookModal'));
  $('#cookModal').addEventListener('click', e => { if(e.target.id === 'cookModal') closeModal('cookModal'); });
}

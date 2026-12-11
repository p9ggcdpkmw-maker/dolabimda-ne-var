/* "Yemek yaptım": kullanılan malzemeleri stoktan düş (FEFO: önce SKT'si yaklaşan partiden), biteni alışveriş listesine ekle (v16) */
let cookRows = [];

/* 1 su bardağı (200 ml) kuru gıdanın yaklaşık gramı. YAKLAŞIK değerlerdir; "Yemek yaptım" ekranında kullanıcı düzeltebilir. */
const CUP_GRAMS = [[/\bun\b|^un /, 110], [/seker/, 190], [/pirinc/, 180], [/bulgur/, 170], [/mercimek/, 190], [/yulaf/, 90], [/nohut|fasulye/, 190]];
function cupGrams(item){
  const n = item && item.name ? normIng(item.name) : '';
  const hit = n ? CUP_GRAMS.find(([re]) => re.test(n)) : null;
  return hit ? hit[1] : 160;
}

/* Tarif miktarını mutfaktaki ürünün birimine (paket net ağırlığı dahil) çevir */
function amountToUnit(amount, unit, item = null){
  const m = String(amount || '').toLocaleLowerCase('tr-TR').match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if(!m) return null;
  const v = parseFloat(m[1].replace(',', '.')), u = m[2].trim();

  // Tarif miktarını önce temel gram/ml/adet değerine çevir
  let grams = null, ml = null, count = null;
  if(u === '' || /^(adet|dilim|diş|dal|tane|baş)/.test(u)) count = v;
  else if(/^(kg|kilo)/.test(u)) grams = v * 1000;
  else if(/^(gram|gr|g\b)/.test(u)) grams = v;
  else if(/^(lt|litre)/.test(u)) ml = v * 1000;
  else if(/^ml/.test(u)) ml = v;
  else if(/su bardağı/.test(u)){ ml = v * 200; grams = v * cupGrams(item); }
  else if(/çay bardağı/.test(u)){ ml = v * 100; grams = v * cupGrams(item) / 2; }
  else if(/yemek kaşığı/.test(u)){ ml = v * 15; grams = v * 15; }
  else if(/tatlı kaşığı/.test(u)){ ml = v * 10; grams = v * 10; }     // 1 tatlı kaşığı ≈ 10 ml
  else if(/çay kaşığı/.test(u)){ ml = v * 5; grams = v * 5; }         // 1 çay kaşığı ≈ 5 ml
  else if(/^paket/.test(u)) count = v;
  // demet, tutam, kutu, fincan, parça, yaprak, çubuk: belirsiz ölçüler — otomatik çevrilmez (null), kullanıcı miktarı kendisi girer

  if(unit === 'adet' && count !== null) return count;
  if(unit === 'kg' && grams !== null) return grams / 1000;
  if(unit === 'g' && grams !== null) return grams;
  if(unit === 'lt' && ml !== null) return ml / 1000;
  if(unit === 'ml' && ml !== null) return ml;

  if(unit === 'paket'){
    if(/^paket/.test(u)) return v;
    const netW = item ? (Number(item.netWeight) || (item.batches && item.batches[0] ? Number(item.batches[0].netWeight) : 0)) : 0;
    const netU = item ? (item.netUnit || 'g') : 'g';
    if(netW > 0){
      if(netU === 'g' && grams !== null) return Math.round((grams / netW) * 100) / 100;
      if(netU === 'ml' && ml !== null) return Math.round((ml / netW) * 100) / 100;
      if(netU === 'adet' && count !== null) return Math.round((count / netW) * 100) / 100;
    }
  }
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
      const a = amountToUnit(i.amount, p.unit, p);
      use = a === null ? 0 : Math.round(a * k * 100) / 100;
    }
    cookRows.push({ p, ing:i, use });
  });
  const rows = cookRows.map((r, n) => {
    const p = r.p;
    const nearExp = (typeof itemNearestExpiry === 'function') ? itemNearestExpiry(p) : { date:'' };
    const fefoNote = (p.batches && p.batches.length > 1 && nearExp.date)
      ? `<div class="muted" style="font-size:11px;color:var(--accent-2)">${uiIcon('arrow-right')} Önce SKT: ${esc(fmtDate(nearExp.date))} partisinden düşülür</div>` : '';
    const ctl = p.unit === 'seviye'
      ? `<select data-cuse="${n}">${[0,1,2,3,4].map(v => `<option value="${v}" ${v === r.use ? 'selected' : ''}>${v === 0 ? 'Kullanmadım' : v === 4 ? 'Hepsi bitti' : '−' + v + ' seviye'}</option>`).join('')}</select>`
      : `<input type="number" min="0" step="0.1" value="${r.use}" data-cuse="${n}"> <small>${esc(p.unit)}</small>`;
    return `<div class="c-row"><div><b>${esc(p.name)}</b><div class="p-sub">Tarif: ${esc(scaleAmount(r.ing.amount, k) || '—')} · Stokta: ${esc(fmtStock(p))}</div>${fefoNote}</div><div class="c-ctl">${ctl}</div></div>`;
  }).join('');
  $('#cookBody').innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('cooking-pot')} ${esc(f.name)} yapıldı</h2>
    <p class="muted" style="margin-bottom:14px">Stoktan ne kadar kullandığını kontrol et. Birden fazla stok partisi varsa önce SKT'si yaklaşan parti tüketilir.</p>
    ${rows || '<div class="empty"><span class="big">' + uiIcon('snowflake') + '</span>Bu tarifin malzemelerinden mutfağında kayıtlı olan yok.</div>'}
    ${skipped.length ? `<p class="muted" style="margin-top:10px">Stokta kayıtlı olmayan: ${esc(skipped.join(', '))}</p>` : ''}
    <div class="recipe-actions">
      ${cookRows.length ? '<button type="button" class="btn sm" id="cookApply">' + uiIcon('circle-check') + ' Stoktan düş</button>' : ''}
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
  toast(added.length ? `Stoktan düşüldü. Listeye eklendi: ${added.slice(0, 4).join(', ')}${added.length > 4 ? '...' : ''}` : 'Stoktan düşüldü ✓');
}

function initCook(){
  $('#cookClose').addEventListener('click', () => closeModal('cookModal'));
  $('#cookModal').addEventListener('click', e => { if(e.target.id === 'cookModal') closeModal('cookModal'); });
}

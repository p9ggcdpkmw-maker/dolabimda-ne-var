/* Buzdolabı & Kiler Görünümü, Akıllı Ürün Ekleme, SKT Partileri ve Yinelenen Ürün Kontrolü (v16) */
let fridgeShown = 12;
let pFilter = 'all';         // 'all' | 'low' | 'out' | 'exp'
let storageTab = 'all';      // 'all' | 'fridge' | 'pantry'
// v25 düzeni: envanter görünümü (kutular / liste) ve sıralama; yalnız bu cihazın görünüm tercihi, veri değil
let pView = (() => { try{ return localStorage.getItem('dnv_ui_pview') === 'list' ? 'list' : 'grid'; }catch(_){ return 'grid'; } })();
let pSort = 'cat';           // 'cat' | 'exp' | 'name'
let pendingDuplicate = null; // { existingItem, newOptions }
let editingItemId = null;    // Düzenlenen/detayı açılan ürün ID'si

const PANTRY_SET = new Set(PANTRY.map(normIng));
const isPantry = ing => PANTRY_SET.has(normIng(ing));

/* "domates" ile "domates sosu" eşleşir; "dana kıyma" ile "dana kuşbaşı" eşleşmez */
function tokenEq(a, b){
  if(a === b) return true;
  return Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
}
function phraseMatch(a, b){
  const ta = a.split(' ').filter(Boolean), tb = b.split(' ').filter(Boolean);
  if(!ta.length || !tb.length) return false;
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

/* Ürünün en yakın SKT durumunu döndürür */
function itemNearestExpiry(p){
  if(!p.batches || !p.batches.length) return { state:'none', days:null, label:'', date:'', count:0 };
  const withDates = sortBatchesFEFO(p.batches).filter(b => b.expiryDate);
  if(!withDates.length) return { state:'none', days:null, label:'', date:'', count:p.batches.length };
  const first = withDates[0];
  const st = expiryStatus(first.expiryDate);
  return { ...st, date:first.expiryDate, dateType:first.dateType || p.dateType || 'SKT', count:p.batches.length };
}

/* Stok satırı HTML'i (Buzdolabı/Kiler rozeti, Paket/Net ağırlık, SKT uyarısı ve Parti sayısı) */
function pantryRowHTML(p){
  const st = stockState(p);
  const exp = itemNearestExpiry(p);
  const stBadge = st === 'out'
    ? '<span class="st st-out">Bitti</span>'
    : st === 'low' ? '<span class="st st-low">Azalıyor</span>' : '';

  let expBadge = '';
  if(exp.state === 'expired') expBadge = `<span class="st st-out" title="${esc(exp.dateType)}: ${esc(exp.date)}">${uiIcon('triangle-alert')} ${esc(exp.dateType)}: ${esc(exp.label)}</span>`;
  else if(exp.state === 'soon') expBadge = `<span class="st st-low" title="${esc(exp.dateType)}: ${esc(exp.date)}">${uiIcon('hourglass')} ${esc(exp.dateType)}: ${esc(exp.label)}</span>`;
  else if(exp.state === 'warn') expBadge = `<span class="st st-warn" title="${esc(exp.dateType)}: ${esc(exp.date)}">${uiIcon('calendar')} ${esc(exp.label)}</span>`;
  else if(exp.state === 'ok') expBadge = `<span class="st st-ok">${uiIcon('calendar')} ${esc(exp.label)}</span>`;

  const batchBadge = (p.batches && p.batches.length > 1)
    ? `<span class="st st-batch" title="Farklı tarihli stok partileri">${p.batches.length} parti</span>` : '';

  const storageChip = `<button type="button" class="st-loc" data-ptogloc="${esc(p.id)}" title="Saklama alanını değiştir (Buzdolabı / Kiler)">${(p.locId && p.locId !== p.storage) ? esc(locLabel(p.locId)) : (p.storage === 'fridge' ? 'Dolap' : 'Kiler')}</button>`;

  const bar = p.unit === 'seviye'
    ? `<div class="lvl">${[1,2,3,4].map(i => `<i class="${p.qty >= i ? 'on ' + st : ''}"></i>`).join('')}</div>`
    : `<div class="lvl-text">${esc(fmtStock(p))}</div>`;

  // Çoklu parti varsa alt satırda partileri göster
  const subBatches = (p.batches && p.batches.length > 1)
    ? `<div class="p-batches">${sortBatchesFEFO(p.batches).map((b, idx) => {
        const bs = expiryStatus(b.expiryDate);
        const dtTxt = b.expiryDate ? `${esc(b.dateType || 'SKT')}: ${esc(bs.label)}` : 'Tarihsiz parti';
        return `<span class="b-pill ${bs.state}">${idx === 0 && b.expiryDate ? uiIcon('arrow-right') + ' Önce tüket: ' : ''}${num(b.qty)} ${esc(p.unit)} (${dtTxt})</span>`;
      }).join('')}</div>`
    : '';

  return `<div class="p-row ${st} ${exp.state === 'expired' ? 'row-expired' : ''}">
    <span class="p-tile" data-cat="${esc(p.cat || 'Diğer')}" aria-hidden="true">${pantryIcon(p.cat)}</span>
    <div class="p-main">
      <div class="p-title-line">
        <b>${esc(p.name)}</b>
        ${storageChip}
        ${stBadge}
        ${expBadge}
        ${batchBadge}
      </div>
      <div class="p-sub">${p.unit === 'seviye' ? esc(fmtStock(p)) : ''}${p.expiryPolicy === 'recommended' && !exp.date && p.qty > 0 ? ' <small class="exp-hint">· SKT eklenmesi önerilir</small>' : ''}</div>
      ${subBatches}
    </div>
    ${bar}
    <div class="p-ctl">
      <button type="button" data-pdec="${esc(p.id)}" aria-label="Azalt" title="Azalt (Önce yakın SKT düşer)">−</button>
      <button type="button" data-pinc="${esc(p.id)}" aria-label="Artır" title="Artır">+</button>
      <button type="button" class="p-more" data-ptransfer="${esc(p.id)}" aria-label="Başka mutfağa aktar" title="Başka mutfağa Kopyala / Taşı">${uiIcon('arrow-left-right')}</button>
      <button type="button" class="p-more" data-pedit="${esc(p.id)}" aria-label="Detay ve SKT" title="Parti / SKT / Eşik Düzenle">${uiIcon('settings')}</button>
      <button type="button" class="p-more" data-pdel="${esc(p.id)}" aria-label="Sil" title="Mutfaktan sil">${uiIcon('trash-2')}</button>
    </div></div>`;
}

/* v25: envanter kutusu (kart). Satırla aynı düğme kimliklerini kullanır, böylece mevcut tıklama yönetimi aynen çalışır. */
function pantryCardHTML(p){
  const st = stockState(p);
  const exp = itemNearestExpiry(p);
  let badge = '';
  if(exp.state === 'expired') badge = `<span class="st st-out">${esc(exp.label)}</span>`;
  else if(exp.state === 'soon') badge = `<span class="st st-low">${esc(exp.label)}</span>`;
  else if(exp.state === 'warn') badge = `<span class="st st-warn">${esc(exp.label)}</span>`;
  else if(st === 'out') badge = '<span class="st st-out">Bitti</span>';
  else if(st === 'low') badge = '<span class="st st-low">Azalıyor</span>';
  else if(exp.state === 'ok') badge = `<span class="st st-ok">${esc(exp.label)}</span>`;
  const qty = p.unit === 'seviye' ? stockLevelLabel(p) : `${num(p.qty)} ${p.unit}`;
  const loc = (p.locId && p.locId !== p.storage) ? esc(locLabel(p.locId)) : (p.storage === 'fridge' ? 'Dolap' : 'Kiler');
  return `<div class="p-row p-card ${st} ${exp.state === 'expired' ? 'row-expired' : ''}">
    <button type="button" class="p-card-main" data-pedit="${esc(p.id)}" aria-label="${esc(p.name)}: detay ve SKT">
      <span class="p-tile" data-cat="${esc(p.cat || 'Diğer')}" aria-hidden="true">${pantryIcon(p.cat)}</span>
      <b>${esc(p.name)}</b>
      <small>${esc(qty)}${p.batches && p.batches.length > 1 ? ` · ${p.batches.length} parti` : ''}</small>
      ${badge}
    </button>
    <button type="button" class="st-loc" data-ptogloc="${esc(p.id)}" title="Saklama alanını değiştir (Buzdolabı / Kiler)">${loc}</button>
    <div class="p-ctl">
      <button type="button" data-pdec="${esc(p.id)}" aria-label="Azalt" title="Azalt (Önce yakın SKT düşer)">−</button>
      <button type="button" data-pinc="${esc(p.id)}" aria-label="Artır" title="Artır">+</button>
      <button type="button" class="p-more" data-pdel="${esc(p.id)}" aria-label="Sil" title="Mutfaktan sil">${uiIcon('trash-2')}</button>
    </div></div>`;
}

function renderPantry(){
  if(typeof renderGroupTabs === 'function') renderGroupTabs();
  const byStorage = pantry.filter(p => (groupTab === 'all' || groupOf(p) === groupTab) && (storageTab === 'all' || p.storage === storageTab));
  const list = byStorage.filter(p => {
    if(pFilter === 'all') return true;
    if(pFilter === 'low') return stockState(p) === 'low';
    if(pFilter === 'out') return stockState(p) === 'out';
    if(pFilter === 'exp'){
      const e = itemNearestExpiry(p);
      return e.state === 'expired' || e.state === 'soon' || e.state === 'warn';
    }
    return true;
  });

  const box = $('#pantryList');
  const fridgeTotal = pantry.filter(p => p.storage === 'fridge').length;
  const pantryTotal = pantry.filter(p => p.storage === 'pantry').length;
  if($('#tabCountAll')) $('#tabCountAll').textContent = pantry.length;
  if($('#tabCountFridge')) $('#tabCountFridge').textContent = fridgeTotal;
  if($('#tabCountPantry')) $('#tabCountPantry').textContent = pantryTotal;

  if(!pantry.length){
    box.innerHTML = '<div class="empty"><span class="big">' + uiIcon('snowflake') + '</span>Mutfağın boş. Yukarıdan ürün arayıp ekle ya da aşağıdaki hızlı düğmelere dokun.</div>';
  }else if(!list.length){
    box.innerHTML = '<div class="empty"><span class="big">' + uiIcon('thumbs-up') + '</span>Bu görünümde veya filtrede ürün yok.</div>';
  }else{
    const rowFn = pView === 'grid' ? pantryCardHTML : pantryRowHTML;
    const wrapItems = items => pView === 'grid' ? `<div class="p-grid">${items.map(rowFn).join('')}</div>` : items.map(rowFn).join('');
    // SKT filtresinde ya da "SKT sırası"nda önce tarihi geçen/yaklaşanlar
    if(pFilter === 'exp' || pSort === 'exp'){
      const sorted = [...list].sort((a, b) => (itemNearestExpiry(a).days ?? 999) - (itemNearestExpiry(b).days ?? 999) || a.name.localeCompare(b.name, 'tr'));
      box.innerHTML = `<div class="p-group"><h4>${uiIcon('hourglass')} ${pFilter === 'exp' ? 'SKT Yaklaşan &amp; Geçen Ürünler' : 'SKT sırasıyla'} <small>${sorted.length}</small></h4>${wrapItems(sorted)}</div>`;
    }else if(pSort === 'name'){
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      box.innerHTML = `<div class="p-group"><h4>${uiIcon('arrow-down-a-z')} Ada göre <small>${sorted.length}</small></h4>${wrapItems(sorted)}</div>`;
    }else{
      const sec = (icon, title, items) => items.length ? `<div class="p-group"><h4>${icon} ${esc(title)} <small>${items.length}</small></h4>${wrapItems(items)}</div>` : '';
      const food = list.filter(isFoodItem);
      box.innerHTML = PANTRY_CATS.map(c => sec(pantryIcon(c), c, food.filter(p => p.cat === c))).join('')
        + allGroups().filter(g => g.id !== 'mutfak').map(g => sec(groupIcon(g), g.name, list.filter(p => groupOf(p) === g.id))).join('')
        + sec(uiIcon('package'), 'Diğer', list.filter(p => !isFoodItem(p) && !allGroups().some(g => g.id === groupOf(p))));
    }
  }
  // Görünüm ve sıralama düğmelerinin durumu
  document.querySelectorAll('#pViewBar [data-pview]').forEach(b => { const on = b.dataset.pview === pView; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  document.querySelectorAll('#pViewBar [data-psort]').forEach(b => { const on = b.dataset.psort === pSort; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });

  const low = byStorage.filter(p => stockState(p) === 'low').length;
  const out = byStorage.filter(p => stockState(p) === 'out').length;
  const expCount = byStorage.filter(p => { const s = itemNearestExpiry(p).state; return s === 'expired' || s === 'soon'; }).length;

  $('#pantrySummary').innerHTML = pantry.length
    ? `<div><b>${byStorage.length}</b><span>ürün</span></div>
       <div class="${low ? 'warn' : ''}"><b>${low}</b><span>azalıyor</span></div>
       <div class="${out ? 'bad' : ''}"><b>${out}</b><span>bitti</span></div>
       <div class="${expCount ? 'bad' : ''}"><b>${expCount}</b><span>SKT yakın/geçti</span></div>` : '';
  $('#pantryCount').textContent = pantry.length ? `${fridgeTotal} Buzdolabı · ${pantryTotal} Kiler` : '';
}

function renderFridgeChips(){
  const w = $('#fridgeChips'); if(!w) return;
  w.innerHTML = fridge.length
    ? fridge.slice(0, 40).map(it => `<span class="ing-chip">${esc(it)}</span>`).join('') + (fridge.length > 40 ? `<span class="muted">+${fridge.length - 40}</span>` : '')
    : '<span class="muted">Mutfakta ürün yok. Önce ürün ekle.</span>';
  $('#fridgeCount').textContent = fridge.length ? `(${fridge.length} aktif ürün)` : '';
}

function renderFridge(){
  renderPantry();
  renderFridgeChips();
  const rf = typeof getRecentAndFrequentProducts === 'function' ? getRecentAndFrequentProducts() : { recent:[], frequent:[] };
  const left = QUICK.filter(q => !pantry.some(p => normIng(p.name) === normIng(q)));

  let html = '';
  if(rf.recent.length){
    html += '<div class="muted" style="margin:12px 0 6px">' + uiIcon('clock') + ' Son eklenenler:</div><div class="chips" style="margin-bottom:8px">' +
      rf.recent.map(q => `<button type="button" class="chip sm" data-qadd="${esc(q)}">+ ${esc(q)}</button>`).join('') + '</div>';
  }
  if(rf.frequent.length){
    html += '<div class="muted" style="margin:10px 0 6px">' + uiIcon('star') + ' Sık kullanılanlar:</div><div class="chips" style="margin-bottom:8px">' +
      rf.frequent.map(q => `<button type="button" class="chip sm" data-qadd="${esc(q)}">+ ${esc(q)}</button>`).join('') + '</div>';
  }
  if(left.length){
    html += '<div class="muted" style="margin:12px 0 6px">' + uiIcon('zap') + ' Hızlı ekle (tek dokunuş):</div>' +
      left.map(q => `<button type="button" data-qadd="${esc(q)}">+ ${esc(q)}</button>`).join('');
  }
  $('#quickAdd').innerHTML = html;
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
    wrap.innerHTML = '<div class="empty"><span class="big">' + uiIcon('utensils') + '</span>Bu malzemelerle eşleşen tarif bulunamadı. Başka malzemeler eklemeyi dene.</div>';
    return;
  }
  const cards = list.slice(0, fridgeShown).map(c => {
    const pct = Math.round(c.score * 100);
    const extra = `<div class="meta"><b class="${scoreClass(pct)}">%${pct} uyum</b>
      ${c.missing.length ? `<span>${c.missing.length} eksik</span>` : '<span>' + uiIcon('party-popper') + ' hepsi var</span>'}</div>
      ${c.missing.length ? `<div class="miss">${c.missing.slice(0, 5).map(m => `<span>${esc(m)}</span>`).join('')}</div>` : ''}`;
    return foodCard(c.f).replace('<div class="card-actions">', extra + '<div class="card-actions">');
  }).join('');
  wrap.innerHTML = `<h3 class="section-title" style="margin-top:0">${uiIcon('utensils')} Elindekilerle yapabileceklerin <span class="muted">(${list.length} tarif)</span></h3>
    <div class="food-grid">${cards}</div>
    ${list.length > fridgeShown ? '<div class="center" style="margin:16px 0"><button type="button" class="btn ghost" id="fridgeMore">Daha fazla göster</button></div>' : ''}`;
  const more = $('#fridgeMore');
  if(more) more.onclick = () => { fridgeShown += 12; renderFridgeRecipes(); };
}

/* Ürün seçildiğinde veya yazıldığında katalogdan uygun birimleri, paketleri, saklama alanını ve SKT önerisini forma yansıt */
function applyCatalogMetaToAddForm(name){
  const c = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
  const unitSel = $('#pUnit');
  const qtyBox = $('#pQty');
  const pkgSel = $('#pPkg');
  const storageSel = $('#pStorage');
  const expHint = $('#pExpHint');

  const allowedUnits = (c && Array.isArray(c.units) && c.units.length) ? c.units : ['seviye','adet','kg','g','lt','ml','paket'];
  const unitLabels = { seviye:'Seviye (Az/Çok)', adet:'Adet', kg:'Kilo (kg)', g:'Gram (g)', lt:'Litre (L)', ml:'Mililitre (ml)', paket:'Paket' };
  const currentUnit = unitSel.value;

  unitSel.innerHTML = allowedUnits.map(u => `<option value="${esc(u)}">${esc(unitLabels[u] || u)}</option>`).join('');
  unitSel.value = (c && allowedUnits.includes(c.unit)) ? c.unit : (allowedUnits.includes(currentUnit) ? currentUnit : allowedUnits[0]);

  if(storageSel){
    storageSel.value = c ? c.storage : guessStorage(name);
  }

  // Paket seçeneklerini doldur
  if(pkgSel){
    if(c && Array.isArray(c.packages) && c.packages.length && unitSel.value === 'paket'){
      pkgSel.innerHTML = `<option value="0">Standart Paket (${c.netWeight || ''}${c.netUnit || 'g'})</option>` +
        c.packages.map((pk, idx) => `<option value="${idx}" data-net="${pk.net}" data-netunit="${esc(pk.netUnit)}">${esc(pk.label)}</option>`).join('');
      pkgSel.hidden = false;
    }else{
      pkgSel.innerHTML = '';
      pkgSel.hidden = true;
    }
  }

  // Miktar kutusunu ayarla
  qtyBox.hidden = unitSel.value === 'seviye';
  if(unitSel.value !== 'seviye'){
    qtyBox.step = (unitSel.value === 'kg' || unitSel.value === 'lt') ? '0.25' : (unitSel.value === 'g' || unitSel.value === 'ml') ? '50' : '1';
    qtyBox.value = c ? c.qty : (unitSel.value === 'kg' || unitSel.value === 'lt' ? 1 : 2);
  }

  // SKT öneri ipucu
  if(expHint){
    if(c && c.expiryPolicy === 'recommended'){
      expHint.textContent = 'Bu ürün için SKT takibi önerilir';
      expHint.className = 'exp-pill rec';
    }else{
      expHint.textContent = 'SKT isteğe bağlı';
      expHint.className = 'exp-pill opt';
    }
  }
}

/* Akıllı Otomatik Tamamlama (Örn: "dana" -> Dana Kıyma, Dana Kuşbaşı, Dana Antrikot) */
function renderCatalogSuggestions(q){
  const box = $('#pSuggest'); if(!box) return;
  const query = String(q || '').trim();
  if(!query){ box.hidden = true; box.innerHTML = ''; return; }
  const hits = typeof searchCatalog === 'function' ? searchCatalog(query, 'all', 10) : [];
  if(!hits.length){ box.hidden = true; box.innerHTML = ''; return; }

  box.innerHTML = hits.map(item => {
    const existing = findExactPantryItem(item.name);
    const locTxt = item.storage === 'fridge' ? 'Buzdolabı' : 'Kiler';
    const pkgTxt = (item.packages && item.packages.length) ? ` · ${item.packages.map(p => p.label).slice(0,2).join(', ')}` : '';
    return `<div class="ps-item ${existing ? 'has' : ''}" data-psname="${esc(item.name)}">
      <div>
        <b>${esc(item.name)}</b>
        <small>${esc(item.cat)} · ${locTxt}${esc(pkgTxt)}</small>
      </div>
      <span class="ps-act">${existing ? `Mutfakta var (${fmtStock(existing)})` : `+ Seç (${item.qty} ${item.unit})`}</span>
    </div>`;
  }).join('');
  box.hidden = false;
}

/* Yinelenen Ürün Kontrolü Modalı ("Bu ürün zaten mutfakta bulunuyor") */
function openDuplicateModal(existingItem, newOpts){
  pendingDuplicate = { existingItem, newOpts };
  const locLabel = STORAGE_LABELS[existingItem.storage] || 'Mutfak';
  const addQty = Number(newOpts.qty) || 1;
  const expTxt = newOpts.expiryDate ? ` (SKT: ${fmtDate(newOpts.expiryDate)})` : '';

  $('#dupBody').innerHTML = `
    <h2 style="font-size:20px;margin-bottom:8px">${uiIcon('info')} Bu ürün zaten mutfakta bulunuyor</h2>
    <div class="card pad" style="background:var(--soft);margin-bottom:14px">
      <div><b>${esc(existingItem.name)}</b></div>
      <div class="muted" style="margin-top:4px">
        Mevcut Miktar: <b>${esc(fmtStock(existingItem))}</b> · Konum: <b>${esc(locLabel)}</b>
        ${existingItem.batches && existingItem.batches.length ? ` · <b>${existingItem.batches.length} stok partisi</b>` : ''}
      </div>
    </div>
    <p class="muted" style="margin-bottom:14px">Eklemek istediğin <b>${num(addQty)} ${esc(newOpts.unit || existingItem.unit)}${esc(expTxt)}</b> için nasıl devam edilsin?</p>
    <div class="dup-actions">
      <button type="button" class="btn" id="dupMergeBtn">${uiIcon('plus')} Mevcut stoğa miktar ekle</button>
      <button type="button" class="btn ghost" id="dupBatchBtn">${uiIcon('calendar')} Yeni stok partisi oluştur (Ayrı SKT takibi)</button>
      <button type="button" class="btn ghost sm" id="dupCancelBtn">Vazgeç</button>
    </div>`;
  openModal('dupModal');

  $('#dupMergeBtn').onclick = () => {
    closeModal('dupModal');
    const updated = addPantry(existingItem.name, { ...newOpts, mode:'merge_existing' });
    if(updated){ afterFridgeChange(); toast(`${updated.name} mevcut stoğa eklendi ✓`); }
    pendingDuplicate = null;
  };
  $('#dupBatchBtn').onclick = () => {
    closeModal('dupModal');
    const updated = addPantry(existingItem.name, { ...newOpts, mode:'new_batch' });
    if(updated){ afterFridgeChange(); toast(`${updated.name} için yeni stok partisi açıldı ✓`); }
    pendingDuplicate = null;
  };
  $('#dupCancelBtn').onclick = () => { closeModal('dupModal'); pendingDuplicate = null; };
}

/* Ürün Detay, Stok Partileri (SKT) ve Stok Eşikleri Düzenleme Modalı */
function openItemDetailModal(itemId){
  const p = pantry.find(x => x.id === itemId); if(!p) return;
  editingItemId = itemId;
  const batches = sortBatchesFEFO(p.batches || []);
  const batchRows = batches.length ? batches.map((b, idx) => {
    const st = expiryStatus(b.expiryDate);
    return `<div class="batch-edit-row" data-bid="${esc(b.id)}">
      <div class="b-head">
        <b>Parti #${idx + 1}</b>
        ${idx === 0 && b.expiryDate ? '<span class="st st-low">Önce tüketilecek</span>' : ''}
        <button type="button" class="btn danger sm" data-bdel="${esc(b.id)}">Partiyi Sil</button>
      </div>
      <div class="cols" style="margin-top:8px">
        <label class="field"><span>Miktar (${esc(p.unit)})</span>
          <input type="number" step="0.25" min="0" value="${b.qty}" data-bqty="${esc(b.id)}">
        </label>
        ${p.unit === 'paket' ? `<label class="field"><span>1 Paket Net Ağırlık (${esc(b.netUnit || 'g')})</span>
          <input type="number" step="10" min="0" value="${b.netWeight || p.netWeight || 0}" data-bnet="${esc(b.id)}">
        </label>` : ''}
        <label class="field"><span>Tarih Türü</span>
          <select data-btype="${esc(b.id)}">
            <option value="SKT" ${b.dateType === 'SKT' ? 'selected' : ''}>SKT (Son Kullanma)</option>
            <option value="TETT" ${b.dateType === 'TETT' ? 'selected' : ''}>TETT (Tavsiye Edilen)</option>
          </select>
        </label>
        <label class="field"><span>Tarih (${st.label ? esc(st.label) : 'İsteğe bağlı'})</span>
          <input type="date" value="${esc(b.expiryDate || '')}" data-bexp="${esc(b.id)}">
        </label>
      </div>
    </div>`;
  }).join('') : '<p class="muted">Aktif stok partisi yok.</p>';

  $('#itemDetailBody').innerHTML = `
    <div class="d-hero">
      <span class="p-tile lg" data-cat="${esc(p.cat || 'Diğer')}" aria-hidden="true">${pantryIcon(p.cat)}</span>
      <div class="d-hero-main">
        <h2>${esc(p.name)}</h2>
        <div class="d-meta">${esc(p.cat || 'Diğer')} · ${esc(STORAGE_LABELS[p.storage] || '')}</div>
        <div class="d-stock">${esc(fmtStock(p))}${(() => { const e = itemNearestExpiry(p); return e.date ? ` <span class="st st-${e.state === 'expired' ? 'out' : e.state === 'soon' ? 'low' : e.state}">${esc(e.dateType)}: ${esc(e.label)}</span>` : ''; })()}</div>
      </div>
    </div>
    <p class="muted" style="margin-bottom:14px">Parti, SKT ve "Azalıyor" eşiğini buradan düzenle.</p>
    <div class="cols" style="margin-bottom:14px">
      <label class="field"><span>Kategori</span>
        <select id="idGroup">${allGroups().map(g => `<option value="${esc(g.id)}" ${groupOf(p) === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Konum</span>
        <select id="idStorage">${allLocs().map(l => `<option value="${esc(l.id)}" ${(p.locId || p.storage) === l.id ? 'selected' : ''}>${esc(locLabel(l.id))}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Marka</span><input id="idBrand" maxlength="60" value="${esc(p.brand || '')}"></label>
      <label class="field"><span>Barkod</span><input id="idBarcode" inputmode="numeric" maxlength="24" value="${esc(p.barcode || '')}"></label>
      <label class="field" style="grid-column:1/-1"><span>Not</span><input id="idNotes" maxlength="300" value="${esc(p.notes || '')}"></label>
      <label class="field"><span>"Az" Uyarı Eşiği (${esc(p.unit)})</span>
        <input type="number" id="idMin" step="0.1" min="0" value="${p.min}">
      </label>
      <label class="field"><span>"Dolu" Kapasite (${esc(p.unit)})</span>
        <input type="number" id="idFull" step="0.5" min="0.1" value="${p.full}">
      </label>
    </div>
    <h3 style="font-size:15px;margin:14px 0 8px">${uiIcon('package')} Stok Partileri (Önce tarihi yaklaşan tüketilir)</h3>
    <div id="idBatchList">${batchRows}</div>
    ${typeof priceSectionHtml === 'function' ? priceSectionHtml(p) : ''}
    <div class="card pad" style="background:var(--soft);margin-top:12px">
      <b style="font-size:14px">${uiIcon('plus')} Yeni Stok Partisi Ekle</b>
      <div class="cols" style="margin-top:8px">
        <label class="field"><span>Miktar (${esc(p.unit)})</span>
          <input type="number" id="newBQty" step="0.25" min="0.1" value="1">
        </label>
        <label class="field"><span>SKT / TETT Tarihi</span>
          <input type="date" id="newBExp" value="">
        </label>
        <div class="field" style="justify-content:flex-end">
          <button type="button" class="btn ghost sm" id="newBAddBtn">+ Parti Ekle</button>
        </div>
      </div>
    </div>
    <div class="recipe-actions" style="margin-top:16px">
      <button type="button" class="btn sm" id="idSaveBtn">${uiIcon('save')} Kaydet</button>
      <button type="button" class="btn ghost sm" id="idCancelBtn">Kapat</button>
    </div>`;

  openModal('itemDetailModal');

  $('#idBatchList').onclick = e => {
    const del = e.target.closest('[data-bdel]');
    if(!del) return;
    p.batches = (p.batches || []).filter(b => b.id !== del.dataset.bdel);
    recalcItemFromBatches(p);
    afterStockChange(p);
    openItemDetailModal(p.id);
    afterFridgeChange();
  };

  $('#newBAddBtn').onclick = () => {
    const q = Math.max(0.1, parseFloat($('#newBQty').value) || 1);
    const exp = $('#newBExp').value || '';
    addPantry(p.name, { mode:'new_batch', qty:q, expiryDate:exp, dateType:p.dateType || 'SKT' });
    openItemDetailModal(p.id);
    afterFridgeChange();
    toast('Yeni stok partisi eklendi ✓');
  };

  $('#idSaveBtn').onclick = () => {
    const loc = $('#idStorage').value;
    p.locId = loc; p.storage = (loc === 'fridge' || loc === 'pantry') ? loc : (p.storage || 'pantry');
    p.group = $('#idGroup').value;
    if(p.group !== 'mutfak') p.cat = 'Diğer';
    p.brand = $('#idBrand').value.trim().slice(0, 60);
    p.barcode = (($('#idBarcode').value || '').replace(/\D/g, '').length >= 8 && ($('#idBarcode').value || '').replace(/\D/g, '').length <= 14) ? $('#idBarcode').value.replace(/\D/g, '') : '';
    p.notes = $('#idNotes').value.trim().slice(0, 300);
    p.lastPurchase = p.lastPurchase || '';
    p.min = Math.max(0, parseFloat($('#idMin').value) || 0);
    p.full = Math.max(0.1, parseFloat($('#idFull').value) || 1);
    $$('#idBatchList [data-bid]').forEach(row => {
      const bid = row.dataset.bid;
      const b = (p.batches || []).find(x => x.id === bid);
      if(!b) return;
      const qEl = row.querySelector(`[data-bqty="${bid}"]`);
      const netEl = row.querySelector(`[data-bnet="${bid}"]`);
      const typEl = row.querySelector(`[data-btype="${bid}"]`);
      const expEl = row.querySelector(`[data-bexp="${bid}"]`);
      if(qEl) b.qty = Math.max(0, parseFloat(qEl.value) || 0);
      if(netEl) b.netWeight = Math.max(0, parseFloat(netEl.value) || 0);
      if(typEl) b.dateType = typEl.value;
      if(expEl) b.expiryDate = expEl.value || '';
    });
    recalcItemFromBatches(p);
    afterStockChange(p);
    closeModal('itemDetailModal');
    afterFridgeChange();
    toast('Ürün ve parti bilgileri güncellendi ✓');
  };

  $('#idCancelBtn').onclick = () => closeModal('itemDetailModal');
}

/* Hızlı SKT Tarih Seçici (+3 gün, +1 hafta, +1 ay, +6 ay) */
function addDaysToToday(days){
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function initFridge(){
  let skipVariety = false;
  const addNew = () => {
    let name = $('#pName').value.trim(); if(!name) return;
    const vk = !skipVariety && typeof varietyKey === 'function' ? varietyKey(name) : null;
    skipVariety = false;
    if(vk){   // "dana", "kaşar" gibi genel ad: önce hangisi olduğunu sor (büyük/küçük harf fark etmez)
      const v = VARIETIES[vk];
      $('#varBody').innerHTML = `<h2>Hangi ${esc(name)}?</h2><p class="muted">Cinsini seçersen tarifler ve stok daha doğru çalışır.</p>
        <div class="var-grid">${v.names.map(n => `<button type="button" class="chip" data-vname="${esc(n)}">${esc(n)}</button>`).join('')}</div>
        <button type="button" class="btn ghost" data-vname="">Olduğu gibi "${esc(name)}" ekle</button>`;
      openModal('varModal');
      return;
    }
    name = name.charAt(0).toLocaleUpperCase('tr-TR') + name.slice(1);
    const unit = $('#pUnit').value;
    const qtyBox = $('#pQty');
    const storageSel = $('#pStorage');
    const expInput = $('#pExpDate');
    const pkgSel = $('#pPkg');

    const catItem = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
    const locVal = storageSel ? storageSel.value : (catItem ? catItem.storage : guessStorage(name));
    const o = {
      unit,
      storage: (locVal === 'fridge' || locVal === 'pantry') ? locVal : 'pantry',
      locId: locVal,
      group: $('#pGroup') ? $('#pGroup').value : 'auto',
      expiryDate: expInput ? expInput.value : ''
    };
    if(unit !== 'seviye'){
      o.qty = parseFloat(qtyBox.value) || 1;
      o.full = o.qty;
    }else{
      o.qty = 4;
    }

    // Paket seçilmişse net ağırlık bilgisini al
    if(unit === 'paket' && pkgSel && !pkgSel.hidden && pkgSel.selectedOptions[0]){
      const opt = pkgSel.selectedOptions[0];
      if(opt.dataset.net){
        o.netWeight = parseFloat(opt.dataset.net) || 0;
        o.netUnit = opt.dataset.netunit || 'g';
      }
    }

    const added = addPantry(catItem && normIng(catItem.name) === normIng(name) ? catItem.name : name, o);
    $('#pName').value = '';
    if(expInput) expInput.value = '';
    if($('#pSuggest')) $('#pSuggest').hidden = true;
    $('#pName').focus();
    if(added){
      if(typeof recordProductUsage === "function") recordProductUsage(added.name);
      afterFridgeChange();
      toast(`${added.name} (${groupInfo(groupOf(added)).name} · ${locLabel(added.locId || added.storage)}) eklendi ✓`);
    }
  };

  $('#pAddBtn').addEventListener('click', addNew);
  $('#varBody').addEventListener('click', e => {
    const b = e.target.closest('button[data-vname]'); if(!b) return;
    const key = varietyKey($('#pName').value.trim());
    if(b.dataset.vname){
      $('#pName').value = b.dataset.vname;
      applyCatalogMetaToAddForm(findCatalogExact(b.dataset.vname) ? b.dataset.vname : (VARIETIES[key] || {}).base || b.dataset.vname);
    }
    closeModal('varModal'); skipVariety = true; addNew();
  });
  if($('#varClose')) $('#varClose').addEventListener('click', () => closeModal('varModal'));
  $('#pName').addEventListener('keydown', e => {
    if(e.key === 'Enter'){ e.preventDefault(); addNew(); }
    else if(e.key === 'Escape' && $('#pSuggest')) $('#pSuggest').hidden = true;
  });

  // Yazarken akıllı katalog önerisi ve birim/saklama alanı uyarlaması
  $('#pName').addEventListener('input', e => {
    const val = e.target.value;
    renderCatalogSuggestions(val);
    if(findCatalogExact(val)) applyCatalogMetaToAddForm(val);
  });

  if($('#pSuggest')){
    $('#pSuggest').addEventListener('click', e => {
      const item = e.target.closest('[data-psname]');
      if(!item) return;
      const selectedName = item.dataset.psname;
      $('#pName').value = selectedName;
      $('#pSuggest').hidden = true;
      applyCatalogMetaToAddForm(selectedName);
      $('#pQty').focus();
    });
  }

  $('#pUnit').addEventListener('change', e => {
    const u = e.target.value;
    const q = $('#pQty');
    q.hidden = u === 'seviye';
    q.value = (u === 'kg' || u === 'lt') ? 1 : (u === 'g' || u === 'ml') ? 500 : 1;
    const c = findCatalogExact($('#pName').value);
    const pkgSel = $('#pPkg');
    if(pkgSel){
      pkgSel.hidden = !(u === 'paket' && c && c.packages && c.packages.length);
    }
  });

  // Hızlı SKT butonları (+3g, +7g, +30g, Temizle)
  if($('#pQuickExp')){
    $('#pQuickExp').addEventListener('click', e => {
      const b = e.target.closest('[data-qdays]'); if(!b) return;
      const days = parseInt(b.dataset.qdays, 10);
      const inp = $('#pExpDate'); if(!inp) return;
      inp.value = days === 0 ? '' : addDaysToToday(days);
    });
  }

  // Buzdolabı / Kiler sekme geçişi
  if($('#storageTabs')){
    $('#storageTabs').addEventListener('click', e => {
      const b = e.target.closest('[data-sttab]'); if(!b) return;
      storageTab = b.dataset.sttab;
      $$('#storageTabs .chip').forEach(x => x.classList.toggle('on', x === b));
      renderPantry();
    });
  }

  // Durum filtreleri (Hepsi, Azalanlar, Bitenler, SKT Yaklaşanlar)
  $('#pFilter').addEventListener('click', e => {
    const b = e.target.closest('[data-pf]'); if(!b) return;
    pFilter = b.dataset.pf;
    $$('#pFilter .chip').forEach(x => x.classList.toggle('on', x === b));
    renderPantry();
  });

  // v25: kutular / liste ve sıralama
  if($('#pViewBar')) $('#pViewBar').addEventListener('click', e => {
    const v = e.target.closest('[data-pview]'), so = e.target.closest('[data-psort]');
    if(v){ pView = v.dataset.pview === 'list' ? 'list' : 'grid'; try{ localStorage.setItem('dnv_ui_pview', pView); }catch(_){} renderPantry(); }
    else if(so){ pSort = so.dataset.psort; renderPantry(); }
  });

  // Satır içi aksiyonlar (+, -, Sil, Detay/SKT, Dolap<->Kiler değiştir)
  $('#pantryList').addEventListener('click', e => {
    const t = e.target.closest('button'); if(!t) return;
    if(t.dataset.pinc){ changeQty(t.dataset.pinc, 1); afterFridgeChange(); }
    else if(t.dataset.pdec){ changeQty(t.dataset.pdec, -1); afterFridgeChange(); }
    else if(t.dataset.ptogloc){
      const updated = toggleItemStorage(t.dataset.ptogloc);
      if(updated){ afterFridgeChange(); toast(`${updated.name} → ${STORAGE_LABELS[updated.storage]} taşındı ✓`); }
    }
    else if(t.dataset.ptransfer){
      if(typeof openTransferModal === 'function') openTransferModal(t.dataset.ptransfer);
    }
    else if(t.dataset.pedit){
      openItemDetailModal(t.dataset.pedit);
    }
    else if(t.dataset.pdel){
      const p = pantry.find(x => x.id === t.dataset.pdel);
      if(p && confirm(`"${p.name}" mutfaktan silinsin mi?`)){ removePantry(p.id); afterFridgeChange(); }
    }
  });

  $('#quickAdd').addEventListener('click', e => {
    const b = e.target.closest('[data-qadd]'); if(!b) return;
    const qName = b.dataset.qadd;
    const c = findCatalogExact(qName);
    const added = addPantry(c ? c.name : qName, c ? { unit:c.unit, qty:c.qty, storage:c.storage, netWeight:c.netWeight, netUnit:c.netUnit } : {});
    if(added){ if(typeof recordProductUsage === "function") recordProductUsage(added.name); afterFridgeChange(); toast(`${added.name} (${STORAGE_LABELS[added.storage]}) eklendi ✓`); }
  });

  $('#fridgeClearBtn').addEventListener('click', () => {
    if(!pantry.length) return;
    if(!confirm('Mutfaktaki tüm ürünler silinsin mi? (Alışveriş listen korunur.)')) return;
    pantry = []; shop = shop.filter(s => !s.auto); savePantry(); saveShop(); syncFridge();
    afterFridgeChange(); toast('Mutfak stokları boşaltıldı.');
  });

  $('#goPantryBtn').addEventListener('click', () => { window.scrollTo({ top:0, behavior:'smooth' }); $('#pName').focus(); });
  $('#sOnlyCookable').addEventListener('change', renderFridgeRecipes);

  // Modal kapatıcılar
  ['dupModal', 'itemDetailModal'].forEach(mid => {
    const el = $('#' + mid);
    if(el) el.addEventListener('click', e => { if(e.target.id === mid) closeModal(mid); });
  });
  if($('#dupClose')) $('#dupClose').addEventListener('click', () => closeModal('dupModal'));
  if($('#itemDetailClose')) $('#itemDetailClose').addEventListener('click', () => closeModal('itemDetailModal'));

  renderFridge(); renderFridgeRecipes();
}

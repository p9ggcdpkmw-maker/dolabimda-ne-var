/* Menü oluşturma */
let currentMenu = { id:null, name:'', date:'', meal:'Kahvaltı', people:1, items:[] };
let pickFilter = { q:'', cat:'all' };

function startMenu(m){
  currentMenu = { id:null, name:'', date:today(), meal:'Kahvaltı', people:1, ...m, items:(m.items || []).map(i => ({ ...i })) };
  $('#mName').value = currentMenu.name;
  $('#mDate').value = currentMenu.date;
  $('#mMeal').value = currentMenu.meal;
  $('#mPeople').value = currentMenu.people;
  renderMenuItems();
}

function addToMenu(foodId){
  if(!getFood(foodId)) return;
  const ex = currentMenu.items.find(i => i.foodId === foodId);
  if(ex) ex.qty += 1; else currentMenu.items.push({ foodId, qty:1 });
  renderMenuItems();
}

function renderPickers(){
  const q = fold(pickFilter.q);
  const list = allFoods().filter(f =>
    (pickFilter.cat === 'all' || f.cat === pickFilter.cat) && (!q || fold(f.name).includes(q))
  ).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const wrap = $('#pickList');
  if(!list.length){ wrap.innerHTML = '<div class="empty">Sonuç yok.</div>'; return; }
  wrap.innerHTML = list.slice(0, 80).map(f => {
    const img = foodVisual(f);
    return `<div class="pick"><div class="mini">${img}</div>
      <div class="info"><b>${esc(f.name)}</b><small>${Math.round(f.cal)} kcal · ${money(f.price)}</small></div>
      <button type="button" class="add-btn" data-pickadd="${esc(f.id)}" title="Menüye ekle" aria-label="Menüye ekle">+</button></div>`;
  }).join('') + (list.length > 80 ? '<div class="muted center">İlk 80 sonuç gösteriliyor. Aramayı daraltın.</div>' : '');
}

const menuItemsValid = () => currentMenu.items.filter(i => getFood(i.foodId));

function menuTotalsFor(items){
  let cal = 0, price = 0;
  items.forEach(it => { const f = getFood(it.foodId); if(f){ cal += f.cal * it.qty; price += f.price * it.qty; } });
  return { cal, price };
}

function renderMenuItems(){
  const items = menuItemsValid();
  currentMenu.items = items;
  const wrap = $('#menuItems');
  wrap.innerHTML = items.length ? items.map((it, idx) => {
    const f = getFood(it.foodId);
    const img = foodVisual(f, false);
    return `<div class="menu-item"><div class="mini">${img}</div>
      <div class="info"><b>${esc(f.name)}</b><small>${esc(f.cat)} · ${Math.round(f.cal * it.qty)} kcal · ${money(f.price * it.qty)}</small></div>
      <button type="button" class="icon-btn" data-mrecipe="${esc(f.id)}" title="Tarifi gör" aria-label="Tarif">${uiIcon('book-open')}</button>
      <div class="qty"><button type="button" data-dec="${idx}" aria-label="Azalt">−</button>
        <input type="number" min="0.5" step="0.5" value="${it.qty}" data-qty="${idx}" aria-label="Adet">
        <button type="button" data-inc="${idx}" aria-label="Artır">+</button></div>
      <button type="button" class="icon-btn" data-remove="${idx}" title="Kaldır" aria-label="Kaldır">${uiIcon('x')}</button></div>`;
  }).join('') : '<div class="empty"><span class="big">' + uiIcon('clipboard-list') + '</span>Soldaki havuzdan tarif ekleyerek menünü oluştur.</div>';

  const t = menuTotalsFor(items);
  const people = Math.max(1, parseInt($('#mPeople').value) || 1);
  $('#tCal').textContent = Math.round(t.cal).toLocaleString('tr-TR');
  $('#tPrice').textContent = money(t.price);
  $('#tPer').textContent = money(t.price / people);
  $('#itemCount').textContent = items.length ? `${items.length} çeşit` : '';
}

function saveCurrentMenu(){
  const items = menuItemsValid();
  if(!items.length){ toast('Menü boş. Önce tarif ekle.'); return false; }
  const data = {
    id: currentMenu.id || uid(),
    name: $('#mName').value.trim() || 'İsimsiz Menü',
    date: $('#mDate').value || today(),
    meal: $('#mMeal').value,
    people: Math.max(1, parseInt($('#mPeople').value) || 1),
    items: items.map(i => ({ ...i })),
    updated: Date.now()
  };
  const idx = menus.findIndex(m => m.id === data.id);
  if(idx > -1) menus[idx] = data; else menus.unshift(data);
  currentMenu.id = data.id;
  saveMenus(); renderSaved();
  return true;
}

function renderSaved(){
  const wrap = $('#savedList');
  if(!menus.length){
    wrap.innerHTML = '<div class="empty" style="grid-column:1/-1"><span class="big">' + uiIcon('folder-archive') + '</span>Henüz kayıtlı menü yok. "Menü Oluştur" sekmesinden ilkini hazırla.</div>';
    return;
  }
  wrap.innerHTML = menus.map(m => {
    const t = menuTotalsFor(m.items || []);
    return `<div class="saved-card"><h3>${esc(m.name)}</h3>
      <div class="sub">${esc(fmtDate(m.date))} · ${esc(m.meal)} · ${m.people} kişi</div>
      <div class="meta"><span>${uiIcon('utensils')} <b>${(m.items || []).length}</b> çeşit</span><span>${uiIcon('flame')} <b>${Math.round(t.cal)}</b> kcal</span><span>${uiIcon('wallet')} <b>${money(t.price)}</b></span></div>
      <div class="card-actions">
        <button type="button" class="btn ghost sm" data-mopen="${esc(m.id)}">Aç</button>
        <button type="button" class="btn ghost sm" data-mprint="${esc(m.id)}">${uiIcon('printer')} Yazdır</button>
        <button type="button" class="btn danger sm" data-mdel="${esc(m.id)}">Sil</button></div></div>`;
  }).join('');
}

function initMenu(){
  $('#mDate').value = today();
  $('#pickList').addEventListener('click', e => {
    const b = e.target.closest('[data-pickadd]'); if(b) addToMenu(b.dataset.pickadd);
  });
  $('#pickSearch').addEventListener('input', debounce(e => { pickFilter.q = e.target.value; renderPickers(); }));
  $('#pickCat').addEventListener('change', e => { pickFilter.cat = e.target.value; renderPickers(); });

  $('#menuItems').addEventListener('click', e => {
    const t = e.target, q = a => t.closest(`[data-${a}]`);
    let b;
    if((b = q('mrecipe'))) openRecipe(b.dataset.mrecipe);
    else if((b = q('inc'))){ currentMenu.items[+b.dataset.inc].qty += 1; renderMenuItems(); }
    else if((b = q('dec'))){
      const it = currentMenu.items[+b.dataset.dec];
      it.qty = Math.max(0.5, Math.round((it.qty - 1) * 2) / 2); renderMenuItems();
    }
    else if((b = q('remove'))){ currentMenu.items.splice(+b.dataset.remove, 1); renderMenuItems(); }
  });
  $('#menuItems').addEventListener('change', e => {
    const i = e.target.dataset.qty; if(i === undefined) return;
    currentMenu.items[+i].qty = Math.max(0.5, parseFloat(e.target.value) || 1); renderMenuItems();
  });
  $('#mPeople').addEventListener('input', renderMenuItems);
  $('#saveMenuBtn').addEventListener('click', () => { if(saveCurrentMenu()) toast('Menü kaydedildi ✓'); });
  $('#shopBtn').addEventListener('click', () => openShoppingFor(menuItemsValid()));
  $('#clearMenuBtn').addEventListener('click', () => {
    if(!currentMenu.items.length) return;
    if(!confirm('Menü içeriği temizlensin mi?')) return;
    startMenu({}); toast('Menü temizlendi.');
  });
  $('#printBtn').addEventListener('click', () => {
    const items = menuItemsValid();
    if(!items.length){ toast('Yazdırmak için menüye tarif ekle.'); return; }
    printMenu(currentMenuSnapshot(items), $('#printRecipes').checked);
  });

  $('#savedList').addEventListener('click', e => {
    const o = e.target.closest('[data-mopen]'), p = e.target.closest('[data-mprint]'), d = e.target.closest('[data-mdel]');
    if(o){ const m = menus.find(x => x.id === o.dataset.mopen); if(m){ startMenu(m); currentMenu.id = m.id; switchTab('menu'); } }
    if(p){ const m = menus.find(x => x.id === p.dataset.mprint); if(m) printMenu(m, $('#printRecipes').checked); }
    if(d && confirm('Bu menü silinsin mi?')){
      menus = menus.filter(m => m.id !== d.dataset.mdel); saveMenus(); renderSaved(); toast('Menü silindi.');
    }
  });
  renderPickers(); renderMenuItems(); renderSaved();
}

function currentMenuSnapshot(items){
  return {
    name: $('#mName').value.trim() || 'İsimsiz Menü', date: $('#mDate').value || today(),
    meal: $('#mMeal').value, people: Math.max(1, parseInt($('#mPeople').value) || 1), items
  };
}

/* ---------- Alışveriş listesi ---------- */
function buildShoppingList(items){
  const need = new Map();
  items.forEach(it => {
    const f = getFood(it.foodId); if(!f) return;
    const k = it.qty || 1;
    f.ingredients.forEach(ing => {
      if(isPantry(ing.name)) return;
      const chk = typeof checkIngredientSufficiency === 'function'
        ? checkIngredientSufficiency(ing, k)
        : { status: ingAvailable(ing.name, fridge) ? 'ok' : 'miss' };
      if(chk.status === 'ok') return;
      const key = normIng(ing.name);
      const disp = chk.status === 'partial' ? `${ing.name} (${chk.deficitLabel})` : ing.name;
      if(!need.has(key)) need.set(key, { display: disp, rawName: ing.name, dishes:[] });
      need.get(key).dishes.push(f.name);
    });
  });
  return [...need.values()].sort((a, b) => a.display.localeCompare(b.display, 'tr'));
}

function openShoppingFor(items){
  if(!items.length){ toast('Alışveriş listesi için tarif ekle.'); return; }
  const miss = buildShoppingList(items);
  $('#shopBody').innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">${uiIcon('shopping-cart')} Alışveriş Listesi</h2>
    <div class="muted" style="margin-bottom:18px">${fridge.length
      ? `Kilerdeki ${fridge.length} ürünle karşılaştırıldı. `
      : 'Kilere ürün eklemediğin için tüm malzemeler listelendi. '}
      ${miss.length ? `${miss.length} malzeme gerekli.` : 'Hiçbir malzeme eksik değil! ' + uiIcon('party-popper')}</div>
    ${miss.length ? `<div class="shop-group"><h4>Alınacaklar</h4><ul>${miss.map(m =>
      `<li><span>${esc(m.display)}</span><small>${esc([...new Set(m.dishes)].join(', '))}</small></li>`).join('')}</ul></div>`
      : '<div class="empty"><span class="big">' + uiIcon('circle-check') + '</span>Her şey hazır.</div>'}
    <div class="recipe-actions">
      ${miss.length ? '<button type="button" class="btn sm" id="shopSave">' + uiIcon('circle-check') + ' Alışveriş listeme ekle</button><button type="button" class="btn ghost sm" id="shopPrint">' + uiIcon('printer') + ' Yazdır</button><button type="button" class="btn ghost sm" id="shopCopy">' + uiIcon('clipboard-list') + ' Kopyala</button>' : ''}
    </div>`;
  openModal('shopModal');
  if(!miss.length) return;
  $('#shopSave').onclick = () => {
    let n = 0;
    miss.forEach(x => { if(addShop(x.rawName || x.display)) n++; });
    renderShop();
    closeModal('shopModal');
    toast(n ? `${n} ürün alışveriş listene eklendi ✓` : 'Hepsi zaten listede.');
  };
  $('#shopPrint').onclick = () => printShoppingList(miss);
  $('#shopCopy').onclick = () => {
    const txt = miss.map(m => '• ' + m.display).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(
      () => toast('Liste kopyalandı ✓'), () => toast('Kopyalanamadı.'));
  };
}

/* Tarif penceresi */
let openId = null;
let openServings = 1;

function ingListHTML(f, k){
  return f.ingredients.map(i => {
    const amt = scaleAmount(i.amount, k);
    if(!fridge.length){
      return `<li><b>${esc(i.name)}</b>${amt ? ` <span class="ing-amt">— ${esc(amt)}</span>` : ''}</li>`;
    }
    const chk = typeof checkIngredientSufficiency === 'function'
      ? checkIngredientSufficiency(i, k)
      : { status: ingAvailable(i.name, fridge) ? 'ok' : 'miss' };
    const mark = uiIcon(chk.status === 'ok' ? 'circle-check' : chk.status === 'partial' ? 'triangle-alert' : 'shopping-cart', 'ing-mark ' + chk.status) + ' ';
    const subNote = chk.status === 'partial'
      ? ` <small style="color:var(--amber);font-weight:700">(${esc(chk.haveText)} · ${esc(chk.deficitLabel)})</small>`
      : '';
    return `<li>${mark}<b>${esc(i.name)}</b>${amt ? ` <span class="ing-amt">— ${esc(amt)}</span>` : ''}${subNote}</li>`;
  }).join('');
}

function openRecipe(id){
  const f = getFood(id); if(!f) return;
  openId = id; openServings = f.servings;
  const mine = typeof myPhotoFor === 'function' ? myPhotoFor(f.id) : '';
  const img = (mine || f.photo) ? `<div class="recipe-photo">${foodVisual(f, false)}</div>`
                      : `<div class="recipe-photo-placeholder">${foodPlaceholder(f.cat)}</div>`;
  const isFav = favs.has(f.id);
  const hasMissing = fridge.length && f.ingredients.some(i => (typeof checkIngredientSufficiency === 'function' ? checkIngredientSufficiency(i, 1).status !== 'ok' : !ingAvailable(i.name, fridge)));

  $('#recipeBody').innerHTML = `
    <div class="recipe-header">
      ${img}
      <div class="recipe-header-info">
        <span class="badge">${esc(f.cat)}</span> <span class="badge">${esc(f.cuisine)}</span>
        <h2>${esc(f.name)}</h2>
        <div class="recipe-tags">${f.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        ${f.source ? `<div class="muted" style="margin-top:8px">Kaynak: ${esc(f.source)}</div>` : ''}
        ${mine ? `<div class="muted photo-credit">Fotoğraf: ${myPhotoIsMine(f.id) ? 'senin fotoğrafın' : 'mutfaktaki bir üyenin fotoğrafı'}</div>` : f.photo && f.photoCredit ? `<div class="muted photo-credit">Fotoğraf: ${f.photoPage ? `<a href="${esc(f.photoPage)}" target="_blank" rel="noopener noreferrer">${esc(f.photoCredit)}</a>` : esc(f.photoCredit)}</div>` : ''}
        ${typeof myPhotoControlsHTML === 'function' ? myPhotoControlsHTML(f) : ''}
      </div>
    </div>
    <div class="recipe-meta-grid">
      <div><span>Hazırlık</span><b>${fmtTime(f.prepTime)}</b></div>
      <div><span>Pişirme</span><b>${fmtTime(f.cookTime)}</b></div>
      <div><span>Toplam</span><b>${fmtTime(totalTime(f))}</b></div>
      <div><span>Zorluk</span><b>${esc(f.difficulty)}</b></div>
      <div><span>Kalori</span><b>${Math.round(f.cal)} kcal</b></div>
      <div><span>Fiyat</span><b>${money(f.price)}</b></div>
    </div>
    <div class="recipe-section">
      <h3>${uiIcon('list')} Malzemeler</h3>
      <div class="servings-ctl">
        <span class="muted">Porsiyon:</span>
        <div class="qty">
          <button type="button" id="srvDec" aria-label="Azalt">−</button>
          <input type="number" id="srvInput" min="1" max="99" value="${openServings}">
          <button type="button" id="srvInc" aria-label="Artır">+</button>
        </div>
      </div>
      ${f.ingredients.length ? `<ul id="ingList">${ingListHTML(f, 1)}</ul>` : '<p class="muted">Malzeme listesi girilmemiş.</p>'}
      ${fridge.length ? '<p class="muted" style="margin-top:8px">' + uiIcon('circle-check') + ' yeterli miktarda var · ' + uiIcon('triangle-alert') + ' miktarı yetersiz · ' + uiIcon('shopping-cart') + ' eksik</p>' : ''}
    </div>
    <div class="recipe-section">
      <h3>${uiIcon('chef-hat')} Yapılışı</h3>
      ${f.steps.length ? `<ol>${f.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : '<p class="muted">Bu tarif için adım eklenmemiş.</p>'}
    </div>
    ${f.tip ? `<div class="recipe-tip"><b>${uiIcon('lightbulb')} Püf noktası:</b> ${esc(f.tip)}</div>` : ''}
    <div class="recipe-actions">
      <button type="button" class="btn sm" id="rmCook">${uiIcon('cooking-pot')} Yemek yaptım</button>
      <button type="button" class="btn sm" id="rmAdd">${uiIcon('plus')} Menüye Ekle</button>
      <button type="button" class="btn ghost sm" id="rmFav">${uiIcon('star')} ${isFav ? 'Favoride' : 'Favori'}</button>
      <button type="button" class="btn ghost sm" id="rmPrint">${uiIcon('printer')} Yazdır</button>
      <button type="button" class="btn ghost sm" id="rmEdit">${f.user ? uiIcon('pencil') + ' Düzenle' : uiIcon('notebook-pen') + ' Kopyala ve düzenle'}</button>
      ${hasMissing ? '<button type="button" class="btn ghost sm" id="rmShop">' + uiIcon('shopping-cart') + ' Eksikleri listele</button>' : ''}
      ${f.user ? '<button type="button" class="btn danger sm" id="rmDel">' + uiIcon('trash-2') + ' Sil</button>' : ''}
    </div>`;
  openModal('recipeModal');
  bindRecipeModal(f);
}

function bindRecipeModal(f){
  const setSrv = n => {
    openServings = Math.min(99, Math.max(1, Math.round(n) || 1));
    $('#srvInput').value = openServings;
    const l = $('#ingList'); if(l) l.innerHTML = ingListHTML(f, openServings / f.servings);
  };
  $('#srvDec').onclick = () => setSrv(openServings - 1);
  $('#srvInc').onclick = () => setSrv(openServings + 1);
  $('#srvInput').onchange = e => setSrv(parseFloat(e.target.value));

  $('#rmCook').onclick = () => { closeModal('recipeModal'); openCook(f.id, openServings); };
  $('#rmAdd').onclick = () => { addToMenu(f.id); toast('Menüye eklendi ✓'); };
  $('#rmFav').onclick = () => {
    const on = toggleFav(f.id);
    $('#rmFav').innerHTML = uiIcon('star') + (on ? ' Favoride' : ' Favori');
    refreshLists();
  };
  $('#rmPrint').onclick = () => printRecipe(f, openServings);
  $('#rmEdit').onclick = () => { closeModal('recipeModal'); editFood(f.id); };
  const shopBtn = $('#rmShop');
  if(shopBtn) shopBtn.onclick = () => { closeModal('recipeModal'); openShoppingFor([{ foodId:f.id, qty:1 }]); };
  const del = $('#rmDel');
  if(del) del.onclick = () => deleteFood(f.id);
  if(typeof bindMyPhotoControls === 'function') bindMyPhotoControls(f);
}

function initRecipeModal(){
  $('#recipeClose').addEventListener('click', () => closeModal('recipeModal'));
  $('#recipeModal').addEventListener('click', e => { if(e.target.id === 'recipeModal') closeModal('recipeModal'); });
}

/* Alışveriş listesi ekranı */
function shopText(){
  const open = shop.filter(s => !s.done);
  return 'Alışveriş listem:\n' + open.map(s => '• ' + s.name).join('\n');
}

function renderShop(){
  const box = $('#shopList'); if(!box) return;
  const open = shop.filter(s => !s.done).length;
  const badge = $('#shopBadge');
  badge.textContent = open; badge.hidden = !open;
  $('#shopCount').textContent = shop.length ? `${open} alınacak · ${shop.length - open} işaretli` : '';
  if(!shop.length){
    box.innerHTML = '<div class="empty"><span class="big">' + uiIcon('shopping-cart') + '</span>Liste boş. Kilerde bir ürün bitince burada kendiliğinden görünür.</div>';
    return;
  }
  // v25 düzeni: üstte ilerleme, reyonlara (kategorilere) göre alınacaklar, alınanlar en altta "Sepette"
  const row = s => `<label class="s-row ${s.done ? 'done' : ''}">
        <input type="checkbox" data-sdone="${s.id}" ${s.done ? 'checked' : ''}>
        <span class="p-tile sm" data-cat="${esc(s.cat || 'Diğer')}" aria-hidden="true">${pantryIcon(s.cat)}</span>
        <span class="s-name">${esc(s.name)}${s.auto ? `<small class="s-tag">${esc(s.reason)}</small>` : ''}</span>
        <button type="button" class="p-more" data-sdel="${s.id}" aria-label="Listeden sil">${uiIcon('x')}</button>
      </label>`;
  const todo = shop.filter(s => !s.done), done = shop.filter(s => s.done);
  const auto = todo.filter(s => s.auto).length;
  const cats = [...PANTRY_CATS, ...[...new Set(todo.map(s => s.cat))].filter(c => !PANTRY_CATS.includes(c))];
  const aisles = cats.map(c => {
    const items = todo.filter(s => (s.cat || 'Diğer') === c || (!s.cat && c === 'Diğer')); if(!items.length) return '';
    return `<div class="p-group"><h4>${pantryIcon(c)} ${esc(c)} <small>${items.length}</small></h4>${items.map(row).join('')}</div>`;
  }).join('');
  const pct = Math.round(done.length / shop.length * 100);
  box.innerHTML = `
    <div class="sl-head">
      <div><b>${todo.length}</b> alınacak · <b>${done.length}</b> sepette</div>
      <div class="sl-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Alışveriş ilerlemesi"><i style="width:${pct}%"></i></div>
    </div>
    ${auto ? `<div class="sl-auto">Biten ya da azalan ${auto} ürün listeye kendiliğinden eklendi.</div>` : ''}
    ${aisles || '<div class="empty"><span class="big">' + uiIcon('circle-check') + '</span>Hepsi sepette.</div>'}
    ${done.length ? `<div class="p-group sl-done"><h4>${uiIcon('shopping-basket')} Sepette <small>${done.length}</small></h4>${done.map(row).join('')}</div>` : ''}`;
  const buy = $('#shopBuyAll');
  if(buy) buy.innerHTML = uiIcon('circle-check') + (done.length ? ` Alışverişi bitir: ${done.length} ürünü stoğa ekle` : ' İşaretlileri stoğa ekle');
}

function initShop(){
  const add = () => {
    const inp = $('#sName');
    if(addShop(inp.value)){ renderShop(); }
    inp.value = ''; inp.focus();
  };
  $('#sAddBtn').addEventListener('click', add);
  $('#sName').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); add(); } });
  $('#shopList').addEventListener('change', e => {
    const c = e.target.closest('[data-sdone]'); if(!c) return;
    toggleShopDone(c.dataset.sdone); renderShop();
  });
  $('#shopList').addEventListener('click', e => {
    const b = e.target.closest('[data-sdel]'); if(!b) return;
    e.preventDefault(); removeShop(b.dataset.sdel); renderShop();
  });
  $('#shopBuyAll').addEventListener('click', () => {
    const n = shop.filter(s => s.done).length;
    if(!n){ toast('Önce aldıklarını işaretle.'); return; }
    buyAllDone(); afterFridgeChange(); toast(`${n} ürün kilere eklendi ✓`);
  });
  $('#shopCopyBtn').addEventListener('click', () => {
    if(!shop.some(s => !s.done)){ toast('Alınacak ürün yok.'); return; }
    (navigator.clipboard ? navigator.clipboard.writeText(shopText()) : Promise.reject()).then(
      () => toast('Liste kopyalandı ✓'), () => toast('Kopyalanamadı.'));
  });
  $('#shopShareBtn').addEventListener('click', async () => {
    if(!shop.some(s => !s.done)){ toast('Alınacak ürün yok.'); return; }
    if(navigator.share){ try{ await navigator.share({ title:'Alışveriş listem', text:shopText() }); }catch(e){} }
    else toast('Bu cihazda paylaşma yok. Kopyala düğmesini kullan.');
  });
  $('#shopPrintBtn').addEventListener('click', () => {
    const open = shop.filter(s => !s.done);
    if(!open.length){ toast('Alınacak ürün yok.'); return; }
    printShoppingList(open.map(s => ({ display:s.name, dishes:s.auto ? [s.reason] : [] })));
  });
  renderShop();
}

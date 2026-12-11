/* v22: Toplu SKT girişi — tarihi boş yemek partilerini tek listede göster, doldurulanları kaydet.
 * Fişten eklenen ürünlerde SKT yoktur; burada kullanıcı sonradan girer. Tarih UYDURULMAZ, boş bırakılan satır olduğu gibi kalır. */
function missingExpiryRows(){
  const rows = [];
  pantry.forEach(p => {
    if(!isFoodItem(p) || p.dateType === 'NONE' || p.qty <= 0) return;
    (p.batches || []).forEach(b => { if(b.qty > 0 && !b.expiryDate) rows.push({ p, b }); });
  });
  return rows;
}
function openBulkExp(){
  const rows = missingExpiryRows();
  $('#bulkExpBody').innerHTML = `<h2>${uiIcon('calendar')} Toplu SKT Girişi</h2>` + (rows.length
    ? `<p class="muted">Tarihini bildiklerini doldur, bilmediklerini boş bırak. Boş satırlar tarihsiz kalır.</p>
       <div class="bulk-list">${rows.map(({ p, b }) => `<label class="bulk-row"><span>${esc(p.name)} <small class="muted">${esc(String(b.qty))} ${esc(p.unit)}</small></span>
         <input type="date" data-bp="${esc(p.id)}" data-bb="${esc(b.id)}" aria-label="${esc(p.name)} SKT"></label>`).join('')}</div>
       <button type="button" class="btn" id="bulkExpSave">Kaydet</button>`
    : '<p>Tarihi eksik ürün yok ' + uiIcon('party-popper') + '</p>');
  openModal('bulkExpModal');
}
function saveBulkExp(){
  let n = 0;
  document.querySelectorAll('#bulkExpBody input[data-bp]').forEach(i => {
    if(!i.value) return;
    updateBatch(i.dataset.bp, i.dataset.bb, { expiryDate: i.value, dateType: 'SKT' }); n++;
  });
  closeModal('bulkExpModal');
  if(typeof refreshPantryViews === 'function') refreshPantryViews();
  renderGroupTabs();
  toast(n ? `${n} ürünün SKT'si kaydedildi ✓` : 'Hiç tarih girilmedi.');
}
function initBulkExp(){
  document.addEventListener('click', e => {
    const t = e.target.closest('button'); if(!t) return;
    if(t.id === 'jumpAddBtn'){ const n = $('#pName'); n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.focus(); }
    else if(t.id === 'bulkExpBtn') openBulkExp();
    else if(t.id === 'bulkExpSave') saveBulkExp();
  });
  if($('#bulkExpClose')) $('#bulkExpClose').addEventListener('click', () => closeModal('bulkExpModal'));
}

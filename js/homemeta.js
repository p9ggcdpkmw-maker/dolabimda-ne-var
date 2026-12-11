/* v22 F3: ev kategorisi (group) ve konum (locId) yardımcıları + "Kategori & Konumlar" yönetimi.
 * Veri: ürünün group/locId alanları ve homeMeta (kullanıcı kategorileri/konumları). Yerleşikler DNVCore'dadır, silinemez. */
/* Hazır kategorilerde simge çizilir; kullanıcının kendi eklediği kategoride kendi yazdığı simge kalır */
const GROUP_ICON = { mutfak:'utensils', temizlik:'spray-can', banyo:'bath', kisisel:'hand-heart', evcil:'paw-print', diger:'package' };
const groupIcon = g => GROUP_ICON[g.id] ? uiIcon(GROUP_ICON[g.id]) : (g.icon && g.icon !== '📦' ? esc(g.icon) : uiIcon('package'));
const allGroups = () => DNVCore.BUILTIN_GROUPS.concat(homeMeta.groups);
const allLocs = () => DNVCore.BUILTIN_LOCS.concat(homeMeta.locations);
const groupOf = p => (p && p.group) || 'mutfak';
const groupInfo = id => allGroups().find(g => g.id === id) || { id, name: id === 'mutfak' ? 'Mutfak' : 'Diğer', icon: '📦' };
const locLabel = id => { const l = allLocs().find(x => x.id === id); return l ? l.name : (id || ''); };
const isFoodItem = p => groupOf(p) === 'mutfak';
/* Özet ekranındaki kategori kutusu. Simge HTML olarak girer; esc() ile sarılmamalı (yoksa SVG kodu yazı olarak görünür). */
function homeCatTileHtml(c, n){
  const isGroup = c.startsWith('g:');
  const name = isGroup ? groupInfo(c.slice(2)).name : c;
  const icon = isGroup ? groupIcon(groupInfo(c.slice(2))) : pantryIcon(c);
  return `
      <button type="button" class="hv-cat" data-cat="${esc(c)}" data-go-cat="${esc(c)}">
        <span class="p-tile lg" data-cat="${esc(isGroup ? 'Diğer' : c)}" aria-hidden="true">${icon}</span>
        <b>${esc(name)}</b><span class="hv-count">${n}</span>
      </button>`;
}
/* Tarif eşleşmesi yalnızca mutfak ürünlerini görür (temizlik ürünü "tuz" gibi eşleşmesin) */
const fridgeNames = list => list.filter(p => p.qty > 0 && isFoodItem(p)).map(p => p.name);

/* Ürün adından ev kategorisi ÖNERİSİ (kural tabanlı, cihaz üstünde). Eşleşmezse 'mutfak'. Kullanıcı değiştirebilir. */
const GROUP_WORDS = {
  temizlik: ['deterjan', 'bulasik', 'camasir', 'yumusatici', 'camasir suyu', 'yuzey temizleyici', 'cam silme', 'cam temizleyici', 'sunger', 'cop poseti', 'cop torbasi', 'temizlik', 'kirec', 'lavabo acici', 'tablet', 'oda spreyi', 'bulasik tableti', 'jelatin yok'],
  banyo: ['tuvalet kagidi', 'kagit havlu', 'pecete', 'dus jeli', 'sabun', 'sivi sabun', 'el sabunu', 'banyo', 'tuvalet fircasi'],
  kisisel: ['sampuan', 'sac kremi', 'dis macunu', 'dis fircasi', 'deodorant', 'el kremi', 'yuz kremi', 'nemlendirici', 'tiras', 'islak mendil', 'parfum', 'kolonya', 'makyaj', 'ped', 'tarak', 'dis ipi'],
  evcil: ['kedi mamasi', 'kopek mamasi', 'kedi kumu', 'kus yemi', 'kopek odulu', 'kedi odulu', 'mama kabi', 'evcil']
};
function guessGroup(name){
  const f = ' ' + DNVCore.fold(name).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const hit = (kw) => kw.includes(' ') ? f.includes(' ' + kw) : new RegExp(' ' + kw + '[a-z]{0,4} ').test(f);
  for(const g of ['evcil', 'temizlik', 'banyo', 'kisisel']){
    if(GROUP_WORDS[g].some(hit)) return g;
  }
  return 'mutfak';
}

/* ---------- Seçiciler ---------- */
let groupTab = 'all';
function fillGroupLocSelects(){
  const gs = $('#pGroup');
  if(gs){
    const cur = gs.value || 'auto';
    gs.innerHTML = '<option value="auto">Kategori: Otomatik</option>' + allGroups().map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
    gs.value = [...gs.options].some(o => o.value === cur) ? cur : 'auto';
  }
  const ls = $('#pStorage');
  if(ls){
    const cur = ls.value;
    ls.innerHTML = allLocs().map(l => `<option value="${esc(l.id)}">${esc(locLabel(l.id))}</option>`).join('');
    if([...ls.options].some(o => o.value === cur)) ls.value = cur;
  }
}
function renderGroupTabs(){
  const box = $('#groupTabs'); if(!box) return;
  const counts = {}; pantry.forEach(p => { const g = groupOf(p); counts[g] = (counts[g] || 0) + 1; });
  if(groupTab !== 'all' && !allGroups().some(g => g.id === groupTab)) groupTab = 'all';
  const tabs = [{ id: 'all', ico: uiIcon('house'), name: 'Tüm Ürünler', n: pantry.length }]
    .concat(allGroups().filter(g => counts[g.id] || g.id === 'mutfak' || homeMeta.groups.some(u => u.id === g.id)).map(g => ({ id: g.id, ico: groupIcon(g), name: g.name, n: counts[g.id] || 0 })));
  box.innerHTML = tabs.map(t => `<button type="button" class="chip ${groupTab === t.id ? 'on' : ''}" data-gtab="${esc(t.id)}">${t.ico} ${esc(t.name)} <small>${t.n}</small></button>`).join('')
    + (typeof missingExpiryRows === 'function' && missingExpiryRows().length ? `<button type="button" class="chip" id="bulkExpBtn">${uiIcon('calendar')} SKT eksik <small>${missingExpiryRows().length}</small></button>` : '')
    + '<button type="button" class="chip" id="metaBtn" title="Kategori ve konumları düzenle">' + uiIcon('settings') + ' Kategori &amp; Konumlar</button>';
}

/* ---------- Yönetim penceresi ---------- */
function openMetaModal(){
  const row = (kind, o, locked) => `<div class="meta-row" data-kind="${kind}" data-id="${esc(o.id)}">
      ${kind === 'g' ? `<span class="meta-ico">${groupIcon(o)}</span>` : `<span class="meta-ico">${uiIcon('map-pin')}</span>`}
      <input value="${esc(o.name)}" maxlength="40" aria-label="Ad" ${locked ? 'disabled' : `data-mname="${esc(o.id)}"`}>
      ${locked ? '<span class="muted">yerleşik</span>' : `<button type="button" class="btn danger sm" data-mdel="${esc(o.id)}" data-mkind="${kind}">Sil</button>`}</div>`;
  $('#metaBody').innerHTML = `
    <h2>${uiIcon('settings')} Kategoriler &amp; Konumlar</h2>
    <p class="muted">Yerleşik olanlar silinemez. Sildiğin kategorideki ürünler "Diğer"e, konumdaki ürünler Kiler/Buzdolabı'na taşınır; hiçbir ürün silinmez.</p>
    <h3 class="meta-h">Kategoriler</h3>
    ${DNVCore.BUILTIN_GROUPS.map(g => row('g', g, true)).join('')}${homeMeta.groups.map(g => row('g', g, false)).join('')}
    <div class="add-row"><input id="mgName" maxlength="40" placeholder="Yeni kategori (örn. Garaj)"><input id="mgIcon" maxlength="2" placeholder="Simge" style="max-width:70px" aria-label="Simge (isteğe bağlı)"><button type="button" class="btn sm" id="mgAdd">Ekle</button></div>
    <h3 class="meta-h">Konumlar</h3>
    ${DNVCore.BUILTIN_LOCS.map(l => row('l', l, true)).join('')}${homeMeta.locations.map(l => row('l', l, false)).join('')}
    <div class="add-row"><input id="mlName" maxlength="40" placeholder="Yeni konum (örn. Üst dolap)"><button type="button" class="btn sm" id="mlAdd">Ekle</button></div>`;
  openModal('metaModal');
}
function afterMetaChange(){
  saveHomeMeta(); fillGroupLocSelects(); renderGroupTabs();
  if(typeof refreshPantryViews === 'function') refreshPantryViews();
  openMetaModal();
}
function initHomeMeta(){
  if(typeof initBulkExp === 'function') initBulkExp();
  if(typeof loadPrices === 'function') loadPrices();
  fillGroupLocSelects(); renderGroupTabs();
  document.addEventListener('click', e => {
    const t = e.target.closest('button'); if(!t) return;
    if(t.dataset.gtab){ groupTab = t.dataset.gtab; renderPantry(); return; }
    if(t.id === 'metaBtn'){ openMetaModal(); return; }
    if(t.id === 'mgAdd'){
      const name = $('#mgName').value.trim(); if(!name) return;
      if(homeMeta.groups.length >= 30){ toast('En fazla 30 özel kategori eklenebilir.'); return; }
      if(allGroups().some(g => DNVCore.normKey(g.name) === DNVCore.normKey(name))){ toast('Bu adla bir kategori var.'); return; }
      homeMeta.groups.push({ id: 'c-' + uid(), name: name.slice(0, 40), icon: $('#mgIcon').value.trim().slice(0, 8) });
      afterMetaChange(); return;
    }
    if(t.id === 'mlAdd'){
      const name = $('#mlName').value.trim(); if(!name) return;
      if(homeMeta.locations.length >= 50){ toast('En fazla 50 özel konum eklenebilir.'); return; }
      if(allLocs().some(l => DNVCore.normKey(l.name) === DNVCore.normKey(name))){ toast('Bu adla bir konum var.'); return; }
      homeMeta.locations.push({ id: 'l-' + uid(), name: name.slice(0, 40), groupHint: '' });
      afterMetaChange(); return;
    }
    if(t.dataset.mdel){
      const isG = t.dataset.mkind === 'g', id = t.dataset.mdel;
      const n = pantry.filter(p => isG ? groupOf(p) === id : p.locId === id).length;
      if(!confirm(`${n} ürün ${isG ? '"Diğer" kategorisine' : 'Kiler/Buzdolabı konumuna'} taşınacak. Silinsin mi?`)) return;
      if(isG){ pantry.forEach(p => { if(p.group === id) p.group = 'diger'; }); homeMeta.groups = homeMeta.groups.filter(g => g.id !== id); if(groupTab === id) groupTab = 'all'; }
      else{ pantry.forEach(p => { if(p.locId === id) p.locId = p.storage; }); homeMeta.locations = homeMeta.locations.filter(l => l.id !== id); }
      savePantry(); afterMetaChange();
    }
  });
  document.addEventListener('change', e => {
    const i = e.target.closest('[data-mname]'); if(!i) return;
    const kind = i.closest('.meta-row').dataset.kind, id = i.dataset.mname, name = i.value.trim().slice(0, 40);
    if(!name) return;
    const o = (kind === 'g' ? homeMeta.groups : homeMeta.locations).find(x => x.id === id);
    if(o){ o.name = name; saveHomeMeta(); fillGroupLocSelects(); renderGroupTabs(); if(typeof refreshPantryViews === 'function') refreshPantryViews(); }
  });
  if($('#metaClose')) $('#metaClose').addEventListener('click', () => closeModal('metaModal'));
}

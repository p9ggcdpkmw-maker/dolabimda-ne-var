/* İsraf takibi: ürün ya da parti silinirken "Tükettim / Çöpe gitti / Yanlış kayıt" diye sorulur; çöpe gidenler aylık özetlenir.
 * Nereden kayıt düşer:
 *  - Envanterdeki sil düğmesi (data-pdel): onay penceresi yerine üç seçenekli küçük pencere açılır.
 *  - Ürün detayındaki "Partiyi Sil" (data-bdel): aynı pencere, yalnız o parti silinir.
 *  - Özet ekranındaki "Attım" (ikinci dokunuş): silinen parti çöpe gitti olarak kaydedilir (mevcut silme aynen çalışır).
 * Tutar tahmini: o ürünün fiş fiyat geçmişindeki son birim fiyatı (js/prices.js) × atılan miktar. Fiyat ya da birim uymazsa tutar boş kalır.
 * Saklama: bu cihaz + aktif mutfak (dnv_waste), sunucuya eşitlenmez (fiyat geçmişiyle aynı); ortak mutfakta herkes kendi kaydını görür. */
(function(){
  'use strict';
  const KEY = 'dnv_waste', MAX = 600;
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const tl = v => '₺' + (Math.round(v * 100) / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const monthKey = d => String(d || '').slice(0, 7);
  function shiftMonth(k, n){
    const d = new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 + n, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }

  function readLog(){
    const raw = store.read(kitchenScopedKey(KEY), []);
    return (Array.isArray(raw) ? raw : []).filter(e => e && /^\d{4}-\d{2}-\d{2}$/.test(e.d) && e.name && (e.kind === 'waste' || e.kind === 'used'));
  }
  function writeLog(list){ store.write(kitchenScopedKey(KEY), list.slice(-MAX)); }

  /* Miktarı fiyat defterinin birimine çevirip tahmini tutar (bilinmiyorsa 0) */
  function estimateValue(name, qty, unit, netWeight, netUnit){
    if(typeof priceTrend !== 'function' || !(qty > 0)) return 0;
    const t = priceTrend(name); if(!t) return 0;
    const per = t.last.per, v = t.last.v;
    let amt = null;
    if(unit === 'kg' && per === 'kg') amt = qty;
    else if(unit === 'g' && per === 'kg') amt = qty / 1000;
    else if(unit === 'lt' && per === 'lt') amt = qty;
    else if(unit === 'ml' && per === 'lt') amt = qty / 1000;
    else if(unit === 'adet' && per === 'adet') amt = qty;
    else if(unit === 'paket' && netWeight > 0 && (per === 'kg' || per === 'lt')) amt = qty * netWeight / 1000;
    else if(unit === 'paket' && per === 'adet') amt = qty;
    return amt === null ? 0 : Math.round(amt * v * 100) / 100;
  }

  function record(p, qty, kind, batch){
    if(!p || !(qty > 0)) return;
    const nw = (batch && batch.netWeight) || p.netWeight || 0, nu = (batch && batch.netUnit) || p.netUnit || 'g';
    const list = readLog();
    list.push({ d: today(), name: p.name, cat: p.cat || '', qty: Math.round(qty * 1000) / 1000, unit: p.unit, kind,
      value: kind === 'waste' ? estimateValue(p.name, qty, p.unit, nw, nu) : 0,
      expired: !!(batch && batch.expiryDate && expiryStatus(batch.expiryDate).state === 'expired') });
    writeLog(list);
    render();
  }

  /* ---------- Sebep penceresi ---------- */
  let pending = null;   // { itemId, batchId|null }
  function ensureModal(){
    let m = document.getElementById('wasteAskModal'); if(m) return m;
    m = document.createElement('div'); m.className = 'modal'; m.id = 'wasteAskModal';
    m.innerHTML = '<div class="modal-content wa-box"><button type="button" class="modal-close" data-wa="cancel" aria-label="Kapat">✕</button><div id="wasteAskBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if(e.target === m){ closeModal('wasteAskModal'); pending = null; return; }
      const b = e.target.closest('[data-wa]'); if(!b) return;
      const act = b.dataset.wa;
      closeModal('wasteAskModal');
      if(act !== 'cancel' && pending) finish(act);
      pending = null;
    });
    return m;
  }
  function ask(itemId, batchId){
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    const b = batchId ? (p.batches || []).find(x => x.id === batchId) : null;
    pending = { itemId, batchId: batchId || null };
    ensureModal();
    const what = b ? `${p.name} (${num(b.qty)} ${p.unit}${b.expiryDate ? ', ' + (b.dateType || 'SKT') + ' ' + fmtDate(b.expiryDate) : ''})` : `${p.name} (${fmtStock(p)})`;
    document.getElementById('wasteAskBody').innerHTML = `
      <h2 style="font-size:20px;margin-bottom:6px">${b ? 'Parti' : 'Ürün'} neden siliniyor?</h2>
      <p class="muted" style="margin-bottom:14px">${esc(what)}</p>
      <div class="wa-acts">
        <button type="button" class="btn" data-wa="used">Tükettim</button>
        <button type="button" class="btn ghost wa-waste" data-wa="waste">Çöpe gitti</button>
        <button type="button" class="btn ghost" data-wa="plain">Yanlış kayıt, sadece sil</button>
        <button type="button" class="btn ghost sm" data-wa="cancel">Vazgeç</button>
      </div>
      <p class="muted" style="margin-top:12px;font-size:13px">Çöpe gidenler Özet ekranındaki israf kartında toplanır.</p>`;
    openModal('wasteAskModal');
  }
  function finish(act){
    const { itemId, batchId } = pending;
    const p = pantry.find(x => x.id === itemId); if(!p) return;
    if(batchId){
      const b = (p.batches || []).find(x => x.id === batchId); if(!b) return;
      if(act !== 'plain') record(p, b.qty, act, b);
      // fridge.js'teki "Partiyi Sil" ile aynı adımlar
      p.batches = (p.batches || []).filter(x => x.id !== batchId);
      recalcItemFromBatches(p);
      afterStockChange(p);
      openItemDetailModal(p.id);
      afterFridgeChange();
    }else{
      if(act !== 'plain'){
        const bs = sortBatchesFEFO(p.batches || []);
        if(bs.length) bs.forEach(b => record(p, b.qty, act, b));
        else if(p.qty > 0) record(p, p.qty, act, null);
      }
      removePantry(p.id); afterFridgeChange();
    }
    toast(act === 'waste' ? `${p.name} çöpe gitti olarak kaydedildi` : act === 'used' ? `${p.name} tüketildi ✓` : `${p.name} silindi`);
  }

  // Yakalama aşamasında: mevcut silme işleyicilerinden ÖNCE çalışır
  document.addEventListener('click', e => {
    const del = e.target.closest('#pantryList [data-pdel]');
    if(del){ e.preventDefault(); e.stopPropagation(); ask(del.dataset.pdel, null); return; }
    const bdel = e.target.closest('#idBatchList [data-bdel]');
    if(bdel){
      e.preventDefault(); e.stopPropagation();
      const pid = typeof editingItemId !== 'undefined' ? editingItemId : null;
      if(pid) ask(pid, bdel.dataset.bdel);
      return;
    }
    // Özet ekranındaki "Attım": ikinci dokunuşta (düğme "armed") silinecek parti kaydedilir, silmeyi home-v22.js yapar
    const toss = e.target.closest('#homeV22 [data-tf-toss].armed');
    if(toss){
      const p = pantry.find(x => x.id === toss.dataset.tfToss);
      const b = p ? sortBatchesFEFO(p.batches).find(x => x.expiryDate) : null;
      if(p && b) record(p, b.qty, 'waste', b);
    }
  }, true);

  /* ---------- Özet kartı ve döküm ---------- */
  function monthStats(log, k){
    const w = log.filter(e => e.kind === 'waste' && monthKey(e.d) === k);
    return { count: w.length, value: w.reduce((s, e) => s + (Number(e.value) || 0), 0), unpriced: w.filter(e => !(e.value > 0)).length, list: w };
  }
  function cardHtml(){
    const log = readLog();
    const cur = monthKey(today()), prev = shiftMonth(cur, -1);
    const c = monthStats(log, cur), p = monthStats(log, prev);
    if(!c.count && !p.count) return '';
    return `<button type="button" class="hw-card" data-hw-open aria-label="İsraf dökümünü aç">
      <span class="hw-k">${esc(AY[Number(cur.slice(5, 7)) - 1])} ayında çöpe giden</span>
      <b class="hw-v">${c.count} ürün${c.value > 0 ? ` · ${tl(c.value)}` : ''}</b>
      <span class="hw-cmp">${p.count ? `Geçen ay ${p.count} ürün${p.value > 0 ? ' · ' + tl(p.value) : ''}` : 'Geçen ay kayıt yok'}</span>
      <span class="hw-more">Ayrıntı</span></button>`;
  }
  function detailHtml(){
    const log = readLog();
    const cur = monthKey(today());
    const months = [shiftMonth(cur, -2), shiftMonth(cur, -1), cur];
    const rows = months.map(k => { const s = monthStats(log, k); return `<li><span>${esc(AY[Number(k.slice(5, 7)) - 1])}</span><b>${s.count} ürün${s.value > 0 ? ' · ' + tl(s.value) : ''}</b></li>`; }).join('');
    const since = shiftMonth(cur, -2);
    const recent = log.filter(e => e.kind === 'waste' && monthKey(e.d) >= since);
    const byName = {};
    recent.forEach(e => { const k = normIng(e.name); const o = byName[k] || (byName[k] = { name: e.name, n: 0, v: 0 }); o.n++; o.v += Number(e.value) || 0; });
    const top = Object.values(byName).sort((a, b) => b.n - a.n || b.v - a.v).slice(0, 6);
    const expiredShare = recent.length ? Math.round(recent.filter(e => e.expired).length / recent.length * 100) : 0;
    const used = log.filter(e => e.kind === 'used' && monthKey(e.d) >= since).length;
    const last = recent.slice(-10).reverse();
    return `<h2 style="font-size:20px;margin-bottom:4px">İsraf</h2>
      <p class="muted" style="margin-bottom:14px">Silerken "Çöpe gitti" dediğin ürünler. Tutar, fişteki son fiyatından tahmindir; fiyatı bilinmeyenlerin tutarı yoktur.</p>
      <ul class="hw-list">${rows}</ul>
      ${recent.length ? `<p class="muted" style="margin:10px 0 0">Son 3 ayda atılanların %${expiredShare}'inin tarihi geçmişti${used ? `; aynı dönemde ${used} ürünü tükettin` : ''}.</p>` : ''}
      ${top.length ? `<h3 style="font-size:15px;margin:16px 0 8px">En sık atılanlar (son 3 ay)</h3>
        <ul class="hw-list">${top.map(t => `<li><span>${esc(t.name)}</span><b>${t.n} kez${t.v > 0 ? ' · ' + tl(t.v) : ''}</b></li>`).join('')}</ul>
        <p class="muted" style="margin-top:8px;font-size:13px">Sık atılan bir ürünü daha küçük paketle almak ya da SKT'si yaklaşınca Özet'teki tariflere bakmak işe yarayabilir.</p>` : ''}
      ${last.length ? `<h3 style="font-size:15px;margin:16px 0 8px">Son kayıtlar</h3>
        <ul class="hw-list">${last.map(e => `<li><span>${esc(fmtDate(e.d))} · ${esc(e.name)}</span><b>${num(e.qty)} ${esc(e.unit)}${e.value > 0 ? ' · ' + tl(e.value) : ''}</b></li>`).join('')}</ul>` : ''}`;
  }
  function ensureDetail(){
    let m = document.getElementById('wasteModal'); if(m) return m;
    m = document.createElement('div'); m.className = 'modal'; m.id = 'wasteModal';
    m.innerHTML = '<div class="modal-content"><button type="button" class="modal-close" id="wasteClose" aria-label="Kapat">✕</button><div id="wasteBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', e => { if(e.target === m || e.target.closest('#wasteClose')) closeModal('wasteModal'); });
    return m;
  }
  function render(){
    const home = document.getElementById('homeV22'); if(!home) return;
    let box = document.getElementById('homeWaste');
    if(!box){ box = document.createElement('div'); box.id = 'homeWaste'; home.insertAdjacentElement('afterend', box); }
    try{ box.innerHTML = cardHtml(); }catch(err){ box.innerHTML = ''; console.warn('israf', err); }
  }
  document.addEventListener('click', e => {
    if(e.target.closest('[data-hw-open]')){ ensureDetail(); document.getElementById('wasteBody').innerHTML = detailHtml(); openModal('wasteModal'); }
  });

  const st = document.createElement('style');
  st.textContent = `
  #homeWaste:not(:empty){margin:0 0 18px}
  .hw-card{display:grid; grid-template-columns:1fr auto; gap:2px 12px; width:100%; text-align:left; padding:14px 16px; border-radius:20px; border:1px solid var(--line); background:var(--surface); color:var(--ink); min-height:48px; cursor:pointer}
  .hw-card:focus-visible{outline:3px solid var(--forest); outline-offset:2px}
  .hw-k,.hw-cmp{grid-column:1; font-size:13px; color:var(--muted)}
  .hw-v{grid-column:1; font-size:22px; line-height:1.2; color:var(--danger-ink)}
  .hw-more{grid-column:2; grid-row:1/4; align-self:center; font-size:14px; font-weight:600; color:var(--forest)}
  .hw-list{list-style:none; padding:0; margin:0}
  .hw-list li{display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-bottom:1px solid var(--line)}
  .hw-list li:last-child{border-bottom:0}
  .wa-acts{display:grid; gap:10px}
  .wa-acts .btn{min-height:48px; width:100%}
  .wa-waste{color:var(--danger-ink); border-color:var(--danger)}`;
  document.head.appendChild(st);

  ['renderPantry', 'renderShop'].forEach(n => {
    const orig = window[n]; if(typeof orig !== 'function') return;
    window[n] = function(){ const r = orig.apply(this, arguments); try{ render(); }catch(_){} return r; };
  });
  window.addEventListener('load', () => setTimeout(() => { try{ render(); }catch(_){} }, 0));
  window.DNVWaste = { readLog, estimateValue, render };
})();

/* Aylık mutfak harcaması özeti.
 * Kaynak: fiş onaylanınca kaydedilen satır toplamları (js/prices.js, priceBook[ürün][].t). Dış kaynak yok, yeni veri yazılmaz.
 * Sınırlar: yalnızca fişle eklenen ve fiyatı okunan satırlar sayılır; elle eklenen ürünlerin fiyatı bilinmez.
 * Ürün başına son 30 fiyat kaydı tutulduğu için çok eski aylar eksik görünebilir. Aynı gün aynı ürün iki kez alınırsa tek kayıt kalır.
 * Ana sayfada (#homeV22 altında) bir kart, dokununca son 6 ayın dökümü açılır. */
(function(){
  'use strict';
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const tl = v => '₺' + (Math.round(v * 100) / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const monthKey = d => String(d || '').slice(0, 7);
  const monthName = k => AY[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4);
  function shiftMonth(k, n){
    const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)) - 1 + n;
    const d = new Date(Date.UTC(y, m, 1));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }

  /* { 'YYYY-MM': { total, lines, items: { anahtar: tutar } } } */
  function spendByMonth(){
    const out = {};
    const book = (typeof priceBook === 'object' && priceBook) ? priceBook : {};
    Object.keys(book).forEach(key => (book[key] || []).forEach(e => {
      const t = Number(e && e.t); if(!(t > 0) || !e.d) return;
      const k = monthKey(e.d);
      const m = out[k] || (out[k] = { total: 0, lines: 0, items: {} });
      m.total += t; m.lines++; m.items[key] = (m.items[key] || 0) + t;
    }));
    return out;
  }
  /* Fiyat defteri anahtarı katlanmış addır ("sut"); mutfakta aynı ürün varsa onun gerçek adını göster */
  function displayName(key){
    const p = (typeof pantry !== 'undefined' ? pantry : []).find(x => normIng(x.name) === key);
    if(p) return p.name;
    return key.charAt(0).toLocaleUpperCase('tr-TR') + key.slice(1);
  }

  function cardHtml(){
    const data = spendByMonth();
    const cur = monthKey(today()), prev = shiftMonth(cur, -1);
    const c = data[cur], p = data[prev];
    if(!c && !p){
      return `<button type="button" class="hs-card" data-hs-open><span class="hs-k">Mutfak harcaması</span>
        <span class="hs-hint">Fişle ürün ekledikçe aylık harcaman burada toplanır.</span></button>`;
    }
    let cmp = '';
    if(c && p && p.total > 0){
      const ch = Math.round((c.total - p.total) / p.total * 100);
      cmp = `<span class="hs-cmp">Geçen ay ${tl(p.total)}${ch ? ` · ${ch > 0 ? '+' : ''}%${ch}` : ''}</span>`;
    }else if(p) cmp = `<span class="hs-cmp">Geçen ay ${tl(p.total)}</span>`;
    return `<button type="button" class="hs-card" data-hs-open aria-label="Aylık harcama dökümünü aç">
      <span class="hs-k">${esc(AY[Number(cur.slice(5, 7)) - 1])} ayı mutfak harcaması</span>
      <b class="hs-v">${tl(c ? c.total : 0)}</b>${cmp}
      <span class="hs-more">Ayrıntı</span></button>`;
  }

  function detailHtml(){
    const data = spendByMonth();
    const cur = monthKey(today());
    const months = []; for(let i = 5; i >= 0; i--) months.push(shiftMonth(cur, -i));
    const max = Math.max(1, ...months.map(k => data[k] ? data[k].total : 0));
    const bars = months.map(k => {
      const v = data[k] ? data[k].total : 0;
      return `<div class="hs-bar${k === cur ? ' cur' : ''}"><span class="hs-bv">${v ? tl(v) : '–'}</span>
        <i style="height:${Math.max(3, Math.round(v / max * 100))}%"></i><small>${esc(AY[Number(k.slice(5, 7)) - 1].slice(0, 3))}</small></div>`;
    }).join('');
    const c = data[cur];
    const top = c ? Object.keys(c.items).map(k => [k, c.items[k]]).sort((a, b) => b[1] - a[1]).slice(0, 8) : [];
    const avgMonths = months.slice(0, 5).filter(k => data[k]);
    const avg = avgMonths.length ? avgMonths.reduce((s, k) => s + data[k].total, 0) / avgMonths.length : 0;
    return `<h2 style="font-size:20px;margin-bottom:4px">Mutfak harcaması</h2>
      <p class="muted" style="margin-bottom:14px">Fişle eklediğin ürünlerin satır toplamlarından hesaplanır. Elle eklenen ürünlerin fiyatı bilinmediği için sayılmaz.</p>
      <div class="hs-bars" role="img" aria-label="Son 6 ayın harcaması">${bars}</div>
      ${avg ? `<p class="muted" style="margin:10px 0 0">Kaydı olan önceki ayların ortalaması ${tl(avg)}.</p>` : ''}
      <h3 style="font-size:15px;margin:16px 0 8px">${esc(monthName(cur))}: en çok harcanan</h3>
      ${top.length ? `<ul class="hs-top">${top.map(([k, v]) => `<li><span>${esc(displayName(k))}</span><b>${tl(v)}</b></li>`).join('')}</ul>`
        : '<p class="muted">Bu ay fişle eklenmiş ürün yok.</p>'}
      ${c ? `<p class="muted" style="margin-top:10px">${c.lines} fiş satırı.</p>` : ''}`;
  }

  function ensureModal(){
    let m = document.getElementById('spendModal');
    if(m) return m;
    m = document.createElement('div');
    m.className = 'modal'; m.id = 'spendModal';
    m.innerHTML = '<div class="modal-content"><button type="button" class="modal-close" id="spendClose" aria-label="Kapat">✕</button><div id="spendBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', e => { if(e.target === m || e.target.closest('#spendClose')) closeModal('spendModal'); });
    return m;
  }
  function openSpend(){ ensureModal(); document.getElementById('spendBody').innerHTML = detailHtml(); openModal('spendModal'); }

  function render(){
    const home = document.getElementById('homeV22'); if(!home) return;
    let box = document.getElementById('homeSpend');
    if(!box){
      box = document.createElement('div'); box.id = 'homeSpend';
      home.insertAdjacentElement('afterend', box);
    }
    try{ box.innerHTML = cardHtml(); }catch(e){ box.innerHTML = ''; console.warn('harcama', e); }
  }

  const css = `
  #homeSpend{margin:0 0 18px}
  .hs-card{display:grid; grid-template-columns:1fr auto; gap:2px 12px; width:100%; text-align:left; padding:14px 16px; border-radius:20px; border:1px solid var(--line); background:var(--surface); color:var(--ink); min-height:48px; cursor:pointer}
  .hs-card:focus-visible{outline:3px solid var(--forest); outline-offset:2px}
  .hs-k{grid-column:1; font-size:13px; color:var(--muted)}
  .hs-v{grid-column:1; font-size:26px; line-height:1.15; color:var(--forest)}
  .hs-cmp{grid-column:1; font-size:13px; color:var(--muted)}
  .hs-hint{grid-column:1/-1; font-size:14px; color:var(--muted)}
  .hs-more{grid-column:2; grid-row:1/4; align-self:center; font-size:14px; font-weight:600; color:var(--forest)}
  .hs-bars{display:grid; grid-template-columns:repeat(6,1fr); gap:8px; align-items:end; height:180px; padding:8px 4px; border-radius:16px; background:var(--surface-2)}
  .hs-bar{display:flex; flex-direction:column; align-items:center; justify-content:flex-end; height:100%; gap:4px; min-width:0}
  .hs-bar i{display:block; width:70%; max-width:40px; border-radius:8px 8px 3px 3px; background:var(--sage)}
  .hs-bar.cur i{background:var(--forest)}
  .hs-bar small{font-size:12px; color:var(--muted)}
  .hs-bv{font-size:11px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%}
  .hs-top{list-style:none; padding:0; margin:0}
  .hs-top li{display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-bottom:1px solid var(--line)}
  .hs-top li:last-child{border-bottom:0}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  document.addEventListener('click', e => { if(e.target.closest('[data-hs-open]')) openSpend(); });
  ['renderPantry', 'renderShop'].forEach(n => {
    const orig = window[n]; if(typeof orig !== 'function') return;
    window[n] = function(){ const r = orig.apply(this, arguments); try{ render(); }catch(_){} return r; };
  });
  window.addEventListener('load', () => setTimeout(() => { try{ render(); }catch(_){} }, 0));
  window.DNVSpend = { spendByMonth, render };
})();

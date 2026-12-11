/* Sesle ekleme: "2 litre süt, yarım kilo domates ve 6 yumurta" deyip birden çok ürünü tek seferde kilere ya da alışveriş listesine ekler.
 * - Konuşmayı tarayıcının kendi ses tanıma özelliği metne çevirir (Chrome/Android/Safari; tr-TR). Desteklemeyen tarayıcıda
 *   aynı pencereye yazarak da eklenebilir.
 * - Metin cihazda ayrıştırılır: virgül, "ve", "bir de" ile ürünlere bölünür; sayı (rakam ya da "iki", "yarım", "bir buçuk")
 *   ve birim (kilo, gram, litre, paket, adet, tane...) ayrılır. Ekleme öncesinde liste gösterilir, her satır düzeltilebilir.
 * - Kilerde aynı ürün varsa miktar mevcut partiye eklenir (birim kg/g, lt/ml arasında çevrilir). */
(function(){
  'use strict';
  const NUM = { 'bir':1, 'iki':2, 'uc':3, 'dort':4, 'bes':5, 'alti':6, 'yedi':7, 'sekiz':8, 'dokuz':9, 'on':10,
    'yirmi':20, 'otuz':30, 'kirk':40, 'elli':50, 'altmis':60, 'yetmis':70, 'seksen':80, 'doksan':90, 'yuz':100, 'bin':1000 };
  const UNIT = { 'kilo':'kg', 'kilogram':'kg', 'kg':'kg', 'gram':'g', 'gr':'g', 'g':'g', 'litre':'lt', 'lt':'lt', 'l':'lt',
    'mililitre':'ml', 'ml':'ml', 'paket':'paket', 'adet':'adet', 'tane':'adet', 'sise':'adet', 'kutu':'adet', 'kavanoz':'adet',
    'poset':'adet', 'demet':'adet', 'bag':'adet', 'tepsi':'adet', 'kalip':'adet', 'duzine':'duzine' };
  const UNIT_LABEL = { adet:'Adet', kg:'kg', g:'g', lt:'L', ml:'ml', paket:'Paket', seviye:'Seviye' };
  const FILLER = ['ekle', 'ekler misin', 'aldim', 'al', 'lutfen', 'bir de', 'ayrica', 'listeye', 'kilere', 'dolaba'];
  const fold = s => DNVCore.fold(String(s || '')).replace(/[^a-z0-9.,/ ]/g, ' ').replace(/\s+/g, ' ').trim();
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;

  /* "iki yüz elli" -> 250, "bir buçuk" -> 1.5. Baştan okunabilen sayı kelimelerini tüketir. */
  function readNumber(toks){
    let i = 0, total = 0, cur = 0, seen = false;
    const digit = t => /^\d+([.,]\d+)?$/.test(t) ? parseFloat(t.replace(',', '.')) : null;
    if(toks[0] === 'yarim'){ return { n: 0.5, used: 1 }; }
    if(toks[0] === 'ceyrek'){ return { n: 0.25, used: 1 }; }
    const d = digit(toks[0] || '');
    if(d !== null){
      i = 1;
      if(toks[1] === 'bucuk') return { n: d + 0.5, used: 2 };
      return { n: d, used: 1 };
    }
    while(i < toks.length && toks[i] in NUM){
      const v = NUM[toks[i]];
      if(v === 1000){ total += (cur || 1) * 1000; cur = 0; }
      else if(v === 100){ cur = (cur || 1) * 100; }
      else cur += v;
      seen = true; i++;
    }
    if(!seen) return null;
    let n = total + cur;
    if(toks[i] === 'bucuk'){ n += 0.5; i++; }
    return { n, used: i };
  }

  function parseOne(part){
    let toks = fold(part).split(' ').filter(Boolean);
    // baştaki/sondaki dolgu kelimeleri
    const strip = () => {
      let changed = true;
      while(changed && toks.length){
        changed = false;
        for(const f of FILLER){
          const fw = f.split(' ');
          if(toks.slice(0, fw.length).join(' ') === f){ toks = toks.slice(fw.length); changed = true; }
          if(toks.length > fw.length && toks.slice(-fw.length).join(' ') === f){ toks = toks.slice(0, -fw.length); changed = true; }
        }
      }
    };
    strip();
    if(!toks.length) return null;
    let qty = null, unit = '';
    const num = readNumber(toks);
    if(num){ qty = num.n; toks = toks.slice(num.used); }
    if(toks.length > 1 && UNIT[toks[0]]){ unit = UNIT[toks[0]]; toks = toks.slice(1); }
    // "süt 2 litre" sırası
    if(qty === null && toks.length > 1){
      for(let i = 1; i < toks.length; i++){
        const n2 = readNumber(toks.slice(i));
        if(n2){
          const after = toks[i + n2.used];
          if(after && UNIT[after] && i + n2.used + 1 === toks.length){ qty = n2.n; unit = UNIT[after]; toks = toks.slice(0, i); break; }
          if(i + n2.used === toks.length){ qty = n2.n; toks = toks.slice(0, i); break; }
        }
      }
    }
    if(toks.length > 1 && (toks[0] === 'tane' || toks[0] === 'adet')) toks = toks.slice(1);
    if(unit === 'duzine'){ unit = 'adet'; qty = (qty || 1) * 12; }
    if(!toks.length) return null;
    // Adı, kullanıcının söylediği gibi (Türkçe harflerle) geri almak için özgün metinden kelime sayısı kadar al
    const orig = String(part).trim().split(/\s+/);
    const name = pickOriginal(orig, toks);
    return { name, qty, unit };
  }
  /* Sadeleştirilmiş kelimeleri özgün yazımlarıyla eşleştir ("sut" -> "süt") */
  function pickOriginal(orig, toks){
    const f = orig.map(w => fold(w));
    for(let i = 0; i + toks.length <= orig.length; i++){
      if(toks.every((t, j) => f[i + j] === t)) return orig.slice(i, i + toks.length).join(' ').replace(/[.,;!?]+$/, '');
    }
    return toks.join(' ');
  }

  function parse(text){
    const parts = String(text || '')
      .replace(/(\d),(\d)/g, '$1.$2')                                  // "1,5 kg": ondalık virgül ayırıcı değildir
      .replace(/\s+(ve|bir de|ayrıca|ayrica|artı|arti|sonra)\s+/gi, ',')
      .split(/[,;\n]+|\.\s+/);
    return parts.map(parseOne).filter(Boolean).slice(0, 30);
  }

  /* ---------- Ekleme ---------- */
  const cap = s => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1);
  function convert(q, from, to){
    if(!from || from === to) return q;
    if(from === 'kg' && to === 'g') return q * 1000;
    if(from === 'g' && to === 'kg') return q / 1000;
    if(from === 'lt' && to === 'ml') return q * 1000;
    if(from === 'ml' && to === 'lt') return q / 1000;
    return q;
  }
  function resolve(it){
    const name = cap(it.name.trim());
    const old = findExactPantryItem(name);
    const cat = typeof findCatalogExact === 'function' ? findCatalogExact(name) : null;
    const exactCat = cat && normIng(cat.name) === normIng(name) ? cat : null;
    return { name: old ? old.name : exactCat ? exactCat.name : name, old, cat: exactCat };
  }
  function addToPantry(it){
    const r = resolve(it);
    if(r.old){
      if(r.old.unit === 'seviye'){ setQty(r.old.id, 4); return r.old; }   // seviyeli ürün: "Dolu" yapılır
      const q = convert(it.qty || 1, it.unit, r.old.unit);
      return addPantry(r.old.name, { mode: 'merge_existing', qty: Math.round(q * 1000) / 1000 });
    }
    const unit = it.unit || (r.cat ? r.cat.unit : 'adet') || 'adet';
    const qty = it.qty || (r.cat && (!it.unit || it.unit === r.cat.unit) ? r.cat.qty : 1) || 1;
    const storage = r.cat ? r.cat.storage : guessStorage(r.name);
    const o = { unit, qty: unit === 'seviye' ? 4 : qty, storage: storage === 'fridge' ? 'fridge' : 'pantry', group: 'auto' };
    if(unit !== 'seviye') o.full = qty;
    if(r.cat && r.cat.netWeight && unit === 'paket'){ o.netWeight = r.cat.netWeight; o.netUnit = r.cat.netUnit || 'g'; }
    return addPantry(r.name, o);
  }
  function addToShop(it){
    const r = resolve(it);
    return addShop(r.name, r.old ? r.old.cat : r.cat ? r.cat.cat : undefined);
  }

  /* ---------- Pencere ---------- */
  let target = 'pantry', rec = null, listening = false, rows = [];
  function ensureModal(){
    let m = document.getElementById('voiceModal'); if(m) return m;
    m = document.createElement('div'); m.className = 'modal'; m.id = 'voiceModal';
    m.innerHTML = `<div class="modal-content va-box">
      <button type="button" class="modal-close" data-va="close" aria-label="Kapat">✕</button>
      <h2 id="vaTitle" style="font-size:20px;margin-bottom:6px">Sesle ekle</h2>
      <p class="muted" id="vaHint" style="margin-bottom:12px"></p>
      <div class="va-seg" role="radiogroup" aria-label="Nereye eklensin">
        <button type="button" role="radio" data-va-target="pantry">Kilere</button>
        <button type="button" role="radio" data-va-target="shop">Alışveriş listesine</button>
      </div>
      <label class="field" style="margin:12px 0 8px"><span>Söylediğin ya da yazdığın</span>
        <textarea id="vaText" rows="2" maxlength="600" placeholder="2 litre süt, yarım kilo domates ve 6 yumurta"></textarea></label>
      <div class="va-mic-row">
        <button type="button" class="btn" id="vaMic" data-va="mic">Dinle</button>
        <span class="muted" id="vaStatus" aria-live="polite"></span>
      </div>
      <div id="vaList"></div>
      <div class="recipe-actions" style="margin-top:14px">
        <button type="button" class="btn" id="vaGo" data-va="go" disabled>Ekle</button>
        <button type="button" class="btn ghost" data-va="close">Vazgeç</button>
      </div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => {
      if(e.target === m){ close(); return; }
      const t = e.target.closest('[data-va-target]');
      if(t){ target = t.dataset.vaTarget; paintTarget(); renderRows(); return; }
      const b = e.target.closest('[data-va]'); if(!b) return;
      if(b.dataset.va === 'close') close();
      else if(b.dataset.va === 'mic') toggleMic();
      else if(b.dataset.va === 'go') commit();
    });
    m.querySelector('#vaText').addEventListener('input', () => { rows = parse(m.querySelector('#vaText').value); renderRows(); });
    m.querySelector('#vaList').addEventListener('input', readRows);
    m.querySelector('#vaList').addEventListener('change', readRows);
    return m;
  }
  function paintTarget(){
    document.querySelectorAll('[data-va-target]').forEach(b => {
      const on = b.dataset.vaTarget === target;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  function renderRows(){
    const box = document.getElementById('vaList'); if(!box) return;
    if(!rows.length){ box.innerHTML = ''; updateGo(); return; }
    const shopMode = target === 'shop';
    box.innerHTML = `<div class="va-rows">${rows.map((r, i) => {
      const res = resolve(r);
      const note = res.old ? `Kilerde var: ${esc(fmtStock(res.old))}` : (shopMode ? '' : 'Yeni ürün');
      return `<div class="va-row" data-i="${i}">
        <input type="checkbox" data-vf="on" ${r.off ? '' : 'checked'} aria-label="${esc(r.name)} eklensin">
        <div class="va-main">
          <input data-vf="name" value="${esc(cap(r.name))}" maxlength="80" aria-label="Ürün adı">
          ${note ? `<small>${note}</small>` : ''}
        </div>
        ${shopMode ? '' : `<input type="number" data-vf="qty" min="0" step="0.25" value="${r.qty === null || r.qty === undefined ? '' : r.qty}" placeholder="1" aria-label="Miktar">
        <select data-vf="unit" aria-label="Birim"><option value="">${res.old ? esc(UNIT_LABEL[res.old.unit] || res.old.unit) : 'Birim'}</option>${['adet','kg','g','lt','ml','paket'].map(u => `<option value="${u}" ${r.unit === u ? 'selected' : ''}>${UNIT_LABEL[u]}</option>`).join('')}</select>`}
      </div>`;
    }).join('')}</div>`;
    updateGo();
  }
  function readRows(){
    document.querySelectorAll('#vaList .va-row').forEach(el => {
      const r = rows[Number(el.dataset.i)]; if(!r) return;
      r.off = !el.querySelector('[data-vf="on"]').checked;
      r.name = el.querySelector('[data-vf="name"]').value.trim() || r.name;
      const q = el.querySelector('[data-vf="qty"]'), u = el.querySelector('[data-vf="unit"]');
      if(q) r.qty = q.value === '' ? null : Math.max(0, parseFloat(q.value) || 0) || null;
      if(u) r.unit = u.value;
    });
    updateGo();
  }
  function updateGo(){
    const go = document.getElementById('vaGo'); if(!go) return;
    const n = rows.filter(r => !r.off && r.name).length;
    go.disabled = !n;
    go.textContent = n ? `${n} ürünü ${target === 'shop' ? 'listeye' : 'kilere'} ekle` : 'Ekle';
  }

  function open(where){
    target = where === 'shop' ? 'shop' : 'pantry';
    const m = ensureModal();
    rows = [];
    m.querySelector('#vaText').value = '';
    document.getElementById('vaHint').textContent = Rec
      ? '"Dinle"ye bas ve ürünleri söyle: "2 litre süt, yarım kilo domates ve 6 yumurta". İstersen yazabilirsin de.'
      : 'Bu tarayıcı sesi metne çeviremiyor. Ürünleri virgülle ayırarak yazabilirsin: "2 litre süt, yarım kilo domates, 6 yumurta".';
    const mic = document.getElementById('vaMic'); mic.hidden = !Rec;
    setStatus('');
    paintTarget(); renderRows();
    openModal('voiceModal');
    if(Rec) startMic();
    else setTimeout(() => m.querySelector('#vaText').focus(), 50);
  }
  function close(){ stopMic(); closeModal('voiceModal'); }
  function setStatus(t){ const s = document.getElementById('vaStatus'); if(s) s.textContent = t; }

  function startMic(){
    if(!Rec || listening) return;
    try{
      rec = new Rec();
      rec.lang = 'tr-TR'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      const base = document.getElementById('vaText').value.trim();
      rec.onresult = e => {
        let txt = '';
        for(let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
        const ta = document.getElementById('vaText');
        ta.value = (base ? base + ', ' : '') + txt.trim();
        rows = parse(ta.value); renderRows();
      };
      rec.onerror = e => {
        const m = { 'not-allowed': 'Mikrofon izni verilmedi. Tarayıcı ayarlarından izin verebilir ya da yazabilirsin.',
          'service-not-allowed': 'Ses tanıma bu tarayıcıda kapalı. Yazarak ekleyebilirsin.',
          'no-speech': 'Ses duyulmadı. Tekrar "Dinle"ye basabilirsin.', 'network': 'Ses tanıma için internet gerekiyor.' };
        setStatus(m[e.error] || 'Ses tanınamadı, tekrar deneyebilir ya da yazabilirsin.');
      };
      rec.onend = () => { listening = false; const b = document.getElementById('vaMic'); if(b){ b.textContent = 'Dinle'; b.classList.remove('rec'); } if(document.getElementById('vaStatus').textContent === 'Dinliyorum...') setStatus(''); };
      rec.start();
      listening = true;
      const b = document.getElementById('vaMic'); b.textContent = 'Durdur'; b.classList.add('rec');
      setStatus('Dinliyorum...');
    }catch(err){ listening = false; setStatus('Ses tanıma başlatılamadı. Yazarak ekleyebilirsin.'); }
  }
  function stopMic(){ if(rec && listening){ try{ rec.stop(); }catch(_){} } listening = false; }
  function toggleMic(){ if(listening) stopMic(); else startMic(); }

  function commit(){
    readRows();
    const list = rows.filter(r => !r.off && r.name);
    if(!list.length) return;
    stopMic();
    let n = 0;
    list.forEach(r => {
      try{ if(target === 'shop' ? addToShop(r) : addToPantry(r)) n++; }catch(err){ console.warn('sesli-ekleme', err); }
    });
    closeModal('voiceModal');
    if(target === 'shop'){ if(typeof renderShop === 'function') renderShop(); }
    else if(typeof afterFridgeChange === 'function') afterFridgeChange();
    if(typeof refreshPantryViews === 'function' && target !== 'shop') refreshPantryViews();
    toast(n ? `${n} ürün ${target === 'shop' ? 'alışveriş listesine' : 'kilere'} eklendi` : 'Hiçbir ürün eklenmedi');
  }

  /* ---------- Düğmeler ---------- */
  function addButtons(){
    const bar = document.getElementById('scanBarcodeBtn');
    if(bar && !document.getElementById('voiceAddBtn')){
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost sm'; b.id = 'voiceAddBtn'; b.textContent = 'Sesle Ekle';
      b.title = 'Birden çok ürünü söyleyerek ya da yazarak ekle';
      bar.insertAdjacentElement('afterend', b);
    }
    const sb = document.getElementById('sAddBtn');
    if(sb && !document.getElementById('voiceShopBtn')){
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost'; b.id = 'voiceShopBtn'; b.textContent = 'Sesle';
      b.setAttribute('aria-label', 'Listeye sesle ekle');
      sb.insertAdjacentElement('afterend', b);
    }
  }
  document.addEventListener('click', e => {
    if(e.target.closest('#voiceAddBtn')) open('pantry');
    else if(e.target.closest('#voiceShopBtn')) open('shop');
  });

  const st = document.createElement('style');
  st.textContent = `
  .va-seg{display:grid; grid-template-columns:1fr 1fr; gap:6px; padding:4px; border-radius:14px; background:var(--soft)}
  .va-seg button{min-height:40px; border:0; border-radius:10px; background:transparent; color:var(--ink); font:inherit; font-weight:600; cursor:pointer}
  .va-seg button.on{background:var(--surface); box-shadow:0 1px 3px rgba(0,0,0,.12)}
  #vaText{width:100%; resize:vertical; font:inherit}
  .va-mic-row{display:flex; align-items:center; gap:10px; margin-bottom:10px}
  .va-mic-row .btn{min-height:44px}
  .va-mic-row .btn.rec{background:var(--danger, #b42318); border-color:var(--danger, #b42318); color:#fff}
  .va-rows{display:grid; gap:8px}
  .va-row{display:grid; grid-template-columns:auto 1fr 76px 92px; gap:8px; align-items:center; padding:8px 0; border-top:1px solid var(--line)}
  .va-row:first-child{border-top:0}
  .va-row input[type=checkbox]{width:22px; height:22px}
  .va-main{display:flex; flex-direction:column; gap:2px; min-width:0}
  .va-main small{color:var(--muted); font-size:12px}
  .va-row input,.va-row select{min-height:40px; min-width:0}
  .va-row:not(:has(select)){grid-template-columns:auto 1fr}
  @media (max-width:420px){ .va-row{grid-template-columns:auto 1fr 64px 80px} }`;
  document.head.appendChild(st);

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButtons); else addButtons();
  window.DNVVoice = { parse, open, addToPantry, addToShop };
})();

/* Menü öneri motoru */
const scoreClass = p => p >= 70 ? 'score-hi' : p >= 45 ? 'score-mid' : 'score-lo';

function suggestMenus(){
  const meal = $('#sMeal').value;
  const count = parseInt($('#sCount').value) || 3;
  const people = Math.max(1, parseInt($('#sPeople').value) || 1);
  const maxCal = parseFloat($('#sMaxCal').value) || 0;
  const maxPrice = parseFloat($('#sMaxPrice').value) || 0;
  const only = $('#sOnlyCookable').checked;

  let cands = allFoods().map(f => ({ f, ...foodMatch(f, fridge) })).filter(c => {
    const meals = MEAL_MAP[c.f.cat] || ALL_MEALS;
    if(meal !== 'Herhangi' && !meals.includes(meal)) return false;
    if(only && c.missing.length > 2) return false;
    return true;
  });
  if(meal === 'Herhangi') cands = cands.filter(c => c.f.cat !== 'İçecek' || c.score > 0.9);
  if(cands.length < count) return { error:'few', results:[] };

  const combos = [], seen = new Set();
  for(let a = 0; a < 240; a++){
    const picked = [], catCount = {};
    for(let s = 0; s < count; s++){
      const pool = cands.filter(c => !picked.includes(c));
      if(!pool.length) break;
      const scored = pool.map(c => {
        let w = Math.pow(0.05 + c.score, 2);
        if(catCount[c.f.cat]) w *= 0.3;
        if(c.f.cat === 'Ana Yemek' && !catCount['Ana Yemek']) w *= 1.4;
        return { c, w: w * (0.7 + Math.random() * 0.6) };
      });
      let r = Math.random() * scored.reduce((x, y) => x + y.w, 0), chosen = scored[0].c;
      for(const x of scored){ r -= x.w; if(r <= 0){ chosen = x.c; break; } }
      picked.push(chosen);
      catCount[chosen.f.cat] = (catCount[chosen.f.cat] || 0) + 1;
    }
    if(picked.length < count) continue;
    const key = picked.map(p => p.f.id).sort().join('|');
    if(seen.has(key)) continue;
    seen.add(key); combos.push(picked);
  }

  const results = combos.map(picked => {
    const avg = picked.reduce((s, p) => s + p.score, 0) / picked.length;
    const calPP = picked.reduce((s, p) => s + p.f.cal, 0);
    const pricePP = picked.reduce((s, p) => s + p.f.price, 0);
    let score = avg * 100 + Math.min(10, (new Set(picked.map(p => p.f.cat)).size - 1) * 4);
    if(maxCal && calPP > maxCal) score -= Math.min(40, (calPP - maxCal) / maxCal * 60);
    if(maxPrice && pricePP > maxPrice) score -= Math.min(40, (pricePP - maxPrice) / maxPrice * 60);
    return {
      picked, calPP, pricePP, people, meal,
      score: Math.max(1, Math.min(100, Math.round(score))),
      overCal: !!(maxCal && calPP > maxCal), overPrice: !!(maxPrice && pricePP > maxPrice)
    };
  }).sort((a, b) => b.score - a.score);
  return { error:null, results: results.slice(0, 4) };
}

function renderSuggestions(out){
  const wrap = $('#sugResults');
  if(out.error === 'few'){
    wrap.innerHTML = '<div class="empty"><span class="big">' + uiIcon('snowflake') + '</span>Bu seçimler için yeterli tarif yok.<br><small>Öğünü "Herhangi" yapın, çeşit sayısını azaltın veya "sadece yapılabilenler" seçeneğini kapatın.</small></div>';
    return;
  }
  const res = out.results;
  if(!res.length){
    wrap.innerHTML = '<div class="empty"><span class="big">' + uiIcon('frown') + '</span>Uygun menü bulunamadı. Malzeme ekleyip tekrar deneyin.</div>';
    return;
  }
  const label = res[0].meal === 'Herhangi' ? 'MENÜ' : res[0].meal.toLocaleUpperCase('tr-TR') + ' MENÜSÜ';
  wrap.innerHTML = `<h3 class="section-title">${uiIcon('wand-sparkles')} Önerilen Menüler</h3><div class="sug-grid">${res.map((r, i) => `
    <div class="sug-card">
      <div class="sug-top">
        <div><span class="badge">${esc(label)}</span><h3 style="margin-top:7px;font-size:16px">Öneri ${i + 1}</h3></div>
        <div class="pct ${scoreClass(r.score)}">%${r.score}<small>UYUM</small></div>
      </div>
      <div class="match-bar"><i style="width:${r.score}%"></i></div>
      <div>${r.picked.map(p => {
        const f = p.f, pct = Math.round(p.score * 100);
        const img = foodVisual(f, false);
        return `<div class="sug-dish"><div class="mini">${img}</div><div class="info">
          <b data-open="${esc(f.id)}" style="cursor:pointer;text-decoration:underline dotted">${esc(f.name)}</b>
          <small class="${scoreClass(pct)}" style="font-weight:700">%${pct} uyum · ${esc(f.cat)}</small>
          ${p.missing.length ? `<div class="miss">${p.missing.slice(0, 4).map(m => `<span>eksik: ${esc(m)}</span>`).join('')}</div>` : ''}
        </div></div>`;
      }).join('')}</div>
      <div class="sug-foot">
        <div class="sug-nums">
          <span>${uiIcon('flame')} <b>${Math.round(r.calPP)}</b> kcal/kişi${r.overCal ? ' ' + uiIcon('triangle-alert') : ''}</span>
          <span>${uiIcon('wallet')} <b>${money(r.pricePP)}</b>/kişi${r.overPrice ? ' ' + uiIcon('triangle-alert') : ''}</span>
          <span>${uiIcon('receipt')} Toplam <b>${money(r.pricePP * r.people)}</b></span>
        </div>
        <div class="row">
          <button type="button" class="btn sm" data-load="${i}">${uiIcon('clipboard-list')} Menüye Yükle</button>
          <button type="button" class="btn ghost sm" data-save="${i}">${uiIcon('save')} Kaydet</button>
        </div>
      </div>
    </div>`).join('')}</div>`;
  wrap.onclick = e => {
    const l = e.target.closest('[data-load]'), s = e.target.closest('[data-save]');
    if(l) loadSuggestion(res[+l.dataset.load], false);
    if(s) loadSuggestion(res[+s.dataset.save], true);
  };
}

function loadSuggestion(r, saveNow){
  const meal = r.meal === 'Herhangi' ? 'Öğle Yemeği' : r.meal;
  startMenu({
    name: `${meal} Menüsü (${r.people} kişi)`, date: today(), meal, people: r.people,
    items: r.picked.map(p => ({ foodId: p.f.id, qty: 1 }))
  });
  if(saveNow){ saveCurrentMenu(); toast('Öneri menü olarak kaydedildi ✓'); }
  else toast('Menüye yüklendi, düzenleyebilirsin ✓');
  switchTab('menu');
}

function initSuggest(){
  $('#suggestBtn').addEventListener('click', () => {
    if(!fridge.length){ toast('Önce buzdolabına malzeme ekle.'); switchTab('fridge'); $('#pName').focus(); return; }
    const out = suggestMenus();
    renderSuggestions(out);
    if(out.results.length) $('#sugResults').scrollIntoView({ behavior:'smooth', block:'start' });
  });
}

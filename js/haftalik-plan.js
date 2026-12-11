/* Haftalık yemek planı: önümüzdeki 7 akşam için bir ana yemek ve yanına çorba ya da salata önerir.
 * Seçim (cihazda, kural tabanlı):
 *  - Kilerde malzemesi olan tarif öne çıkar (foodMatch oranı), eksik malzeme sayısı geri iter.
 *  - Son tarihi 5 gün içinde olan ürünleri kullanan tarif haftanın başına konur; her yaklaşan ürün bir kez sayılır.
 *  - Aynı tarif hafta içinde tekrar etmez, art arda iki gün aynı türden ana yemek gelmez, balık en çok 2, hamur işi en çok 2 gün.
 * Gün "Değiştir" ile yeniden seçilir, "Sabitle" ile korunur. "Eksikleri listeye ekle" menülerdeki alışveriş penceresini kullanır.
 * Saklama: bu cihaz + aktif mutfak (dnv_week_plan), sunucuya eşitlenmez. */
(function(){
  'use strict';
  const KEY = 'dnv_week_plan', DAYS = 7, SOON_DAYS = 5;
  const MAIN = ['Ana Yemek', 'Balık & Deniz', 'Pilav & Makarna', 'Hamur İşi', 'Zeytinyağlı'];
  const CAP = { 'Balık & Deniz': 2, 'Hamur İşi': 2, 'Pilav & Makarna': 2, 'Zeytinyağlı': 2 };
  const GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

  function addDays(base, n){
    const d = new Date(base + 'T12:00:00'); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function dayLabel(s){
    const d = new Date(s + 'T12:00:00');
    const t = today(), tm = addDays(t, 1);
    const name = s === t ? 'Bugün' : s === tm ? 'Yarın' : GUN[d.getDay()];
    return `${name}, ${d.getDate()} ${AY[d.getMonth()]}`;
  }

  /* ---------- Saklama ---------- */
  function read(){
    const raw = store.read(kitchenScopedKey(KEY), null);
    if(!raw || !Array.isArray(raw.days)) return { days: [] };
    return { days: raw.days.filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.d)) };
  }
  function write(plan){ store.write(kitchenScopedKey(KEY), { days: plan.days.slice(0, 14), updated: Date.now() }); }

  /* ---------- Seçim ---------- */
  function expiringNames(){
    const out = [];
    (typeof pantry !== 'undefined' ? pantry : []).forEach(p => {
      if(!(p.qty > 0) || (typeof isFoodItem === 'function' && !isFoodItem(p))) return;
      const e = itemNearestExpiry(p);
      if(e.days !== null && e.days >= 0 && e.days <= SOON_DAYS) out.push({ name: p.name, days: e.days });
    });
    return out;
  }
  const usesName = (ing, name) => { const a = normIng(ing), b = normIng(name); return a === b || a.includes(b) || b.includes(a); };

  function candidates(cats){
    return allFoods().filter(f => cats.includes(f.cat) && Array.isArray(f.ingredients) && f.ingredients.length)
      .map(f => ({ f, m: foodMatch(f, fridge) }));
  }

  /* Gün gün en iyi tarifi seçer. fixed: korunacak günler (sabitlenmiş ya da dokunulmayacak) */
  function build(startDate, keep, rerollDate){
    const mains = candidates(MAIN), sides = candidates(['Çorba', 'Salata']);
    let soon = expiringNames();
    const used = new Set(), catCount = {};
    const keepMap = new Map((keep || []).map(x => [x.d, x]));
    keepMap.forEach(x => { used.add(x.main); if(x.side) used.add(x.side); const f = getFood(x.main); if(f) catCount[f.cat] = (catCount[f.cat] || 0) + 1; });
    // Sabit günlerin kullandığı yaklaşan ürünler artık "kullanılmış" sayılır
    keepMap.forEach(x => [x.main, x.side].forEach(id => { const f = id && getFood(id); if(f) soon = soon.filter(s => !f.ingredients.some(i => usesName(i.name, s.name))); }));
    const days = [];
    let prevCat = '';
    for(let i = 0; i < DAYS; i++){
      const d = addDays(startDate, i);
      const k = keepMap.get(d);
      if(k && d !== rerollDate){ days.push(k); const f = getFood(k.main); prevCat = f ? f.cat : ''; continue; }
      const avoid = k && d === rerollDate ? [k.main, k.side] : [];
      const pick = (list, isMain) => {
        let best = null, bestS = -1e9;
        list.forEach(c => {
          if(used.has(c.f.id) || avoid.includes(c.f.id)) return;
          if(isMain && CAP[c.f.cat] && (catCount[c.f.cat] || 0) >= CAP[c.f.cat]) return;
          const exp = soon.filter(s => c.m.matched.some(mi => usesName(mi, s.name)));
          let s = c.m.score * 3 - c.m.missing.length * 0.45 + Math.min(exp.length, 2) * 2.2 * (1 - i / (DAYS + 2)) + Math.random() * 0.9;
          if(isMain && c.f.cat === prevCat) s -= 1.5;
          if(s > bestS){ bestS = s; best = c; }
        });
        if(best){
          used.add(best.f.id);
          const exp = soon.filter(s => best.m.matched.some(mi => usesName(mi, s.name)));
          soon = soon.filter(s => !exp.includes(s));
          return { id: best.f.id, exp: exp.map(s => s.name) };
        }
        return null;
      };
      const main = pick(mains, true);
      if(!main) break;
      // Yanına: bir gün çorba, bir gün salata
      const sideCat = i % 2 === 0 ? 'Çorba' : 'Salata';
      const side = pick(sides.filter(c => c.f.cat === sideCat), false) || pick(sides, false);
      const mf = getFood(main.id);
      catCount[mf.cat] = (catCount[mf.cat] || 0) + 1; prevCat = mf.cat;
      days.push({ d, main: main.id, side: side ? side.id : '', uses: [...main.exp, ...(side ? side.exp : [])], locked: false });
    }
    return days;
  }

  /* Geçmiş günleri at, eksik günleri doldur */
  function ensure(force){
    const plan = read(), t = today();
    const keep = plan.days.filter(x => x.d >= t && getFood(x.main) && (!force || x.locked));
    const need = force || keep.length < DAYS;
    if(!need) return plan;
    const next = { days: build(t, keep) };
    write(next);
    return next;
  }

  /* ---------- Görünüm ---------- */
  function missingOf(id){ const f = getFood(id); return f ? foodMatch(f, fridge).missing.length : 0; }
  function dishLine(id, role){
    const f = getFood(id); if(!f) return '';
    const miss = missingOf(id);
    return `<button type="button" class="wp-dish" data-wp-recipe="${esc(f.id)}"><span class="wp-role">${role}</span><b>${esc(f.name)}</b>
      <small>${miss ? `${miss} malzeme eksik` : 'Malzemelerin hepsi evde'}</small></button>`;
  }
  function bodyHtml(plan){
    if(!plan.days.length) return '<div class="empty">Plan için uygun tarif bulunamadı.</div>';
    return plan.days.map(x => `<div class="wp-day ${x.locked ? 'locked' : ''}">
      <div class="wp-date"><b>${esc(dayLabel(x.d))}</b>${x.uses && x.uses.length ? `<span class="st st-warn">${esc(x.uses.slice(0, 2).join(', '))} kullanılır</span>` : ''}</div>
      ${dishLine(x.main, 'Ana yemek')}
      ${x.side ? dishLine(x.side, 'Yanına') : ''}
      <div class="wp-acts">
        <button type="button" class="btn ghost sm" data-wp-reroll="${esc(x.d)}" ${x.locked ? 'disabled' : ''}>Değiştir</button>
        <button type="button" class="btn ghost sm" data-wp-lock="${esc(x.d)}" aria-pressed="${x.locked ? 'true' : 'false'}">${x.locked ? 'Sabitlendi' : 'Sabitle'}</button>
      </div></div>`).join('');
  }
  function ensureModal(){
    let m = document.getElementById('weekModal'); if(m) return m;
    m = document.createElement('div'); m.className = 'modal'; m.id = 'weekModal';
    m.innerHTML = `<div class="modal-content wp-box">
      <button type="button" class="modal-close" data-wp="close" aria-label="Kapat">✕</button>
      <h2 style="font-size:20px;margin-bottom:6px">Haftalık yemek planı</h2>
      <p class="muted" style="margin-bottom:14px">Önümüzdeki 7 akşam için kilerdekine göre seçildi. Son tarihi yaklaşan ürünleri kullanan yemekler haftanın başında.</p>
      <div id="weekBody"></div>
      <div class="recipe-actions" style="margin-top:16px">
        <button type="button" class="btn sm" data-wp="shop">Eksikleri listeye ekle</button>
        <button type="button" class="btn ghost sm" data-wp="regen">Sabitlenmeyenleri yenile</button>
        <button type="button" class="btn ghost sm" data-wp="close">Kapat</button>
      </div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', onModalClick);
    return m;
  }
  function paint(plan){ const b = document.getElementById('weekBody'); if(b) b.innerHTML = bodyHtml(plan); renderCard(); }
  function open(){
    ensureModal();
    paint(ensure(false));
    openModal('weekModal');
  }
  function onModalClick(e){
    const m = document.getElementById('weekModal');
    if(e.target === m){ closeModal('weekModal'); return; }
    const r = e.target.closest('[data-wp-recipe]'); if(r){ if(typeof openRecipe === 'function') openRecipe(r.dataset.wpRecipe); return; }
    const rr = e.target.closest('[data-wp-reroll]');
    if(rr){
      const plan = read(), d = rr.dataset.wpReroll;
      const keep = plan.days.filter(x => x.d >= today());
      const next = { days: build(today(), keep, d) };
      write(next); paint(next); return;
    }
    const lk = e.target.closest('[data-wp-lock]');
    if(lk){
      const plan = read(), x = plan.days.find(y => y.d === lk.dataset.wpLock);
      if(x){ x.locked = !x.locked; write(plan); paint(plan); }
      return;
    }
    const b = e.target.closest('[data-wp]'); if(!b) return;
    const act = b.dataset.wp;
    if(act === 'close') closeModal('weekModal');
    else if(act === 'regen'){ paint(ensure(true)); toast('Sabitlenmeyen günler yenilendi'); }
    else if(act === 'shop'){
      const items = [];
      read().days.filter(x => x.d >= today()).forEach(x => [x.main, x.side].forEach(id => { if(id && getFood(id)) items.push({ foodId: id, qty: 1 }); }));
      closeModal('weekModal');
      if(typeof openShoppingFor === 'function') openShoppingFor(items);
    }
  }

  /* Ana sayfada küçük kart: bu akşamın yemeği ya da plan hazırla */
  function renderCard(){
    const home = document.getElementById('homeV22'); if(!home) return;
    let box = document.getElementById('homeWeek');
    if(!box){ box = document.createElement('div'); box.id = 'homeWeek'; home.insertAdjacentElement('afterend', box); }
    try{
      const t = today(), x = read().days.find(y => y.d === t), f = x && getFood(x.main);
      box.innerHTML = f
        ? `<button type="button" class="wp-card" data-wp-open><span class="wp-k">Bu akşam</span><b class="wp-v">${esc(f.name)}</b>${x.side && getFood(x.side) ? `<span class="wp-k">Yanına ${esc(getFood(x.side).name)}</span>` : ''}<span class="wp-more">Haftalık plan</span></button>`
        : `<button type="button" class="wp-card" data-wp-open><span class="wp-k">Haftalık yemek planı</span><b class="wp-v">7 akşamı planla</b><span class="wp-k">Kilerdekine ve son tarihi yaklaşanlara göre</span><span class="wp-more">Hazırla</span></button>`;
    }catch(err){ box.innerHTML = ''; console.warn('haftalik-plan', err); }
  }
  function addMenuButton(){
    const sb = document.getElementById('shopBtn');
    if(sb && !document.getElementById('weekPlanBtn')){
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost'; b.id = 'weekPlanBtn'; b.textContent = 'Haftalık Plan';
      sb.insertAdjacentElement('afterend', b);
    }
  }
  document.addEventListener('click', e => { if(e.target.closest('[data-wp-open]') || e.target.closest('#weekPlanBtn')) open(); });

  const st = document.createElement('style');
  st.textContent = `
  #homeWeek:not(:empty){margin:0 0 18px}
  .wp-card{display:grid; grid-template-columns:1fr auto; gap:2px 12px; width:100%; text-align:left; padding:14px 16px; border-radius:20px; border:1px solid var(--line); background:var(--surface); color:var(--ink); min-height:48px; cursor:pointer}
  .wp-card:focus-visible{outline:3px solid var(--forest); outline-offset:2px}
  .wp-k{grid-column:1; font-size:13px; color:var(--muted)}
  .wp-v{grid-column:1; font-size:19px; line-height:1.25}
  .wp-more{grid-column:2; grid-row:1/4; align-self:center; font-size:14px; font-weight:600; color:var(--forest)}
  .wp-day{padding:12px 0; border-top:1px solid var(--line); display:grid; gap:6px}
  .wp-day:first-child{border-top:0}
  .wp-day.locked .wp-date b::after{content:' · sabit'; font-weight:400; color:var(--muted)}
  .wp-date{display:flex; flex-wrap:wrap; align-items:center; gap:8px}
  .wp-dish{display:grid; grid-template-columns:auto 1fr; gap:0 10px; align-items:baseline; width:100%; text-align:left; padding:8px 10px; border-radius:12px; border:1px solid var(--line); background:var(--soft); color:var(--ink); cursor:pointer; min-height:44px}
  .wp-role{grid-row:1/3; font-size:12px; color:var(--muted); min-width:64px}
  .wp-dish small{color:var(--muted); font-size:12.5px}
  .wp-acts{display:flex; gap:6px}
  .wp-acts .btn{min-height:40px}`;
  document.head.appendChild(st);

  ['renderPantry', 'renderShop'].forEach(n => {
    const orig = window[n]; if(typeof orig !== 'function') return;
    window[n] = function(){ const r = orig.apply(this, arguments); try{ renderCard(); }catch(_){} return r; };
  });
  window.addEventListener('load', () => setTimeout(() => { try{ addMenuButton(); renderCard(); }catch(_){} }, 0));
  window.DNVWeek = { build, ensure, read, open };
})();

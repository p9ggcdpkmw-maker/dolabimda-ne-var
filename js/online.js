/* İnternetten tarif arama: Vikikitap (Türkçe) ve TheMealDB (İngilizce) */
let onlineResults = [];

async function getJSON(url, ms = 9000){
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try{
    const r = await fetch(url, { signal:ctl.signal });
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  }finally{ clearTimeout(timer); }
}

/* ---------- Vikikitap ---------- */
const WB = 'https://tr.wikibooks.org/w/api.php?format=json&origin=*&';
const UNITS = 'su bardağı|çay bardağı|yemek kaşığı|tatlı kaşığı|çay kaşığı|kahve kaşığı|adet|gram|gr|kg|kilo|litre|lt|ml|demet|diş|paket|dilim|tutam|bardak|kaşık|avuç';
const AMOUNT_RE = new RegExp('^((?:\\d+(?:[.,/]\\d+)?\\s*)+(?:' + UNITS + ')?)\\s+(.+)$', 'i');

function cleanWiki(t){
  return String(t || '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:Kategori|Category|Dosya|File|Resim):[^\]]*\]\]/gi, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1').replace(/<[^>]+>/g, '').replace(/'{2,}/g, '');
}

function wikiSection(text, nameRe){
  const parts = text.split(/^=+\s*(.+?)\s*=+\s*$/m);   // [önce, başlık1, içerik1, başlık2, ...]
  for(let i = 1; i < parts.length; i += 2){
    if(nameRe.test(parts[i])) return parts[i + 1] || '';
  }
  return '';
}
const bulletLines = s => s.split('\n').map(l => l.replace(/^[*#:;\s\d.)-]+/, '').trim()).filter(l => l.length > 1);

function parseWikibooks(title, wikitext){
  const text = cleanWiki(wikitext);
  const ingRaw = bulletLines(wikiSection(text, /malzeme|içindekiler/i));
  let steps = bulletLines(wikiSection(text, /yapılış|hazırlanış|yapım|tarif/i));
  if(steps.length === 1) steps = steps[0].split(/(?<=[.!?])\s+/).filter(s => s.length > 3);
  const ingredients = ingRaw.map(l => {
    const m = l.match(AMOUNT_RE);
    return m ? { name:m[2].trim(), amount:m[1].trim() } : { name:l, amount:'' };
  });
  if(!ingredients.length || !steps.length) return null;
  const base = title.replace(/^Yemek(?: Kitabı)?[:/]\s*/i, '').trim();
  return normalizeFood({
    name:base, cat:'Ana Yemek', cuisine:'Türk', ingredients, steps,
    source:'Vikikitap (CC BY-SA)', tip:'Vikikitap\'tan alındı. Süre, kalori ve fiyatı kontrol edip düzeltin.'
  });
}

async function searchWikibooks(q){
  const s = await getJSON(WB + 'action=query&list=search&srlimit=8&srsearch=' + encodeURIComponent(q + ' malzemeler yapılışı'));
  const hits = (s.query && s.query.search) || [];
  const pages = await Promise.all(hits.map(async h => {
    try{
      const p = await getJSON(WB + 'action=parse&prop=wikitext&page=' + encodeURIComponent(h.title));
      const f = parseWikibooks(h.title, p.parse.wikitext['*']);
      return f ? { site:'Vikikitap', lang:'tr', food:f, url:'https://tr.wikibooks.org/wiki/' + encodeURIComponent(h.title.replace(/ /g, '_')) } : null;
    }catch(e){ return null; }
  }));
  return pages.filter(Boolean);
}

/* ---------- TheMealDB ---------- */
const MEAL_CAT = { Dessert:'Tatlı', Seafood:'Balık & Deniz', Starter:'Başlangıç', Breakfast:'Kahvaltılık', Side:'Ara Sıcak', Pasta:'Pilav & Makarna' };
const MEAL_AREA = { Turkish:'Türk', Italian:'İtalyan', French:'Fransız', American:'Amerikan', British:'Diğer', Indian:'Hint', Mexican:'Meksika',
  Chinese:'Uzak Doğu', Japanese:'Uzak Doğu', Thai:'Uzak Doğu', Vietnamese:'Uzak Doğu', Malaysian:'Uzak Doğu',
  Greek:'Akdeniz', Moroccan:'Akdeniz', Egyptian:'Akdeniz', Tunisian:'Akdeniz', Spanish:'Akdeniz' };

function mealToFood(m){
  const ingredients = [];
  for(let i = 1; i <= 20; i++){
    const n = (m['strIngredient' + i] || '').trim();
    if(n) ingredients.push({ name:n, amount:(m['strMeasure' + i] || '').trim() });
  }
  let steps = String(m.strInstructions || '').split(/\r?\n/).map(s => s.replace(/^\s*(step\s*)?\d+[.)]?\s*/i, '').trim()).filter(s => s.length > 3);
  if(steps.length <= 2) steps = steps.join(' ').split(/(?<=[.!?])\s+/).filter(s => s.length > 3);
  if(!ingredients.length || !steps.length) return null;
  return normalizeFood({
    name:m.strMeal, cat:MEAL_CAT[m.strCategory] || 'Ana Yemek', cuisine:MEAL_AREA[m.strArea] || 'Diğer',
    ingredients, steps, source:'TheMealDB (İngilizce)',
    tip:'Bu tarif İngilizce. İsterseniz adımları Türkçeye çevirip kaydedin; malzeme adları İngilizce olduğu için buzdolabı eşleşmesi çalışmayabilir.'
  });
}

async function searchMealDB(q){
  const r = await getJSON('https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(q));
  return (r.meals || []).map(m => { const f = mealToFood(m); return f ? { site:'TheMealDB', lang:'en', food:f, thumb:m.strMealThumb || '' } : null; }).filter(Boolean);
}

/* ---------- Arayüz ---------- */
function onlineCard(r, i){
  const f = r.food;
  return `<div class="o-card">
    ${r.thumb ? `<img src="${esc(r.thumb)}/preview" alt="" loading="lazy" style="width:100%;height:110px;object-fit:cover;border-radius:10px">` : ''}
    <div><b>${esc(f.name)}</b><br><small>${esc(r.site)} · ${r.lang === 'tr' ? 'Türkçe' : 'İngilizce'} · ${f.ingredients.length} malzeme · ${f.steps.length} adım</small></div>
    <div class="row">
      <button type="button" class="btn sm" data-oadd="${i}">${uiIcon('plus')} Kontrol et ve ekle</button>
      ${r.url ? `<a class="btn ghost sm" href="${esc(r.url)}" target="_blank" rel="noopener">Kaynak</a>` : ''}
    </div></div>`;
}

async function runOnlineSearch(){
  const q = $('#oQuery').value.trim();
  const box = $('#oResults');
  if(q.length < 2){ toast('En az 2 harf yaz.'); return; }
  if(!navigator.onLine){ box.innerHTML = '<p class="muted">İnternet bağlantısı yok.</p>'; return; }
  box.innerHTML = '<p class="muted">Aranıyor...</p>';
  $('#oSearchBtn').disabled = true;
  const [wb, md] = await Promise.allSettled([searchWikibooks(q), searchMealDB(q)]);
  $('#oSearchBtn').disabled = false;
  onlineResults = [...(wb.status === 'fulfilled' ? wb.value : []), ...(md.status === 'fulfilled' ? md.value : [])];
  const failed = [wb, md].filter(x => x.status === 'rejected').length;
  if(!onlineResults.length){
    box.innerHTML = `<p class="muted">${failed === 2 ? 'Kaynaklara ulaşılamadı. Daha sonra tekrar deneyin.' : 'Sonuç bulunamadı. Başka bir yazımla deneyin veya "Tarif Ekle" ile kendin yaz.'}</p>`;
    return;
  }
  box.innerHTML = `<div class="o-grid">${onlineResults.map(onlineCard).join('')}</div>` +
    (failed ? '<p class="muted" style="margin-top:8px">Kaynaklardan biri yanıt vermedi.</p>' : '');
}

function initOnline(){
  $('#oSearchBtn').addEventListener('click', runOnlineSearch);
  $('#oQuery').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); runOnlineSearch(); } });
  $('#rSearch').addEventListener('input', e => { $('#oQuery').value = e.target.value; });
  $('#oResults').addEventListener('click', e => {
    const b = e.target.closest('[data-oadd]'); if(!b) return;
    const r = onlineResults[+b.dataset.oadd]; if(r) openForm(r.food);
  });
}

/* Kolay Ürün Ekleme Motoru: Fiş Tarama (OCR), Barkod Okutma, Kamera ile SKT Okuma ve Son/Sık Kullanılanlar (v18)
 * - A. Fiş Tarama (OCR): Market fişi fotoğrafından ürünleri ve miktarları çıkarır, Türkiye market kısaltmalarıyla katalogdan eşleştirir,
 *   mutfakta zaten olup olmadığını gösterir ve toplu onay ile tek dokunuşta ekler. Fişte olmayan bilgileri (örn. SKT) asla uydurmaz.
 *   Fiş görüntüleri sunucuya gönderilmez, cihaz belleğinde işlenir ve işlem bitince silinir.
 * - B. Barkod Okutma: Kamera (BarcodeDetector API + OpenFoodFacts Türkiye + Yerel Barkod Kataloğu) ile ürün adı, marka, paket gramajı ve birimini getirir.
 * - C. Kamera ile SKT Okuma: Ambalaj üzerindeki SKT/TETT tarihini okur, tahmin yürütmez, kullanıcıya onaylatır.
 * - D. Hızlı Ekleme: Son eklenen ürünler ve en sık kullanılan ürünler istatistiği.
 */

/* Türkiye Market Fişi Kısaltma Sözlüğü (BİM, A101, Migros, Şok, CarrefourSA fiş formatları) */
const RECEIPT_ALIASES = [
  { re:/\b(dana\s*kiyma|kiyma\s*dana|et\s*kiyma)\b/i, name:'Dana Kıyma' },
  { re:/\b(dana\s*kusbasi|kusbasi\s*dana|dana\s*sote)\b/i, name:'Dana Kuşbaşı' },
  { re:/\b(dana\s*antrikot|dana\s*biftek|dana\s*bonfile)\b/i, name:'Dana Antrikot / Biftek' },
  { re:/\b(pilic\s*bonfile|tavuk\s*gogus|pilic\s*gogus|tavuk\s*fileto)\b/i, name:'Tavuk Göğsü (Fileto)' },
  { re:/\b(pilic\s*baget|tavuk\s*but|pilic\s*but|pilic\s*pirzola|tavuk\s*kanat)\b/i, name:'Tavuk But / Baget' },
  { re:/\b(sucuk|kangal\s*sucuk|fermente\s*sucuk)\b/i, name:'Sucuk' },
  { re:/\b(yumurta|gezen\s*tavuk\s*yum|organik\s*yum)\b/i, name:'Yumurta' },
  { re:/\b(suzme\s*yogurt)\b/i, name:'Süzme Yoğurt' },
  { re:/\b(yogurt|tava\s*yogurt|kaymakli\s*yog)\b/i, name:'Yoğurt' },
  { re:/\b(tam\s*yagli\s*sut|yarim\s*yagli\s*sut|uht\s*sut|gunluk\s*sut|laktozsuz\s*sut|\bsut\b)\b/i, name:'Süt' },
  { re:/\b(beyaz\s*peynir|suzme\s*peynir|ezine\s*peynir)\b/i, name:'Beyaz Peynir' },
  { re:/\b(taze\s*kasar|kasar\s*peynir|tost\s*peynir)\b/i, name:'Kaşar Peyniri' },
  { re:/\b(tulum\s*peynir)\b/i, name:'Tulum Peyniri' },
  { re:/\b(lor\s*peynir|\blor\b)\b/i, name:'Lor Peyniri' },
  { re:/\b(labne|krem\s*peynir)\b/i, name:'Labne / Krem Peynir' },
  { re:/\b(tereyag|tere\s*yagi)\b/i, name:'Tereyağı' },
  { re:/\b(sivi\s*krema|yemek\s*kremasi|\bkrema\b)\b/i, name:'Sıvı Krema' },
  { re:/\b(domates\s*salca|salca\s*domates)\b/i, name:'Domates Salçası' },
  { re:/\b(biber\s*salca|salca\s*biber)\b/i, name:'Biber Salçası' },
  { re:/\b(salkim\s*domates|ceri\s*domates|\bdomates\b)\b/i, name:'Domates' },
  { re:/\b(salatalik|orn\s*hiyar|badem\s*hiyar)\b/i, name:'Salatalık' },
  { re:/\b(kuru\s*sogan|\bsogan\b)\b/i, name:'Kuru Soğan' },
  { re:/\b(patates)\b/i, name:'Patates' },
  { re:/\b(kapya\s*biber|kirmizi\s*biber)\b/i, name:'Kapya Biber' },
  { re:/\b(sivri\s*biber|carliston\s*biber|yesil\s*biber)\b/i, name:'Yeşil Biber (Sivri / Çarliston)' },
  { re:/\b(kultur\s*mantar|\bmantar\b)\b/i, name:'Mantar' },
  { re:/\b(limon)\b/i, name:'Limon' },
  { re:/\b(yerli\s*muz|ithal\s*muz|\bmuz\b)\b/i, name:'Muz' },
  { re:/\b(baldo\s*pirinc|osmancik\s*pirinc|\bpirinc\b)\b/i, name:'Pirinç' },
  { re:/\b(pilavlik\s*bulgur)\b/i, name:'Pilavlık Bulgur' },
  { re:/\b(koftelik\s*bulgur|ince\s*bulgur)\b/i, name:'İnce Bulgur (Köftelik)' },
  { re:/\b(kirmizi\s*mercimek|yaprak\s*mercimek)\b/i, name:'Kırmızı Mercimek' },
  { re:/\b(nohut)\b/i, name:'Nohut' },
  { re:/\b(kuru\s*fasulye)\b/i, name:'Kuru Fasulye' },
  { re:/\b(spagetti|lazanya)\b/i, name:'Spagetti / Lazanya' },
  { re:/\b(makarna|burgu|penne|fiyonk|kelebek)\b/i, name:'Makarna (Burgu / Penne)' },
  { re:/\b(sizma\s*zeytinyag|riviera\s*zeytinyag|zeytinyag)\b/i, name:'Zeytinyağı' },
  { re:/\b(aycicek\s*yag|sivi\s*yag)\b/i, name:'Ayçiçek / Sıvı Yağ' },
  { re:/\b(toz\s*seker|kup\s*seker)\b/i, name:'Toz Şeker / Pudra Şekeri' },
  { re:/\b(bugday\s*unu|\bun\b)\b/i, name:'Buğday Unu (Beyaz Un)' },
  { re:/\b(ekmek|tost\s*ekmegi|tam\s*bugday\s*ekm)\b/i, name:'Ekmek / Pide' },
  { re:/\b(ton\s*baligi|dardanel\s*ton)\b/i, name:'Ton Balığı (Konserve)' }
];

/* Fişte ürün olmayan gürültü satırları (Toplam, KDV, Kredi Kartı, Tarih, Mersis vb.) */
const RECEIPT_IGNORE_RE = /\b(toplam|topkdv|kdv|nakit|kredi|karti|banka|pos|onay\s*kodu|fis\s*no|saat|tarih|mersis|vergi\s*dairesi|vkn|tckn|tesekkur|iyi\s*gunler|kasiyer|magaza|sube|ara\s*toplam|para\s*ustu|indirim|kampanya|eku\s*no|z\s*no|ticaret|a\.\s?s|ltd|toptan|perakende|adres|www|fatura)\b/i;

let videoStream = null;
let receiptParsedRows = [];

function stopCameraStream(){
  if(videoStream){
    videoStream.getTracks().forEach(t => t.stop());
    videoStream = null;
  }
}

/* ============================================================================
 * 1. SON EKLENENLER VE SIK KULLANILAN ÜRÜNLER İSTATİSTİĞİ
 * ============================================================================ */
function getUsageStats(){
  const key = kitchenScopedKey('dnv_usage_stats');
  const st = store.read(key, { recent: [], counts: {} });
  return {
    recent: Array.isArray(st.recent) ? st.recent : [],
    counts: (st.counts && typeof st.counts === 'object') ? st.counts : {}
  };
}

function recordProductUsage(name){
  name = String(name || '').trim();
  if(!name) return;
  const key = kitchenScopedKey('dnv_usage_stats');
  const st = getUsageStats();
  st.recent = [name, ...st.recent.filter(x => normIng(x) !== normIng(name))].slice(0, 12);
  st.counts[name] = (Number(st.counts[name]) || 0) + 1;
  store.write(key, st);
}

function getRecentAndFrequentProducts(){
  const st = getUsageStats();
  const recent = st.recent.filter(n => !pantry.some(p => normIng(p.name) === normIng(n) && p.qty > 0)).slice(0, 8);
  const frequent = Object.entries(st.counts)
    .sort((a, b) => b[1] - a[1])
    .map(e => e[0])
    .filter(n => !pantry.some(p => normIng(p.name) === normIng(n) && p.qty > 0))
    .slice(0, 8);
  return { recent, frequent };
}

/* ============================================================================
 * 2. BARKOD ARAMA VE KAMERA İLE OKUTMA
 * ============================================================================ */
function getCustomBarcodes(){
  return store.read('dnv_custom_barcodes', {}) || {};
}

function saveCustomBarcode(barcode, meta){
  const all = getCustomBarcodes();
  all[String(barcode).trim()] = meta;
  store.write('dnv_custom_barcodes', all);
}

/* ---------- Open Food Facts API v3 ----------
 * Uç nokta: GET https://world.openfoodfacts.org/api/v3/product/{barkod}?fields=...   (ürün yoksa HTTP 404 + errors[].message.id = product_not_found)
 * Okuma sınırı: ürün sorgusu dakikada ~100 istek (IP başına); gereksiz çağrı yapılmaz: yalnızca kullanıcı "Sorgula"ya basınca/kamera okuyunca,
 * sonuçlar cihazda önbelleğe alınır (bulunan 30 gün, bulunamayan 1 gün), aynı barkod için eşzamanlı istek tek isteğe indirilir.
 * Lisans: veritabanı ODbL, görseller CC BY-SA. Kaynak gösterimi sonuç ekranında yapılır.
 */
const OFF_BASE = 'https://world.openfoodfacts.org/api/v3/product/';
const OFF_FIELDS = 'code,product_name,product_name_tr,generic_name,brands,quantity,product_quantity,product_quantity_unit,packaging,image_front_small_url,nutriments,nutriscore_grade';
const OFF_CACHE_KEY = 'dnv_off_cache';
const OFF_TTL_FOUND = 30 * 86400000, OFF_TTL_MISS = 86400000, OFF_CACHE_MAX = 200;
const offInflight = {};
let offCalls = [];     // son 60 sn'deki istek zamanları (istemci tarafı sigorta)

/* EAN-8/UPC-A/EAN-13/GTIN-14 kontrol hanesi: elle yazılan hatalı barkodu sorgulamadan yakalar */
function barcodeChecksumOk(code){
  if(![8, 12, 13, 14].includes(code.length)) return false;
  const d = code.split('').map(Number), chk = d.pop();
  const sum = d.reverse().reduce((t, n, i) => t + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - sum % 10) % 10 === chk;
}

function offCacheRead(code){
  const c = store.read(OFF_CACHE_KEY, {}) || {};
  const e = c[code]; if(!e) return null;
  return (Date.now() - e.t < (e.res && e.res.found ? OFF_TTL_FOUND : OFF_TTL_MISS)) ? e.res : null;
}
function offCacheWrite(code, res){
  const c = store.read(OFF_CACHE_KEY, {}) || {};
  c[code] = { t: Date.now(), res };
  const keys = Object.keys(c);
  if(keys.length > OFF_CACHE_MAX) keys.sort((a, b) => c[a].t - c[b].t).slice(0, keys.length - OFF_CACHE_MAX).forEach(k => delete c[k]);
  store.write(OFF_CACHE_KEY, c);
}

/* "450g", "1 L", "2 x 160 g", product_quantity(+unit) → { netWeight, netUnit } (g veya ml) */
function parseOffQuantity(pr){
  const num = Number(pr.product_quantity), unit = String(pr.product_quantity_unit || '').toLowerCase();
  const conv = (v, u) => {
    if(!(v > 0)) return null;
    if(u === 'kg') return { netWeight: v * 1000, netUnit:'g' };
    if(u === 'g' || u === 'gr') return { netWeight: v, netUnit:'g' };
    if(u === 'l' || u === 'lt') return { netWeight: v * 1000, netUnit:'ml' };
    if(u === 'cl') return { netWeight: v * 10, netUnit:'ml' };
    if(u === 'ml') return { netWeight: v, netUnit:'ml' };
    return null;
  };
  const a = conv(num, unit); if(a) return a;
  const m = String(pr.quantity || '').toLocaleLowerCase('tr-TR').replace(',', '.').match(/(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|gr|g|lt|l|cl|ml)\b/);
  if(m){ const r = conv(parseFloat(m[2]) * (m[1] ? parseInt(m[1], 10) : 1), m[3]); if(r) return r; }
  return { netWeight:0, netUnit:'g' };
}

function parseOffProduct(code, pr){
  const rawTitle = (pr.product_name_tr || pr.product_name || pr.generic_name || '').trim();
  const brand = String(pr.brands || '').split(',')[0].trim();
  const { netWeight, netUnit } = parseOffQuantity(pr);
  const n = pr.nutriments || {};
  const pick = k => (typeof n[k + '_100g'] === 'number' ? n[k + '_100g'] : (typeof n[k] === 'number' ? n[k] : null));
  const nutrition = {
    kcal: typeof n['energy-kcal_100g'] === 'number' ? n['energy-kcal_100g'] : (typeof n['energy-kcal'] === 'number' ? n['energy-kcal'] : null),
    fat: pick('fat'), saturatedFat: pick('saturated-fat'), carbs: pick('carbohydrates'), sugars: pick('sugars'), protein: pick('proteins'), salt: pick('salt')
  };
  const hasNutrition = Object.values(nutrition).some(v => v !== null);
  const packaging = String(pr.packaging || '').replace(/\ben:/gi, '').trim();
  const matchedCat = rawTitle ? matchReceiptLineToCatalog(rawTitle) : null;
  const canonicalName = matchedCat ? matchedCat.name : (rawTitle || '');
  const missing = [];
  if(!rawTitle) missing.push('ürün adı');
  if(!brand) missing.push('marka');
  if(!netWeight) missing.push('net ağırlık/hacim');
  if(!packaging) missing.push('ambalaj bilgisi');
  if(!pr.image_front_small_url) missing.push('görsel');
  if(!hasNutrition) missing.push('besin değerleri');
  return {
    found: true, barcode: code, source: 'Open Food Facts',
    name: canonicalName || 'Adı bilinmeyen ürün', nameMissing: !canonicalName,
    brand, title: brand && rawTitle && !rawTitle.toLocaleLowerCase('tr-TR').includes(brand.toLocaleLowerCase('tr-TR')) ? `${brand} ${rawTitle}` : rawTitle,
    unit: matchedCat ? matchedCat.unit : (netWeight ? 'paket' : 'adet'), qty: 1,
    netWeight: netWeight || (matchedCat && matchedCat.netWeight) || 0, netUnit: netWeight ? netUnit : ((matchedCat && matchedCat.netUnit) || 'g'),
    storage: matchedCat ? matchedCat.storage : guessStorage(canonicalName || rawTitle || 'ürün'),
    packaging, imageUrl: pr.image_front_small_url || '', nutrition: hasNutrition ? nutrition : null,
    nutriscore: /^[a-e]$/i.test(pr.nutriscore_grade || '') ? pr.nutriscore_grade.toUpperCase() : '', missing
  };
}

async function lookupBarcode(barcode){
  const code = String(barcode || '').replace(/\D/g, '');
  if(code.length < 8 || code.length > 14) return { error:'Geçerli bir barkod numarası girin (8–14 hane).' };
  if(!barcodeChecksumOk(code)) return { error:'Barkod numarası hatalı görünüyor (kontrol hanesi uyuşmuyor). Rakamları kontrol edin.' };

  // Önce evde bu barkodlu ürün var mı? (tekrar alınan ürün: ağ gerekmez, adı/birimi/markası aynen gelir)
  const own = pantry.find(p => p.barcode === code);
  if(own) return { found:true, barcode:code, source:'Evinizde kayıtlı', name:own.name, brand:own.brand || '', title:own.name, unit:own.unit, qty:1,
    netWeight:own.netWeight || 0, netUnit:own.netUnit || 'g', storage:own.storage, packaging:'', imageUrl:own.imageUrl || '', nutrition:null, nutriscore:'', missing:[], ownItem:true };
  const custom = getCustomBarcodes()[code];
  if(custom) return { found:true, barcode:code, source:'Sizin kaydınız', ...custom };

  const cached = offCacheRead(code);
  if(cached) return Object.assign({}, cached, { cached:true });
  if(!navigator.onLine) return { found:false, barcode:code, offline:true };
  if(offInflight[code]) return offInflight[code];

  const now = Date.now(); offCalls = offCalls.filter(t => now - t < 60000);
  if(offCalls.length >= 10) return { error:'Çok sık sorgulama yapıldı. Bir dakika bekleyip tekrar deneyin.' };
  offCalls.push(now);

  offInflight[code] = (async () => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
    try{
      const r = await fetch(`${OFF_BASE}${encodeURIComponent(code)}?fields=${OFF_FIELDS}`, { signal: ctl.signal, credentials:'omit', cache:'no-store' });
      if(r.status === 404){ const res = { found:false, barcode:code }; offCacheWrite(code, res); return res; }
      if(r.status === 429) return { error:'Open Food Facts sorgu sınırına ulaşıldı. Biraz sonra tekrar deneyin.' };
      if(!r.ok) return { error:`Open Food Facts şu an yanıt vermiyor (HTTP ${r.status}). Ürünü elle ekleyebilirsiniz.` };
      const d = await r.json();
      if(d && d.status === 'success' && d.product){ const res = parseOffProduct(code, d.product); offCacheWrite(code, res); return res; }
      const res = { found:false, barcode:code }; offCacheWrite(code, res); return res;
    }catch(e){
      return { error: e && e.name === 'AbortError' ? 'Open Food Facts zaman aşımına uğradı. Tekrar deneyin veya ürünü elle ekleyin.' : 'Open Food Facts\'e ulaşılamadı (internet/ağ). Ürünü elle ekleyebilirsiniz.' };
    }finally{ clearTimeout(timer); delete offInflight[code]; }
  })();
  return offInflight[code];
}

function openBarcodeModal(){
  stopCameraStream();
  const box = $('#barcodeBody'); if(!box) return;
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🏷️ Barkod Okut veya Numara Gir</h2>
    <p class="muted" style="margin-bottom:12px">Ürün ambalajındaki barkodu kameraya gösterin veya barkod numarasını yazın. Ürün bilgisi Open Food Facts'ten gelir; hiçbir şey siz onaylamadan stoğa eklenmez.</p>

    <div class="cam-box" id="bcCamWrap" hidden>
      <video id="bcVideo" playsinline muted style="width:100%;max-height:220px;border-radius:12px;background:#000;object-fit:cover"></video>
      <div class="center" style="margin-top:6px">
        <button type="button" class="btn ghost sm" id="bcStopCamBtn">⏹️ Kamerayı Kapat</button>
      </div>
    </div>

    <div class="row" style="margin-bottom:12px">
      <button type="button" class="btn sm" id="bcStartCamBtn">📷 Kamerayı Aç</button>
    </div>

    <div class="add-row" style="margin-bottom:14px">
      <input id="bcManualInp" placeholder="Barkod numarası (8–14 hane)" inputmode="numeric">
      <button type="button" class="btn" id="bcLookupBtn">Sorgula</button>
    </div>

    <div id="bcResultArea"></div>`;

  openModal('barcodeModal');

  const runLookup = async (code) => {
    $('#bcManualInp').value = code;
    const resBox = $('#bcResultArea');
    resBox.innerHTML = '<p class="muted">Barkod sorgulanıyor...</p>';
    const res = await lookupBarcode(code);
    if(res.error){ resBox.innerHTML = `<p class="muted" style="color:var(--danger)">${esc(res.error)}</p>`; return; }

    if(res.found){
      const existing = res.nameMissing ? null : findExactPantryItem(res.name);
      const nu = res.nutrition;
      const fmtN = (v, u) => v === null || v === undefined ? '<span class="muted">bilgi yok</span>' : `${num(v)} ${u}`;
      const nutriHtml = nu ? `
        <details style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">🥗 Besin değerleri (100 g / 100 ml)${res.nutriscore ? ` · Nutri-Score ${esc(res.nutriscore)}` : ''}</summary>
          <div class="cols" style="margin-top:6px;font-size:13px">
            <div>Enerji: <b>${fmtN(nu.kcal, 'kcal')}</b></div><div>Yağ: <b>${fmtN(nu.fat, 'g')}</b></div><div>Doymuş yağ: <b>${fmtN(nu.saturatedFat, 'g')}</b></div>
            <div>Karbonhidrat: <b>${fmtN(nu.carbs, 'g')}</b></div><div>Şeker: <b>${fmtN(nu.sugars, 'g')}</b></div><div>Protein: <b>${fmtN(nu.protein, 'g')}</b></div><div>Tuz: <b>${fmtN(nu.salt, 'g')}</b></div>
          </div></details>` : '';
      resBox.innerHTML = `
        <div class="card pad" style="background:var(--soft)">
          <div class="row spread">
            <div>
              <span class="badge">${esc(res.source)} · ${esc(res.barcode)}</span>
              <h3 style="margin-top:6px">${esc(res.title || res.name)}</h3>
              <div class="muted">${res.nameMissing ? '<b>Ürün adı kayıtlı değil — aşağıya yazın.</b>' : `Katalog adı: <b>${esc(res.name)}</b>`} ${res.brand ? `· Marka: <b>${esc(res.brand)}</b>` : ''}${res.packaging ? ` · Ambalaj: ${esc(res.packaging)}` : ''}${res.cached ? ' · <small>(önbellekten)</small>' : ''}</div>
              ${res.missing && res.missing.length ? `<div style="margin-top:4px;color:var(--amber);font-size:12px;font-weight:700">⚠️ Veritabanında eksik: ${esc(res.missing.join(', '))}. Eksik alanları kendiniz doldurabilirsiniz.</div>` : ''}
              ${existing ? `<div style="margin-top:4px;color:var(--amber);font-size:12px;font-weight:700">ℹ️ Mutfakta zaten var: ${esc(fmtStock(existing))} (${STORAGE_LABELS[existing.storage]})</div>` : ''}
            </div>
            ${res.imageUrl ? `<img src="${esc(res.imageUrl)}" alt="" style="width:64px;height:64px;object-fit:contain;border-radius:8px;background:#fff">` : ''}
          </div>
          ${nutriHtml}
          <div class="cols" style="margin-top:12px">
            <label class="field"><span>Ürün adı *</span><input id="bcAddName" value="${res.nameMissing ? '' : esc(res.name)}" placeholder="Örn: Kakaolu Bisküvi"></label>
            <label class="field"><span>Miktar (${esc(res.unit)})</span>
              <input type="number" id="bcAddQty" min="0.25" step="0.5" value="${res.qty || 1}">
            </label>
            ${res.netWeight ? `<label class="field"><span>Paket Net Ağırlık (${esc(res.netUnit || 'g')})</span>
              <input type="number" id="bcAddNet" value="${res.netWeight}">
            </label>` : ''}
            ${res.netWeight ? '' : `<label class="field"><span>Paket Net Ağırlık (g/ml) — bilinmiyor</span><input type="number" id="bcAddNet" placeholder="İsteğe bağlı"></label>`}
            <label class="field"><span>Saklama Alanı</span>
              <select id="bcAddStorage">
                <option value="fridge" ${res.storage === 'fridge' ? 'selected' : ''}>🧊 Buzdolabı</option>
                <option value="pantry" ${res.storage === 'pantry' ? 'selected' : ''}>🗄️ Kiler</option>
              </select>
            </label>
            <label class="field"><span>SKT (İsteğe Bağlı)</span>
              <input type="date" id="bcAddExp">
            </label>
          </div>
          <div class="recipe-actions" style="margin-top:12px">
            <button type="button" class="btn sm" id="bcConfirmAddBtn">✅ Mutfağa Ekle</button>
          </div>
          ${res.source === 'Open Food Facts' ? `<p class="muted" style="margin-top:10px;font-size:11px">Ürün verileri <a href="https://world.openfoodfacts.org/product/${esc(res.barcode)}" target="_blank" rel="noopener noreferrer">Open Food Facts</a> topluluğundan alınmıştır (ODbL lisansı; görseller CC BY-SA). Veriler hatalı/eksik olabilir.</p>` : ''}
        </div>`;

      $('#bcConfirmAddBtn').onclick = () => {
        const finalName = ($('#bcAddName').value || '').trim();
        if(!finalName){ toast('Ürün adını yazın.'); return; }
        const added = addPantry(finalName, {
          barcode: res.barcode, brand: res.brand || '',
          unit: res.unit,
          qty: parseFloat($('#bcAddQty').value) || 1,
          netWeight: $('#bcAddNet') ? parseFloat($('#bcAddNet').value) || 0 : (res.netWeight || 0),
          netUnit: res.netUnit || 'g',
          storage: $('#bcAddStorage').value,
          expiryDate: $('#bcAddExp').value || ''
        });
        recordProductUsage(finalName);
        closeModal('barcodeModal');
        stopCameraStream();
        if(added){
          afterFridgeChange();
          toast(`${added.name} barkod ile eklendi ✓`);
        }
      };
    }else{
      // Barkod tanınmazsa kullanıcı ürünü hızlıca ekleyip barkodu kaydedebilmeli
      resBox.innerHTML = `
        <div class="card pad" style="background:var(--soft)">
          <b>🔍 "${esc(res.barcode)}" barkodu ${res.offline ? 'çevrimdışıyken sorgulanamadı' : 'Open Food Facts\'te bulunamadı'} — Hızlıca Tanımla ve Ekle</b>
          <div class="cols" style="margin-top:10px">
            <label class="field"><span>Ürün Adı (Katalogdan veya Yeni) *</span>
              <input id="bcNewName" placeholder="Örn: Beyaz Peynir">
            </label>
            <label class="field"><span>Marka (İsteğe Bağlı)</span>
              <input id="bcNewBrand" placeholder="Örn: İçim">
            </label>
            <label class="field"><span>Birim</span>
              <select id="bcNewUnit">
                <option value="paket">Paket</option><option value="kg">Kilo (kg)</option>
                <option value="lt">Litre (L)</option><option value="adet">Adet</option>
              </select>
            </label>
            <label class="field"><span>Paket Net Gramaj (g/ml)</span>
              <input type="number" id="bcNewNet" placeholder="Örn: 500" value="0">
            </label>
          </div>
          <div class="recipe-actions" style="margin-top:12px">
            <button type="button" class="btn sm" id="bcSaveAndAddBtn">💾 Barkodu Kaydet &amp; Mutfağa Ekle</button>
          </div>
        </div>`;

      $('#bcSaveAndAddBtn').onclick = () => {
        const nm = $('#bcNewName').value.trim();
        if(!nm){ toast('Ürün adı yazın.'); return; }
        const catMatch = findCatalogExact(nm);
        const finalName = catMatch ? catMatch.name : nm;
        const unit = $('#bcNewUnit').value;
        const netW = parseFloat($('#bcNewNet').value) || 0;
        const brand = $('#bcNewBrand').value.trim();
        const storage = catMatch ? catMatch.storage : guessStorage(finalName);

        saveCustomBarcode(res.barcode, {
          name: finalName,
          brand,
          title: brand ? `${brand} ${finalName}` : finalName,
          unit,
          qty: 1,
          netWeight: netW,
          netUnit: unit === 'lt' ? 'ml' : 'g',
          storage
        });
        const added = addPantry(finalName, { barcode: res.barcode, unit, qty:1, netWeight:netW, netUnit: unit === 'lt' ? 'ml' : 'g', storage });
        recordProductUsage(finalName);
        closeModal('barcodeModal');
        stopCameraStream();
        if(added){ afterFridgeChange(); toast(`${added.name} kaydedildi ve eklendi ✓`); }
      };
    }
  };

  $('#bcLookupBtn').onclick = () => runLookup($('#bcManualInp').value);
  $('#bcManualInp').onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); runLookup($('#bcManualInp').value); } };

  $('#bcStartCamBtn').onclick = async () => {
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      toast('Tarayıcınız kamera erişimini desteklemiyor.');
      return;
    }
    try{
      videoStream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' } });
      const vid = $('#bcVideo');
      vid.srcObject = videoStream;
      await vid.play();
      $('#bcCamWrap').hidden = false;
      if('BarcodeDetector' in window){
        const detector = new window.BarcodeDetector({ formats:['ean_13','ean_8','upc_a','upc_e','code_128'] });
        const scanLoop = async () => {
          if(!videoStream) return;
          try{
            const codes = await detector.detect(vid);
            if(codes && codes.length && codes[0].rawValue){
              const raw = codes[0].rawValue;
              stopCameraStream();
              $('#bcCamWrap').hidden = true;
              runLookup(raw);
              return;
            }
          }catch(e){}
          requestAnimationFrame(scanLoop);
        };
        requestAnimationFrame(scanLoop);
      }else{
        toast('Kamera açıldı. Cihazınızda otomatik barkod motoru yoksa numarayı aşağıya yazabilirsiniz.');
      }
    }catch(err){
      toast('Kamera açılamadı: İzin verildiğinden emin olun.');
    }
  };

  $('#bcStopCamBtn').onclick = () => {
    stopCameraStream();
    $('#bcCamWrap').hidden = true;
  };
}

/* ============================================================================
 * 3. MARKET FİŞİ TARAMA (OCR) VE TOPLU ÜRÜN ONAY SİSTEMİ
 * - Fişte olmayan hiçbir bilgi (özellikle SKT) uydurulmaz!
 * - Ürünler katalogla eşleştirilir, bilinmeyen ürünler açıkça işaretlenir.
 * - Aynı ürünün mutfakta zaten bulunup bulunmadığı gösterilir.
 * ============================================================================ */
function matchReceiptLineToCatalog(rawText){
  const clean = fold(rawText);
  for(const rule of RECEIPT_ALIASES){
    if(rule.re.test(clean)){
      return findCatalogExact(rule.name);
    }
  }
  // Doğrudan katalog ürün isimleriyle veya anahtar kelimelerle eşleştir
  for(const item of CATALOG){
    const itemNorm = normIng(item.name);
    if(clean.includes(itemNorm)) return item;
  }
  const tokens = clean.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length >= 3);
  for(const tok of tokens){
    const hit = CATALOG.find(c => normIng(c.name) === tok || normIng(c.name).startsWith(tok));
    if(hit) return hit;
  }
  return null;
}

/* Fiş metnini satır satır ayrıştır (Miktar, Paket Gramajı, Fiyat ve Katalog Eşleşmesi) */
function parseReceiptText(rawText){
  const lines = String(rawText || '').split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 3);
  const items = [];

  for(const line of lines){
    if(RECEIPT_IGNORE_RE.test(fold(line))) continue;
    // Sadece rakam veya tarih olan satırları atla
    if(/^[\d\s.,/*%-]+$/.test(line)) continue;

    // Satır sonundaki fiyatı yakala (Örn: *45,90 veya 125.00 TL)
    const priceMatch = line.match(/[*%]?\s*(\d{1,4}[.,]\d{2})\s*(?:tl|₺)?$/i);
    const price = priceMatch ? parseFloat(priceMatch[1].replace(',', '.')) : null;

    // Fiyat ve KDV yüzdelerini (%01, %10, %20) temizle
    let body = line
      .replace(/[*%]?\s*\d{1,4}[.,]\d{2}\s*(?:tl|₺)?$/i, '')
      .replace(/%\s*\d{1,2}\b/g, '')
      .trim();

    if(body.length < 2) continue;

    // Çarpan veya ağırlık yakala (Örn: "2 X", "1,250 KG", "500 G", "1 L", "400GR")
    let qty = 1;
    let unit = null;
    let netWeight = 0;
    let netUnit = 'g';

    const multMatch = body.match(/^(\d+)\s*[xX*]\s*(.+)$/);
    if(multMatch){
      qty = parseInt(multMatch[1], 10) || 1;
      body = multMatch[2].trim();
    }

    // OCR'ın sık yaptığı hata: "400G" → "4006" (G→6). Yalnızca 0 ile biten 2-3 haneli sayı + 6 için düzeltilir ve satırda UYARI gösterilir.
    let ocrNote = '';
    body = body.replace(/\b(\d{2,3}0)6\b(?![.,]\d)/g, (m, n) => { ocrNote = `OCR "${m}" okudu; "${n} G" olarak düzeltildi — kontrol edin`; return n + ' G'; });

    const weightMatch = body.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|gr|gram|g|lt|litre|l|ml|ad|adet)\b/i);
    if(weightMatch){
      const val = parseFloat(weightMatch[1].replace(',', '.'));
      const uRaw = weightMatch[2].toLowerCase();
      if(uRaw === 'kg' || uRaw === 'kilo'){
        unit = 'kg'; qty = val;
      }else if(uRaw === 'gr' || uRaw === 'gram' || uRaw === 'g'){
        if(val >= 1000){ unit = 'kg'; qty = val / 1000; }
        else { unit = 'paket'; netWeight = val; netUnit = 'g'; }
      }else if(uRaw === 'lt' || uRaw === 'litre' || uRaw === 'l'){
        unit = 'lt'; qty = val;
      }else if(uRaw === 'ml'){
        if(val >= 1000){ unit = 'lt'; qty = val / 1000; }
        else { unit = 'paket'; netWeight = val; netUnit = 'ml'; }
      }else if(uRaw === 'ad' || uRaw === 'adet'){
        unit = 'adet'; qty = val;
      }
    }

    const catMatch = matchReceiptLineToCatalog(body);
    const resolvedName = catMatch ? catMatch.name : body.replace(/\b\d+(?:[.,]\d+)?\s*(kg|gr|g|lt|l|ml)\b/gi, '').trim();
    if(!resolvedName || resolvedName.length < 2) continue;

    const finalUnit = unit || (catMatch ? catMatch.unit : 'adet');
    const finalStorage = catMatch ? catMatch.storage : guessStorage(resolvedName);
    const existing = findExactPantryItem(resolvedName);

    items.push({
      id: 'rc-' + uid(),
      rawLine: line,
      name: resolvedName,
      matchedCatalog: !!catMatch,
      unit: finalUnit,
      qty: qty || (catMatch ? catMatch.qty : 1),
      netWeight: netWeight || (catMatch && catMatch.netWeight) || 0,
      netUnit: netUnit || (catMatch && catMatch.netUnit) || 'g',
      price,
      storage: finalStorage,
      existingInKitchen: existing,
      selected: true,
      ocrNote
    });
  }
  return items;
}

/* Cihaz Üzerinde OCR Çalıştırıcı (Görüntü saklanmaz, yalnızca metin çıkarılır) */
async function extractTextFromImageFile(file, statusCallback){
  statusCallback('Görüntü cihaz üzerinde işleniyor (Hiçbir sunucuya kaydedilmez)...');
  // Eğer tarayıcıda Tesseract.js yüklüyse veya isteğe bağlı CDN üzerinden cihaz içi Worker başlatılabilirse kullan
  if(!window.Tesseract && navigator.onLine){
    try{
      statusCallback('Cihaz içi OCR motoru hazırlanıyor...');
      await new Promise((res, rej) => {
        const s = document.createElement('script');
        // Sürüm sabitlenmiş + SRI: CDN'deki dosya değişirse/ele geçirilirse tarayıcı çalıştırmaz.
        // Not: Tesseract'ın kendi çalışan betiği/çekirdeği/dil verisi de aynı CDN'den iner (SRI ile kapsanamaz) → README "Bilinen sınırlar".
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
        s.integrity = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F';
        s.crossOrigin = 'anonymous';
        s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }catch(e){}
  }
  if(window.Tesseract){
    try{
      statusCallback('Fiş üzerindeki yazılar okunuyor (OCR)...');
      const result = await window.Tesseract.recognize(file, 'tur+eng');
      if(result && result.data && result.data.text){
        return result.data.text;
      }
    }catch(e){}
  }
  return '';
}

function openReceiptModal(){
  receiptParsedRows = [];
  const box = $('#receiptBody'); if(!box) return;
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🧾 Market Fişi Tarama &amp; Toplu Ürün Ekleme</h2>
    <p class="muted" style="margin-bottom:12px">
      Alışverişten sonra ürünleri tek tek girmek yerine fişin fotoğrafını yükleyin veya fiş metnini yapıştırın.
      <b>Gizlilik:</b> Fiş fotoğrafınız hiçbir yerde saklanmaz, yalnızca cihaz üzerinde okunur. Fişte SKT yer almadığı için sistem sahte SKT üretmez.
    </p>

    <div class="row" style="margin-bottom:12px;flex-wrap:wrap">
      <label class="btn sm" style="cursor:pointer">
        📷 Fiş Fotoğrafı Seç / Çek
        <input type="file" id="rcPhotoInput" accept="image/*" capture="environment" hidden>
      </label>
      <button type="button" class="btn ghost sm" id="rcSampleBtn">🧪 Örnek Market Fişi Yükle (Test)</button>
    </div>

    <div id="rcStatus" class="muted" style="margin-bottom:8px"></div>

    <details style="margin-bottom:12px">
      <summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--accent-2)">📝 Fiş metnini görmek veya elle düzenlemek için dokunun</summary>
      <textarea id="rcRawText" rows="5" style="width:100%;margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--input);font-size:13px" placeholder="Örn:&#10;DOST SUT TAM YAGLI 1L   *34,50&#10;PINAR TAZE KASAR 400G   *149,00&#10;DANA KIYMA 500G         *245,00"></textarea>
      <button type="button" class="btn ghost sm" id="rcParseTextBtn" style="margin-top:6px">🔄 Metni Yeniden Çözümle</button>
    </details>

    <div id="rcTableWrap"></div>`;

  openModal('receiptModal');

  const renderParsedTable = (text) => {
    $('#rcRawText').value = text;
    receiptParsedRows = parseReceiptText(text);
    const wrap = $('#rcTableWrap');
    if(!receiptParsedRows.length){
      wrap.innerHTML = '<div class="empty"><span class="big">🧾</span>Fişten ürün okunamadı. Fotoğrafın net olduğundan emin olun veya yukarıdaki kutudan metni kontrol edin.</div>';
      return;
    }

    wrap.innerHTML = `
      <div class="row spread" style="margin-bottom:8px">
        <b>Bulunan Ürünler (${receiptParsedRows.length}) — Kontrol Edip Onaylayın</b>
        <small class="muted">SKT fişte yazmaz, tahmin edilmez. Biliyorsanız satırdaki SKT kutusunu doldurun; aynı ürünün farklı SKT'si ayrı parti olur.</small>
      </div>
      <div class="rc-list">
        ${receiptParsedRows.map((r, i) => `
          <div class="p-row ${r.matchedCatalog ? '' : 'row-unknown'}" data-rcidx="${i}">
            <input type="checkbox" data-rcsel="${i}" ${r.selected ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent)">
            <div class="p-main">
              <div class="p-title-line">
                <input value="${esc(r.name)}" data-rcname="${i}" style="font-weight:700;border:1px solid var(--line);border-radius:8px;padding:4px 8px;background:var(--input);width:170px">
                ${r.matchedCatalog
                  ? '<span class="st st-ok">✓ Katalog Eşleşti</span>'
                  : '<span class="st st-warn">❓ Bilinmeyen Ürün (Adı kontrol edin)</span>'}
                ${r.existingInKitchen
                  ? `<span class="st st-batch">🏠 Mutfakta var: ${esc(fmtStock(r.existingInKitchen))}</span>`
                  : ''}
              </div>
              <div class="p-sub">Fiş satırı: "${esc(r.rawLine)}" ${r.price ? `· ₺${num(r.price)}` : ''}</div>
              ${r.ocrNote ? `<div class="p-sub" style="color:var(--amber);font-weight:700">⚠️ ${esc(r.ocrNote)}</div>` : ''}
            </div>
            <div class="p-ctl" style="gap:6px">
              <input type="number" step="0.25" min="0.1" value="${r.qty}" data-rcqty="${i}" style="width:64px;padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input)">
              <select data-rcunit="${i}" style="padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input)">
                ${['adet','kg','lt','paket','seviye'].map(u => `<option value="${u}" ${r.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
              </select>
              <input type="date" data-rcexp="${i}" title="SKT (isteğe bağlı — boş bırakılırsa tarihsiz eklenir)" style="padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input);width:135px">
              <select data-rcstorage="${i}" style="padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input)">
                <option value="fridge" ${r.storage === 'fridge' ? 'selected' : ''}>🧊 Dolap</option>
                <option value="pantry" ${r.storage === 'pantry' ? 'selected' : ''}>🗄️ Kiler</option>
              </select>
            </div>
          </div>`).join('')}
      </div>
      <div class="recipe-actions" style="margin-top:14px">
        <button type="button" class="btn" id="rcApproveAllBtn">✅ Seçili Ürünleri Toplu Olarak Mutfağa Ekle</button>
        <button type="button" class="btn ghost sm" id="rcCancelBtn">Vazgeç</button>
      </div>`;

    $('#rcApproveAllBtn').onclick = () => {
      let addedCount = 0;
      receiptParsedRows.forEach((r, i) => {
        const selEl = wrap.querySelector(`[data-rcsel="${i}"]`);
        if(!selEl || !selEl.checked) return;
        const nameEl = wrap.querySelector(`[data-rcname="${i}"]`);
        const qtyEl = wrap.querySelector(`[data-rcqty="${i}"]`);
        const unitEl = wrap.querySelector(`[data-rcunit="${i}"]`);
        const stEl = wrap.querySelector(`[data-rcstorage="${i}"]`);
        const expEl = wrap.querySelector(`[data-rcexp="${i}"]`);

        const finalName = (nameEl ? nameEl.value : r.name).trim();
        if(!finalName) return;
        const finalQty = Math.max(0.1, parseFloat(qtyEl ? qtyEl.value : r.qty) || 1);
        const finalUnit = unitEl ? unitEl.value : r.unit;
        const finalStorage = stEl ? stEl.value : r.storage;

        const existing = findExactPantryItem(finalName);
        addPantry(finalName, {
          mode: existing ? 'merge_existing' : undefined,
          unit: finalUnit,
          qty: finalQty,
          netWeight: r.netWeight || 0,
          netUnit: r.netUnit || 'g',
          storage: finalStorage,
          expiryDate: expEl && expEl.value ? expEl.value : ''
        });
        recordProductUsage(finalName);
        addedCount++;
      });
      closeModal('receiptModal');
      afterFridgeChange();
      toast(`${addedCount} ürün fişten toplu olarak mutfağa eklendi ✓`);
    };

    $('#rcCancelBtn').onclick = () => closeModal('receiptModal');
  };

  $('#rcSampleBtn').onclick = () => {
    const sampleReceipt = [
      'MIGROS TICARET A.S.',
      'TARIH: 07/12/2026 SAAT: 18:42',
      'PINAR TAM YAGLI SUT 1L      %01  *39,90',
      'SUTAS TAZE KASAR 400G       %01  *145,00',
      'UZMAN KASAP DANA KIYMA 500G %01  *249,00',
      'GEZEN TAVUK YUMURTA 15 AD   %01  *89,50',
      'BARILLA BURGU MAKARNA 500G  %01  *28,75',
      'TAT DOMATES SALCASI 710G    %01  *64,90',
      'SALKIM DOMATES 1.25 KG      %01  *48,50',
      'YERLI MUZ 0.85 KG           %01  *52,00',
      'TOPKDV                            *7,18',
      'TOPLAM                           *717,55'
    ].join('\n');
    renderParsedTable(sampleReceipt);
  };

  $('#rcParseTextBtn').onclick = () => renderParsedTable($('#rcRawText').value);

  $('#rcPhotoInput').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if(!file) return;
    const st = $('#rcStatus');
    const txt = await extractTextFromImageFile(file, msg => { st.textContent = msg; });
    if(txt && txt.trim()){
      st.textContent = '✅ Fiş okundu. Lütfen aşağıdaki listeyi kontrol edip onaylayın.';
      renderParsedTable(txt);
    }else{
      st.textContent = '⚠️ Otomatik OCR metin çıkaramadı (İnternet kapalı olabilir veya görüntü bulanık). Fiş satırlarını kutuya yazıp çözümleyebilirsiniz.';
    }
  };
}

/* ============================================================================
 * 4. AMBALAJ ÜZERİNDEN KAMERA İLE SKT OKUMA (Tahmin yürütmez, onay alır)
 * ============================================================================ */
/* Ambalaj metninden TARİH ADAYLARI çıkarır. Asla tek bir tarihi "doğru" ilan etmez: hepsini etiketiyle listeler, kullanıcı seçip onaylar.
 *   label: 'skt' (SKT / TETT / Son Kullanma / Best before / EXP / BBE) · 'uretim' (ÜTT / Üretim / PROD / MFD) · '' (etiketsiz)
 *   precision: 'day' | 'month' (yalnızca AA/YYYY yazıyorsa ay sonu önerilir ve belirsiz sayılır)
 *   uncertain: gün/ay okunamayacak kadar şüpheli (geçersiz takvim günü, geçmiş tarih, 10 yıldan uzak) → kullanıcı mutlaka teyit etmeli */
const MONTHS_TXT = { oca:1, ocak:1, sub:2, subat:2, mar:3, mart:3, nis:4, nisan:4, may:5, mayis:5, haz:6, haziran:6, tem:7, temmuz:7, agu:8, agustos:8, eyl:9, eylul:9, eki:10, ekim:10, kas:11, kasim:11, ara:12, aralik:12,
  jan:1, feb:2, apr:4, jun:6, jul:7, aug:8, sep:9, sept:9, oct:10, nov:11, dec:12 };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const lastDayOf = (y, m) => new Date(y, m, 0).getDate();
function validDay(y, m, d){ const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d; }

function parseExpiryCandidates(text, refDate = new Date()){
  // OCR'ın sık karıştırdığı O→0 ve l/I→1 harflerini YALNIZCA rakam/ayraç bağlamında düzelt
  let s = String(text || '').replace(/(?<=[\d./\-])[Oo](?=[\d./\-])/g, '0').replace(/(?<=\d)[lI](?=[\d./\-])|(?<=[./\-])[lI](?=\d)/g, '1');
  const out = [], seen = new Set();
  const today0 = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const labelAt = idx => {
    const before = fold(s.slice(Math.max(0, idx - 24), idx));
    if(/(skt|s\.?k\.?t|tett|t\.?e\.?t\.?t|son\s*kul|best\s*before|bbe|exp|use\s*by)[^a-z0-9]*$/.test(before)) return 'skt';
    if(/(utt|u\.?t\.?t|uretim|ur\.?\s*tar|prod|mfd|manuf|pack)[^a-z0-9]*$/.test(before)) return 'uretim';
    return '';
  };
  const push = (y, m, d, precision, raw, idx) => {
    if(m < 1 || m > 12) return;
    if(precision === 'day' && !validDay(y, m, d)) { out.push({ date:'', raw, label:labelAt(idx), precision, uncertain:true, invalid:true }); return; }
    if(precision === 'month') d = lastDayOf(y, m);
    const date = iso(y, m, d);
    if(seen.has(date + precision)) return; seen.add(date + precision);
    const dt = new Date(y, m - 1, d);
    const farFuture = dt - today0 > 10 * 365 * 86400000;
    const past = dt < today0;
    out.push({ date, raw, label: labelAt(idx), precision, uncertain: precision === 'month' || farFuture || past, past, farFuture });
  };
  const yr = t => { const n = parseInt(t, 10); return t.length === 2 ? 2000 + n : n; };
  let m;
  // GG.AA.YYYY / GG/AA/YY / GG-AA-YYYY / GG AA YYYY
  const reD = /(?<!\d)(0?[1-9]|[12]\d|3[01])[./\-\s](0?[1-9]|1[0-2])[./\-\s](20\d\d|\d\d)(?!\d)/g;
  while((m = reD.exec(s))) push(yr(m[3]), +m[2], +m[1], 'day', m[0], m.index);
  // GG AAA YYYY (18 ARA 2026 / 18 DEC 26)
  const reT = /(?<!\d)(0?[1-9]|[12]\d|3[01])\s*[./\-]?\s*([A-Za-zÇĞİÖŞÜçğıöşü]{3,8})\.?\s*[./\-]?\s*(20\d\d|\d\d)(?!\d)/g;
  while((m = reT.exec(s))){ const mon = MONTHS_TXT[fold(m[2])]; if(mon) push(yr(m[3]), mon, +m[1], 'day', m[0], m.index); }
  // AA/YYYY (TETT 08/2027) ve AAA YYYY (DEC 2026) — gün YOK: ay sonu önerilir, belirsiz işaretlenir
  const reM = /(?<![\d./\-])(0?[1-9]|1[0-2])[./\-](20\d\d)(?!\d)/g;
  while((m = reM.exec(s))) push(+m[2], +m[1], 0, 'month', m[0], m.index);
  const reMT = /(?<![\dA-Za-z])([A-Za-zÇĞİÖŞÜçğıöşü]{3,8})\.?\s*[./\-]?\s*(20\d\d)(?!\d)/g;
  while((m = reMT.exec(s))){ const mon = MONTHS_TXT[fold(m[1])]; if(mon && !out.some(o => o.raw.includes(m[0]))) push(+m[2], mon, 0, 'month', m[0], m.index); }
  // Etiketli SKT adayı öne
  return out.sort((a, b) => (b.label === 'skt') - (a.label === 'skt') || (a.label === 'uretim') - (b.label === 'uretim'));
}

/* Geriye dönük: yalnızca tek ve KESİN (günü belli, etiketi SKT, geçerli) bir aday varsa döndürür; aksi hâlde null (kullanıcı seçer) */
function parseExpiryDateFromText(text){
  const c = parseExpiryCandidates(text).filter(x => x.date && !x.uncertain && x.label !== 'uretim');
  return c.length === 1 ? c[0].date : null;
}

function openExpiryScannerModal(targetInputId = 'pExpDate'){
  const box = $('#expScanBody'); if(!box) return;
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">📅 Ambalajdan SKT / TETT Tarihi Okuma</h2>
    <p class="muted" style="margin-bottom:12px">
      Ambalaj üzerindeki Son Kullanma Tarihinin fotoğrafını çekin veya üzerindeki tarih metnini okutun.
      <b>Kural:</b> Kamera tarihi net okuyamazsa sistem tahmini tarih uydurmaz; okunan tarih her zaman onayınıza sunulur.
    </p>
    <div class="row" style="margin-bottom:12px">
      <label class="btn sm" style="cursor:pointer">
        📷 Ambalaj Tarih Fotoğrafı Çek
        <input type="file" id="expPhotoInp" accept="image/*" capture="environment" hidden>
      </label>
    </div>
    <div id="expScanStatus" class="muted" style="margin-bottom:10px"></div>
    <label class="field"><span>Ambalajda Görünen Tarih Metni (Test veya OCR Çıktısı)</span>
      <div class="add-row">
        <input id="expRawTextInp" placeholder="Örn: SKT 18.12.2026 veya TETT 05/2027">
        <button type="button" class="btn ghost sm" id="expParseBtn">Tarihi Çözümle</button>
      </div>
    </label>
    <div id="expConfirmBox" style="margin-top:12px"></div>`;

  openModal('expScanModal');

  const showCandidate = (rawTxt) => {
    const cands = parseExpiryCandidates(rawTxt);
    const cBox = $('#expConfirmBox');
    if(!cands.length){
      cBox.innerHTML = `<div class="card pad" style="background:var(--soft);color:var(--danger)">
        ⚠️ Tarih okunamadı. Sistem tahmini tarih oluşturmaz. Tarihi takvimden kendiniz seçin veya daha net/yakın bir fotoğraf çekin.
      </div>`;
      return;
    }
    const labelTxt = { skt:'SKT / TETT', uretim:'Üretim tarihi (SKT DEĞİL)', '':'Etiketsiz tarih' };
    cBox.innerHTML = `
      <div class="card pad" style="background:var(--soft)">
        <b>Okunan tarihler — SKT olanı siz seçin</b>
        ${cands.map((c, i) => `
          <label class="p-row" style="cursor:${c.date ? 'pointer' : 'default'};opacity:${c.date ? 1 : .55}">
            <input type="radio" name="expPick" value="${i}" ${c.date ? '' : 'disabled'} ${i === 0 && c.label === 'skt' && !c.uncertain && cands.filter(x => x.label === 'skt').length === 1 ? 'checked' : ''}>
            <div class="p-main"><b>${c.date ? esc(fmtDate(c.date)) : 'Geçersiz tarih'}</b> <small class="muted">("${esc(c.raw)}")</small>
              <div class="p-sub">${esc(labelTxt[c.label])}${c.precision === 'month' ? ' · <b>yalnızca ay/yıl yazıyor; ay sonu önerildi, teyit edin</b>' : ''}${c.past ? ' · <b style="color:var(--danger)">geçmiş tarih</b>' : ''}${c.farFuture ? ' · <b>çok uzak tarih, okuma hatası olabilir</b>' : ''}${c.invalid ? ' · takvimde böyle bir gün yok' : ''}</div></div>
          </label>`).join('')}
        <small class="muted">Hiçbir tarih sizin seçip onaylamadan forma yazılmaz.</small>
        <div class="recipe-actions" style="margin-top:10px">
          <button type="button" class="btn sm" id="expApproveBtn">✅ Seçileni Onayla ve Kullan</button>
          <button type="button" class="btn ghost sm" id="expCancelBtn">Vazgeç</button>
        </div>
      </div>`;

    $('#expApproveBtn').onclick = () => {
      const pick = cBox.querySelector('input[name="expPick"]:checked');
      if(!pick){ toast('Önce hangi tarihin SKT olduğunu seçin.'); return; }
      const c = cands[+pick.value];
      if(c.label === 'uretim' && !confirm('Seçtiğiniz tarih üretim tarihi gibi görünüyor, son kullanma tarihi değil. Yine de kullanılsın mı?')) return;
      const target = $('#' + targetInputId);
      if(target) target.value = c.date;
      closeModal('expScanModal');
      toast(`SKT tarihi onaylandı: ${fmtDate(c.date)} ✓`);
    };
    $('#expCancelBtn').onclick = () => closeModal('expScanModal');
  };

  $('#expParseBtn').onclick = () => showCandidate($('#expRawTextInp').value);
  $('#expPhotoInp').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if(!file) return;
    const st = $('#expScanStatus');
    const txt = await extractTextFromImageFile(file, m => { st.textContent = m; });
    st.textContent = txt ? 'Görüntü tarandı.' : 'Metin çıkarılamadı.';
    $('#expRawTextInp').value = txt.trim();
    showCandidate(txt);
  };
}

function initScanner(){
  if($('#scanReceiptBtn')) $('#scanReceiptBtn').addEventListener('click', openReceiptModal);
  if($('#scanBarcodeBtn')) $('#scanBarcodeBtn').addEventListener('click', openBarcodeModal);
  if($('#scanExpBtn')) $('#scanExpBtn').addEventListener('click', () => openExpiryScannerModal('pExpDate'));

  ['barcodeModal', 'receiptModal', 'expScanModal'].forEach(mid => {
    const el = $('#' + mid);
    if(el) el.addEventListener('click', e => {
      if(e.target.id === mid){ stopCameraStream(); closeModal(mid); }
    });
  });
  if($('#barcodeClose')) $('#barcodeClose').addEventListener('click', () => { stopCameraStream(); closeModal('barcodeModal'); });
  if($('#receiptClose')) $('#receiptClose').addEventListener('click', () => closeModal('receiptModal'));
  if($('#expScanClose')) $('#expScanClose').addEventListener('click', () => closeModal('expScanModal'));
}

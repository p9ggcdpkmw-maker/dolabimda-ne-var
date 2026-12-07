/* Kolay Ürün Ekleme Motoru: Fiş Tarama (OCR), Barkod Okutma, Kamera ile SKT Okuma ve Son/Sık Kullanılanlar (v18)
 * - A. Fiş Tarama (OCR): Market fişi fotoğrafından ürünleri ve miktarları çıkarır, Türkiye market kısaltmalarıyla katalogdan eşleştirir,
 *   mutfakta zaten olup olmadığını gösterir ve toplu onay ile tek dokunuşta ekler. Fişte olmayan bilgileri (örn. SKT) asla uydurmaz.
 *   Fiş görüntüleri sunucuya gönderilmez, cihaz belleğinde işlenir ve işlem bitince silinir.
 * - B. Barkod Okutma: Kamera (BarcodeDetector API + OpenFoodFacts Türkiye + Yerel Barkod Kataloğu) ile ürün adı, marka, paket gramajı ve birimini getirir.
 * - C. Kamera ile SKT Okuma: Ambalaj üzerindeki SKT/TETT tarihini okur, tahmin yürütmez, kullanıcıya onaylatır.
 * - D. Hızlı Ekleme: Son eklenen ürünler ve en sık kullanılan ürünler istatistiği.
 */

/* Türkiye Marketlerinde Yaygın Barkod Veritabanı (Örnek Başlangıç + Kullanıcının Ekledikleriyle Büyüyen Yapı) */
const BUILTIN_BARCODES = {
  '8690526011011': { name:'Süt', brand:'Pınar', title:'Pınar Tam Yağlı Süt 1 L', unit:'lt', qty:1, netWeight:1000, netUnit:'ml', storage:'fridge' },
  '8690504011507': { name:'Süt', brand:'Sütaş', title:'Sütaş Günlük Süt 1 L', unit:'lt', qty:1, netWeight:1000, netUnit:'ml', storage:'fridge' },
  '8690504015000': { name:'Yoğurt', brand:'Sütaş', title:'Sütaş Kaymaklı Yoğurt 1 kg', unit:'kg', qty:1, netWeight:1000, netUnit:'g', storage:'fridge' },
  '8690504031109': { name:'Beyaz Peynir', brand:'Sütaş', title:'Sütaş Tam Yağlı Beyaz Peynir 500 g', unit:'paket', qty:1, netWeight:500, netUnit:'g', storage:'fridge' },
  '8690526063416': { name:'Kaşar Peyniri', brand:'Pınar', title:'Pınar Taze Kaşar Peyniri 400 g', unit:'paket', qty:1, netWeight:400, netUnit:'g', storage:'fridge' },
  '8690526085012': { name:'Labne / Krem Peynir', brand:'Pınar', title:'Pınar Labne 200 g', unit:'paket', qty:1, netWeight:200, netUnit:'g', storage:'fridge' },
  '8690526014210': { name:'Sucuk', brand:'Pınar', title:'Pınar Kangal Sucuk 250 g', unit:'paket', qty:1, netWeight:250, netUnit:'g', storage:'fridge' },
  '8690572000106': { name:'Makarna (Burgu / Penne)', brand:'Barilla', title:'Barilla Burgu Makarna 500 g', unit:'paket', qty:1, netWeight:500, netUnit:'g', storage:'pantry' },
  '8690506000103': { name:'Makarna (Burgu / Penne)', brand:'Pastavilla', title:'Pastavilla Kalem Makarna 500 g', unit:'paket', qty:1, netWeight:500, netUnit:'g', storage:'pantry' },
  '8690506000011': { name:'Spagetti / Lazanya', brand:'Filiz', title:'Filiz Spagetti 500 g', unit:'paket', qty:1, netWeight:500, netUnit:'g', storage:'pantry' },
  '8690624001013': { name:'Domates Salçası', brand:'Tat', title:'Tat Domates Salçası 710 g', unit:'paket', qty:1, netWeight:710, netUnit:'g', storage:'fridge' },
  '8690637001017': { name:'Domates Salçası', brand:'Tukaş', title:'Tukaş Domates Salçası 830 g', unit:'paket', qty:1, netWeight:830, netUnit:'g', storage:'fridge' },
  '8690555001014': { name:'Pirinç', brand:'Reis', title:'Reis Baldo Pirinç 1 kg', unit:'kg', qty:1, netWeight:1000, netUnit:'g', storage:'pantry' },
  '8690555002011': { name:'Kırmızı Mercimek', brand:'Reis', title:'Reis Kırmızı Mercimek 1 kg', unit:'kg', qty:1, netWeight:1000, netUnit:'g', storage:'pantry' },
  '8690555003018': { name:'Nohut', brand:'Reis', title:'Reis Koçbaşı Nohut 1 kg', unit:'kg', qty:1, netWeight:1000, netUnit:'g', storage:'pantry' },
  '8690555004015': { name:'Pilavlık Bulgur', brand:'Duru', title:'Duru Pilavlık Bulgur 1 kg', unit:'kg', qty:1, netWeight:1000, netUnit:'g', storage:'pantry' },
  '8690723001013': { name:'Zeytinyağı', brand:'Komili', title:'Komili Sızma Zeytinyağı 1 L', unit:'lt', qty:1, netWeight:1000, netUnit:'ml', storage:'pantry' },
  '8690723002010': { name:'Ayçiçek / Sıvı Yağ', brand:'Yudum', title:'Yudum Ayçiçek Yağı 1 L', unit:'lt', qty:1, netWeight:1000, netUnit:'ml', storage:'pantry' },
  '8690510001012': { name:'Buğday Unu (Beyaz Un)', brand:'Söke', title:'Söke Geleneksel Buğday Unu 2 kg', unit:'kg', qty:2, netWeight:2000, netUnit:'g', storage:'pantry' },
  '8690574001019': { name:'Çay / Ihlamur', brand:'Çaykur', title:'Çaykur Tiryaki Çayı 1000 g', unit:'paket', qty:1, netWeight:1000, netUnit:'g', storage:'pantry' },
  '8690632001012': { name:'Kahve', brand:'Kurukahveci Mehmet Efendi', title:'Türk Kahvesi 100 g', unit:'paket', qty:1, netWeight:100, netUnit:'g', storage:'pantry' },
  '8690526099118': { name:'Ton Balığı (Konserve)', brand:'Dardanel', title:'Dardanel Ton Balığı 2x160 g', unit:'paket', qty:1, netWeight:320, netUnit:'g', storage:'pantry' }
};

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
const RECEIPT_IGNORE_RE = /\b(toplam|topkdv|kdv|nakit|kredi|karti|banka|pos|onay\s*kodu|fis\s*no|saat|tarih|mersis|vergi\s*dairesi|vkn|tckn|tesekkur|iyi\s*gunler|kasiyer|magaza|sube|ara\s*toplam|para\s*ustu|indirim|kampanya|eku\s*no|z\s*no)\b/i;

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

async function lookupBarcode(barcode){
  const code = String(barcode || '').replace(/\D/g, '');
  if(!code || code.length < 8) return { error:'Geçerli bir barkod numarası girin (en az 8 hane).' };

  const custom = getCustomBarcodes()[code];
  if(custom) return { found:true, barcode:code, source:'Kullanıcı Kataloğu', ...custom };

  const builtin = BUILTIN_BARCODES[code];
  if(builtin) return { found:true, barcode:code, source:'Türkiye Market Kataloğu', ...builtin };

  // Çevrimiçiyse OpenFoodFacts veritabanından sorgula
  if(navigator.onLine){
    try{
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`, { method:'GET' });
      if(r.ok){
        const d = await r.json();
        if(d && d.status === 1 && d.product){
          const pr = d.product;
          const rawTitle = pr.product_name_tr || pr.product_name || '';
          const brand = (pr.brands || '').split(',')[0].trim();
          const qtyStr = String(pr.quantity || '').toLocaleLowerCase('tr-TR');
          const m = qtyStr.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|gr|lt|l|ml|adet)/i);
          let netW = 0, netU = 'g';
          if(m){
            const val = parseFloat(m[1].replace(',', '.'));
            const u = m[2].toLowerCase();
            if(u === 'kg'){ netW = val * 1000; netU = 'g'; }
            else if(u === 'l' || u === 'lt'){ netW = val * 1000; netU = 'ml'; }
            else if(u === 'ml'){ netW = val; netU = 'ml'; }
            else { netW = val; netU = 'g'; }
          }
          const matchedCat = matchReceiptLineToCatalog(rawTitle);
          const canonicalName = matchedCat ? matchedCat.name : (rawTitle || 'Barkodlu Ürün');
          return {
            found: true,
            barcode: code,
            source: 'OpenFoodFacts',
            name: canonicalName,
            brand,
            title: brand ? `${brand} ${rawTitle}` : rawTitle,
            unit: matchedCat ? matchedCat.unit : (netW ? 'paket' : 'adet'),
            qty: 1,
            netWeight: netW || (matchedCat && matchedCat.netWeight) || 0,
            netUnit: netU,
            storage: matchedCat ? matchedCat.storage : guessStorage(canonicalName),
            imageUrl: pr.image_front_small_url || ''
          };
        }
      }
    }catch(e){}
  }
  return { found:false, barcode:code };
}

function openBarcodeModal(){
  stopCameraStream();
  const box = $('#barcodeBody'); if(!box) return;
  box.innerHTML = `
    <h2 style="font-size:20px;margin-bottom:6px">🏷️ Barkod Okut veya Numara Gir</h2>
    <p class="muted" style="margin-bottom:12px">Ürün ambalajındaki barkodu kameraya gösterin veya barkod numarasını yazın. Tanınmayan barkodları tek seferde kataloğa kaydedebilirsiniz.</p>

    <div class="cam-box" id="bcCamWrap" hidden>
      <video id="bcVideo" playsinline muted style="width:100%;max-height:220px;border-radius:12px;background:#000;object-fit:cover"></video>
      <div class="center" style="margin-top:6px">
        <button type="button" class="btn ghost sm" id="bcStopCamBtn">⏹️ Kamerayı Kapat</button>
      </div>
    </div>

    <div class="row" style="margin-bottom:12px">
      <button type="button" class="btn sm" id="bcStartCamBtn">📷 Kamerayı Aç</button>
      <div class="chips">
        <small class="muted">Hızlı test barkodları:</small>
        <button type="button" class="chip sm" data-testbc="8690526011011">Pınar Süt 1L</button>
        <button type="button" class="chip sm" data-testbc="8690526063416">Kaşar 400g</button>
        <button type="button" class="chip sm" data-testbc="8690572000106">Barilla Makarna</button>
        <button type="button" class="chip sm" data-testbc="8690624001013">Tat Salça 710g</button>
      </div>
    </div>

    <div class="add-row" style="margin-bottom:14px">
      <input id="bcManualInp" placeholder="Barkod numarası (Örn: 8690526011011)" inputmode="numeric">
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
      const existing = findExactPantryItem(res.name);
      resBox.innerHTML = `
        <div class="card pad" style="background:var(--soft)">
          <div class="row spread">
            <div>
              <span class="badge">${esc(res.source)} · ${esc(res.barcode)}</span>
              <h3 style="margin-top:6px">${esc(res.title || res.name)}</h3>
              <div class="muted">Katalog Eşleşmesi: <b>${esc(res.name)}</b> ${res.brand ? `· Marka: <b>${esc(res.brand)}</b>` : ''}</div>
              ${existing ? `<div style="margin-top:4px;color:var(--amber);font-size:12px;font-weight:700">ℹ️ Mutfakta zaten var: ${esc(fmtStock(existing))} (${STORAGE_LABELS[existing.storage]})</div>` : ''}
            </div>
            ${res.imageUrl ? `<img src="${esc(res.imageUrl)}" alt="" style="width:64px;height:64px;object-fit:contain;border-radius:8px;background:#fff">` : ''}
          </div>
          <div class="cols" style="margin-top:12px">
            <label class="field"><span>Miktar (${esc(res.unit)})</span>
              <input type="number" id="bcAddQty" min="0.25" step="0.5" value="${res.qty || 1}">
            </label>
            ${res.netWeight ? `<label class="field"><span>Paket Net Ağırlık (${esc(res.netUnit || 'g')})</span>
              <input type="number" id="bcAddNet" value="${res.netWeight}">
            </label>` : ''}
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
        </div>`;

      $('#bcConfirmAddBtn').onclick = () => {
        const added = addPantry(res.name, {
          unit: res.unit,
          qty: parseFloat($('#bcAddQty').value) || 1,
          netWeight: $('#bcAddNet') ? parseFloat($('#bcAddNet').value) || 0 : (res.netWeight || 0),
          netUnit: res.netUnit || 'g',
          storage: $('#bcAddStorage').value,
          expiryDate: $('#bcAddExp').value || ''
        });
        recordProductUsage(res.name);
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
          <b>🔍 "${esc(res.barcode)}" barkodu kayıtlı değil — Hızlıca Tanımla ve Ekle</b>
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
        const added = addPantry(finalName, { unit, qty:1, netWeight:netW, netUnit: unit === 'lt' ? 'ml' : 'g', storage });
        recordProductUsage(finalName);
        closeModal('barcodeModal');
        stopCameraStream();
        if(added){ afterFridgeChange(); toast(`${added.name} kaydedildi ve eklendi ✓`); }
      };
    }
  };

  $('#bcLookupBtn').onclick = () => runLookup($('#bcManualInp').value);
  $('#bcManualInp').onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); runLookup($('#bcManualInp').value); } };
  box.querySelectorAll('[data-testbc]').forEach(b => {
    b.onclick = () => runLookup(b.dataset.testbc);
  });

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
      selected: true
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
        s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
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
        <small class="muted">SKT fişte bulunmaz; isterseniz sonradan ekleyebilirsiniz.</small>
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
            </div>
            <div class="p-ctl" style="gap:6px">
              <input type="number" step="0.25" min="0.1" value="${r.qty}" data-rcqty="${i}" style="width:64px;padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input)">
              <select data-rcunit="${i}" style="padding:5px;border:1px solid var(--line);border-radius:8px;background:var(--input)">
                ${['adet','kg','lt','paket','seviye'].map(u => `<option value="${u}" ${r.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
              </select>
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
          storage: finalStorage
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
function parseExpiryDateFromText(text){
  const s = String(text || '');
  // DD.MM.YYYY veya DD/MM/YYYY veya DD-MM-YYYY veya DD.MM.YY
  const m1 = s.match(/\b(0?[1-9]|[12]\d|3[01])[./-\s](0?[1-9]|1[0-2])[./-\s](20[2-3]\d|[2-3]\d)\b/);
  if(m1){
    const day = String(m1[1]).padStart(2, '0');
    const mon = String(m1[2]).padStart(2, '0');
    const yr = m1[3].length === 2 ? '20' + m1[3] : m1[3];
    return `${yr}-${mon}-${day}`;
  }
  // MM/YYYY (Örn: TETT 08/2027 -> Ayın son günü veya 01'i)
  const m2 = s.match(/\b(0?[1-9]|1[0-2])[./-](20[2-3]\d)\b/);
  if(m2){
    const mon = String(m2[1]).padStart(2, '0');
    return `${m2[2]}-${mon}-01`;
  }
  return null;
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
    const parsed = parseExpiryDateFromText(rawTxt);
    const cBox = $('#expConfirmBox');
    if(!parsed){
      cBox.innerHTML = `<div class="card pad" style="background:var(--soft);color:var(--danger)">
        ⚠️ Geçerli bir tarih okunamadı. Sistem tahmini tarih oluşturmaz. Lütfen tarihi takvimden seçin veya net bir fotoğraf çekin.
      </div>`;
      return;
    }
    cBox.innerHTML = `
      <div class="card pad" style="background:var(--soft)">
        <div>Okunan Tarih: <b style="font-size:16px;color:var(--accent-2)">${esc(fmtDate(parsed))} (${esc(parsed)})</b></div>
        <small class="muted">Bu tarihi onaylıyor musunuz?</small>
        <div class="recipe-actions" style="margin-top:10px">
          <button type="button" class="btn sm" id="expApproveBtn">✅ Onayla ve Kullan</button>
          <button type="button" class="btn ghost sm" id="expCancelBtn">Vazgeç</button>
        </div>
      </div>`;

    $('#expApproveBtn').onclick = () => {
      const target = $('#' + targetInputId);
      if(target) target.value = parsed;
      closeModal('expScanModal');
      toast(`SKT tarihi onaylandı: ${fmtDate(parsed)} ✓`);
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

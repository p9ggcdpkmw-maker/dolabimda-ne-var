/* v23: Fiş satırı eşleştirme + ayrıştırma. scanner.js'teki RECEIPT_ALIASES / RECEIPT_IGNORE_RE'yi kullanır.
 * Kurallar: fişte olmayan bilgi (SKT) uydurulmaz; emin olunmayan satır "düşük güven" olur ve varsayılan olarak SEÇİLMEZ;
 * ürün sayılmayan satırlar (poşet, indirim, depozito…) `rows.skipped` içinde saklanır ve kullanıcıya gösterilir. */

/* Önek tamamlama: "salcasi" → "salca" + 3 harfe kadar ek. Kural içindeki kendi \b'leri (ör. \bsut\b) olduğu gibi kalır. */
const RC_ALIASES = [
  { re:/\b(zeytinyag|zeytin\s*yagi|riviera)\b/i, name:'Zeytinyağı' },
  { re:/\b(zeytin)[a-z]{0,2}\b/i, name:'Zeytin (Siyah / Yeşil)' },
  { re:/\b(tost\s*kasar|dilimli\s*kasar|rendelenmis\s*kasar)[a-z]{0,3}\b/i, name:'Kaşar Peyniri' },
  { re:/\b(kirmizi\s*biber\s*salca|biber\s*salca)\b/i, name:'Biber Salçası' },
  { re:/\b(pul\s*biber|isot|karabiber|kimyon|nane|kekik|toz\s*biber)\b/i, name:null }  // baharat: katalogda yok → bilinmeyen, mutfak
].concat(RECEIPT_ALIASES.map(r => ({ re: new RegExp(r.re.source.replace(/\)\\b$/, ')[a-z]{0,3}\\b'), 'i'), name: r.name })));

/* Fiş kısaltmaları (yalnızca güvenli, tek anlamlı olanlar) */
const RC_ABBR = [[/\bkirm\b\.?/g, 'kirmizi'], [/\bbey\b\.?/g, 'beyaz'], [/\byagl\b\.?/g, 'yagli'], [/\bdetj\b\.?/g, 'deterjan'], [/\bsmp\b\.?/g, 'sampuan'], [/\bpil\b\.?/g, 'pilic'], [/\bmak\b\.?/g, 'makarna'], [/\bptts\b/g, 'patates'], [/\btvl\b\.?/g, 'tuvalet']];
const RC_NOISE_EXTRA = /\b(poset|depozito|iskonto|musteri|puan|kasa|ind\.?|toplam\s*urun|urun\s*adedi|odenen|odeme|kart|slip|fisi|yerli\s*mal)\b/;
const RC_STORE_RE = /\b(a\.?\s?s|ltd|sti|magaza\w*|market\w*|bim|a101|sok|migros|carrefour\w*|bizim|ticaret\w*|sanayi|gida|perakende|birlesik)\b/;
const RC_FOOD_RE = /\b(kola|gazoz|soda|meyve\s*suyu|su|cips|biskuvi|cikolata|gofret|kraker|corn\w*|recel|tahin|pekmez|helva|dondurma|ketcap|mayonez|sirke|baharat|kimyon|nane|kekik|bisk\w*)\b/;
const RC_WEIGHT_LINE = /^\s*(\d+[.,]\d+)\s*(kg|gr|g)\s*[x*]\s*(\d+[.,]\d{2})\s*\*?\s*(\d+[.,]\d{2})?\s*$/i;
const RC_LEARN_KEY = 'dnv_rc_learn';

function rcLearned(){ try{ return JSON.parse(localStorage.getItem(RC_LEARN_KEY) || '{}') || {}; }catch(e){ return {}; } }
function rcLearnSave(key, v){ try{ const m = rcLearned(); m[key] = v; const ks = Object.keys(m); if(ks.length > 400) delete m[ks[0]]; localStorage.setItem(RC_LEARN_KEY, JSON.stringify(m)); }catch(e){} }
/* Fişler ASCII basar (İ→I): 'I'yı 'i' yapıyoruz; ı/ğ/ş… geri kazanılamaz, kullanıcı satırdan düzeltir */
const rcTitle = s => String(s).toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

function matchReceiptLineToCatalog(rawText){
  let clean = fold(rawText).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  RC_ABBR.forEach(([re, to]) => { clean = clean.replace(re, to); });
  for(const rule of RC_ALIASES){
    if(rule.re.test(clean)) return rule.name ? findCatalogExact(rule.name) : null;
  }
  // Katalog adının TÜM kelimeleri satırda varsa eşleşir ("zeytin" tek başına "Zeytinyağı"na eşleşmez)
  const toks = clean.split(' ');
  for(const item of CATALOG){
    const it = normIng(item.name).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    if(it.length && it.every(w => toks.includes(w))) return item;
  }
  return null;
}

function parseReceiptText(rawText){
  const lines = String(rawText || '').split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 2);
  const items = []; const skipped = []; const learned = rcLearned();
  let pending = null;   // adı okunmuş, miktar/fiyatı sonraki "1,250 KG X 39,90 *49,88" satırında olan ürün

  for(const line of lines){
    const f = fold(line);
    const wl = line.replace(/%\s*\d+/g, ' ').replace(/\s+/g, ' ').match(RC_WEIGHT_LINE);
    if(wl && pending){
      const w = parseFloat(wl[1].replace(',', '.')); const kg = /^k/i.test(wl[2]) ? w : w / 1000;
      pending.unit = 'kg'; pending.qty = Math.round(kg * 1000) / 1000; pending.unitPrice = parseFloat(wl[3].replace(',', '.'));
      pending.price = wl[4] ? parseFloat(wl[4].replace(',', '.')) : Math.round(kg * pending.unitPrice * 100) / 100;
      pending.rawLine += ' / ' + line; pending.weighed = true; pending.confidence = pending.matchedCatalog ? 'high' : pending.confidence;
      pending = null; continue;
    }
    pending = null;
    if(RECEIPT_IGNORE_RE.test(f) || RC_NOISE_EXTRA.test(f)){ skipped.push(line); continue; }
    if(/^[\d\s.,/*%x:-]+$/i.test(line)) continue;                         // yalnız rakam/tarih/ara toplam
    if(/-\s*\d+[.,]\d{2}\s*$/.test(line) || /^-/.test(line)){ skipped.push(line); continue; }   // indirim (eksi tutar)
    const hasPrice = /\d{1,5}[.,]\d{2}\s*(?:tl|₺)?\s*$/i.test(line);
    if(!hasPrice && RC_STORE_RE.test(f)){ skipped.push(line); continue; }        // mağaza başlığı

    // Fiyat: satır sonundaki son tutar = satır toplamı; "*3x59,90" = 3 adet × birim fiyat
    let price = null, qty = 1, unitPrice = null, unit = null, netWeight = 0, netUnit = 'g', ocrNote = '', multipack = 0, ocrFixed = false;
    const mx = line.match(/\*\s*(\d+)\s*[xX]\s*(\d+[.,]\d{2})/);
    if(mx){ qty = parseInt(mx[1], 10) || 1; unitPrice = parseFloat(mx[2].replace(',', '.')); }
    const amounts = [...line.matchAll(/(\d{1,5}[.,]\d{2})(?!\d)/g)];
    let body = line;
    if(hasPrice && amounts.length){
      const last = amounts[amounts.length - 1];
      price = parseFloat(last[1].replace(',', '.'));
      if(mx && (last.index <= (mx.index + mx[0].length - mx[2].length))) price = Math.round(qty * unitPrice * 100) / 100;   // yalnız "3x59,90" varsa toplamı hesapla
      body = line.slice(0, mx ? mx.index : last.index);
    }
    body = body.replace(/[*]/g, ' ').replace(/%\s*\d{1,2}\b/g, ' ').replace(/\s+/g, ' ').trim();
    if(body.length < 2) continue;

    // Önde adet: "2 X SÜT", "3 AD TUVALET KAĞIDI"
    const mult = body.match(/^(\d{1,2})\s*(?:[xX*]|ad|adet|adt)\.?\s+(.+)$/i);
    if(mult){ qty = parseInt(mult[1], 10) || 1; body = mult[2].trim(); }

    // OCR hataları: "M0RTADELLA" (0↔O) ve "4006" (G→6)
    if(/\p{L}0\p{L}/u.test(body)) body = body.replace(/\p{L}+0\p{L}*/gu, m => m.replace(/0/g, 'O'));
    body = body.replace(/\b(\d{2,3}0)6\b(?![.,]\d)/g, (m, n) => { ocrFixed = true; ocrNote = `OCR "${m}" okudu; "${n} G" olarak düzeltildi — kontrol edin`; return n + ' G'; });

    const mp = body.match(/\b(\d{1,2})\s*(?:li|lu|lı|lü)\b/i);
    if(mp && +mp[1] > 1){ multipack = +mp[1]; ocrNote = ocrNote || `${multipack}'li paket — adedi/litreyi kontrol edin`; }

    const wm = body.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|gr|gram|g|lt|litre|l|ml|ad|adet)\b/i);
    if(wm){
      const val = parseFloat(wm[1].replace(',', '.')), u = wm[2].toLowerCase();
      if(u === 'kg' || u === 'kilo'){ unit = 'kg'; qty = qty > 1 ? qty * val : val; }
      else if(u === 'gr' || u === 'gram' || u === 'g'){ if(val >= 1000){ unit = 'kg'; qty = val / 1000; } else { unit = 'paket'; netWeight = val; netUnit = 'g'; } }
      else if(u === 'lt' || u === 'litre' || u === 'l'){ unit = 'lt'; qty = qty > 1 ? qty * val : val; }
      else if(u === 'ml'){ if(val >= 1000){ unit = 'lt'; qty = val / 1000; } else { unit = 'paket'; netWeight = val; netUnit = 'ml'; } }
      else { unit = 'adet'; qty = val; }
    }

    const cleanName = body.replace(/\b\d+(?:[.,]\d+)?\s*(kg|kilo|gr|gram|g|lt|litre|l|ml|ad|adet|li|lu|lı|lü)\b/gi, '').replace(/\s+/g, ' ').trim();
    const key = normIng(cleanName);
    const lrn = learned[key];
    const catMatch = lrn ? null : matchReceiptLineToCatalog(body);
    let name = lrn ? lrn.name : (catMatch ? catMatch.name : cleanName);
    if(!name || name.length < 2 || /^[\d\s.,-]+$/.test(name)) continue;
    let group = lrn ? lrn.group : (catMatch ? 'mutfak' : guessGroup(cleanName));
    if(!catMatch && !lrn) name = rcTitle(name);

    // Birim: öğrenilmiş > fişteki > katalog > adet
    const finalUnit = unit || (lrn && lrn.unit) || (catMatch ? catMatch.unit : 'adet');
    const finalStorage = lrn && lrn.storage ? lrn.storage : (catMatch ? catMatch.storage : guessStorage(name));
    const existing = findExactPantryItem(name);

    // Güven: yüksek = katalog/öğrenilmiş + fiyat okundu, uyarı yok · orta = kategori tanındı ya da fiyat yok · düşük = tanınmayan/uyarılı
    let confidence = 'low';
    if(lrn || catMatch) confidence = (price !== null && !ocrNote) ? 'high' : 'mid';
    else if(group !== 'mutfak' || RC_FOOD_RE.test(fold(cleanName))) confidence = 'mid';
    if(ocrNote && confidence === 'high') confidence = 'mid';
    if(ocrFixed && confidence === 'mid') confidence = 'low';

    const row = {
      id: 'rc-' + uid(), rawLine: line, name, matchedCatalog: !!(catMatch || lrn), learned: !!lrn,
      group, unit: finalUnit, qty: qty || (catMatch ? catMatch.qty : 1),
      netWeight: netWeight || (catMatch && catMatch.netWeight) || 0, netUnit: netUnit || (catMatch && catMatch.netUnit) || 'g',
      price, unitPrice, storage: finalStorage, existingInKitchen: existing, confidence, selected: confidence !== 'low', ocrNote, key, multipack
    };
    items.push(row);
    if(!hasPrice && !wl) pending = row;   // altındaki satır ağırlık/fiyat olabilir
  }
  items.skipped = skipped;
  return items;
}

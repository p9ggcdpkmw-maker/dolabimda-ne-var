/* v23: Fiş fiyat geçmişi. Fiş onaylandığında ürünün birim fiyatı (₺/kg, ₺/lt, ₺/adet) tarihle kaydedilir.
 * Yalnızca KENDİ fişlerinden gelir; dış kaynak yoktur. Saklama: bu cihaz + aktif mutfak (eşitlenmez — shortcut: sunucu şeması
 * değişmesin diye; ortak mutfakta her üye kendi taradığı fişleri görür. Yedek dosyasına dahildir). */
const PRICE_KEY = 'dnv_prices';
const PRICE_MAX_PER_ITEM = 30;
let priceBook = {};   // { normIng(ad): [{ d:'YYYY-MM-DD', v:birimFiyat, per:'kg'|'lt'|'adet', t:satırToplamı }] }

function loadPrices(){ priceBook = sanitizePrices(store.read(kitchenScopedKey(PRICE_KEY), {})); }
function savePrices(){ store.write(kitchenScopedKey(PRICE_KEY), priceBook); }
function sanitizePrices(o){
  const out = {};
  if(!o || typeof o !== 'object') return out;
  Object.keys(o).slice(0, 2000).forEach(k => {
    if(!Array.isArray(o[k])) return;
    const list = o[k].map(e => ({ d: /^\d{4}-\d{2}-\d{2}$/.test(e && e.d) ? e.d : '', v: Number(e && e.v), per: ['kg', 'lt', 'adet'].includes(e && e.per) ? e.per : 'adet', t: Number(e && e.t) || 0 }))
      .filter(e => e.d && isFinite(e.v) && e.v > 0 && e.v < 1e6).slice(-PRICE_MAX_PER_ITEM);
    if(list.length) out[String(k).slice(0, 80)] = list;
  });
  return out;
}

/* Satır toplamından karşılaştırılabilir birim fiyat: kg/lt/adet. Hesaplanamazsa null. */
function unitPriceOf(total, qty, unit, netWeight, netUnit){
  total = Number(total); qty = Number(qty);
  if(!(total > 0) || !(qty > 0)) return null;
  const r = n => Math.round(n * 100) / 100;
  if(unit === 'kg') return { v: r(total / qty), per: 'kg' };
  if(unit === 'lt') return { v: r(total / qty), per: 'lt' };
  if(unit === 'paket' && netWeight > 0){
    const amt = qty * netWeight / 1000;
    return { v: r(total / amt), per: netUnit === 'ml' ? 'lt' : 'kg' };
  }
  return { v: r(total / qty), per: 'adet' };
}

function recordPrice(name, total, qty, unit, netWeight, netUnit, date){
  const u = unitPriceOf(total, qty, unit, netWeight, netUnit); if(!u) return null;
  const key = normIng(name); if(!key) return null;
  const d = date || today();
  const list = priceBook[key] || (priceBook[key] = []);
  const same = list.findIndex(e => e.d === d && e.per === u.per);
  const row = { d, v: u.v, per: u.per, t: Math.round(Number(total) * 100) / 100 };
  if(same >= 0) list[same] = row; else list.push(row);
  list.sort((a, b) => a.d.localeCompare(b.d));
  if(list.length > PRICE_MAX_PER_ITEM) list.splice(0, list.length - PRICE_MAX_PER_ITEM);
  savePrices();
  return row;
}

/* Aynı birimdeki son kayıt ve değişim yüzdesi (kayıt yoksa null) */
function priceTrend(name, per){
  const list = (priceBook[normIng(name)] || []).filter(e => !per || e.per === per);
  if(!list.length) return null;
  const last = list[list.length - 1], prev = list.length > 1 ? list[list.length - 2] : null;
  const vals = list.map(e => e.v);
  return { last, prev, change: prev ? Math.round((last.v - prev.v) / prev.v * 1000) / 10 : null, min: Math.min(...vals), max: Math.max(...vals), count: list.length, list };
}
const fmtTL = v => '₺' + Number(v).toFixed(2).replace('.', ',');
const fmtDay = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
function trendBadge(ch){ return ch === null ? '' : (ch > 0 ? `<span class="pr-up">▲ %${ch}</span>` : ch < 0 ? `<span class="pr-down">▼ %${Math.abs(ch)}</span>` : '<span class="pr-same">= aynı</span>'); }

/* Ürün detayında geçmiş tablosu */
function priceSectionHtml(p){
  const t = priceTrend(p.name);
  if(!t) return `<h3 style="font-size:15px;margin:14px 0 8px">${uiIcon('wallet')} Fiyat Geçmişi</h3><p class="muted">Henüz kayıt yok. Bu ürünü fişle ekleyince fiyatı burada görünür.</p>`;
  const per = t.last.per;
  const rows = t.list.filter(e => e.per === per).slice(-8).reverse();
  return `<h3 style="font-size:15px;margin:14px 0 8px">${uiIcon('wallet')} Fiyat Geçmişi <small class="muted">(₺ / ${per})</small></h3>
    <div class="pr-box"><div class="pr-top"><b>${fmtTL(t.last.v)}</b> ${trendBadge(t.change)} <small class="muted">en düşük ${fmtTL(t.min)} · en yüksek ${fmtTL(t.max)}</small></div>
    <ul class="pr-list">${rows.map(e => `<li><span>${fmtDay(e.d)}</span><b>${fmtTL(e.v)}</b></li>`).join('')}</ul></div>`;
}

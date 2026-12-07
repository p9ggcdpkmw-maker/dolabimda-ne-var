/* Küçük yardımcı fonksiyonlar */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => '₺' + (Math.round(n * 100) / 100).toLocaleString('tr-TR');
const num = n => (Math.round(n * 10) / 10).toLocaleString('tr-TR');

/* Yerel saate göre bugünün tarihi (UTC kayması olmasın) */
function today(){
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function fmtDate(s){
  if(!s) return '—';
  const d = new Date(s + 'T12:00:00');
  return isNaN(d) ? '—' : d.toLocaleDateString('tr-TR', { day:'2-digit', month:'long', year:'numeric' });
}

/* Arama için: küçük harf + Türkçe karakterleri sadeleştir (corba = çorba) */
function normIng(s){ return DNVCore.normKey(s); }     // sunucu ve istemci aynı anahtarı üretir (js/kitchen-core.js)
function fold(s){
  return String(s ?? '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

const totalTime = f => (f.prepTime || 0) + (f.cookTime || 0);
function fmtTime(m){
  if(!m) return '—';
  return m < 60 ? m + ' dk' : Math.floor(m / 60) + ' sa' + (m % 60 ? ' ' + (m % 60) + ' dk' : '');
}

function debounce(fn, ms = 200){
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

let toastTimer;
function toast(msg){
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* Malzeme miktarını porsiyona göre ölçekle: "1.5 su bardağı" x2 -> "3 su bardağı" */
function fmtQty(v){
  if(v >= 10) return String(Math.round(v));
  const r = Math.round(v * 4) / 4;
  if(r === 0) return String(Math.round(v * 100) / 100);
  const whole = Math.floor(r);
  const frac = { 0:'', 0.25:'¼', 0.5:'½', 0.75:'¾' }[r - whole];
  return (whole ? String(whole) : '') + frac;
}
function scaleAmount(amount, k){
  const m = String(amount || '').match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if(!m || k === 1) return amount || '';
  const v = parseFloat(m[1].replace(',', '.')) * k;
  return fmtQty(v) + (m[2] ? ' ' + m[2] : '');
}

/* Sabitler: kategori, mutfak, etiket ve diğer ayarlar */

/* Uygulama sürümü: sw.js (VERSION), README, manifest ve Worker sağlık yanıtıyla aynı olmalıdır */
const APP_VERSION = 'v24';

/* Bulut API'si (Cloudflare Worker) adresi. GİZLİ DEĞİLDİR (herkese açık URL); gizli anahtarlar yalnızca Worker'da durur.
   Boş bırakılırsa uygulama yalnızca yerel (hesapsız) çalışır. Kullanıcı bunu "☁️ Senkron" ekranından da girebilir. */
const DNV_CONFIG = {
  apiBase: 'https://dolabimda-ne-var-api.hasbahce41.workers.dev'  // Aile sunucusu; Senkron ekranından cihaz bazında değiştirilebilir
};
const CATS = ['Kahvaltılık','Çorba','Başlangıç','Salata','Ara Sıcak','Ana Yemek','Zeytinyağlı',
  'Pilav & Makarna','Hamur İşi','Tatlı','Balık & Deniz','İçecek','Ekmek / Unlu','Diğer'];

const CAT_EMOJI = {
  'Kahvaltılık':'🍳','Çorba':'🍲','Başlangıç':'🥙','Salata':'🥗','Ara Sıcak':'🍟','Ana Yemek':'🍖',
  'Zeytinyağlı':'🫒','Pilav & Makarna':'🍝','Hamur İşi':'🥐','Tatlı':'🍰','Balık & Deniz':'🐟',
  'İçecek':'🥤','Ekmek / Unlu':'🥖','Diğer':'🍴'
};

/* Simgeler: Lucide (ISC lisansı, https://lucide.dev), çevrimdışı çalışsın diye koda gömülü */
const UI_ICONS = {
  'clock':'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  'star':'<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z"/>',
  'flame':'<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  'wallet':'<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  'users':'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
  'list':'<path d="M3 5h.01"/><path d="M3 12h.01"/><path d="M3 19h.01"/><path d="M8 5h13"/><path d="M8 12h13"/><path d="M8 19h13"/>',
  'book-open':'<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>',
  'plus':'<path d="M5 12h14"/><path d="M12 5v14"/>',
  'chef-hat':'<path d="M10 11v5"/><path d="M14 11v5"/><path d="M6 12.65c0-.457-.316-.844-.727-1.041A4 4 0 0 1 7.52 4.034a1.53 1.53 0 0 0 1.367-.547 4 4 0 0 1 6.225 0 1.53 1.53 0 0 0 1.367.547 4 4 0 0 1 2.248 7.575c-.411.197-.727.584-.727 1.04V19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M6 16h12"/>',
  'lightbulb':'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  'printer':'<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  'shopping-cart':'<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>',
  'check':'<path d="M20 6 9 17l-5-5"/>',
  'triangle-alert':'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  'egg-fried':'<circle cx="11.5" cy="12.5" r="3.5"/><path d="M3 8c0-3.5 2.5-6 6.5-6 5 0 4.83 3 7.5 5s5 2 5 6c0 4.5-2.5 6.5-7 6.5-2.5 0-2.5 2.5-6 2.5s-7-2-7-5.5c0-3 1.5-3 1.5-5C3.5 10 3 9 3 8"/>',
  'soup':'<path d="M11.248 3c.273.1.808.53.747 1.36-.05.83-.938 1.2-.989 2.02-.06.78.333 1.24.727 1.62"/><path d="M16.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.725 1.62"/><path d="M19.5 12 22 6"/><path d="M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z"/><path d="M6.252 3c.268.1.794.53.745 1.36-.06.83-.923 1.2-.993 2.02-.05.78.338 1.24.735 1.62"/><path d="M7 21h10"/>',
  'utensils':'<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7"/>',
  'salad':'<path d="M19.496 12a2.5 2.5 0 0 0 .399-2.214A2 2 0 0 0 20.32 6.5 2 2 0 0 0 19 3a2 2 0 0 0-1.5.68 2 2 0 0 0-3.287.424 2.5 2.5 0 0 0-3.189 2.06A3 3 0 0 0 12 12l4-4"/><path d="M4 12a1 1 0 0 0-.99 1.133A9 9 0 0 0 12 21a9 9 0 0 0 8.99-7.867A1 1 0 0 0 20 12z"/><path d="M7 21h10"/><path d="M9.85 6.907A3.5 3.5 0 0 0 5.05 12"/>',
  'drumstick':'<path d="M15.4 15.63a7.875 6 135 1 1 6.23-6.23 4.5 3.43 135 0 0-6.23 6.23"/><path d="m8.29 12.71-2.6 2.6a2.5 2.5 0 1 0-1.65 4.65A2.5 2.5 0 1 0 8.7 18.3l2.59-2.59"/>',
  'leaf':'<path d="M11 20a10 10 0 0 0 10-10 25.9 25.9 0 0 0-1.04-7.281 1 1 0 0 0-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0 0 11 20"/><path d="M2 21a5 5 0 0 1 2.911-4.544C7.613 15.212 8.351 15.24 11 13"/>',
  'cooking-pot':'<path d="M2 12h20"/><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m4 8 16-4"/><path d="m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8"/>',
  'croissant':'<path d="M10.2 18H4.774a1.5 1.5 0 0 1-1.352-.97 11 11 0 0 1 .132-6.487"/><path d="M18 10.2V4.774a1.5 1.5 0 0 0-.97-1.352 11 11 0 0 0-6.486.132"/><path d="M18 5a4 3 0 0 1 4 3 2 2 0 0 1-2 2 10 10 0 0 0-5.139 1.42"/><path d="M5 18a3 4 0 0 0 3 4 2 2 0 0 0 2-2 10 10 0 0 1 1.42-5.14"/><path d="M8.709 2.554a10 10 0 0 0-6.155 6.155 1.5 1.5 0 0 0 .676 1.626l9.807 5.42a2 2 0 0 0 2.718-2.718l-5.42-9.807a1.5 1.5 0 0 0-1.626-.676"/>',
  'cake-slice':'<path d="M16 13H3"/><path d="M16 17H3"/><path d="m7.2 7.9-3.388 2.5A2 2 0 0 0 3 12.01V20a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-8.654c0-2-2.44-6.026-6.44-8.026a1 1 0 0 0-1.082.057L10.4 5.6"/><circle cx="9" cy="7" r="2"/>',
  'fish':'<path d="M6.5 12c.94-3.46 4.94-6 8.5-6s6.06 2.54 7 6c-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6"/><path d="M18 12v.5"/><path d="M16 17.93a9.77 9.77 0 0 1 0-11.86"/><path d="M7 10.67C7 8 5.58 5.97 2.73 5.5c-1 1.5-1 5 .23 6.5-1.24 1.5-1.24 5-.23 6.5C5.58 18.03 7 16 7 13.33"/><path d="M10.46 7.26C10.2 5.88 9.17 4.24 8 3h5.8a2 2 0 0 1 1.98 1.67l.23 1.4"/><path d="m16.01 17.93-.23 1.4A2 2 0 0 1 13.8 21H9.5a5.96 5.96 0 0 0 1.49-3.98"/>',
  'cup-soda':'<path d="m6 8 1.75 12.28a2 2 0 0 0 2 1.72h4.54a2 2 0 0 0 2-1.72L18 8"/><path d="M5 8h14"/><path d="M7 15a6.47 6.47 0 0 1 5 0 6.47 6.47 0 0 0 5 0"/><path d="m12 8 1-6h2"/>',
  'wheat':'<path d="M2 22 16 8"/><path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94"/><path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94"/><path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94"/><path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4"/><path d="M11.47 17.47 13 19l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L5 19l1.53-1.53a3.5 3.5 0 0 1 4.94 0"/><path d="M15.47 13.47 17 15l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L9 15l1.53-1.53a3.5 3.5 0 0 1 4.94 0"/><path d="M19.47 9.47 21 11l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L13 11l1.53-1.53a3.5 3.5 0 0 1 4.94 0"/>',
  'utensils-crossed':'<path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8"/><path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0zm0 0 7 7"/><path d="m2.1 21.8 6.4-6.3"/><path d="m19 5-7 7"/>'
};
const CAT_ICON = {'Kahvaltılık':'egg-fried', 'Çorba':'soup', 'Başlangıç':'utensils', 'Salata':'salad', 'Ara Sıcak':'flame', 'Ana Yemek':'drumstick', 'Zeytinyağlı':'leaf', 'Pilav & Makarna':'cooking-pot', 'Hamur İşi':'croissant', 'Tatlı':'cake-slice', 'Balık & Deniz':'fish', 'İçecek':'cup-soda', 'Ekmek / Unlu':'wheat', 'Diğer':'utensils-crossed'};

/* Kategori renk tonu (yer tutucu görselin arka planı) */
const CAT_HUE = {'Kahvaltılık':42,'Çorba':24,'Başlangıç':150,'Salata':110,'Ara Sıcak':12,'Ana Yemek':5,'Zeytinyağlı':80,
  'Pilav & Makarna':35,'Hamur İşi':30,'Tatlı':330,'Balık & Deniz':200,'İçecek':180,'Ekmek / Unlu':38,'Diğer':260};

function uiIcon(name, cls = ''){
  const p = UI_ICONS[name]; if(!p) return '';
  return `<svg class="ui-ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/* Tarif görseli: fotoğraf varsa fotoğraf, yoksa kategori renginde çizimli yer tutucu (emoji yok) */
function foodPlaceholder(cat){
  const h = CAT_HUE[cat] ?? 260;
  return `<span class="food-ph" style="--ph-h:${h}" aria-hidden="true">${uiIcon(CAT_ICON[cat] || 'utensils-crossed')}</span>`;
}
function foodVisual(f, lazy = true){
  if(!f.photo) return foodPlaceholder(f.cat);
  return `<img src="${esc(f.photo)}" alt="${esc(f.name)}"${lazy ? ' loading="lazy"' : ''} data-phcat="${esc(f.cat)}">`;
}
/* Fotoğraf yüklenemezse (çevrimdışı vb.) yer tutucuya dön */
document.addEventListener('error', e => {
  const im = e.target;
  if(im && im.tagName === 'IMG' && im.dataset && im.dataset.phcat !== undefined) im.outerHTML = foodPlaceholder(im.dataset.phcat);
}, true);

const CUISINES = ['Türk','İtalyan','Akdeniz','Uzak Doğu','Meksika','Fransız','Amerikan','Hint','Orta Doğu','Diğer'];
const TAGS = ['Yüksek Protein','Düşük Kalori','Fit / Sağlıklı','Sağlıklı Kase','Vejetaryen','Vegan','Glutensiz','Laktozsuz','Acı','Hafif','Şefin Seçimi','Yeni','Alerjen'];
const DIFFS = ['Kolay','Orta','Zor'];
const DIFF_CLASS = { 'Kolay':'diff-easy', 'Orta':'diff-medium', 'Zor':'diff-hard' };

const ALL_MEALS = ['Kahvaltı','Öğle Yemeği','Akşam Yemeği','Ara Öğün'];
const MEAL_MAP = {
  'Kahvaltılık':['Kahvaltı'],
  'Çorba':['Öğle Yemeği','Akşam Yemeği'],
  'Başlangıç':['Öğle Yemeği','Akşam Yemeği','Ara Öğün'],
  'Salata':['Öğle Yemeği','Akşam Yemeği'],
  'Ara Sıcak':['Öğle Yemeği','Akşam Yemeği','Ara Öğün'],
  'Ana Yemek':['Öğle Yemeği','Akşam Yemeği'],
  'Zeytinyağlı':['Öğle Yemeği','Akşam Yemeği'],
  'Pilav & Makarna':['Öğle Yemeği','Akşam Yemeği'],
  'Hamur İşi':ALL_MEALS,
  'Tatlı':['Öğle Yemeği','Akşam Yemeği','Ara Öğün'],
  'Balık & Deniz':['Öğle Yemeği','Akşam Yemeği'],
  'İçecek':ALL_MEALS,
  'Ekmek / Unlu':ALL_MEALS,
  'Diğer':ALL_MEALS
};

/* Evde her zaman var kabul edilenler (tam eşleşme ile) */
const PANTRY = ['tuz','karabiber','su','soğuk su','buz','sıvı yağ','pul biber','kimyon','kekik','nane','tarçın','karanfil'];

/* Buzdolabı hızlı ekleme düğmeleri */
const QUICK = ['Yumurta','Domates','Salatalık','Biber','Soğan','Sarımsak','Patates','Havuç','Kabak','Patlıcan',
  'Mantar','Marul','Maydanoz','Limon','Beyaz peynir','Kaşar','Yoğurt','Süt','Tereyağı','Zeytinyağı','Un',
  'Pirinç','Bulgur','Makarna','Kırmızı mercimek','Nohut','Salça','Kıyma','Tavuk','Ekmek','Şeker','Bal'];

const PAGE_SIZE = 24;

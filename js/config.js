/* Sabitler: kategori, mutfak, etiket ve diğer ayarlar */

/* Uygulama sürümü: sw.js (VERSION), README, manifest ve Worker sağlık yanıtıyla aynı olmalıdır */
const APP_VERSION = 'v23';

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

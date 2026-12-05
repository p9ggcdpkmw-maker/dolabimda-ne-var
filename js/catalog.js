/* Standart Mutfak Kataloğu: gerçek ürün isimleri, reyon kategorileri, birimler ve tarif eşleşme terimleri */
const CATALOG = [
  // 🥩 Et & Tavuk & Balık
  { name:'Dana Kıyma', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'dana et kiyma köftelik' },
  { name:'Dana Kuşbaşı', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'dana et kusbasi et dana eti sote güveç' },
  { name:'Dana Biftek / Antrikot', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'dana et biftek antrikot bonfile et döner' },
  { name:'Kuzu Eti (Kuşbaşı)', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'kuzu eti kusbasi et' },
  { name:'Kuzu İncik / Pirzola', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'kuzu incik kuzu pirzola kemikli et kuyruk yagi' },
  { name:'Tavuk Göğsü (Fileto)', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'tavuk gogsu tavuk pilic fileto' },
  { name:'Tavuk But / Pirzola', cat:'Et & Tavuk & Balık', unit:'kg', qty:1, keys:'tavuk but tavuk pirzola baget kanat tavuk' },
  { name:'Hindi Fileto', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'hindi fileto hindi' },
  { name:'Ciğer / Sakatat', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'ciger iskembe paca kuzu bagirsagi' },
  { name:'Sucuk', cat:'Et & Tavuk & Balık', unit:'paket', qty:1, keys:'sucuk kangal' },
  { name:'Pastırma', cat:'Et & Tavuk & Balık', unit:'paket', qty:1, keys:'pastirma' },
  { name:'Hamsi', cat:'Et & Tavuk & Balık', unit:'kg', qty:1, keys:'hamsi balik' },
  { name:'Somon Fileto', cat:'Et & Tavuk & Balık', unit:'kg', qty:0.5, keys:'somon balik filetosu balik' },
  { name:'Levrek / Çipura', cat:'Et & Tavuk & Balık', unit:'adet', qty:2, keys:'levrek cipura balik filetosu balik' },
  { name:'Palamut / Sardalya', cat:'Et & Tavuk & Balık', unit:'kg', qty:1, keys:'palamut sardalya balik' },
  { name:'Ton Balığı (Konserve)', cat:'Et & Tavuk & Balık', unit:'paket', qty:2, keys:'ton baligi konserve' },
  { name:'Karides / Kalamar / Midye', cat:'Et & Tavuk & Balık', unit:'paket', qty:1, keys:'karides kalamar midye deniz' },

  // 🥛 Süt & Yumurta
  { name:'Yumurta', cat:'Süt & Yumurta', unit:'adet', qty:10, keys:'yumurta yumurta sarisi haslanmis yumurta' },
  { name:'Süt', cat:'Süt & Yumurta', unit:'lt', qty:1, keys:'sut inek sütü' },
  { name:'Yoğurt', cat:'Süt & Yumurta', unit:'kg', qty:1, keys:'yogurt' },
  { name:'Süzme Yoğurt', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'suzme yogurt yogurt' },
  { name:'Beyaz Peynir', cat:'Süt & Yumurta', unit:'kg', qty:0.5, keys:'beyaz peynir peynir ezine' },
  { name:'Kaşar Peyniri', cat:'Süt & Yumurta', unit:'kg', qty:0.5, keys:'kasar peynir' },
  { name:'Mozzarella / Künefe Peyniri', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'mozzarella kunefe peyniri dil peyniri' },
  { name:'Parmesan / Eski Kaşar', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'parmesan eski kasar' },
  { name:'Lor / Labne Peyniri', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'lor labne krem peynir' },
  { name:'Tereyağı', cat:'Süt & Yumurta', unit:'kg', qty:0.5, keys:'tereyagi' },
  { name:'Sıvı Krema', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'krema yemek kreması' },
  { name:'Kaymak', cat:'Süt & Yumurta', unit:'paket', qty:1, keys:'kaymak' },
  { name:'Ayran', cat:'Süt & Yumurta', unit:'lt', qty:1, keys:'ayran' },

  // 🥬 Sebze & Meyve
  { name:'Domates', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'domates' },
  { name:'Salatalık', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'salatalik' },
  { name:'Kuru Soğan', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'sogan kuru sogan' },
  { name:'Yeşil Soğan (Taze)', cat:'Sebze & Meyve', unit:'adet', qty:1, keys:'yesil sogan taze sogan' },
  { name:'Sarımsak', cat:'Sebze & Meyve', unit:'adet', qty:3, keys:'sarimsak' },
  { name:'Patates', cat:'Sebze & Meyve', unit:'kg', qty:2, keys:'patates' },
  { name:'Yeşil Biber (Sivri / Çarliston)', cat:'Sebze & Meyve', unit:'kg', qty:0.5, keys:'biber yesil biber sivri aci biber' },
  { name:'Kapya Biber (Kırmızı)', cat:'Sebze & Meyve', unit:'kg', qty:0.5, keys:'kapya biber kozlenmis kirmizi biber biber' },
  { name:'Dolmalık Biber', cat:'Sebze & Meyve', unit:'kg', qty:0.5, keys:'dolmalik biber' },
  { name:'Patlıcan', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'patlican' },
  { name:'Kabak', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'kabak kabak cicegi' },
  { name:'Havuç', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'havuc' },
  { name:'Ispanak / Pazı / Semizotu', cat:'Sebze & Meyve', unit:'kg', qty:0.5, keys:'ispanak pazi semizotu' },
  { name:'Pırasa', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'pirasa' },
  { name:'Taze Fasulye / Bamya / Bezelye', cat:'Sebze & Meyve', unit:'kg', qty:0.5, keys:'taze fasulye bamya bezelye' },
  { name:'Mantar', cat:'Sebze & Meyve', unit:'paket', qty:1, keys:'mantar' },
  { name:'Brokoli / Karnabahar / Lahana', cat:'Sebze & Meyve', unit:'adet', qty:1, keys:'brokoli karnabahar lahana' },
  { name:'Kereviz / Enginar', cat:'Sebze & Meyve', unit:'adet', qty:2, keys:'kereviz enginar' },
  { name:'Marul / Kıvırcık', cat:'Sebze & Meyve', unit:'adet', qty:1, keys:'marul kivircik' },
  { name:'Maydanoz', cat:'Sebze & Meyve', unit:'adet', qty:1, keys:'maydanoz' },
  { name:'Dereotu / Roka / Fesleğen', cat:'Sebze & Meyve', unit:'adet', qty:1, keys:'dereotu roka feslegen' },
  { name:'Limon', cat:'Sebze & Meyve', unit:'adet', qty:5, keys:'limon' },
  { name:'Elma / Ayva / Kayısı', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'elma ayva kayisi' },
  { name:'Muz / Çilek', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'muz cilek' },
  { name:'Portakal / Balkabağı', cat:'Sebze & Meyve', unit:'kg', qty:1, keys:'portakal balkabagi' },
  { name:'Asma Yaprağı', cat:'Sebze & Meyve', unit:'paket', qty:1, keys:'asma yapragi' },

  // 🫘 Bakliyat & Tahıl
  { name:'Pirinç', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'pirinc' },
  { name:'Pilavlık Bulgur', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'bulgur pilavlik' },
  { name:'İnce Bulgur (Köftelik)', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'ince bulgur bulgur' },
  { name:'Kırmızı Mercimek', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'kirmizi mercimek' },
  { name:'Yeşil Mercimek', cat:'Bakliyat & Tahıl', unit:'kg', qty:0.5, keys:'yesil mercimek' },
  { name:'Nohut', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'nohut leblebi' },
  { name:'Kuru Fasulye', cat:'Bakliyat & Tahıl', unit:'kg', qty:1, keys:'kuru fasulye' },
  { name:'Barbunya / Börülce / Kuru Bakla', cat:'Bakliyat & Tahıl', unit:'kg', qty:0.5, keys:'barbunya borulce kuru bakla' },
  { name:'Makarna (Burgu / Penne)', cat:'Bakliyat & Tahıl', unit:'paket', qty:2, keys:'makarna penne' },
  { name:'Spagetti / Fettuccine / Lazanya', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'spagetti fettuccine lazanya yapragi makarna' },
  { name:'Erişte / Kuskus / Şehriye', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'eriste kuskus sehriye pirinc eristesi' },
  { name:'Yulaf Ezmesi', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'yulaf ezmesi' },
  { name:'İrmik / Nişasta', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'irmik nisasta' },
  { name:'Aşurelik Buğday / Mısır', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'bugday asurelik bugday misir' },
  { name:'Tarhana / Tofu', cat:'Bakliyat & Tahıl', unit:'paket', qty:1, keys:'tarhana tofu' },

  // 🧂 Temel Gıda
  { name:'Zeytinyağı', cat:'Temel Gıda', unit:'lt', qty:1, keys:'zeytinyagi' },
  { name:'Ayçiçek / Sıvı Yağ', cat:'Temel Gıda', unit:'lt', qty:1, keys:'sivi yag' },
  { name:'Toz Şeker / Pudra Şekeri', cat:'Temel Gıda', unit:'kg', qty:1, keys:'seker pudra sekeri' },
  { name:'Zeytin (Siyah / Yeşil)', cat:'Temel Gıda', unit:'kg', qty:0.5, keys:'zeytin' },
  { name:'Bal', cat:'Temel Gıda', unit:'paket', qty:1, keys:'bal' },
  { name:'Tahin & Pekmez', cat:'Temel Gıda', unit:'paket', qty:1, keys:'tahin pekmez' },
  { name:'Ceviz İçi', cat:'Temel Gıda', unit:'paket', qty:1, keys:'ceviz' },
  { name:'Fındık / Badem / Antep Fıstığı', cat:'Temel Gıda', unit:'paket', qty:1, keys:'findik badem antep fistigi cam fistigi fistik susam' },
  { name:'Kuru Üzüm / Kuru Kayısı', cat:'Temel Gıda', unit:'paket', qty:1, keys:'kuru uzum kus uzumu kuru kayisi' },
  { name:'Çikolata / Kakao', cat:'Temel Gıda', unit:'paket', qty:1, keys:'cikolata kakao gul suyu' },
  { name:'Turşu', cat:'Temel Gıda', unit:'paket', qty:1, keys:'tursu' },

  // 🌶️ Baharat & Sos
  { name:'Domates Salçası', cat:'Baharat & Sos', unit:'seviye', qty:4, keys:'salca domates salcasi' },
  { name:'Biber Salçası', cat:'Baharat & Sos', unit:'seviye', qty:4, keys:'salca biber salcasi' },
  { name:'Domates Sosu', cat:'Baharat & Sos', unit:'paket', qty:1, keys:'domates sosu' },
  { name:'Nar Ekşisi & Sirke', cat:'Baharat & Sos', unit:'seviye', qty:4, keys:'nar eksisi sirke' },
  { name:'Soya Sosu / Köri / Zencefil', cat:'Baharat & Sos', unit:'seviye', qty:4, keys:'soya sosu kori zencefil miso isot' },
  { name:'Mayonez', cat:'Baharat & Sos', unit:'seviye', qty:4, keys:'mayonez' },

  // 🍞 Fırın & Hamur
  { name:'Buğday Unu (Beyaz Un)', cat:'Fırın & Hamur', unit:'kg', qty:2, keys:'un bugday unu' },
  { name:'Mısır Unu / Galeta Unu / Pirinç Unu', cat:'Fırın & Hamur', unit:'paket', qty:1, keys:'misir unu galeta unu pirinc unu' },
  { name:'Ekmek / Pide', cat:'Fırın & Hamur', unit:'adet', qty:2, keys:'ekmek pide' },
  { name:'Yufka / Kadayıf / Güllaç', cat:'Fırın & Hamur', unit:'paket', qty:1, keys:'yufka baklavalik yufka tel kadayif gullac yapragi' },
  { name:'Lavaş', cat:'Fırın & Hamur', unit:'paket', qty:1, keys:'lavas' },
  { name:'Maya (Kuru / Yaş / Ekşi)', cat:'Fırın & Hamur', unit:'paket', qty:2, keys:'maya eksi maya' },
  { name:'Kabartma Tozu', cat:'Fırın & Hamur', unit:'paket', qty:3, keys:'kabartma tozu' },

  // 🥤 İçecek
  { name:'Çay / Ihlamur', cat:'İçecek', unit:'paket', qty:1, keys:'cay ihlamur' },
  { name:'Kahve', cat:'İçecek', unit:'paket', qty:1, keys:'kahve' },
  { name:'Salep / Boza / Şalgam / Hindistan Cevizi Sütü', cat:'İçecek', unit:'lt', qty:1, keys:'salep boza salgam suyu hindistan cevizi sutu bira' }
];

/* Kilerdeki bir ürünün (katalogda varsa keys dahil) tüm arama kelimelerini döndürür */
function catalogTermsFor(name){
  const n = normIng(name);
  const c = CATALOG.find(x => normIng(x.name) === n);
  return c ? normIng(c.name + ' ' + c.keys) : n;
}

/* Kullanıcının yazdığı metne göre katalogdan önerileri döndür */
function searchCatalog(q, catFilter = 'all', limit = 16){
  const n = normIng(q);
  return CATALOG.filter(item => {
    if(catFilter !== 'all' && item.cat !== catFilter) return false;
    if(!n) return true;
    const hay = normIng(item.name + ' ' + (item.keys || ''));
    return n.split(' ').every(tok => hay.includes(tok));
  }).slice(0, limit);
}

/* Tam eşleşme kontrolü: sadece katalogda adı geçen ürünü doğrudan döndür */
function findCatalogExact(q){
  const n = normIng(q);
  if(!n) return null;
  return CATALOG.find(item => normIng(item.name) === n) || null;
}

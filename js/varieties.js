/* v22: Genel ürün adı ("dana", "kaşar", "süt"…) yazılınca "Hangisi?" seçici.
 * Eşleşme büyük/küçük harf, Türkçe karakter ve fazla boşluktan bağımsızdır (normIng). Yalnızca ad TAM olarak genel kelimeyse sorulur;
 * "dana kıyma" yazan soru görmez. Seçenek adları genel kelimeyi içerir, böylece tarif eşleşmesi (phraseMatch) bozulmaz.
 * base: seçilen ürün katalogda yoksa birim/saklama/paket varsayılanını alacağı katalog ürünü. */
const VARIETIES = {
  'dana': { base: 'Dana Kıyma', names: ['Dana Kıyma', 'Dana Kuşbaşı', 'Dana Antrikot / Biftek', 'Dana Bonfile', 'Dana But', 'Dana Kemikli', 'Dana Sucuk', 'Dana Ciğer'] },
  'et': { base: 'Dana Kıyma', names: ['Dana Kıyma', 'Dana Kuşbaşı', 'Kuzu Kuşbaşı', 'Kuzu Pirzola / İncik', 'Dana Antrikot / Biftek'] },
  'kuzu': { base: 'Kuzu Kuşbaşı', names: ['Kuzu Kuşbaşı', 'Kuzu Pirzola / İncik', 'Kuzu Kıyma', 'Kuzu Gerdan', 'Kuzu But'] },
  'kiyma': { base: 'Dana Kıyma', names: ['Dana Kıyma', 'Kuzu Kıyma', 'Karışık Kıyma', 'Tavuk Kıyma', 'Hindi Kıyma'] },
  'tavuk': { base: 'Tavuk Göğsü (Fileto)', names: ['Tavuk Göğsü (Fileto)', 'Tavuk But / Baget', 'Bütün Tavuk', 'Tavuk Kanat', 'Tavuk Kıyma', 'Tavuk Pirzola', 'Tavuk Bonfile', 'Tavuk Ciğer'] },
  'hindi': { base: 'Hindi Fileto', names: ['Hindi Fileto', 'Hindi Kıyma', 'Hindi But', 'Hindi Salam'] },
  'balik': { base: 'Levrek', names: ['Levrek', 'Çipura', 'Somon Fileto', 'Hamsi', 'Palamut / Sardalya', 'Alabalık', 'Mezgit', 'Uskumru', 'Balık Filetosu', 'Ton Balığı (Konserve)'] },
  'sucuk': { base: 'Sucuk', names: ['Sucuk', 'Dana Sucuk', 'Kangal Sucuk', 'Dilimli Sucuk', 'Fermente Sucuk'] },
  'sosis': { base: 'Sucuk', names: ['Piliç Sosis', 'Dana Sosis', 'Hindi Sosis', 'Cocktail Sosis'] },
  'salam': { base: 'Sucuk', names: ['Dana Salam', 'Hindi Salam', 'Tavuk Salam', 'Jambon'] },
  'peynir': { base: 'Kaşar Peyniri', names: ['Beyaz Peynir', 'Kaşar Peyniri', 'Tulum Peyniri', 'Lor Peyniri', 'Labne Peyniri', 'Çökelek', 'Mozzarella Peyniri', 'Cheddar Peyniri', 'Krem Peynir', 'Örgü Peyniri', 'Dil Peyniri', 'Rendelenmiş Peynir', 'Hellim Peyniri', 'Eski Kaşar Peyniri'] },
  'kasar': { base: 'Kaşar Peyniri', names: ['Tost Kaşarı', 'Taze Kaşar', 'Eski Kaşar', 'Dilimli Kaşar', 'Rendelenmiş Kaşar', 'Kaşar Peyniri'] },
  'beyaz peynir': { base: 'Kaşar Peyniri', names: ['Tam Yağlı Beyaz Peynir', 'Light Beyaz Peynir', 'Koyun Beyaz Peyniri', 'Keçi Beyaz Peyniri', 'İnek Beyaz Peyniri', 'Ezine Beyaz Peyniri'] },
  'sut': { base: 'Süt', names: ['Tam Yağlı Süt', 'Yarım Yağlı Süt', 'Yağsız Süt', 'Laktozsuz Süt', 'Günlük Süt', 'Uzun Ömürlü Süt', 'Bitkisel Süt', 'Badem Sütü', 'Yulaf Sütü'] },
  'yogurt': { base: 'Yoğurt', names: ['Tam Yağlı Yoğurt', 'Yarım Yağlı Yoğurt', 'Süzme Yoğurt', 'Light Yoğurt', 'Kaymaklı Yoğurt', 'Köy Yoğurdu', 'Meyveli Yoğurt', 'Çocuk Yoğurdu'] },
  'yumurta': { base: 'Yumurta', names: ['Yumurta (10\'lu)', 'Yumurta (15\'li)', 'Yumurta (30\'lu)', 'Gezen Tavuk Yumurtası', 'Organik Yumurta', 'Bıldırcın Yumurtası'] },
  'tereyag': { base: 'Tereyağı', names: ['Tereyağı', 'Margarin', 'Sürülebilir Tereyağı', 'Kaymak', 'Sade Yağ'] },
  'yag': { base: 'Ayçiçek Yağı', names: ['Ayçiçek Yağı', 'Zeytinyağı', 'Sızma Zeytinyağı', 'Mısırözü Yağı', 'Fındık Yağı', 'Tereyağı', 'Kızartma Yağı', 'Sıvı Yağ'] },
  'zeytin': { base: 'Zeytin', names: ['Siyah Zeytin', 'Yeşil Zeytin', 'Çizik Zeytin', 'Salamura Zeytin', 'Çekirdeksiz Zeytin', 'Zeytinyağlı Zeytin'] },
  'makarna': { base: 'Makarna', names: ['Spagetti Makarna', 'Penne Makarna', 'Burgu Makarna', 'Fiyonk Makarna', 'Kelebek Makarna', 'Mantı', 'Erişte', 'Şehriye', 'Lazanya Yaprağı', 'Arpa Şehriye'] },
  'pirinc': { base: 'Pirinç', names: ['Baldo Pirinç', 'Osmancık Pirinç', 'Jasmin Pirinç', 'Basmati Pirinç', 'Pilavlık Pirinç', 'Bulgur Pilavlık'] },
  'bulgur': { base: 'Bulgur', names: ['Pilavlık Bulgur', 'Köftelik Bulgur', 'Pilavlık İnce Bulgur', 'Pilavlık Kalın Bulgur', 'Mercimekli Bulgur'] },
  'un': { base: 'Un', names: ['Çok Amaçlı Un', 'Tam Buğday Unu', 'Pastacılık Unu', 'Mısır Unu', 'Nişasta', 'Pirinç Unu', 'Çavdar Unu', 'Yulaf Unu', 'Galeta Unu'] },
  'seker': { base: 'Şeker', names: ['Toz Şeker', 'Küp Şeker', 'Pudra Şekeri', 'Esmer Şeker', 'Vanilya Şekeri', 'Tatlandırıcı'] },
  'tuz': { base: 'Tuz', names: ['Sofra Tuzu', 'İyotlu Tuz', 'Kaya Tuzu', 'Deniz Tuzu', 'Himalaya Tuzu', 'Kaba Tuz'] },
  'biber': { base: 'Biber', names: ['Sivri Biber', 'Dolmalık Biber', 'Çarliston Biber', 'Kapya Biber', 'Acı Biber', 'Kırmızı Biber', 'Yeşil Biber', 'Kırmızı Toz Biber', 'Pul Biber', 'Karabiber'] },
  'domates': { base: 'Domates', names: ['Domates', 'Salkım Domates', 'Cherry Domates', 'Kuru Domates', 'Rendelenmiş Domates', 'Salçalık Domates', 'Domates Sosu', 'Domates Püresi'] },
  'salca': { base: 'Salça', names: ['Domates Salçası', 'Biber Salçası', 'Acı Biber Salçası', 'Tatlı Biber Salçası'] },
  'patates': { base: 'Patates', names: ['Patates', 'Tatlı Patates', 'Dondurulmuş Patates', 'Baby Patates'] },
  'sogan': { base: 'Soğan', names: ['Kuru Soğan', 'Taze Soğan', 'Kırmızı Soğan', 'Arpacık Soğan', 'Beyaz Soğan'] },
  'sarimsak': { base: 'Sarımsak', names: ['Sarımsak', 'Sarımsak Tozu', 'Taze Sarımsak', 'Siyah Sarımsak'] },
  'mercimek': { base: 'Mercimek', names: ['Kırmızı Mercimek', 'Yeşil Mercimek', 'Sarı Mercimek', 'Siyah Mercimek'] },
  'fasulye': { base: 'Kuru Fasulye', names: ['Kuru Fasulye', 'Taze Fasulye', 'Barbunya', 'Börülce', 'Mor Fasulye', 'Dondurulmuş Fasulye', 'Konserve Fasulye'] },
  'nohut': { base: 'Nohut', names: ['Kuru Nohut', 'Haşlanmış Nohut', 'Konserve Nohut', 'Leblebi'] },
  'ekmek': { base: 'Ekmek', names: ['Beyaz Ekmek', 'Tam Buğday Ekmek', 'Çavdar Ekmek', 'Tost Ekmeği', 'Lavaş', 'Pide', 'Bazlama', 'Yufka', 'Baget Ekmek', 'Somun Ekmek'] },
  'cay': { base: 'Çay', names: ['Siyah Çay', 'Bitki Çayı', 'Yeşil Çay', 'Ihlamur', 'Adaçayı', 'Kuşburnu Çayı', 'Poşet Çay', 'Demlik Poşet Çay'] },
  'kahve': { base: 'Kahve', names: ['Türk Kahvesi', 'Filtre Kahve', 'Hazır Kahve', 'Nescafe', 'Kapsül Kahve', 'Çekirdek Kahve'] },
  'recel': { base: 'Reçel', names: ['Çilek Reçeli', 'Vişne Reçeli', 'Kayısı Reçeli', 'Gül Reçeli', 'Portakal Reçeli', 'Incir Reçeli'] },
  'bal': { base: 'Bal', names: ['Çiçek Balı', 'Süzme Bal', 'Kestane Balı', 'Petek Bal', 'Çam Balı'] },
  'meyve': { base: 'Elma', names: ['Elma', 'Muz', 'Portakal', 'Mandalina', 'Limon', 'Üzüm', 'Çilek', 'Armut', 'Şeftali', 'Karpuz', 'Kavun', 'Kivi'] },
  'sebze': { base: 'Domates', names: ['Domates', 'Salatalık', 'Patlıcan', 'Kabak', 'Havuç', 'Biber', 'Ispanak', 'Marul', 'Karnabahar', 'Brokoli', 'Pırasa', 'Lahana'] },
  'marul': { base: 'Marul', names: ['Göbek Marul', 'Kıvırcık Marul', 'Akdeniz Marul', 'Buzdağı Marul', 'Roka'] },
  'kabak': { base: 'Kabak', names: ['Sakız Kabak', 'Bal Kabağı', 'Kabak', 'Çekirdek Kabak'] },
  'findik': { base: 'Fındık', names: ['Çiğ Fındık', 'Kavrulmuş Fındık', 'Fındık İçi', 'Fındık Ezmesi'] },
  'ceviz': { base: 'Ceviz', names: ['Ceviz İçi', 'Kabuklu Ceviz'] },
  'misir': { base: 'Mısır', names: ['Konserve Mısır', 'Dondurulmuş Mısır', 'Patlamış Mısır', 'Mısır Gevreği', 'Mısır Unu'] },
  'biskuvi': { base: 'Bisküvi', names: ['Sade Bisküvi', 'Çikolatalı Bisküvi', 'Kremalı Bisküvi', 'Petibör', 'Kraker'] },
  'cikolata': { base: 'Çikolata', names: ['Sütlü Çikolata', 'Bitter Çikolata', 'Damla Çikolata', 'Kakao', 'Fındıklı Çikolata'] },
  'su': { base: 'Su', names: ['Damacana Su', 'Pet Şişe Su', 'Maden Suyu', 'Soda', 'Gazlı İçecek'] },
  'meyve suyu': { base: 'Meyve Suyu', names: ['Portakal Suyu', 'Elma Suyu', 'Vişne Suyu', 'Şeftali Suyu', 'Karışık Meyve Suyu'] },
  'ayran': { base: 'Ayran', names: ['Ayran', 'Şişe Ayran', 'Kefir', 'Şalgam Suyu'] },
  'tavuk eti': { base: 'Tavuk Göğsü (Fileto)', names: ['Tavuk Göğsü (Fileto)', 'Tavuk But / Baget', 'Bütün Tavuk', 'Tavuk Kanat'] }
};
const varietyKey = name => {
  const k = normIng(name);
  if(VARIETIES[k]) return k;
  // çoğul/ek farkı: "kasarlar" gibi uç durumları yok say; yalnızca tam eşleşme
  return null;
};

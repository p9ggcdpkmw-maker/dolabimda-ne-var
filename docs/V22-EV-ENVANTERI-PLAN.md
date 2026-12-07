# v22 — Yeni Tasarım ve Ev Envanteri: Değişiklik Planı

Durum: **ONAY BEKLİYOR. Bu plana göre henüz tek satır uygulama kodu değişmedi.**
Ön koşul: v21 çalışması tamamlandı (commit f1314ac, 173 doğrulama yeşil). v22 bunun üzerine kurulur.

## 1. Mevcut mimari (incelenen gerçek durum)

| Konu | Bugün | v22 için sonucu |
|---|---|---|
| Kapsam | Yalnızca mutfak. Ürünün `cat` alanı gıda alt kategorisidir (`PANTRY_CATS`: Et, Süt, Sebze…), `storage` yalnızca `fridge` / `pantry` | "Kategori" ve "konum" bugün birleşik/dar. Ayrılmalı |
| Veri birimi | "Mutfak" = `kitchens` tablosu + `state_json` (items → batches, shop, menus). Üyelik, davet, op günlüğü bu tabloya bağlı | Tablo adlarını **değiştirmeyeceğiz**; arayüzde "Ev" denir (bkz. 3.1) |
| Ortak çekirdek | `js/kitchen-core.js` hem tarayıcıda hem Worker'da çalışır, `SCHEMA_VERSION = 1`, `normalizeState` bilinmeyen alanları atar | Yeni alanlar önce çekirdeğe eklenmeli; yoksa eski istemci alanları sessizce siler (bkz. 5, risk R1) |
| Katalog | `catalog.js` statik, yalnızca gıda, her kullanıcıda aynı | Evlere özel stok zaten `state_json`'da ayrı. Katalog global kalır, gıda dışı kayıtlar eklenir, ev başına özel katalog girdisi tutulur |
| Arayüz | Üst başlıkta 6 sekme, `fridge.js` 615 satır, `css/style.css` içinde **iki ayrı `:root` tasarımı** (turuncu satır 2, yeşil satır 400+) üst üste biniyor | Tasarım sistemi bu çakışma temizlenerek tek token setine indirilir |
| Fiş/barkod | `scanner.js`: gıda odaklı kategori tahmini, OFF v3 | Kategori tahmini genişler, onaysız ekleme yok (zaten böyle) |
| Senkron | op tabanlı; `item.set`, `batch.*`, `shop.*`, `menu.*` | Kategori/konum için yeni op tipleri gerekir |

## 2. Hedef veri modeli (ek alan, silme yok)

Ürün (`items[]`) — mevcut alanlar **aynen** kalır, şunlar eklenir:

| Yeni alan | Anlam | Mevcut veriden türetme |
|---|---|---|
| `group` | Ev kategorisi kimliği: `mutfak`, `temizlik`, `banyo`, `kisisel`, `evcil`, `diger` veya kullanıcı kategorisi `c-xxxx` | Hepsi `mutfak` |
| `cat` | Alt kategori (bugünkü alan, aynı değerler) | Değişmez |
| `locId` | Fiziksel konum kimliği | `fridge` → "Buzdolabı", `pantry` → "Kiler" |
| `storage` | **Korunur** (tarif ve FEFO kodu bunu okuyor); `locId`'den türetilen uyumluluk alanı | Değişmez |
| `brand`, `barcode`, `imageUrl`, `notes`, `lastPurchase` | İsteğe bağlı | Boş |
| `min` | Zaten var → "minimum stok seviyesi" olarak kullanılır | Değişmez |

Parti (`batches[]`) zaten SKT, miktar, paket sayısı, net ağırlık taşıyor; `lot` (parti no, isteğe bağlı) eklenir. Farklı SKT = ayrı parti kuralı bugün de geçerli, korunur. SKT alanı gıda dışında zorunlu değil (`dateType: 'NONE'` zaten destekleniyor).

Durum (`state`) — `meta` eklenir:
`meta: { groups:[{id,name,icon,builtin}], locations:[{id,name,groupHint}] }` — yerleşik 6 kategori sabit kimlikli ve silinemez; kullanıcı kategorileri/konumları eklenip yeniden adlandırılır. Her evin `meta`'sı kendi `state_json`'ındadır, başka eve görünmez.

`SCHEMA_VERSION` 1 → 2. Eski durum okunurken bellekte v2'ye çevrilir (v20→v21'de kullandığımız aynı yöntem); diske v2 yalnızca kullanıcı bir değişiklik yaptığında yazılır.

Yeni op tipleri: `meta.group.set/remove`, `meta.loc.set/remove`; `item.set` alan listesine `group, locId, brand, barcode, notes, lastPurchase`.

Ürün kataloğu / ev stoğu ayrımı: katalog = global, salt okunur (`catalog.js` + gıda dışı eklemeler). Stok, tüketim geçmişi, alışveriş = yalnızca ilgili evin `state_json`'ı. Bu ayrım v21'de zaten sunucu tarafında üyelik denetimiyle korunuyor; v22 yeni bir paylaşım kanalı açmaz.

## 3. Karar gerektiren noktalar (varsayılanlarımla)

1. **"Mutfak" → "Ev" adı.** Önerim: arayüzde "Ev"; D1 tablo/sütun adları (`kitchens`, `kitchen_members`…) ve API yolları **değişmez**. Böylece geri dönüşü olmayan şema değişikliği yok. Mevcut "Kişisel Mutfak" kayıtlarına gösterimde "Kişisel Ev" denir; ad kayıtta kullanıcı tarafından yazılmışsa dokunulmaz.
2. **Koyu tema.** "Açık tema varsayılan" dediniz, koyu temadan söz etmediniz. Önerim: koyu tema korunur ama yeni token setiyle yeniden boyanır (açık varsayılan). Kaldırmak isterseniz iş azalır.
3. **Gıda dışı barkod.** Open Food Facts'in kardeş projeleri (Open Beauty Facts, Open Pet Food Facts, Open Products Facts) aynı API biçimini kullanıyor; hangisinin hangi alan adında ne döndürdüğünü **gerçek çağrıyla doğrulamadan** plana kesin yazmıyorum. Önerim: Faz 4'te önce bu doğrulama, bulunamazsa elle giriş. Kapsam sınırı: kapsama oranı düşük olabilir.
4. **Alışveriş listesi** şimdi mutfak stokuna bağlı; gıda dışı ürünler de `min` altına düşünce otomatik listeye girer (aynı kural, ek özellik yok).
5. **Tarifler** yalnızca `group = mutfak` ürünlerini malzeme eşleştirmede kullanır (temizlik ürünü "tuz" gibi eşleşmesin).
6. **Fiş kategori önerisi**: kural tabanlı (anahtar sözcük sözlüğü: tablet, deterjan, şampuan, diş macunu, mama, kum…), cihaz üstünde. Doğruluğu gerçek fişle ölçülmediği sürece "öneri" olarak etiketlenir.

## 4. Tasarım sistemi

**Token seti (tek kaynak, `css/tokens.css`):**
- Zemin krem `#FAF6EE`; kart `#FFFFFF`/`#FFFDF8`; çizgi sıcak bej `#E8DFCF`
- Ana (adaçayı) `#7C9A82`; ikincil (orman) `#2F4A3B`; yardımcı bej `#D9C7A5`
- Erişilebilirlik kuralı: adaçayı üstünde **beyaz yazı kontrastı yetersiz** (~3:1); düğme metni orman yeşili/koyu, ya da düğme dolgusu orman yeşili + beyaz yazı olur. Kontrast oranları uygulamada hesaplanıp test edilir (WCAG AA 4.5:1 metin).
- Durum renkleri (az, yumuşak): uyarı amber, tehlike terrakota, başarı adaçayı tonu
- Yarıçap: kart 16 px, düğme/alan 12 px, çip 999 px. Gölge tek düzey, hafif
- Tipografi: sistem yazı tipi (sıfır dış istek), gövde 16 px, yardımcı 13 px, satır aralığı 1.5
- Animasyon: yalnızca 150 ms geçişler; `prefers-reduced-motion` desteği

**Kabuk:** mevcut üst sekmeler kaldırılır; **alt sabit navigasyon** (Özet, Envanter, Tara, Alışveriş, Tarifler), `safe-area-inset-bottom` ile. Masaüstünde aynı bileşen sol dikey çubuğa dönüşür (≥ 900 px). Tüm görünümler aynı bileşenleri kullanır: `.card`, `.chip`, `.btn`, `.field`, `.list-row`, `.sheet` (alt çekmece).

**Sayfa eşlemesi (mevcut → yeni):**

| Bugün | v22 |
|---|---|
| Ana Sayfa | **Özet** (sıra: ev seçimi/profil → ev özeti → Fiş tara + hızlı ekle → kategori kısayolları → azalanlar → yaklaşan SKT → alışveriş özeti) |
| Dolap & Kiler | **Envanter** (kategori çipleri + konum filtresi + arama; ürün detayı alt çekmecede) |
| Fiş/Barkod (dağınık) | **Tara** (fiş, barkod, SKT, elle hızlı ekle) |
| Alışveriş | **Alışveriş** |
| Tarifler + Menü Oluştur + Menülerim | **Tarifler** (iç sekmeler: Tarifler / Menü Oluştur / Menülerim) — özellik kaybı yok |
| Senkron, Hesap, Tema, Ev yönetimi | Özet'teki profil menüsü + Ayarlar sayfası (profil menüsünden) |

## 5. Migration, yedek ve geri alma

Veri tabanı şeması **değişmez** (yeni `0003` migration gerekmez; değişiklik `state_json` içindedir). Bu bilinçli bir tercih: geri dönüşü olmayan D1 işlemi yok.

1. **Yedek (zorunlu, ilk açılışta, migration'dan önce)**
   - Yerel: tüm `dnv_*` anahtarlarının tam kopyası `dnv_v21_backup_<zaman>` altına yazılır (v21 export biçimi + ham anahtarlar). Yazma doğrulanmadan migration başlamaz.
   - Kullanıcıya "Yedeği indir" düğmesi gösterilir (dosya olarak).
   - Sunucu: dağıtımdan önce `wrangler d1 export` (README'ye eklenecek adım). Ayrıca her evin v1 `state_json`'ı değişmeden önce `kitchen_ops`'a "schema-upgrade" kaydıyla bir **anlık görüntü** olarak yazılır.
2. **Dönüşüm:** yalnızca ek alan; hiçbir ürün/parti/alışveriş/menü silinmez; id'ler korunur; `storage` korunur. Dönüşüm sonrası **doğrulama**: ürün sayısı, parti sayısı, toplam miktar, SKT listesi, alışveriş kalemi sayısı önce/sonra eşit değilse migration iptal edilip yedekten geri yüklenir.
3. **Geri alma:** (a) yerel: Ayarlar → "v21 verisine dön" yedeği geri yükler; (b) sunucu: v22 alanları v21 için zararsız ek alanlardır, v1'e dönmek için `schema-upgrade` anlık görüntüsü kullanılır.
4. **Risk R1 (eski istemci):** v21 önbelleği olan bir cihaz, v2 durumu v1 diye normalize edip yeni alanları silebilir. Önlem: Worker, `SCHEMA_VERSION < 2` ile gelen bir istemcinin v2'ye geçmiş eve yazmasını reddeder (net hata: "Uygulamayı güncelleyin"); SW `dnv-v22` eski önbelleği temizler. Bu davranış çok-istemcili gerçek testle doğrulanacak.
5. Tarif–malzeme ilişkisi: `normKey` ve `pantryKey` değişmez; tarif kodu `storage`/`key` okumaya devam eder, bu yüzden dokunulmaz.

## 6. Aşamalar (her aşama sonunda durup rapor veririm)

| Aşama | İçerik | Değişen dosyalar (öngörü) | Test |
|---|---|---|---|
| **F0** | Bu plan onayı | `docs/` | — |
| **F1** Tasarım sistemi + kabuk | `tokens.css`, çakışan `:root` temizliği, alt navigasyon, bileşenler. **Veri değişmez.** | `css/*`, `index.html`, `js/ui.js`, `js/app.js`, `sw.js` | Playwright 390/768/1280 px ekran görüntüsü + kontrast hesabı; v21 E2E hâlâ yeşil |
| **F2** Veri modeli + migration | çekirdek v2, `meta`, yeni op'lar, yedek/doğrulama/geri alma, Worker sürüm kapısı | `kitchen-core.js`, `worker.js`, `kitchen.js`, `backup.js` | v21 yerel veri + v20 legacy fikstürleri üzerinde migration; sayım eşitliği; geri alma; eski istemci reddi |
| **F3** Envanter | kategori/konum seçici, kullanıcı kategorisi/konumu, ürün detayı, min stok | `fridge.js` (bölünür), `pantry.js`, `catalog.js` | E2E: ekle/düzenle/parti/FEFO, gıda dışı SKT'siz ürün |
| **F4** Tara | fiş: çok-kategori tablo + kategori değiştirme, gıda dışı katalog, (doğrulanırsa) kardeş barkod API'leri | `scanner.js`, `catalog.js` | Sentetik çok kategorili fiş (süt/tablet/deterjan/diş macunu/mama) gerçek Tesseract; SKT tahmini yok kontrolü |
| **F5** Özet + Alışveriş + Tarifler birleşimi | ana ekran sırası, kısayollar, azalan/SKT kartları | `index.html`, `js/home*.js` (yeni), `shoplist.js`, `recipes.js` | E2E + mobil/masaüstü görüntü |
| **F6** Senkron, v22 sürüm, dokümantasyon | çok cihaz testi, README, SW `dnv-v22` | `sync.js`, `README.md` | `tests/run-all.sh` tam |

Her aşamada: değişen dosyalar listelenir, migration etkisi açıklanır, 390 px ve 1280 px'te gerçek tarayıcı testi yapılır, v21 verisiyle uyumluluk koşulur, test edilemeyenler açıkça yazılır (gerçek telefon, iOS Safari, gerçek fiş fotoğrafı, gerçek Resend/Cloudflare — v21'deki gibi).

## 7. Kapsam dışı (bu planda yok)
Yeni özellik eklenmiyor: harcama analizi, otomatik sipariş, gelişmiş raporlar, ev başına rol/yetki değişikliği yok. Kullanıcı kategorisi yalnızca ad + simge; kategori senkronu `state_json` içinde yapılır.

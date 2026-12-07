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

---

# 8. EK: Ortak barkod ve ürün kataloğu (plan — onay bekliyor, kod yazılmadı)

> Bu ek, §2'deki "D1 şeması değişmez" kararını **değiştirir**: ortak katalog sunucuda durmak zorunda olduğundan **yalnızca ekleyen** (yeni tablolar) bir `0003` migration gerekir. Mevcut tablolara dokunulmaz, hiçbir veri silinmez/dönüştürülmez; geri alma = yeni tabloları bırakmak.

## 8.1 Barkod kimliği
- Desteklenen: EAN-13, EAN-8, UPC-A (12), UPC-E (8, UPC-A'ya açılır), ITF-14/GTIN-14. Hepsi kontrol hanesiyle doğrulanır; yanlış haneli barkod katalogda kayıt oluşturamaz.
- Kanonik anahtar: **GTIN-14** (sola sıfırla doldurulmuş). `8690000000005`, `08690000000005` ve UPC-A karşılığı aynı kayda çıkar.
- Barkod **ürünün ticari tanımına** bağlıdır, mağazaya değil: katalogda mağaza/fiyat/raf alanı yoktur. Aynı barkod hangi markette okunursa okunsun aynı kayıt gelir.
- Farklı gramaj/ambalaj/çeşit **farklı GTIN**'dir → doğal olarak ayrı kayıt. Aynı marka+ad+net miktar farklı GTIN'de görülürse **birleştirilmez**, yalnızca "olası kopya" olarak işaretlenir.
- **Menşei:** GS1 önek ülkesi üretim ülkesi değil, barkodu kaydettiren firmanın ülkesidir. Barkoddan ülke **çıkarılmaz ve gösterilmez**. Kaynağı bildirdiyse (ör. Open Food Facts "origins") ayrı, "bildirilen" etiketli, kaynak adıyla gösterilir ve hiçbir filtre/karar buna dayanmaz.

## 8.2 Arama sırası (istemci)
1. Cihaz önbelleği (çevrimdışı) → 2. **Ortak katalog** (`GET /api/catalog/:gtin`) → 3. **Open Food Facts v3** (mevcut istemci kodu) → 4. elle tanımlama formu.
Ürün 1–3'te bulunduysa ad/marka/gramaj **sorulmaz**; yalnızca miktar (+ gıdada SKT onayı) istenir. Hiçbir ürün onaysız stoğa eklenmez (mevcut kural).
Open Food Facts'ten gelen sonuç, kullanıcı onayladığında kataloğa `kaynak=off` ile yazılır (aşağıda lisans notu).

## 8.3 Veri modeli (yeni D1 tabloları — evlerle HİÇBİR ilişkisi yok)
| Tablo | Alanlar |
|---|---|
| `catalog_products` | `gtin14` (UNIQUE), `name`, `brand`, `net_qty`, `net_unit`, `package_type`, `image_url`, `group_id`, `category`, `source` (`off`/`user`/`seed`), `status` (`unverified`/`community`/`verified`/`disputed`), `origin_reported` (isteğe bağlı, kaynaklı), `rev`, `created_at`, `updated_at` |
| `catalog_revisions` | `product_id`, `rev`, `fields_json`, `source`, `editor_ref` (iç kullanıcı kimliği; **hiçbir API yanıtında yok**), `created_at` — denetim ve geri alma |
| `catalog_confirmations` | `product_id`, `rev`, `user_ref` — bağımsız doğrulama sayımı (kullanıcı başına 1) |
| `catalog_reports` | `product_id`, `user_ref`, `reason` — hatalı/şüpheli bildirimi |
Özel ev verisi (miktar, alış tarihi, SKT, tüketim geçmişi, saklama konumu, alışveriş) **bu tablolarda yoktur ve istek gövdesinde kabul edilmez**. Stoktaki ürün katalogdan yalnızca `gtin` + o andaki ad/marka **kopyası** tutar → katalog sonradan değişse bile bir evin stoğu etkilenmez.

## 8.4 Katkı, doğrulama ve çelişki yönetimi
- **Okuma:** herkese açık (kimlik gerekmez, IP hız sınırı). **Yazma:** yalnızca e-postası doğrulanmış oturum + günlük kota + giriş doğrulaması (uzunluk, HTML/URL temizliği, geçerli GTIN/birim).
- **Yinelenen engeli:** `gtin14` UNIQUE; aynı barkodla ikinci "yeni ürün" yerine mevcut kaydı düzeltme önerisine yönlendirilir (yarış durumunda DB kısıtı kazanır).
- **Durum makinesi:** `unverified` (tek katkıcı) → `community` (≥ 2 bağımsız kullanıcı aynı alanları onaylar) → `verified` (Open Food Facts ile alan bazında uyumlu **ve** çelişkisiz, ya da yönetici). Çelişen düzeltme gelirse kayıt `disputed` olur ve **güvenilir sayılmaz**; arayüzde "Doğrulanmadı / Çelişkili" etiketiyle gösterilir ve eklemeden önce kullanıcı onayı ister.
- **Düzeltme:** kayıt sahibinin kendi `unverified` kaydı doğrudan güncellenir; başkasının veya `community/verified` kayıt **öneri** olarak revizyona yazılır, yalnızca yeterli onayla uygulanır. Her revizyon geri alınabilir.
- **Şüpheli sinyaller:** OFF ile net miktar/marka çelişkisi, kısa sürede çok sayıda düzeltme, aynı kullanıcının kendi kaydını "onaylaması" (sayılmaz), çok sayıda rapor → `disputed`.
- **Gizlilik:** katkıcının kimliği başka kullanıcıya gösterilmez (yanıtlarda `editor_ref` yok); katalog tabloları `kitchens`/`kitchen_ops` ile bağlı değildir; testte şema ve yanıtlar bunun için taranır.

## 8.5 Karar gerektiren noktalar
1. **ODbL (Open Food Facts) lisansı:** OFF verisini kendi kataloğumuza kopyalamak türetilmiş veritabanı oluşturur; atıf ve **aynı lisansla paylaşım** yükümlülüğü doğabilir. Seçenekler: (a) OFF sonuçlarını kataloğa **yazmadan** yalnızca canlı sorgulayıp cihazda önbellekle (lisans riski en düşük; ortak katalog yalnızca kullanıcı katkılarını ve elle girilenleri içerir) — **önerim**; (b) OFF'tan kopyala ama atıf + ODbL uyumunu üstlen. Hukuki görüş benim yerime geçmez.
2. **Ürün görseli:** kullanıcı fotoğrafı yüklemek telif/moderasyon/depolama (R2, yeni kaynak) sorumluluğu getirir. Önerim: ilk sürümde katalogda yalnızca OFF'un görsel **bağlantısı** (atıflı) olsun; kullanıcının kendi fotoğrafı yalnızca **kendi evinde** (özel) kalsın.
3. **Kim katkı verebilir:** doğrulanmış e-postalı herkes mi, yoksa ilk aşamada yalnızca öneri + yönetici onayı mı? Önerim: herkes önerir, `community` eşiği 2 bağımsız onay.
4. Misafir (hesapsız) kullanıcı katalogdan **okuyabilir**, katkı veremez.
5. Kamera ile barkod okuma bugün tarayıcının `BarcodeDetector`'ına bağlı (Chrome/Android'de var, iOS Safari'de yok). iOS için ek bir okuyucu kütüphanesi gerekir (bundle büyür); ilk aşamada iOS'ta elle barkod girişi kalır — gerçek cihazda doğrulayamadığım bir noktadır.

## 8.6 Aşamalandırma (§6'ya eklenir)
- **F2** (veri modeli) içinde: stok ürününe `barcode` alanı + barkod normalleştirme/doğrulama saf fonksiyonları (`kitchen-core.js`, birim testli).
- **F4a Katalog altyapısı:** `0003` migration (yalnızca yeni tablolar), Worker uçları, durum makinesi, hız sınırı. Testler: GTIN dönüşümleri, yinelenen engeli (yarış), doğrulama/çelişki geçişleri, **gizlilik testi** (A'nın evi/alışverişi B'ye ve katalog yanıtlarına hiçbir yoldan sızmıyor; yanıtlarda `editor_ref` yok).
- **F4b Tara akışı:** katalog → OFF → elle; tanınan üründe yalnızca miktar/SKT sorusu; çelişkili kayıtta uyarı.
- Test edilemeyecekler (şimdiden): gerçek telefon kamerasıyla barkod okuma, canlı OFF'un tüm ürünlerdeki alan kalitesi, gerçek Cloudflare D1 yükü.

## F2 uygulama notları (tamamlandı)
- Çekirdek şema v2: `group`, `locId`, `brand`, `barcode`, `imageUrl`, `notes`, `lastPurchase`, parti `lot`, `state.meta`; yeni op'lar `meta.group.*` / `meta.loc.*`. v1 durum bellekte kayıpsız v2'ye çevrilir.
- Yerel geçiş (`js/migrate-v22.js`): yedek `start()` başında, uygulama hiçbir şey yazmadan alınır; yazılıp geri okunmazsa geçiş başlamaz. Sayım/id/miktar doğrulaması tutmazsa hiçbir şey yazılmaz. Geri alma: Yedekleme panelindeki "v21 Verisine Dön".
- Worker: `schema` < 2 gönderen istemci v2'ye geçmiş eve yazamaz (HTTP 426 `upgrade_required`); işlemleri cihazda kalır.
- **Plandan sapma:** sunucuda "schema-upgrade anlık görüntüsü" yazılmadı (`kitchen_ops` durum saklamıyor; şema değişmeyecekti). Geri alma için dağıtımdan önce `wrangler d1 export` zorunlu adımdır.
- `storage` korunur; kullanıcı konumuna taşınan ürünün `storage` değeri önceki değerinde kalır.

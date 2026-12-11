# ❄️ Dolabımda Ne Var (v24)

**Dolabımda Ne Var**; bireylerin, çiftlerin ve ailelerin mutfak stoklarını, buzdolaplarını, kilerlerini, alışveriş listelerini ve yemek planlarını en az dokunuşla yönetebileceği, çok kullanıcılı ve çevrimdışı çalışabilen, cihazlar arası **periyodik eşitleme** yapan bir **PWA (Progressive Web App)** uygulamasıdır.

> **Temel Felsefe:** İnsanlara yeni bir iş çıkarmak değil, zaten yaptıkları mutfak işlerini kolaylaştırmak.

**Sürüm:** v24 — uygulama (`js/config.js` `APP_VERSION`), Service Worker önbelleği (`sw.js` → `dnv-v24`), Worker (`/api/health`) ve bu belge aynı sürümü gösterir; `tests/consistency.test.js` bunu denetler.

---

## ✨ Başlıca Özellikler

1. **Hesaplar, Ortak / Kişisel Mutfak (`js/auth.js`, `js/api.js`, `js/kitchen.js`, `cloudflare/worker.js`)**
   - Hesaplar **sunucuda (Cloudflare Worker + D1)** tutulur. Parola sunucuda **PBKDF2-SHA256 (100.000 tur, rastgele tuz)** ile saklanır; istemcide parola veya özeti **saklanmaz**.
   - Kısa ömürlü erişim jetonu + **dönen yenileme jetonu**. Çıkış yapınca oturum sunucuda silinir; parola sıfırlanınca tüm cihazların oturumu kapanır.
   - **E-posta doğrulama ve parola sıfırlama kodları yalnızca e-postayla gelir** (Resend API); ekranda/yanıtta gösterilmez. Kodlar sunucuda HMAC ile özetlenir, 5 yanlış denemede iptal olur.
   - **Kimlik hiçbir zaman istemci başlığından (X-User-Id vb.) alınmaz**; her istekte oturum jetonu doğrulanır, mutfak üyeliği **sunucuda** denetlenir. Platform yöneticisi özel mutfakların içeriğini göremez.
   - **Ortak mutfak** (eşler/aile aynı stok-liste-menüyü paylaşır) ve **kişisel mutfak**; bir hesap birden çok mutfağa katılabilir. Süreli, kullanım sınırlı, isteğe bağlı yönetici onaylı **davet kodu** (`DNV-XXXXXXXX`) ve davet bağlantısı; kodu üretmek/katılmak için e-posta doğrulaması gerekir.
   - **Mutfaklar arası aktarım:** *Kopyala* kaynağı değiştirmez, *Taşı* kaynaktan düşer; yetersiz stokta ikisi de engellenir; birim uyuşmazlığı engellenir; hedefte aynı ürün varsa çoğaltılmaz, farklı SKT'li partiler ayrı kalır.

2. **Kolay Ürün Ekleme (`js/scanner.js`, `js/catalog.js`)**
   - **🧾 Fiş tarama (cihaz içi OCR, Tesseract.js):** satırlara ayırır, katalogla eşleştirir, tek ekranda onaylatıp toplu ekler. **Fişten SKT tahmin edilmez**; satır başına isteğe bağlı SKT girilir, aynı ürünün farklı SKT'si ayrı parti olur. Fotoğraf sunucuya gönderilmez.
   - **🏷️ Barkod:** [Open Food Facts API v3](https://openfoodfacts.github.io/openfoodfacts-server/api/) ile ad, marka, net ağırlık, ambalaj, görsel ve besin değerleri getirilir; eksik alanlar "bilgi yok" diye gösterilir; sonuçlar cihazda önbelleğe alınır; her tuş vuruşunda değil yalnızca "Sorgula"da çağrılır; **onayınız olmadan stoğa eklenmez**. Veriler Open Food Facts topluluğundan alınır (ODbL; görseller CC BY-SA) ve ekranda belirtilir.
   - **📷 Ambalajdan SKT okuma:** tarih **adayları** etiketleriyle (SKT/TETT, üretim tarihi) listelenir; yalnızca "AA/YYYY" yazıyorsa ay sonu önerilir ve *belirsiz* işaretlenir; okunamayan/geçersiz tarih uydurulmaz — her zaman sizin seçip onaylamanız gerekir.

3. **SKT Stok Partileri (FEFO) ve Buzdolabı / Kiler (`js/pantry.js`, `js/fridge.js`)** — aynı ürünün farklı SKT'leri ayrı parti; tüketimde önce SKT'si yakın parti düşülür; alışveriş listesi stoğu izler (biten/azalan ürün otomatik girer).

4. **458 Tarif (`data/recipes/*.json`)** — Türk, ara sıcak, İtalyan, Meksika, Uzak Doğu, Fransız, Hint mutfakları + **36 Fit/Sağlıklı tarif** (toplam Fit/Sağlıklı etiketli 46); *Fit / Sağlıklı* filtresi çalışır. "Yemek yaptım" ekranı tarif miktarını (su bardağı, kaşık, gram, adet…) stok birimine çevirip FEFO ile düşer; **belirsiz ölçüler (demet, tutam…) otomatik çevrilmez**, miktarı siz girersiniz. Su bardağı gramajı yaklaşık değerdir ve ekranda düzeltilebilir.

5. **Çevrimdışı çalışma ve eşitleme (`js/sync.js`, `js/kitchen-core.js`, `sw.js`)**
   - Stok ve alışveriş işlemleri internet yokken de çalışır; değişiklikler **işlem (op) kuyruğunda** bekler, bağlantı gelince **otomatik** gönderilir.
   - Her işlemin benzersiz kimliği vardır: aynı işlem iki kez gelse sunucu **bir kez** uygular (idempotent). Stok değişiklikleri **fark (delta)** olarak gider; iki kişi aynı anda değiştirirse miktarlar toplanır, veri kaybolmaz. Sunucu **iyimser sürüm denetimi** ile çakışmayı tek atomik yazmada çözer.
   - Eşitleme **30 sn'de bir yoklama** + sekme odağı/çevrimiçi olma olaylarıyla yapılır. (Gerçek zamanlı anlık itme **yoktur**; başka cihazın değişikliği en geç ~30 sn içinde görünür.)
   - Service Worker **ağ öncelikli**: çevrimiçiyken hep güncel dosya, çevrimdışıyken önbellekten açılış; eski sürüm önbellekleri silinir.

---

## 🚀 v21 Kurulum ve Yayın

> **İzolasyon:** Bu proje **RADAR projesinden tamamen bağımsız** Cloudflare kaynaklarında (ayrı Worker, ayrı D1) çalışmalıdır; RADAR'ın kaynaklarını/limitlerini kullanmaz.

### 1) Hazırlık
```bash
npm i -g wrangler        # veya npx wrangler
cd cloudflare
npx wrangler login
```

### 2) D1 veritabanı
- **Yeni kurulum:** `npx wrangler d1 create dnv_db` → çıkan `database_id`'yi `cloudflare/wrangler.toml`'a yazın → `npx wrangler d1 execute dnv_db --remote --file=./schema.sql`
- **v20'den yükseltme (veriniz var):**
  1. **Önce yedek alın:** `npx wrangler d1 export dnv_db --remote --output=yedek-v20.sql`
  2. `npx wrangler d1 execute dnv_db --remote --file=./migrations/0002_v21_secure_auth_sync.sql`
  
  Göç; eski SHA-256 parolaları **ilk girişte sessizce PBKDF2'ye yükseltir** (kullanıcı parolasını değiştirmek zorunda kalmaz), eski düz metin oturum jetonlarını ve düz metin doğrulama/sıfırlama kodlarını **siler** (herkes bir kez yeniden giriş yapar), kullanılmayan v20 tablolarını kaldırır, eski stok/alışveriş verisini **korur** (okunurken yeni biçime çevrilir). Tüm kullanıcıların rolü `member` olur; yönetici için `PLATFORM_ADMIN_EMAILS` kullanın.

- **Tariflere eklenen fotoğraflar (mevcut kurulum):** `npx wrangler d1 execute dnv_db --remote --file=./migrations/0004_tarif_fotograflari.sql` ardından `npx wrangler deploy`. Çalıştırılmazsa fotoğraflar yalnızca çekildikleri cihazda kalır.

### 3) Ayarlar ve gizli anahtarlar (**depoya yazılmaz**)
```bash
# rastgele, en az 32 karakter (kod özetleri için):
npx wrangler secret put SERVER_SECRET
# e-posta servisi (https://resend.com — alan adınızı doğrulayın):
npx wrangler secret put RESEND_API_KEY
```
`cloudflare/wrangler.toml` içindeki gizli olmayan değişkenleri doldurun:
- `ALLOWED_ORIGINS` — uygulamanızın yayınlandığı adres(ler) (örn. `https://kullanici.github.io`). **Boşsa hiçbir tarayıcı API'ye erişemez.**
- `MAIL_FROM` — Resend'de doğrulanmış gönderen (örn. `Dolabımda Ne Var <noreply@alanadiniz.com>`)
- `PLATFORM_ADMIN_EMAILS` — (isteğe bağlı) yalnızca anonim sayıları görebilen yönetici e-postaları

### 4) Yayınlayın ve bağlayın
```bash
npx wrangler deploy      # → https://dolabimda-ne-var-api.<alt-alan>.workers.dev
```
Adresi uygulamaya bağlamanın iki yolu: `js/config.js` içindeki `DNV_CONFIG.apiBase` (herkes için varsayılan) veya uygulamada **☁️ Senkron → Gelişmiş** (cihaz başına). Aynı ekrandaki **Bağlantıyı Test Et**, Worker'ın `secret/mail/cors` yapılandırmasını gösterir.

Ön yüz statik dosyadır (GitHub Pages vb.); Service Worker ve manifest nedeniyle HTTPS üzerinden sunulmalıdır.

### 5) Testler
```bash
tests/run-all.sh        # bkz. tests/README.md
```

---

## 🔒 Güvenlik Özeti
- Parola: PBKDF2-SHA256/100k + tuz; sabit zamanlı karşılaştırma; kullanıcı yokken de aynı iş yükü (zamanlama sızıntısı yok).
- Oturum: 1 saat erişim jetonu (30 gün yenileme jetonu) + dönen yenileme jetonu (yeniden kullanım kısa tolerans penceresiyle sınırlı); jetonlar sunucuda yalnızca SHA-256 özetiyle tutulur.
- Hız sınırları (D1 tabanlı): kayıt, giriş (IP ve e-posta başına), kod doğrulama, parola sıfırlama, davet/katılım, mutfak oluşturma. Kod başına 5 deneme.
- CORS izin listesi (`ALLOWED_ORIGINS`); istek gövdesi/işlem sayısı/alan uzunlukları sınırlı; sunucu hataları ayrıntı sızdırmaz; tüm SQL parametrelidir.
- Tarayıcı: Content-Security-Policy; Tesseract betiği sürüm sabitli + SRI.
- Gizli anahtarlar yalnızca Worker'da (`wrangler secret`); istemci kodunda anahtar yoktur (`tests/consistency.test.js` taramasıyla denetlenir).

## ⚠️ Bilinen Sınırlar (dürüst liste)
- **Gerçek zamanlı itme yok:** eşitleme 30 sn yoklama + olay tetikli.
- **Özel tarifler ve favoriler** cihaza yereldir (hesaba eşitlenmez). **Mutfaklar arası aktarım geçmişi** yereldir.
- Aktarım iki mutfağa ayrı ayrı işlenir (iki ayrı eşitleme); biri başarısız olursa diğeri yine de gider, kuyrukta yeniden denenir ama tek atomik işlem değildir.
- Mutfak silme uç noktası yoktur (yalnızca ayrılma/üye çıkarma).
- Guest (hesapsız) modda ortak mutfak kurulamaz; yerel ortak mutfaklar hesapla giriş yapınca görünmez (veri cihazda durur, hesapsız moda dönünce yeniden görünür).
- Tesseract'ın çalışan betiği, çekirdeği ve Türkçe dil verisi CDN'den iner (ilk kullanımda internet gerekir; SRI yalnızca ana betiği kapsar). OCR doğruluğu fotoğraf kalitesine bağlıdır; sonuçlar her zaman sizin onayınıza sunulur.
- Open Food Facts verisi topluluk kaynaklıdır; eksik/hatalı olabilir. Tarayıcıdan özel `User-Agent` gönderilemez.
- Besin değerleri, kaloriler ve fiyatlar tahminidir.

## v24 özeti (fiş fiyat geçmişi)
- Fiş onaylanınca her ürünün birim fiyatı (₺/kg, ₺/lt, ₺/adet) tarihle kaydedilir (`js/prices.js`). Ürün detayında "Fiyat Geçmişi" (son fiyat, değişim %, en düşük/en yüksek, son 8 kayıt), fiş onay ekranında "son kayıt → şimdi" karşılaştırması görünür.
- Yalnızca kullanıcının kendi fişleri; dış fiyat kaynağı yok. Bu cihazda ve aktif mutfakta saklanır, **sunucuya eşitlenmez** (ortak mutfakta her üye kendi taradığı fişleri görür); yedek dosyasına dahildir.
- Birim fiyat satır toplamından hesaplanır (ör. 160,47 ₺ / 0,845 kg = 189,91 ₺/kg); yalnızca aynı birimdeki kayıtlar karşılaştırılır.

## v23 özeti (fiş okuma ve SKT güvenilirliği)
- **Fiş ayrıştırma yenilendi** (`js/receipt-v23.js`): iki satırlı ağırlıklı ürün (`DOMATES / 1,250 KG X 39,90`), `3 AD … *3x59,90`, `2 X …`, poşet/depozito/indirim/ödeme satırları ürün sayılmaz (kullanıcıya "ürün saymadığım satırlar" olarak gösterilir), mağaza başlığı atlanır, `M0RTADELLA` gibi 0↔O OCR hataları düzeltilir.
- **Güven seviyesi** (güvenilir / kontrol et / emin değilim): emin olunmayan satırlar işaretsiz gelir; OCR güveni %70'in altındaysa hiçbir satır işaretli gelmez. Onaylamadan stok değişmez.
- **Kategori** (mutfak, temizlik, banyo, kişisel, evcil, özel): satır bazında seçilir; gıda dışında SKT kutusu yoktur. Kullanıcının düzelttiği satır öğrenilir (cihazda, `dnv_rc_learn`) ve sonraki fişte tekrar sorulmaz.
- Etiketli SKT: "SON KULLANMA TARİHİ" / "ÜRETİM TARİHİ" tam ifadeleri artık doğru etiketlenir.
- **Bilinen sınırlar:** OCR doğruluğu gerçek fiş/ambalaj fotoğraflarıyla ölçülmedi; testler metin girdisi ve sentetik çizilmiş yazı kullanır. Fiş kısaltmaları markaya göre değişir, listedeki kısaltmalar sınırlıdır; tanınmayan satır "emin değilim" olarak kalır. Fişteki ASCII (I/İ, ı) harfleri geri kazanılamaz, kullanıcı satırdan düzeltir.

## v22 özeti (yeni tasarım + ev envanteri)
- **Tasarım:** krem/adaçayı/orman yeşili tema, mobil alt gezinme, masaüstü yan çubuk, Özet ekranı (SKT yaklaşanlar, "Bunları önce tüket" tarif önerisi, kategori kutuları).
- **Ev envanteri:** ürünler Mutfak, Temizlik, Banyo, Kişisel Bakım, Evcil Hayvan, Diğer ve kendi kategorilerinize ayrılır; konumlar (Buzdolabı, Kiler + kendi konumlarınız). Gıda dışı ürünlerde SKT zorunlu değildir; tarifler yalnızca Mutfak ürünlerini sayar. Ürüne marka, barkod, not eklenebilir. Kategori adı bir öneridir (anahtar sözcük), ürün detayında değiştirilebilir.
- **Barkod:** daha önce kaydettiğiniz barkod internet olmadan bulunur.
- **Veri geçişi:** ilk açılışta tüm yerel verinin yedeği alınır, sayım/miktar doğrulanır, sonra yeni biçime geçilir. Geri dönüş: Yedekleme → "v21 Verisine Dön". Sunucu: `schema` sürüm kapısı (HTTP 426) eski istemcinin yeni biçimli eve yazmasını engeller.
- **Sunucu ayarları (`cloudflare/wrangler.toml`):** `SKIP_EMAIL_VERIFY="1"` yalnızca aile/tanıdık kurulumları içindir; açık kayıtlı herkese açık kullanımda boş bırakın.
- **Henüz yok:** ortak (herkesin paylaştığı) barkod/ürün kataloğu (sunucu tarafı), ürün fotoğrafları. Plan: `docs/V22-EV-ENVANTERI-PLAN.md`.

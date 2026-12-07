# 🧊 Dolabımda Ne Var (v19)

**Dolabımda Ne Var**; bireylerin, çiftlerin ve ailelerin mutfak stoklarını, buzdolaplarını, kilerlerini, alışveriş listelerini ve yemek planlarını en az dokunuşla yönetebileceği, çok kullanıcılı ve çevrimdışı/çevrimiçi senkronize çalışan bir **PWA (Progressive Web App)** platformudur.

> **Temel Felsefe:** İnsanlara yeni bir iş çıkarmak değil, zaten yaptıkları mutfak işlerini kolaylaştırmak.

---

## ✨ Başlıca Özellikler

1. **Çok Kullanıcılı Hesap & Ortak / Kişisel Mutfak Sistemi (`js/auth.js`, `js/kitchen.js`)**
   - Herkese açık e-posta/şifre kaydı (Web Crypto SHA-256 + Salt ile güvenli özetleme), e-posta doğrulama ve şifre sıfırlama.
   - **Ortak Mutfak:** Eşler ve aile üyeleri aynı stok, alışveriş listesi ve menüyü paylaşır.
   - **Kişisel Mutfak:** Kullanıcıya özeldir, diğer kullanıcılar erişemez.
   - Süreli ve onaylı **Davet Kodu (`DNV-XXXX`)** ve **Davet Bağlantısı** sistemi.
   - **Mutfaklar Arası Ürün Aktarımı:** Miktar, birim, paket net ağırlığı ve SKT partisi korunarak mutfaklar arası ürün **Kopyalama** veya **Taşıma** (+ Aktarım Geçmişi Logu).

2. **En Az Dokunuşla Kolay Ürün Ekleme (`js/scanner.js`, `js/catalog.js`)**
   - **🧾 Market Fişi Tarama (OCR):** Fiş fotoğrafından ürünleri ve miktarları çıkarır, Türkiye market kısaltmalarıyla eşleştirir ve tek ekranda toplu onay sunar. Fişte bulunmayan bilgileri (SKT vb.) asla uydurmaz; görüntüyü sunucuda saklamaz.
   - **🏷️ Kamera ile Barkod Okutma:** Ürün adını, markasını ve paket gramajını otomatik getirir.
   - **📷 Ambalajdan Kamera ile SKT Okuma:** Tarihi okur ve kullanıcı onayına sunar.
   - **⚡ Hızlı Ekleme:** Son eklenenler, sık kullanılanlar ve Türkiye market standartlarına uygun tekilleştirilmiş akıllı katalog.

3. **SKT Stok Partileri (FEFO) ve Buzdolabı / Kiler Ayrımı (`js/pantry.js`, `js/fridge.js`)**
   - Aynı ürün farklı tarihlerde alındığında ayrı **Stok Partileri (Batches)** olarak tutulur.
   - Stok düşülürken veya yemek yapıldığında **önce SKT'si en yakın olan parti (FEFO)** tüketilir.
   - Paket sayısı ve net ağırlık (`1 Paket = 450 g`) birbirinden ayrı tutulur.
   - **Yinelenen Ürün Kontrolü:** Mutfakta zaten bulunan bir ürün eklenirken mevcut stoğa ekleme veya yeni SKT partisi açma seçeneği sunulur.

4. **321+ Kaliteli Tarif ve Gramaj Bazlı Stok Eşleşmesi (`data/recipes/*.json`, `js/cook.js`)**
   - Türk mutfağı, Ara sıcaklar, İtalyan, Meksika, Doğu Asya, Fransız, Hint mutfakları ile **Fit Yemekler, Sağlıklı Kaseler, Düşük Kalorili ve Yüksek Proteinli** tarifler.
   - Sadece ürünün varlığını değil, **tarif için yeterli gramajda bulunup bulunmadığını (`✅ Yeterli`, `⚠️ Miktarı Yetersiz`, `🛒 Eksik`)** hesaplar.

5. **Çevrimdışı Kullanım ve Çakışma Çözücü (`js/sync.js`, `sw.js`)**
   - İnternet yokken yapılan tüm işlemler yerel kuyrukta (`dnv_sync_queue`) bekletilir.
   - İki kullanıcı aynı üründe işlem yaptığında **Delta (Fark) Birleştirme** ve **Parti Koruma** stratejisiyle veri kaybı önlenir.

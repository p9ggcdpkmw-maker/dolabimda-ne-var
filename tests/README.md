# Testler

Tek komut: `tests/run-all.sh` (Cloudflare hesabı gerekmez; Worker, wrangler'ın **yerel workerd + yerel D1** modunda çalışır).

Gereksinimler: node 20+, python3, `wrangler` (`WRANGLER=/yol/wrangler` ya da otomatik `npx wrangler@4`), Playwright + Chromium (`NODE_PATH` ile `playwright` bulunabilmeli).
İnternetsiz ortam: `SKIP_NET=1 tests/run-all.sh` (gerçek OCR grubu atlanır; barkod testindeki gerçek Open Food Facts çağrısı ağ yoksa uyarıyla atlanır).

| Dosya | Ne test eder | Nasıl çalışır |
|---|---|---|
| `core.test.js` | `js/kitchen-core.js`: işlem doğrulama/uygulama, diff→replay, delta, SKT partileri, kötü niyetli işlem | saf Node |
| `consistency.test.js` | sürüm (config/sw/Worker/README), `sw.js` önyükleme listesi, `index.html` script listesi, `data/index.json` sayıları, yinelenen tarif kimliği, istemcide gizli anahtar yok | saf Node |
| `worker.integration.test.mjs` | Tüm Worker uç noktaları: kayıt/giriş/yenileme/çıkış, kod doğrulama + kaba kuvvet kilidi, parola sıfırlama, X-User-Id sahteciliği, mutfak izolasyonu, davet (limit/iptal/onay), 25 eşzamanlı delta, idempotency, çevrimdışı tekrar oynatma, kötü işlemler, hız sınırı | **gerçek Worker + gerçek yerel D1**, e-posta = sahte yerel sunucu (`support/mailmock.js`) |
| `e2e/multidevice.e2e.js` | İki/üç gerçek tarayıcı "cihazı" + gerçek Worker: kayıt, yerel verinin hesaba aktarımı, ikinci cihaz girişi, yanlış parola, e-posta doğrulama, parola sıfırlama, çıkış/oturum iptali, eşzamanlı ekleme, **çevrimdışı ekleme + otomatik gönderim**, ortak mutfak/davet/onay, gizlilik, taşıma/kopyalama | Playwright |
| `e2e/legacy.e2e.js` | v20 `localStorage` verisi (sahte jetonlu yerel hesap, stok, liste, menü) kayıpsız açılıyor ve hesaba aktarılıyor | Playwright |
| `e2e/logic.e2e.js` | 311 tarif/Fit filtresi, birim çevirme, SKT'li parti ve FEFO, pişirme düşümü, alışveriş listesi, fiş ayrıştırma + toplu ekleme, SKT aday çözümleme, **barkod: gerçek Open Food Facts v3 çağrısı** (bulundu/404/önbellek/hata) | Playwright (+ internet) |
| `contrast.test.js` | **Tasarım kontrastı**: `css/tokens.css` okunur, açık ve koyu temada tüm yazı/zemin çiftleri WCAG AA (≥ 4.5:1) mı ölçülür; açık tema varsayılan | node:test |
| `icons.test.js` | **Simgeler**: simge HTML'i `esc()`, `toast()` ya da `textContent` ile yazı olarak basılmıyor mu, koddaki her `uiIcon('ad')` tanımlı mı, Özet kategori kutuları simgeyi SVG olarak mı çiziyor | node:test |
| `e2e/shell.e2e.js` | **v22 kabuk**: 390 px alt sabit gezinme, 1280 px yan çubuk, 6 görünümde 390/768/1280 yatay taşma yok, dokunma hedefi ≥ 44 px, Tarifler grubu, Tara sayfası mevcut tarama düğmelerini tetikler, gezinme veriyi değiştirmez, açık tema varsayılan | Playwright |
| `e2e/pwa.e2e.js` | Service Worker: önbellek adı/sürümü, eski önbellek temizliği, eksiksiz önyükleme, **sunucu kapatılarak çevrimdışı açılış**, çevrimdışı stok değişikliği kalıcılığı, eski JS sunulmaması | Playwright |
| `e2e/ocr.e2e.js` | **Gerçek OCR** (Tesseract.js): canvas'ta çizilmiş fiş ve SKT görüntüsü → metin → ayrıştırma | Playwright (+ internet, ~10–30 sn) |
| `migration.integration.test.mjs` | v20 D1 → v21 göçü (`fixtures/v20-legacy-seed.sql`): eski SHA-256 parola girişi + sessiz yükseltme, eski oturum jetonu geçersiz, rol sıfırlama, v20 stok verisi okunuyor | gerçek Worker + göç uygulanmış yerel D1 |

## Neyi KANITLAMAZ (dürüst sınırlar)
- **Gerçek Resend e-postası** gönderilmedi/denenmedi: e-posta servisi sahte yerel sunucuyla yakalandı. Gerçek alan adı doğrulaması, teslim edilebilirlik ve spam durumu yayın sonrası elle denenmelidir.
- **Gerçek Cloudflare ortamı** (uzak D1, `wrangler deploy`, gerçek `CF-Connecting-IP`, D1 gecikmesi/limitleri) test edilmedi; yerel workerd + yerel D1 kullanıldı.
- OCR testleri **sentetik** (bilgisayarla çizilmiş) görüntülerle yapıldı; gerçek market fişi/ambalaj fotoğrafı başarımı ölçülmedi (OCR hataları — örn. `400G`→`4006` — uyarı ve kullanıcı onayıyla ele alınır).
- Gerçek telefon/Safari/iOS PWA davranışı (kamera, kurulum, arka plan kısıtları) test edilmedi; yalnızca masaüstü Chromium.
- Kamera ile canlı barkod okuma (`BarcodeDetector`) test edilmedi; numara girişi ve API tarafı test edildi.

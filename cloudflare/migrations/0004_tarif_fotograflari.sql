-- ============================================================================
-- DOLABIMDA NE VAR — TARİFLERE EKLENEN KENDİ FOTOĞRAFLARI
--
-- Kullanıcının bir tarife çektiği ya da galeriden seçtiği fotoğraf, mutfağa bağlı olarak saklanır.
-- Böylece fotoğraf hesabın diğer cihazlarında ve ortak mutfağın öbür üyelerinde de görünür.
-- Fotoğraf istemcide küçültülür (en çok 900 piksel, JPEG); sunucu yalnızca resim kabul eder ve boyutu sınırlar.
--
-- Çalıştırma (BİR KEZ):
--   cd cloudflare
--   npx wrangler d1 execute dnv_db --remote --file=./migrations/0004_tarif_fotograflari.sql
--   npx wrangler deploy
-- Migrasyon çalıştırılmadan önce uygulama fotoğrafları yalnızca cihazda tutmaya devam eder.
-- ============================================================================
CREATE TABLE IF NOT EXISTS recipe_photos (
  kitchen_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  data TEXT NOT NULL,                             -- data:image/jpeg;base64,... (küçültülmüş)
  size INTEGER NOT NULL,                          -- çözülmüş bayt
  user_id TEXT NOT NULL,                          -- son ekleyen/değiştiren üye
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, recipe_id),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

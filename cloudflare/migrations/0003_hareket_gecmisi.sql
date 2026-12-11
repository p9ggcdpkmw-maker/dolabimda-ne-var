-- ============================================================================
-- DOLABIMDA NE VAR — ORTAK MUTFAK HAREKET GEÇMİŞİ
--
-- kitchen_ops tablosuna ürün anahtarı ve kısa özet kolonları eklenir; "kim ne ekledi/kullandı" listesi bunlardan okunur.
-- Mevcut kayıtlar silinmez. Eski kayıtların özeti olmadığı için geçmiş, migrasyondan sonraki işlemlerle başlar.
--
-- Çalıştırma (BİR KEZ, Worker'ı yayınlamadan önce ya da sonra; sıra önemli değil):
--   cd cloudflare
--   npx wrangler d1 execute dnv_db --remote --file=./migrations/0003_hareket_gecmisi.sql
--   npx wrangler deploy
-- ============================================================================
ALTER TABLE kitchen_ops ADD COLUMN item_key TEXT;
ALTER TABLE kitchen_ops ADD COLUMN detail TEXT;
CREATE INDEX IF NOT EXISTS idx_ops_kitchen_time ON kitchen_ops(kitchen_id, applied_at);

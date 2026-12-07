-- ============================================================================
-- DOLABIMDA NE VAR — v20 → v21 MİGRASYONU (D1 / SQLite)
--
-- Çalıştırma (yalnızca v20 şeması kurulu veritabanında, BİR KEZ):
--   npx wrangler d1 execute dnv_db --remote --file=./migrations/0002_v21_secure_auth_sync.sql
--
-- ÖNCE YEDEK ALIN:  npx wrangler d1 export dnv_db --remote --output=dnv_backup_v20.sql
--
-- Veri kaybı notları:
--  * user_sessions yeniden oluşturulur: v20'de jetonlar düz metin saklanıyordu. Tüm oturumlar kapanır,
--    kullanıcılar yeniden giriş yapar (v20 istemcisi sunucuya hiç bağlanmadığı için gerçek oturum yoktur).
--  * Düz metin verify_code / reset_code kolonları silinir.
--  * v20 Worker'ı hiçbir zaman yazmadığı (kullanılmayan) tablolar kaldırılır:
--    product_catalog, inventory_items, inventory_batches, shopping_list_items, transfer_logs, kitchen_collections.
--    Güvenlik için, silmeden önce yukarıdaki dışa aktarma ile yedek alın.
--  * v20'deki "ilk kullanıcı otomatik platform_admin" kuralı güvenlik açığıydı: tüm roller 'member' yapılır.
--    Yönetici, Worker değişkeni PLATFORM_ADMIN_EMAILS ile belirlenir.
--  * Kullanıcı hesapları, mutfaklar ve üyelikler KORUNUR.
-- ============================================================================
PRAGMA foreign_keys = ON;

-- 1. users: eski düz metin kodları temizle, parola şeması kolonu ekle
ALTER TABLE users ADD COLUMN pw_iter INTEGER NOT NULL DEFAULT 0;   -- 0 = eski SHA-256 kaydı (ilk girişte PBKDF2'ye yükselir)
UPDATE users SET role = 'member';
ALTER TABLE users DROP COLUMN verify_code;
ALTER TABLE users DROP COLUMN reset_code;
ALTER TABLE users DROP COLUMN reset_expires_at;

-- 2. oturumlar: özet tabanlı yeni tablo
DROP TABLE IF EXISTS user_sessions;
CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  access_hash TEXT NOT NULL UNIQUE,
  refresh_hash TEXT NOT NULL UNIQUE,
  prev_refresh_hash TEXT,
  prev_valid_until TEXT,
  access_expires_at TEXT NOT NULL,
  refresh_expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  user_agent TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_user ON user_sessions(user_id);
CREATE INDEX idx_sessions_prev_refresh ON user_sessions(prev_refresh_hash);

-- 3. doğrulama / sıfırlama kodları
CREATE TABLE IF NOT EXISTS auth_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_codes_user ON auth_codes(user_id, purpose);

-- 4. kitchens: iyimser eşzamanlılık için sürüm sayacı (eski invite_* kolonları kullanılmaz; zararsız kalır)
ALTER TABLE kitchens ADD COLUMN version INTEGER NOT NULL DEFAULT 0;

-- 5. davetler
ALTER TABLE kitchen_invites ADD COLUMN requires_approval INTEGER NOT NULL DEFAULT 1;
ALTER TABLE kitchen_invites ADD COLUMN revoked INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_invites_kitchen ON kitchen_invites(kitchen_id);

-- 6. işlem kaydı ve hız sınırı
CREATE TABLE IF NOT EXISTS kitchen_ops (
  kitchen_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, op_id),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ops_applied ON kitchen_ops(applied_at);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- 7. kullanılmayan v20 tabloları (alt tablolar önce)
DROP TABLE IF EXISTS inventory_batches;
DROP TABLE IF EXISTS inventory_items;
DROP TABLE IF EXISTS shopping_list_items;
DROP TABLE IF EXISTS product_catalog;
DROP TABLE IF EXISTS transfer_logs;
DROP TABLE IF EXISTS kitchen_collections;

-- 8. eski v20 mutfak durumu (state_json) v21 kanonik biçiminden farklı olabilir; Worker okurken
--    normalizeState() ile güvenle dönüştürür, tanınmayan alanları yok sayar. Ek işlem gerekmez.

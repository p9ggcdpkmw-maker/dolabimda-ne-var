-- ============================================================================
-- DOLABIMDA NE VAR (v21) — CLOUDFLARE D1 (SQLite) TAM ŞEMA (SIFIR KURULUM İÇİN)
--
-- * Yeni kurulum: bu dosyayı bir kez çalıştırın:
--     npx wrangler d1 execute dnv_db --remote --file=./schema.sql
-- * v20'den yükseltme: bu dosyayı DEĞİL, migrations/0002_v21_secure_auth_sync.sql dosyasını çalıştırın.
-- * RADAR projesinden tamamen ayrı bir Cloudflare hesabında / ayrı D1 veritabanında çalıştırılmalıdır.
-- ============================================================================
PRAGMA foreign_keys = ON;

-- 1. KULLANICILAR
--    password_hash/password_salt: PBKDF2-SHA256 çıktısı ve tuzu (base64). pw_iter > 0 → PBKDF2 yineleme sayısı.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  pw_iter INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'member',           -- 'platform_admin' (PLATFORM_ADMIN_EMAILS ile belirlenir) | 'member'
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. OTURUMLAR: jetonların kendisi değil SHA-256 özetleri saklanır
CREATE TABLE IF NOT EXISTS user_sessions (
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
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_prev_refresh ON user_sessions(prev_refresh_hash);

-- 3. E-POSTA DOĞRULAMA / ŞİFRE SIFIRLAMA KODLARI (yalnızca HMAC özeti saklanır)
CREATE TABLE IF NOT EXISTS auth_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  purpose TEXT NOT NULL,                         -- 'verify' | 'reset'
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_codes_user ON auth_codes(user_id, purpose);

-- 4. MUTFAKLAR: state_json kanonik mutfak durumudur (js/kitchen-core.js); version her yazımda artar
CREATE TABLE IF NOT EXISTS kitchens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'personal',         -- 'personal' | 'shared'
  owner_id TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kitchens_owner ON kitchens(owner_id);

-- 5. MUTFAK ÜYELERİ
CREATE TABLE IF NOT EXISTS kitchen_members (
  kitchen_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',           -- 'kitchen_admin' | 'member'
  status TEXT NOT NULL DEFAULT 'active',         -- 'active' | 'pending'
  joined_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, user_id),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_km_user ON kitchen_members(user_id);

-- 6. DAVET KODLARI
CREATE TABLE IF NOT EXISTS kitchen_invites (
  code TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 10,
  uses_count INTEGER NOT NULL DEFAULT 0,
  requires_approval INTEGER NOT NULL DEFAULT 1,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_invites_kitchen ON kitchen_invites(kitchen_id);

-- 7. İŞLEM KAYDI: aynı işlemin (opId) ikinci kez uygulanmasını engeller (idempotency)
CREATE TABLE IF NOT EXISTS kitchen_ops (
  kitchen_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  applied_at TEXT NOT NULL,
  item_key TEXT,                                  -- hareket geçmişi için ürün anahtarı
  detail TEXT,                                    -- kısa özet (JSON: ad, miktar, değişen alanlar)
  PRIMARY KEY (kitchen_id, op_id),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ops_applied ON kitchen_ops(applied_at);
CREATE INDEX IF NOT EXISTS idx_ops_kitchen_time ON kitchen_ops(kitchen_id, applied_at);

-- 8. HIZ SINIRI SAYAÇLARI (kaba kuvvet ve kötüye kullanım önleme)
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- 9. TARİFLERE EKLENEN KENDİ FOTOĞRAFLARI (migrations/0004_tarif_fotograflari.sql ile aynı)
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

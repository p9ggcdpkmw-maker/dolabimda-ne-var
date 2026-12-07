-- ============================================================================
-- DOLABIMDA NE VAR (v20) — CLOUDFLARE D1 (SQLite) VERİTABANI ŞEMASI
-- Not: RADAR projesinden tamamen ayrı bir Cloudflare hesabında ve ayrı D1
-- veritabanında çalıştırılmalıdır.
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. KULLANICILAR (users)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0,
  verify_code TEXT,
  reset_code TEXT,
  reset_expires_at TEXT,
  role TEXT NOT NULL DEFAULT 'member', -- 'platform_admin' | 'member'
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 2. OTURUMLAR (user_sessions)
CREATE TABLE IF NOT EXISTS user_sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);

-- 3. MUTFAKLAR (kitchens)
CREATE TABLE IF NOT EXISTS kitchens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'personal', -- 'personal' | 'shared'
  owner_id TEXT NOT NULL,
  invite_code TEXT UNIQUE,
  invite_expires_at TEXT,
  require_approval INTEGER NOT NULL DEFAULT 0,
  state_json TEXT, -- Senkronize stok, alışveriş listesi, menü, geçmiş ve özel tarif özeti
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_kitchens_owner ON kitchens(owner_id);
CREATE INDEX IF NOT EXISTS idx_kitchens_invite ON kitchens(invite_code);

-- 4. MUTFAK ÜYELERİ (kitchen_members)
CREATE TABLE IF NOT EXISTS kitchen_members (
  kitchen_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', -- 'kitchen_admin' | 'member'
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'pending'
  joined_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, user_id),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_km_user ON kitchen_members(user_id);

-- 5. DAVETLER (kitchen_invites)
CREATE TABLE IF NOT EXISTS kitchen_invites (
  code TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 10,
  uses_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

-- 6. STANDART ÜRÜN KATALOĞU & ÖZEL BARKODLAR (product_catalog)
CREATE TABLE IF NOT EXISTS product_catalog (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT, -- NULL ise genel katalog, dolu ise mutfağa özel barkod/ürün
  barcode TEXT,
  name TEXT NOT NULL,
  cat TEXT NOT NULL,
  storage TEXT NOT NULL DEFAULT 'fridge', -- 'fridge' | 'pantry'
  default_unit TEXT NOT NULL DEFAULT 'adet',
  net_weight REAL,
  net_unit TEXT,
  expiry_policy TEXT NOT NULL DEFAULT 'optional',
  date_type TEXT NOT NULL DEFAULT 'TETT',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_barcode ON product_catalog(barcode);

-- 7. MUTFAK STOK KALEMLERİ (inventory_items)
CREATE TABLE IF NOT EXISTS inventory_items (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  name TEXT NOT NULL,
  norm_name TEXT NOT NULL,
  cat TEXT NOT NULL,
  storage TEXT NOT NULL DEFAULT 'fridge', -- 'fridge' | 'pantry'
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  pkg_net REAL,
  pkg_unit TEXT,
  threshold REAL,
  date_type TEXT DEFAULT 'TETT',
  expiry TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_inv_kitchen ON inventory_items(kitchen_id);

-- 8. ÜRÜN STOK PARTİLERİ / SKT TAKİBİ (inventory_batches)
CREATE TABLE IF NOT EXISTS inventory_batches (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  kitchen_id TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL,
  pkg_net REAL,
  pkg_unit TEXT,
  expiry TEXT,
  date_type TEXT DEFAULT 'TETT',
  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_batches_item ON inventory_batches(item_id);
CREATE INDEX IF NOT EXISTS idx_batches_kitchen_exp ON inventory_batches(kitchen_id, expiry);

-- 9. ALIŞVERİŞ LİSTESİ (shopping_list_items)
CREATE TABLE IF NOT EXISTS shopping_list_items (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL,
  name TEXT NOT NULL,
  cat TEXT NOT NULL,
  qty REAL DEFAULT 1,
  unit TEXT DEFAULT 'adet',
  urgent INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_shop_kitchen ON shopping_list_items(kitchen_id);

-- 10. MUTFAKLAR ARASI ÜRÜN AKTARIM KAYITLARI (transfer_logs)
CREATE TABLE IF NOT EXISTS transfer_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  from_kitchen_id TEXT NOT NULL,
  to_kitchen_id TEXT NOT NULL,
  mode TEXT NOT NULL, -- 'copy' | 'move'
  item_name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit TEXT NOT NULL,
  batch_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transfers_from ON transfer_logs(from_kitchen_id);
CREATE INDEX IF NOT EXISTS idx_transfers_to ON transfer_logs(to_kitchen_id);

-- 11. HAFTALIK MENÜ, PİŞİRME GEÇMİŞİ VE ÖZEL TARİFLER (kitchen_collections)
CREATE TABLE IF NOT EXISTS kitchen_collections (
  kitchen_id TEXT NOT NULL,
  collection_type TEXT NOT NULL, -- 'menu' | 'cooked' | 'custom_recipes' | 'usage_stats'
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, collection_type),
  FOREIGN KEY (kitchen_id) REFERENCES kitchens(id) ON DELETE CASCADE
);

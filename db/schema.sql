-- SaveBanking relay schema (Turso / libSQL)
-- Tidak ada data transaksi keuangan di sini. Transaksi tetap lokal di device.

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  mfa_secret_enc TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  backup_codes TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  last_totp_step INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  full INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip_hash TEXT,
  ua_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin ON admin_sessions(admin_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  locked_until INTEGER
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_label TEXT,
  platform TEXT NOT NULL DEFAULT 'android',
  device_token_hash TEXT UNIQUE,
  token_prefix TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  locked INTEGER NOT NULL DEFAULT 1,
  last_seen_at INTEGER,
  app_version TEXT,
  today_total REAL,
  pairing_code_hash TEXT,
  pairing_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS limits (
  device_id TEXT PRIMARY KEY,
  daily_limit REAL NOT NULL DEFAULT 50000,
  currency TEXT NOT NULL DEFAULT 'IDR',
  target_packages TEXT NOT NULL DEFAULT '[]',
  block_mode TEXT NOT NULL DEFAULT 'bounce',
  grace_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS override_requests (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  scope TEXT,
  duration_minutes INTEGER,
  expires_at INTEGER,
  consumed_at INTEGER,
  decided_by TEXT,
  decided_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_overrides_device ON override_requests(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_overrides_status ON override_requests(status);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  merchant TEXT,
  category TEXT,
  source_app TEXT,
  source TEXT NOT NULL DEFAULT 'notification',
  raw_hash TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transactions_device_time ON transactions(device_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_occurred ON transactions(occurred_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_device_raw ON transactions(device_id, raw_hash);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

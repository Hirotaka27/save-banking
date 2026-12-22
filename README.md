# SaveBanking

Sistem pembatas pengeluaran harian untuk device keluarga:

- **Android**: blokir otomatis m-banking/e-wallet saat limit harian habis (rencana mobile: AccessibilityService + overlay + DeviceAdmin), lalu user minta verifikasi admin.
- **iOS**: gate via Shortcuts Automation (rencana mobile: pengecekan state + layar gate).
- **Repo ini**: backend relay + dashboard admin (Astro SSR di Vercel, database Turso). **Data transaksi tidak disimpan di server** — hanya `devices`, `limits`, `override_requests`, `audit_log`, `admins`, `admin_sessions`, `rate_limits`.

## Fitur backend

- Auth admin: Argon2id, MFA TOTP wajib + backup code, sesi opaque server-side, rotasi sesi, CSRF, rate limit, lockout, audit log.
- API device: pairing sekali pakai, token device 256-bit (hash HMAC di DB), heartbeat, minta override, konsumsi override.
- Dashboard admin: daftar device, approve/reject override (timed unlock / 1 transaksi), edit limit, mode blokir (`bounce`/`strict`), jeda, daftar app target (JSON), pairing code, revoke.
- Header keamanan, CSP ketat di production, HSTS, error generik tanpa stack trace.

## Setup lokal

```bash
cp .env.example .env
# isi SESSION_SECRET, MFA_ENCRYPTION_KEY, ADMIN_SETUP_TOKEN (min 16 karakter)

npm install
npm run db:init        # default dev: file:local.db
npm run dev            # atau: npx astro dev --background
```

Buka `http://localhost:4321/setup` → buat admin → aktifkan MFA → login → dashboard.

Untuk Turso:

```bash
turso db create savebanking
turso db show savebanking --url          # -> TURSO_DATABASE_URL
turso db tokens create savebanking       # -> TURSO_AUTH_TOKEN
npm run db:init                          # menerapkan db/schema.sql ke Turso
```

## Deploy Vercel + Turso

1. Push repo ke GitHub, import ke Vercel (framework Astro, output server otomatis).
2. Set env di Vercel: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, `ADMIN_SETUP_TOKEN`, opsional `DEVICE_TOKEN_PEPPER`.
3. Jalankan `npm run db:init` dengan env Turso produksi.
4. Buka `/setup` di domain Vercel untuk membuat admin.

Contoh variabel acak: `openssl rand -base64 48`, `openssl rand -hex 32`.

## Struktur

```
src/lib/            auth, db, http, security, device, guard
src/pages/          halaman dashboard
src/pages/api/      admin/* dan device/*
src/middleware.ts   inisialisasi schema lokal + header keamanan
db/schema.sql       skema Turso/libSQL
scripts/db-init.mjs penerap skema
docs/               security.md, mobile-api.md
```

## Dokumentasi

- [docs/security.md](docs/security.md) — kontrol keamanan & pemetaan OWASP Top 10:2025.
- [docs/mobile-api.md](docs/mobile-api.md) — kontrak API device + perilaku mobile Android/iOS.

## Status

Backend + dashboard + keamanan: **selesai & teruji end-to-end** (pairing → heartbeat → request → approve → aktif → konsumsi → audit).
Aplikasi mobile (KMP/CMP + native blocking Android + Shortcuts Gate iOS): **fase berikutnya** mengikuti kontrak di `docs/mobile-api.md`.

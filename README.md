# SaveBanking

Sistem pembatas pengeluaran harian untuk device keluarga:

- **Android**: blokir otomatis m-banking/e-wallet saat limit harian habis (rencana mobile: AccessibilityService + overlay + DeviceAdmin), lalu user minta verifikasi admin.
- **iOS**: gate via Shortcuts Automation (rencana mobile: pengecekan state + layar gate).
- **Repo ini**: backend relay + dashboard admin + **aplikasi web pengguna (`/app`, PWA mobile-first)** di Astro SSR Vercel dengan database Turso. Transaksi manual dari web disimpan di server agar total dan limit harian tersinkron.

## Fitur backend

- Auth admin: Argon2id, MFA TOTP wajib + backup code, sesi opaque server-side, rotasi sesi, CSRF, rate limit, lockout, audit log.
- API device: pairing sekali pakai (kode yang sama dipakai web dan mobile; pairing ulang mengganti token lama), token device 256-bit (hash HMAC di DB), heartbeat, minta override, konsumsi override.
- Aplikasi web pengguna `/app`: pairing via kode admin, catat pengeluaran manual, dashboard sisa limit harian, status terkunci otomatis saat limit habis, reset otomatis 00.00 WIB, riwayat, akun, PWA installable Android/iOS. Sesi memakai cookie `HttpOnly` terenkripsi (token device tidak pernah sampai ke JavaScript).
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
src/pages/          halaman dashboard admin + /app (pengguna)
src/pages/api/user/ endpoint web pengguna (cookie HttpOnly + CSRF)
src/layouts/UserLayout.astro  layout PWA mobile-first dengan bottom navigation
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
Aplikasi web pengguna `/app`: **MVP selesai** — pairing, catat pengeluaran manual, sisa limit, status terkunci otomatis, reset harian otomatis, riwayat, akun, PWA. Fitur blokir aplikasi otomatis dan permintaan verifikasi admin di web belum termasuk.
Aplikasi mobile (KMP/CMP + native blocking Android + Shortcuts Gate iOS): **fase berikutnya** mengikuti kontrak di `docs/mobile-api.md`.

## Troubleshooting deploy Vercel

- **Halaman /login atau /setup 500**: cek Vercel → Project → Logs, cari `request_id` dari response. Penyebab umum:
  - `no such table` → skema belum masuk ke Turso. Schema kini juga auto-init idempoten saat request pertama (butuh token read-write), atau jalankan `npm run db:init` dengan env Turso.
  - `401 / Unauthorized` → `TURSO_AUTH_TOKEN` salah/kedaluwarsa; buat token baru di dashboard Turso, update env Vercel, lalu **redeploy**.
  - URL harus diawali `libsql://` (salin dari Turso, bukan `https://`).
  - Pastikan env diset untuk **Production** (bukan hanya Preview), lalu redeploy — perubahan env tidak berlaku ke deployment lama.
- **Curl `--url 'data:image/png...'`**: itu bukan request error, hanya gambar inline yang ikut tersalin dari DevTools browser; abaikan.
- **`-H 'Referer;'`**: header tidak valid dari salinan DevTools; tidak diperlukan.

### Diagnosa cepat DB

Setelah deploy terbaru, cek dari browser/terminal:

```bash
curl -s https://<domain-vercel>/api/diag -H "x-setup-token: <ADMIN_SETUP_TOKEN>"
```

- `ok:true` → DB & skema beres.
- `db_url_kind: "missing..."` → `TURSO_DATABASE_URL` belum diset di environment yang dipakai (Production/Preview).
- `missing_tables` → jalankan `npm run db:init` (atau buka `/setup` setelah auto-init).
- `error: 401/UNAUTHORIZED` → token Turso salah/kedaluwarsa.

Lokal: `npm run db:check` (memakai `.env` atau env yang diexport).

### Seed admin untuk testing login (Production Turso)

Script ini membuat admin siap-login (password + TOTP + backup code) tanpa lewat UI. Aman: menolak jika sudah ada admin, dan menolak target remote tanpa `SEED_ALLOW_REMOTE=1`.

```bash
# 1) pastikan skema sudah ada
TURSO_DATABASE_URL='libsql://...' TURSO_AUTH_TOKEN='...' npm run db:check

# 2) buat admin (kunci harus SAMA dengan env Vercel)
TURSO_DATABASE_URL='libsql://...' TURSO_AUTH_TOKEN='...' \
SEED_ALLOW_REMOTE=1 \
SEED_ADMIN_EMAIL='admin@domainmu' \
SEED_ADMIN_PASSWORD='password-kuat-min-12' \
MFA_ENCRYPTION_KEY='64-hex-sama-dengan-vercel' \
SESSION_SECRET='sama-dengan-vercel' \
npm run db:seed-admin
```

Output menampilkan secret TOTP, otpauth URI, kode saat ini, dan 8 backup code (sekali). Simpan; jangan dibagikan.

Reset admin saat testing (lewat SQL Turso):
```sql
DELETE FROM admin_sessions;
DELETE FROM admins;
```
Lalu jalankan seed lagi atau buka `/setup`.

## Aplikasi Web Pengguna (`/app`)

Aplikasi web mobile-first yang bisa dipasang sebagai PWA di Android/iOS:

- `/app/pair` — masukkan kode pairing dari admin (kode yang sama dengan aplikasi mobile). Sesi disimpan di cookie `sb_user` yang terenkripsi, `HttpOnly`, `SameSite=Strict`, berlaku 30 hari. Token device asli tidak pernah dikirim ke browser.
- `/app` — beranda: sisa limit hari ini, total terpakai, progress bar, status **Aman** / **Limit tercapai**, peringatan otomatis saat limit habis, transaksi terbaru. Status kembali normal otomatis saat ganti hari (00.00 WIB) atau jika ada override admin yang masih aktif.
- `/app/transactions/new` — catat pengeluaran manual (nominal, merchant, aplikasi sumber, kategori).
- `/app/history` — riwayat hingga 100 transaksi terbaru untuk perangkat tersebut.
- `/app/account` — info perangkat, panduan install PWA Android (Chrome) / iPhone (Safari), dan keluar dari browser.
- Menu bawah pengguna: **Beranda, Catat, Riwayat, Akun**. Admin juga bisa membuka tautan **Aplikasi Pengguna** di sidebar / halaman login.
- Endpoint `/api/user/*`: `pair`, `state`, `heartbeat`, `transactions`, `logout`. Semua POST wajib origin same-site + CSRF; API mengembalikan `Cache-Control: no-store`.
- Service worker `/app-sw.js` hanya meng-cache aset statis dan menampilkan halaman offline; halaman terautentikasi dan API tidak di-cache.

Catatan MVP: pemblokiran aplikasi lain (overlay/gate) dan tombol minta verifikasi admin **belum ada di web**; keduanya menyusul di aplikasi native Android/iOS. Pengguna tetap bisa mencatat pengeluaran saat limit sudah terlampaui; status terkunci tetap dihitung server.

### Alur pairing ulang

Admin membuat kode pairing baru dari halaman perangkat. Saat user berhasil pairing (web atau mobile), token lama otomatis diganti dan sesi lama tidak berlaku lagi. Kode pairing bersifat sekali pakai dan kedaluwarsa 10 menit.

## Dashboard admin SaveBank

Menu utama:
- `/` Dashboard: ringkasan perangkat, total pengeluaran hari ini, permintaan izin terbaru, transaksi terbaru.
- `/transactions` Riwayat transaksi: filter perangkat dan sumber transaksi; form catat pengeluaran manual dipisah di `/transactions/new`.
- `/requests` Permintaan izin menunggu; keputusan approve/reject dilakukan di halaman terpisah `/requests/[id]`.
- `/devices` Daftar perangkat. CRUD dipisah: `/devices/new` (tambah), `/devices/[id]` (detail), `/devices/[id]/edit` (edit + limit), `/devices/[id]/pairing` (kode pairing), `/devices/[id]/status` (revoke/aktifkan).
- `/history` Riwayat terpusat: aktivitas penting (audit), keputusan permintaan izin, keamanan, dan transaksi manual. `/audit` dialihkan ke `/history`.
- Setup MFA menampilkan QR code untuk dipindai Google Authenticator/aplikasi TOTP, plus tombol salin secret/URI dan tombol buka aplikasi Authenticator. Sukses MFA menampilkan backup code di `/mfa-backup` dengan layout login; kode pairing tampil di halaman pairing dengan layout login.
- Navigasi memakai sidebar dengan tombol toggle: dapat diciutkan menjadi rail ikon di desktop, dan menjadi drawer dengan overlay di mobile/iOS (aman untuk safe-area dan `100dvh`).
- Semua tombol salin memakai `/js/clipboard.js` (Clipboard API + fallback `execCommand` untuk Safari/iOS) yang dimuat global dari layout.

Deteksi pengeluaran otomatis tidak dilakukan server: aplikasi Android mendeteksi notifikasi pembayaran (NotificationListenerService) lalu mengirim ke `POST /api/device/transactions`. Detail lengkap ada di `docs/mobile-api.md`.

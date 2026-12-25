# Keamanan

Acuan: **OWASP Top 10:2025** (awareness) + **OWASP ASVS 5.0 Level 2** (verifikasi) + **MASVS** untuk mobile.

## Pemetaan OWASP Top 10:2025

| Kategori | Kontrol di repo ini |
|---|---|
| A01 Broken Access Control | Route `/api/admin/*` wajib sesi admin (`requireAdmin`), `/api/device/*` wajib Bearer device token; query device selalu di-scope dari token (bukan body); device hanya bisa baca/consume override miliknya; validasi `sameOrigin` + Fetch Metadata (`Sec-Fetch-Site: cross-site`/`same-site` ditolak; `Origin: null` hanya diterima jika `Sec-Fetch-Site: same-origin`, sehingga browser dengan Origin null tetap bisa setup/login tanpa membuka CSRF); CORS tidak diaktifkan. |
| A02 Security Misconfiguration | Env terpisah (tanpa secret di kode), setup admin butuh `ADMIN_SETUP_TOKEN`, tanpa akun default, header `CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, `robots noindex`, error internal tidak dibocorkan. |
| A03 Software Supply Chain Failures | `package-lock.json` dipakai, dependency dipin; `npm audit` dicek (lihat Catatan Residual). |
| A04 Cryptographic Failures | Argon2id (m=19456, t=2, p=1) untuk password; TOTP secret dienkripsi AES-256-GCM; token/sesi/pairing code di-hash; CSPRNG `crypto`; sesi opaque (bukan JWT); cookie `HttpOnly`+`SameSite=Strict`+`Secure` di prod. |
| A05 Injection | Semua query libsql berparameter; input divalidasi ketat (enum, batas angka/panjang, JSON target tervalidasi); output Astro/HTML di-escape; tidak ada evaluasi string dinamis. |
| A06 Insecure Design | Blokir fail-closed; override sementara + expiry + audit; rate limit per IP/akun/device; sesi idle 30 menit + absolut 12 jam; setup sekali jalan; pairing code sekali pakai TTL 10 menit. |
| A07 Authentication Failures | Password min 12 + cek password umum + cek HIBP k-anonymity (best-effort); MFA TOTP wajib + 8 backup code sekali pakai + anti-replay `afterTimeStep`; lockout akun setelah 5 gagal (15 menit); rate limit login per IP+akun; sesi dirotasi saat login/enable MFA; semua sesi dicabut saat enable MFA; device token 256-bit, disimpan hash HMAC, prefix untuk identifikasi, revocable. |
| A08 Software/Data Integrity | Lockfile; verifikasi origin untuk mutasi; schema JSON tervalidasi; tidak ada deserialisasi objek arbitrer; audit log append-only (tidak ada endpoint hapus). |
| A09 Security Logging & Alerting | `audit_log` mencatat login sukses/gagal/lockout, enable MFA, setup, pairing, override request/approve/reject/consume, ubah limit, revoke; tidak menyimpan password/token/secret. Dashboard menampilkan pending request. Alert eksternal disarankan via webhook/log drain Vercel. |
| A10 Mishandling of Exceptional Conditions | Handler `apiError` mengembalikan pesan generik + request id (stack hanya di log server); input hilang/invalid → 4xx; operasi DB gagal → 500 tanpa detail; lock/override tetap fail-closed di sisi device; rate limit gagal tidak membuka akses. |

## Detail kontrol auth

- **Admin**: email unik, Argon2id, MFA TOTP (RFC 6238, toleransi ±30s, anti-replay time-step), backup code di-hash SHA-256.
- **Sesi**: ID 256-bit acak, DB menyimpan SHA-256; cookie `sb_session`; idle 30 menit; absolut 12 jam; `csrf_token` per sesi; rotasi ID saat naik privilege; logout menghapus sesi di server; CSRF divalidasi pada semua mutasi admin (termasuk logout).
- **Device**: pairing code 10 karakter base32 (50 bit), sekali pakai, TTL 10 menit, rate limit; token `sb_<256-bit>` diberikan sekali, DB menyimpan HMAC-SHA256 dengan `DEVICE_TOKEN_PEPPER`; verifikasi origin untuk API device tidak diperlukan (non-browser), tetap wajib Bearer.
- **Password policy**: min 12/max 128, NFKC, bukan password umum, tidak sama dengan email, cek kebocoran HIBP (timeout 2s, fail-open saat offline agar setup tidak terkunci — catat di log opsional).
- **Secrets**: `SESSION_SECRET` (min 32 char di prod), `MFA_ENCRYPTION_KEY` (64 hex, fallback derive dari SESSION_SECRET), `DEVICE_TOKEN_PEPPER`.

## Catatan residual

- `npm audit` masih melaporkan advisory pada `tar` transitive dari toolchain build (Astro/Vercel adapter), bukan kode runtime aplikasi; pantau update dependency. Jalankan `npm audit` berkala.
- HIBP check best-effort (tidak menggagalkan setup saat offline); daftar password umum lokal tetap diterapkan.
- Sesi disimpan di Turso; rate limit berbasis tabel (bukan Redis) — cukup untuk skala keluarga, evaluasi ulang untuk publik.
- `Origin: null` dapat dikirim browser dengan privasi ketat/ekstensi tertentu; diterima hanya bersama `Sec-Fetch-Site: same-origin` (header yang tidak dapat dipalsukan dari konten web), dan tetap ditolak untuk `cross-site`/`same-site` maupun tanpa Fetch Metadata.
- Aplikasi mobile (fase berikutnya) wajib: token di Android Keystore/iOS Keychain, tanpa secret di bundle, tanpa log token, TLS, fail-closed, dan mengikuti MASVS.

## Cara uji yang sudah dijalankan

- `npm run build` sukses (adapter Vercel).
- E2E lokal (dev server + SQLite):
  - setup token salah → 403; setup benar → 303 `/setup-mfa`.
  - MFA enable dengan kode TOTP → 8 backup code; akses dashboard.
  - buat device → pairing code → `/api/device/pair` → token + config.
  - heartbeat mengembalikan config + tanpa override.
  - request override → 201 pending; CSRF salah → 403; device token dipakai ke endpoint admin → 401; token salah → 401.
  - admin approve timed unlock → heartbeat menampilkan `active_override`; consume → override hilang.
  - logout menghapus sesi; halaman dashboard redirect ke `/login`.
  - login ulang dengan backup code → sukses.
- Cek manual: `/` tanpa sesi → redirect `/login`; header keamanan terpasang.
- Uji origin/Fetch Metadata: `Origin: null` + `Sec-Fetch-Site: same-origin` → setup berhasil (303 `/setup-mfa`); `Origin: null` tanpa header / `cross-site` → 403; origin salah → 403; `Sec-Fetch-Site: cross-site` dengan origin benar → 403; tanpa Origin (curl) → tetap berfungsi.

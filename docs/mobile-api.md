# Mobile API & Perilaku Device

Base URL: domain Vercel. Aplikasi web pengguna tersedia di `/app` (pairing di `/app/pair`).

## Alur pairing

1. Admin membuat device di dashboard → kode pairing tampil sekali (10 karakter, TTL 10 menit). Kode yang sama bisa dipakai di aplikasi mobile (`POST /api/device/pair`) atau di aplikasi web pengguna (`/app/pair`).
2. App memanggil `POST /api/device/pair`:

```json
{ "code": "ABCDE-12345", "name": "HP Anak", "platform": "android" }
```

Respons `200`:

```json
{
  "device_id": "...",
  "device_token": "sb_...",
  "server_time": 1760000000000,
  "config": {
    "daily_limit": 50000,
    "currency": "IDR",
    "target_packages": [{ "name": "BCA mobile", "android": "com.bca", "ios": "BCA mobile" }],
    "block_mode": "bounce",
    "grace_seconds": 0
  }
}
```

Simpan `device_token` di Android Keystore / iOS Keychain. Kirim sebagai `Authorization: Bearer <device_token>`.

Pairing ulang (web atau mobile) mengganti `device_token_hash` dengan token baru dan membuat token lama langsung tidak berlaku. Kode pairing selalu sekali pakai. Aplikasi web pengguna memakai cookie `sb_user` terenkripsi `HttpOnly` di server, sehingga `device_token` tidak pernah diekspos ke JavaScript browser.

## Endpoint device

### `POST /api/device/heartbeat`

Body JSON (opsional semua):

```json
{ "locked": true, "today_total": 60000, "app_version": "1.0.0" }
```

Respons:

```json
{
  "server_time": 1760000000000,
  "device_id": "...",
  "limit": { "daily_limit": 50000, "currency": "IDR", "target_packages": [], "block_mode": "bounce", "grace_seconds": 0 },
  "active_override": { "id": "...", "scope": "timed_unlock", "expires_at": 1760000300000, "duration_minutes": 30 },
  "latest_request": { "id": "...", "reason": "...", "status": "pending", "scope": null, "duration_minutes": null, "expires_at": null, "decided_at": null, "created_at": 1760000000000 }
}
```

Gunakan `server_time` untuk koreksi jam (`offset = server_time - local_now`), simpan offset; saat offline gunakan `SystemClock.elapsedRealtime()` agar jam tidak bisa dimundurkan.

### `POST /api/device/override-requests`

Body `{ "reason": "Beli obat mendesak" }` (3–300 karakter). Rate limit 5/10 menit per device. Jika sudah ada pending, mengembalikan request yang sama (`existing: true`).

### `GET /api/device/override-requests`

Mengembalikan state sama seperti heartbeat (untuk polling saat gate terbuka).

### `POST /api/device/override-consume`

Body `{ "request_id": "..." }`. Dipakai untuk scope `one_transaction` setelah transaksi diselesaikan; untuk `timed_unlock` override berakhir otomatis di `expires_at`.

## Perhitungan lock (di device, offline-first)

- Transaksi disimpan lokal (Room/SQLDelight): `amount`, `category`, `note`, `occurred_at`.
- `today_total = sum(amount where occurred_at in hari ini, timezone device)`.
- `locked = today_total >= daily_limit` dan tidak ada `active_override` yang masih berlaku (`expires_at > now_server_corrected`).
- Reset otomatis saat ganti hari.
- Fail-closed: jika state lokal tidak dapat dipastikan, anggap `locked = true`.

## Perilaku platform

### Android
- `AccessibilityService` mendeteksi package foreground yang ada di `target_packages[].android`.
- `block_mode=bounce` (default): saat `locked`, tampilkan **overlay full-screen gate SaveBanking** langsung (sesuai `grace_seconds`, default 0) dengan tombol "Kembali" dan "Minta Verifikasi Admin"; setelah approve overlay ditutup sehingga app target terlihat lagi.
- `block_mode=strict`: `performGlobalAction(GLOBAL_ACTION_HOME)` lalu buka gate; setiap percobaan ulang langsung dikembalikan.
- `DeviceAdminReceiver` + lindungi pengaturan app dengan admin PIN; heartbeat berkala (WorkManager) dan polling status override saat gate terbuka.
- Izin yang diminta saat onboarding: Accessibility, System Alert Window, Device Admin, Usage Access, exempt battery optimization.

### iOS (Shortcuts Gate)
1. Buat Personal Automation per app target: *When [BCA] is opened → Run Shortcut "Gate BCA"*.
2. Shortcut "Gate BCA": panggil App Intent `CheckGateIntent(target: "BCA")` (baca state App Group tanpa membuka app).
   - Jika `allow` → tidak melakukan apa-apa (app tetap terbuka).
   - Jika `locked` → `Open URL` `savebanking://gate?target=bca` (membuka layar gate SaveBanking).
3. Set automation ke **Run Immediately**.
4. Saat admin approve: app update state App Group → `allow` hingga `expires_at`; user buka app target lagi → lolos. Setelah `expires_at` → `locked` kembali.
5. App mencatat `last_gate_check` setiap App Intent dipanggil; dashboard dapat menandai device yang automation-nya tidak aktif.

Batasan iOS: tidak bisa menutup paksa app lain; enforcement hanya via gate Shortcut (best-effort) dan bukan jaminan setara Android.

## Deteksi pengeluaran otomatis (tanpa input manual)

Server tidak bisa mendeteksi pembayaran sendiri; deteksi dilakukan di perangkat lalu hasilnya dikirim ke endpoint transaksi.

### Android (utama): NotificationListenerService
1. Saat onboarding, minta izin **Notification access** (khusus Android, terpisah dari AccessibilityService).
2. `NotificationListenerService.onNotificationPosted` memeriksa `packageName` yang termasuk target (bank/e-wallet) atau paket notifikasi transaksi.
3. Ambil teks `EXTRA_TITLE` + `EXTRA_TEXT` + `EXTRA_BIG_TEXT`, lalu cocokkan pola transaksi **debit/keluar**:
   - Harus mengandung kata kunci seperti `berhasil`, `pembayaran`, `transaksi`, `dibayar`, `keluar`, `transfer ke`, `bayar`.
   - Ambil nominal dengan regex `Rp\s?([\d.,]+)` atau `IDR\s?([\d.,]+)`, normalisasi `25.000` / `25,000` menjadi `25000`.
   - Abaikan notifikasi masuk/kredit (`diterima`, `masuk`, `top up`, `refund`) dan OTP/promo.
4. Kirim ke server (dedupe pakai `external_id` = hash `package|postTime|text`):
   ```http
   POST /api/device/transactions
   Authorization: Bearer <device_token>
   Content-Type: application/json

   {
     "amount": 25000,
     "merchant": "GoPay - Kopi Kenangan",
     "category": "Makan",
     "source_app": "com.gojek.gopay",
     "source": "notification",
     "external_id": "hash-notif",
     "occurred_at": 1760000000000
   }
   ```
5. Server menyimpan transaksi (tanpa teks notifikasi mentah, hanya nominal/merchant/aplikasi), menghitung ulang total hari ini, dan mengembalikan state limit terbaru (`limit`, `active_override`, dll).
6. Jika aplikasi tidak punya akses notifikasi, sediakan input manual di aplikasi (`source: "manual"`) sebagai fallback. Jangan andalkan input manual untuk enforcement.

### Alternatif/fallback Android
- **AccessibilityService**: baca teks layar nominal saat halaman detail transaksi terbuka. Lebih rapuh dan invasif; gunakan hanya jika notifikasi tidak tersedia.
- **OCR notification/receipt** tidak disarankan untuk MVP.

### iOS
- Tidak ada NotificationListenerService. Deteksi otomatis pembayaran tidak bisa diandalkan; gunakan **Shortcuts Personal Automation** (mis. setelah membuka app target) untuk memicu cek gate, dan input manual di aplikasi untuk mencatat pengeluaran (`source: "manual"`).
- Catatan: membaca saldo/mutasi rekening langsung butuh integrasi bank/open banking resmi (tidak tersedia untuk akun personal umum). Karena itu SaveBank tidak membaca saldo bank; yang dihitung adalah pengeluaran yang terdeteksi.

### Keamanan & privasi
- Hanya kirim nominal, aplikasi sumber, merchant ringkas, dan waktu. Jangan kirim isi notifikasi lengkap, OTP, nomor rekening, atau kredensial.
- `external_id`/hash dedupe mencegah transaksi ganda saat notifikasi terkirim ulang.
- Rate limit endpoint: 60 transaksi/menit per device.

### `POST /api/device/transactions` — respons

```json
{
  "ok": true,
  "duplicate": false,
  "transaction_id": "...",
  "occurred_at": 1760000000000,
  "server_time": 1760000000000,
  "device_id": "...",
  "limit": { "daily_limit": 50000, "currency": "IDR", "target_packages": [], "block_mode": "bounce", "grace_seconds": 0 },
  "active_override": null,
  "latest_request": null
}
```

Status `201` untuk transaksi baru, `200` untuk duplikat. `GET /api/device/transactions` mengembalikan state yang sama seperti heartbeat.

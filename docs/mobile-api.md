# Mobile API & Perilaku Device

Base URL: domain Vercel (mis. `https://savebanking.vercel.app`).

## Alur pairing

1. Admin membuat device di dashboard → kode pairing tampil sekali (10 karakter, TTL 10 menit).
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

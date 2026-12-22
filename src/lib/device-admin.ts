import { randomInt } from 'node:crypto';
import { sha256hex } from './auth';
import { DEFAULT_TARGETS_JSON, parseTargets, type TargetApp } from './device';
import { escapeHtml, htmlPage } from './http';

export const PAIRING_TTL_MS = 10 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newPairingCode(): string {
  let out = '';
  for (let i = 0; i < 10; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function normalizePairingCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashPairingCode(code: string): string {
  return sha256hex(normalizePairingCode(code));
}

export interface DeviceInput {
  name: string;
  owner_label: string;
  platform: 'android' | 'ios';
  daily_limit: number;
  currency: string;
  target_packages: string;
  block_mode: 'bounce' | 'strict';
  grace_seconds: number;
}

export function validateDeviceInput(body: Record<string, string>): { ok: true; value: DeviceInput } | { ok: false; error: string } {
  const name = (body.name || '').trim();
  if (name.length < 1 || name.length > 80) return { ok: false, error: 'Nama device wajib diisi (1-80 karakter).' };
  const ownerLabel = (body.owner_label || '').trim();
  if (ownerLabel.length > 80) return { ok: false, error: 'Label pemilik maksimal 80 karakter.' };
  const platform = (body.platform || 'android').trim().toLowerCase();
  if (platform !== 'android' && platform !== 'ios') return { ok: false, error: 'Platform harus android atau ios.' };
  const dailyLimit = Number(body.daily_limit);
  if (!Number.isFinite(dailyLimit) || dailyLimit < 0 || dailyLimit > 1e12) {
    return { ok: false, error: 'Limit harian tidak valid.' };
  }
  const currency = (body.currency || 'IDR').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'Mata uang harus 3 huruf (mis. IDR).' };
  const blockMode = (body.block_mode || 'bounce').trim().toLowerCase();
  if (blockMode !== 'bounce' && blockMode !== 'strict') return { ok: false, error: 'Mode blokir harus bounce atau strict.' };
  const grace = Number(body.grace_seconds ?? '0');
  if (!Number.isInteger(grace) || grace < 0 || grace > 5) {
    return { ok: false, error: 'Jeda (grace) harus bilangan bulat 0-5 detik.' };
  }

  let targetsRaw = (body.target_packages || '').trim();
  if (!targetsRaw) targetsRaw = DEFAULT_TARGETS_JSON;
  let targets: TargetApp[];
  try {
    const parsed = JSON.parse(targetsRaw);
    if (!Array.isArray(parsed) || parsed.length > 50) throw new Error('bad');
    targets = parsed.map((x) => {
      if (!x || typeof x !== 'object') throw new Error('bad');
      return {
        name: String(x.name ?? '').trim().slice(0, 80),
        android: String(x.android ?? '').trim().slice(0, 160),
        ios: String(x.ios ?? '').trim().slice(0, 160),
      };
    });
    if (targets.some((t) => !t.name)) throw new Error('bad');
  } catch {
    return { ok: false, error: 'Daftar app target harus JSON array valid: [{"name","android","ios"}].' };
  }

  return {
    ok: true,
    value: {
      name,
      owner_label: ownerLabel,
      platform,
      daily_limit: dailyLimit,
      currency,
      target_packages: JSON.stringify(targets),
      block_mode: blockMode,
      grace_seconds: grace,
    },
  };
}

export function pairingHtml(deviceId: string, deviceName: string, code: string, expiresAt: number): Response {
  const formatted = `${code.slice(0, 5)}-${code.slice(5)}`;
  const expires = new Date(expiresAt).toISOString();
  return htmlPage(
    'Kode Pairing',
    `<main style="font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem">
      <h1>Kode Pairing Device</h1>
      <p>Device: <strong>${escapeHtml(deviceName)}</strong></p>
      <p>Masukkan kode ini di aplikasi SaveBanking (berlaku sekali, kedaluwarsa ${escapeHtml(expires)}):</p>
      <p style="font-size:2rem;font-family:monospace;letter-spacing:.2em"><strong>${escapeHtml(formatted)}</strong></p>
      <p>Kode hanya ditampilkan sekali. Jika terlewat, buat kode baru di halaman device.</p>
      <p><a href="/devices/${escapeHtml(deviceId)}">Kembali ke detail device</a></p>
    </main>`,
  );
}

export function targetsPretty(raw: string | null | undefined): string {
  return JSON.stringify(parseTargets(raw), null, 2);
}

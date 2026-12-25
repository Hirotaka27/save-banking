import { newDeviceToken, signDeviceToken } from './auth';
import { hashPairingCode } from './device-admin';
import { nowMs, one, run } from './db';
import { DEFAULT_TARGETS_JSON, type DeviceRow, type LimitRow } from './device';
import { HttpError } from './http';
import { audit } from './security';

export interface PairDeviceInput {
  code: string;
  name?: string;
  platform: string;
  now?: number;
}

export interface PairDeviceResult {
  device: DeviceRow;
  token: string;
  limit: LimitRow;
  now: number;
}

export async function pairDevice(input: PairDeviceInput): Promise<PairDeviceResult> {
  const rawCode = (input.code || '').trim();
  const name = (input.name || '').trim().slice(0, 80);
  const platform = (input.platform || 'android').trim().toLowerCase();
  if (!rawCode || rawCode.length > 20) throw new HttpError(400, 'Kode pairing tidak valid atau kedaluwarsa.');
  if (platform !== 'android' && platform !== 'ios') throw new HttpError(400, 'Platform tidak valid.');

  const now = input.now ?? nowMs();
  const codeHash = hashPairingCode(rawCode);
  const device = await one<DeviceRow>(
    `SELECT * FROM devices WHERE pairing_code_hash = ? AND pairing_expires_at > ?
       AND status = 'active'`,
    [codeHash, now],
  );
  if (!device) throw new HttpError(400, 'Kode pairing tidak valid atau kedaluwarsa.');

  const token = newDeviceToken();
  const changed = await run(
    `UPDATE devices SET name = ?, platform = ?, device_token_hash = ?, token_prefix = ?,
       pairing_code_hash = NULL, pairing_expires_at = NULL, last_seen_at = ?, updated_at = ?
     WHERE id = ? AND pairing_code_hash = ? AND pairing_expires_at > ?`,
    [name || device.name, platform, signDeviceToken(token), token.slice(0, 10), now, now, device.id, codeHash, now],
  );
  if (!changed) throw new HttpError(400, 'Kode pairing tidak valid atau kedaluwarsa.');

  let limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [device.id]);
  if (!limit) {
    await run(
      `INSERT INTO limits (device_id, daily_limit, currency, target_packages, block_mode, grace_seconds, updated_at)
       VALUES (?, 50000, 'IDR', ?, 'bounce', 0, ?)`,
      [device.id, DEFAULT_TARGETS_JSON, now],
    );
    limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [device.id]);
  }
  const resolvedLimit: LimitRow = limit ?? {
    device_id: device.id,
    daily_limit: 50000,
    currency: 'IDR',
    target_packages: DEFAULT_TARGETS_JSON,
    block_mode: 'bounce',
    grace_seconds: 0,
    updated_at: now,
  };
  await audit('device', device.id, 'device_paired', 'device', device.id, { platform });
  return {
    device: {
      ...device,
      name: name || device.name,
      platform,
      device_token_hash: signDeviceToken(token),
      token_prefix: token.slice(0, 10),
      pairing_code_hash: null,
      pairing_expires_at: null,
      last_seen_at: now,
      updated_at: now,
    },
    token,
    limit: resolvedLimit,
    now,
  };
}

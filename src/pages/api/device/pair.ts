import type { APIRoute } from 'astro';
import { newDeviceToken, signDeviceToken } from '../../../lib/auth';
import { hashPairingCode } from '../../../lib/device-admin';
import { newId, nowMs, one, run } from '../../../lib/db';
import { DEFAULT_TARGETS_JSON, parseTargets, type DeviceRow, type LimitRow } from '../../../lib/device';
import { apiError, clientIp, HttpError, json, logHash, readBody } from '../../../lib/http';
import { audit, rateLimit } from '../../../lib/security';

export const POST: APIRoute = async ({ request }) => {
  try {
    const rl = await rateLimit(`pair:ip:${logHash(clientIp(request))}`, 20, 10 * 60_000, 10 * 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak percobaan pairing.');
    const body = await readBody(request);
    const rawCode = (body.code || '').trim();
    const name = (body.name || '').trim().slice(0, 80);
    const platform = (body.platform || 'android').trim().toLowerCase();
    if (!rawCode || rawCode.length > 20) throw new HttpError(400, 'Kode pairing tidak valid atau kedaluwarsa.');
    if (platform !== 'android' && platform !== 'ios') throw new HttpError(400, 'Platform tidak valid.');

    const now = nowMs();
    const codeHash = hashPairingCode(rawCode);
    const device = await one<DeviceRow>(
      `SELECT * FROM devices WHERE pairing_code_hash = ? AND pairing_expires_at > ?
         AND status = 'active' AND device_token_hash IS NULL`,
      [codeHash, now],
    );
    if (!device) throw new HttpError(400, 'Kode pairing tidak valid atau kedaluwarsa.');

    const token = newDeviceToken();
    await run(
      `UPDATE devices SET name = ?, platform = ?, device_token_hash = ?, token_prefix = ?,
         pairing_code_hash = NULL, pairing_expires_at = NULL, last_seen_at = ?, updated_at = ?
       WHERE id = ? AND device_token_hash IS NULL`,
      [name || device.name, platform, signDeviceToken(token), token.slice(0, 10), now, now, device.id],
    );
    let limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [device.id]);
    if (!limit) {
      await run(
        `INSERT INTO limits (device_id, daily_limit, currency, target_packages, block_mode, grace_seconds, updated_at)
         VALUES (?, 50000, 'IDR', ?, 'bounce', 0, ?)`,
        [device.id, DEFAULT_TARGETS_JSON, now],
      );
      limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [device.id]);
    }
    await audit('device', device.id, 'device_paired', 'device', device.id, { platform });
    return json(
      {
        device_id: device.id,
        device_token: token,
        server_time: now,
        config: {
          daily_limit: Number(limit?.daily_limit ?? 50000),
          currency: limit?.currency ?? 'IDR',
          target_packages: parseTargets(limit?.target_packages),
          block_mode: limit?.block_mode ?? 'bounce',
          grace_seconds: Number(limit?.grace_seconds ?? 0),
        },
      },
      200,
    );
  } catch (err) {
    return apiError(err);
  }
};

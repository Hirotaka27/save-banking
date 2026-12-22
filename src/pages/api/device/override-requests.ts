import type { APIRoute } from 'astro';
import { getDeviceState } from '../../../lib/device-state';
import { getDeviceByToken } from '../../../lib/device';
import { newId, nowMs, one, run } from '../../../lib/db';
import { apiError, HttpError, json, readBody } from '../../../lib/http';
import { audit, rateLimit } from '../../../lib/security';

export const GET: APIRoute = async ({ request }) => {
  try {
    const device = await getDeviceByToken(request);
    const now = nowMs();
    const state = await getDeviceState(device.id, now);
    return json({ server_time: now, device_id: device.id, ...state });
  } catch (err) {
    return apiError(err);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const device = await getDeviceByToken(request);
    const rl = await rateLimit(`override:device:${device.id}`, 5, 10 * 60_000, 10 * 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak permintaan unlock. Coba lagi nanti.');
    const body = await readBody(request);
    const reason = (body.reason || '').trim();
    if (reason.length < 3 || reason.length > 300) throw new HttpError(400, 'Alasan wajib 3-300 karakter.');

    const pending = await one<{ id: string }>(
      "SELECT id FROM override_requests WHERE device_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      [device.id],
    );
    const now = nowMs();
    if (pending) {
      const state = await getDeviceState(device.id, now);
      return json({ existing: true, server_time: now, ...state }, 200);
    }

    const id = newId();
    await run(
      `INSERT INTO override_requests (id, device_id, reason, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)`,
      [id, device.id, reason, now],
    );
    await audit('device', device.id, 'override_request', 'override_request', id);
    const state = await getDeviceState(device.id, now);
    return json({ existing: false, server_time: now, ...state }, 201);
  } catch (err) {
    return apiError(err);
  }
};

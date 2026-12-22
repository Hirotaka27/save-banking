import type { APIRoute } from 'astro';
import { getDeviceByToken } from '../../../lib/device';
import { nowMs, run } from '../../../lib/db';
import { apiError, HttpError, json, readBody } from '../../../lib/http';
import { audit } from '../../../lib/security';

export const POST: APIRoute = async ({ request }) => {
  try {
    const device = await getDeviceByToken(request);
    const body = await readBody(request);
    const requestId = (body.request_id || '').trim();
    if (!requestId) throw new HttpError(400, 'request_id wajib.');
    const changed = await run(
      `UPDATE override_requests SET consumed_at = ?
       WHERE id = ? AND device_id = ? AND status = 'approved' AND consumed_at IS NULL`,
      [nowMs(), requestId, device.id],
    );
    if (!changed) throw new HttpError(404, 'Override aktif tidak ditemukan.');
    await audit('device', device.id, 'override_consumed', 'override_request', requestId);
    return json({ ok: true, server_time: nowMs() });
  } catch (err) {
    return apiError(err);
  }
};

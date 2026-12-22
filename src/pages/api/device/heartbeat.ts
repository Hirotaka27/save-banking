import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getDeviceState } from '../../../lib/device-state';
import { getDeviceByToken } from '../../../lib/device';
import { nowMs, run } from '../../../lib/db';
import { apiError, HttpError, json, readBody } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';

const Body = z.object({
  locked: z.boolean().optional(),
  today_total: z.number().min(0).max(1e15).optional(),
  app_version: z.string().trim().max(40).optional(),
});

export const POST: APIRoute = async ({ request }) => {
  try {
    const device = await getDeviceByToken(request);
    const rl = await rateLimit(`hb:device:${device.id}`, 120, 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak request.');
    const raw = await readBody(request);
    const parsed = Body.safeParse({
      ...(raw.locked !== undefined ? { locked: raw.locked === 'true' } : {}),
      ...(raw.today_total !== undefined ? { today_total: Number(raw.today_total) } : {}),
      ...(raw.app_version !== undefined ? { app_version: raw.app_version } : {}),
    });
    if (!parsed.success) throw new HttpError(400, 'Data heartbeat tidak valid.');
    const data = parsed.data;
    const now = nowMs();
    await run(
      `UPDATE devices SET
         locked = COALESCE(?, locked),
         today_total = COALESCE(?, today_total),
         app_version = COALESCE(?, app_version),
         last_seen_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        data.locked === undefined ? null : data.locked ? 1 : 0,
        data.today_total ?? null,
        data.app_version ?? null,
        now,
        now,
        device.id,
      ],
    );
    const state = await getDeviceState(device.id, now);
    return json({ server_time: now, device_id: device.id, ...state });
  } catch (err) {
    return apiError(err);
  }
};

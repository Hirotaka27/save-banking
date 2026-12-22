import type { APIRoute } from 'astro';
import { z } from 'zod';
import { sha256hex } from '../../../lib/auth';
import { getDeviceState } from '../../../lib/device-state';
import { getDeviceByToken, type LimitRow } from '../../../lib/device';
import { one, nowMs } from '../../../lib/db';
import { apiError, HttpError, json, readBody } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';
import { getTodayTotal, recordTransaction } from '../../../lib/transactions';

const Body = z.object({
  amount: z.coerce.number().finite().min(1).max(1e15),
  merchant: z.string().trim().max(120).optional(),
  category: z.string().trim().max(40).optional(),
  source_app: z.string().trim().max(160).optional(),
  source: z.enum(['notification', 'accessibility', 'manual']).default('notification'),
  external_id: z.string().trim().max(128).optional(),
  occurred_at: z.coerce.number().int().optional(),
});

export const POST: APIRoute = async ({ request }) => {
  try {
    const device = await getDeviceByToken(request);
    const rl = await rateLimit(`tx:device:${device.id}`, 60, 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak transaksi tercatat dalam waktu singkat.');

    const raw = await readBody(request);
    const parsed = Body.safeParse(raw);
    if (!parsed.success) throw new HttpError(400, 'Data transaksi tidak valid.');
    const data = parsed.data;
    const now = nowMs();
    const occurredAt = data.occurred_at ?? now;
    if (occurredAt < now - 30 * 86_400_000 || occurredAt > now + 5 * 60_000) {
      throw new HttpError(400, 'Waktu transaksi di luar rentang yang diizinkan.');
    }

    const limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [device.id]);
    const dedupeBasis = data.external_id
      ? `ext|${data.external_id}`
      : `${device.id}|${occurredAt}|${data.amount}|${data.source_app || ''}|${data.merchant || ''}`;
    const rawHash = sha256hex(dedupeBasis);

    const result = await recordTransaction({
      deviceId: device.id,
      amount: data.amount,
      currency: limit?.currency || 'IDR',
      merchant: data.merchant || null,
      category: data.category || null,
      sourceApp: data.source_app || null,
      source: data.source,
      rawHash,
      occurredAt,
      now,
    });

    const state = await getDeviceState(device.id, now);
    const todayTotal = await getTodayTotal(device.id, now);
    return json(
      {
        ok: true,
        duplicate: result.duplicate,
        transaction_id: result.id,
        occurred_at: result.occurredAt,
        server_time: now,
        device_id: device.id,
        today_total: todayTotal,
        ...state,
      },
      result.duplicate ? 200 : 201,
    );
  } catch (err) {
    return apiError(err);
  }
};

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


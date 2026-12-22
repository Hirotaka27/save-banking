import type { APIRoute } from 'astro';
import { nowMs, one, run } from '../../../../../lib/db';
import type { LimitRow } from '../../../../../lib/device';
import { apiError, readBody, redirect } from '../../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../../lib/guard';
import { audit } from '../../../../../lib/security';

export const POST: APIRoute = async ({ params, request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const id = params.id || '';
    const device = await one<{ id: string; name: string }>('SELECT id, name FROM devices WHERE id = ?', [id]);
    if (!device) return redirect('/devices?error=' + encodeURIComponent('Perangkat tidak ditemukan.'));

    const dailyLimit = Number(body.daily_limit);
    if (!Number.isFinite(dailyLimit) || dailyLimit < 0 || dailyLimit > 1e12) {
      return redirect(`/devices?error=` + encodeURIComponent('Limit harian harus angka 0 atau lebih.'));
    }
    const existing = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [id]);
    const currency = (body.currency || existing?.currency || 'IDR').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      return redirect(`/devices?error=` + encodeURIComponent('Mata uang harus 3 huruf (mis. IDR).'));
    }

    const now = nowMs();
    await run(
      `INSERT INTO limits (device_id, daily_limit, currency, target_packages, block_mode, grace_seconds, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET daily_limit = excluded.daily_limit, currency = excluded.currency,
         updated_at = excluded.updated_at`,
      [
        id,
        dailyLimit,
        currency,
        existing?.target_packages ?? '[]',
        existing?.block_mode ?? 'bounce',
        existing?.grace_seconds ?? 0,
        now,
      ],
    );
    await audit('admin', admin.id, 'device_limit_update', 'device', id, {
      old_daily_limit: existing?.daily_limit ?? null,
      daily_limit: dailyLimit,
      currency,
    });
    return redirect(`/devices?ok=limit_updated#device-${id}`);
  } catch (err) {
    return apiError(err);
  }
};

import type { APIRoute } from 'astro';
import { validateDeviceInput } from '../../../../../lib/device-admin';
import { nowMs, one, run } from '../../../../../lib/db';
import type { DeviceRow } from '../../../../../lib/device';
import { apiError, readBody, redirect } from '../../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../../lib/guard';
import { audit } from '../../../../../lib/security';

export const GET: APIRoute = ({ params }) => redirect(`/devices/${params.id || ''}`);

export const POST: APIRoute = async ({ params, request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const id = params.id || '';
    const device = await one<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id]);
    if (!device) return redirect('/devices?error=' + encodeURIComponent('Perangkat tidak ditemukan.'));

    const action = body._action || 'update';
    const now = nowMs();

    if (action === 'revoke' || action === 'activate') {
      if (action === 'revoke') {
        await run(
          `UPDATE devices SET status = 'revoked', device_token_hash = NULL, token_prefix = NULL,
             pairing_code_hash = NULL, pairing_expires_at = NULL, locked = 1, updated_at = ? WHERE id = ?`,
          [now, id],
        );
      } else {
        await run("UPDATE devices SET status = 'active', updated_at = ? WHERE id = ?", [now, id]);
      }
      await audit('admin', admin.id, `device_${action}`, 'device', id);
      return redirect(`/devices/${id}?ok=${action}`);
    }

    if (action !== 'update') return redirect(`/devices/${id}/edit?error=` + encodeURIComponent('Aksi tidak dikenal.'));

    const input = validateDeviceInput({ ...body, platform: body.platform || device.platform });
    if (!input.ok) return redirect(`/devices/${id}/edit?error=` + encodeURIComponent(input.error));
    const v = input.value;
    await run(
      'UPDATE devices SET name = ?, owner_label = ?, platform = ?, updated_at = ? WHERE id = ?',
      [v.name, v.owner_label || null, v.platform, now, id],
    );
    await run(
      `INSERT INTO limits (device_id, daily_limit, currency, target_packages, block_mode, grace_seconds, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET daily_limit = excluded.daily_limit, currency = excluded.currency,
         target_packages = excluded.target_packages, block_mode = excluded.block_mode,
         grace_seconds = excluded.grace_seconds, updated_at = excluded.updated_at`,
      [id, v.daily_limit, v.currency, v.target_packages, v.block_mode, v.grace_seconds, now],
    );
    await audit('admin', admin.id, 'device_update', 'device', id, {
      daily_limit: v.daily_limit,
      block_mode: v.block_mode,
      grace_seconds: v.grace_seconds,
    });
    return redirect(`/devices/${id}?ok=update`);
  } catch (err) {
    return apiError(err);
  }
};

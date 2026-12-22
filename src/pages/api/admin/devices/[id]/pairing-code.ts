import type { APIRoute } from 'astro';
import { hashPairingCode, newPairingCode, pairingHtml, PAIRING_TTL_MS } from '../../../../../lib/device-admin';
import { nowMs, one, run } from '../../../../../lib/db';
import type { DeviceRow } from '../../../../../lib/device';
import { apiError, readBody, redirect } from '../../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../../lib/guard';
import { audit } from '../../../../../lib/security';

export const POST: APIRoute = async ({ params, request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const id = params.id || '';
    const device = await one<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id]);
    if (!device) return redirect('/?error=' + encodeURIComponent('Device tidak ditemukan.'));
    if (device.status !== 'active') return redirect(`/devices/${id}?error=` + encodeURIComponent('Device tidak aktif.'));

    const now = nowMs();
    const code = newPairingCode();
    await run(
      'UPDATE devices SET pairing_code_hash = ?, pairing_expires_at = ?, updated_at = ? WHERE id = ?',
      [hashPairingCode(code), now + PAIRING_TTL_MS, now, id],
    );
    await audit('admin', admin.id, 'device_pairing_code', 'device', id);
    return pairingHtml(id, device.name, code, now + PAIRING_TTL_MS);
  } catch (err) {
    return apiError(err);
  }
};

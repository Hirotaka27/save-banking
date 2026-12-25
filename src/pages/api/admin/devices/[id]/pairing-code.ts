import type { APIRoute } from 'astro';
import { hashPairingCode, newPairingCode, PAIRING_TTL_MS } from '../../../../../lib/device-admin';
import { nowMs, one, run } from '../../../../../lib/db';
import type { DeviceRow } from '../../../../../lib/device';
import { apiError, readBody, redirect } from '../../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../../lib/guard';
import { audit } from '../../../../../lib/security';
import { PAIRING_REVEAL_COOKIE, revealCookie, sealReveal } from '../../../../../lib/reveal';

export const GET: APIRoute = ({ params }) => redirect(`/devices/${params.id || ''}/pairing`);

export const POST: APIRoute = async ({ params, request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const id = params.id || '';
    const device = await one<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id]);
    if (!device) return redirect('/devices?error=' + encodeURIComponent('Perangkat tidak ditemukan.'));
    if (device.status !== 'active') return redirect(`/devices/${id}/pairing?error=` + encodeURIComponent('Perangkat tidak aktif.'));

    const now = nowMs();
    const code = newPairingCode();
    await run(
      'UPDATE devices SET pairing_code_hash = ?, pairing_expires_at = ?, updated_at = ? WHERE id = ?',
      [hashPairingCode(code), now + PAIRING_TTL_MS, now, id],
    );
    await audit('admin', admin.id, 'device_pairing_code', 'device', id);
    const res = redirect(`/devices/${id}/pairing`);
    res.headers.append(
      'Set-Cookie',
      revealCookie(
        PAIRING_REVEAL_COOKIE,
        sealReveal({ adminId: admin.id, deviceId: id, name: device.name, code, exp: now + PAIRING_TTL_MS }),
      ),
    );
    return res;
  } catch (err) {
    return apiError(err);
  }
};

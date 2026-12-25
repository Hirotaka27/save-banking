import type { APIRoute } from 'astro';
import { hashPairingCode, newPairingCode, validateDeviceInput, PAIRING_TTL_MS } from '../../../../lib/device-admin';
import { newId, nowMs, run } from '../../../../lib/db';
import { apiError, readBody, redirect } from '../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../lib/guard';
import { audit } from '../../../../lib/security';
import { DEFAULT_TARGETS_JSON } from '../../../../lib/device';
import { PAIRING_REVEAL_COOKIE, revealCookie, sealReveal } from '../../../../lib/reveal';

export const GET: APIRoute = () => redirect('/devices');

export const POST: APIRoute = async ({ request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const input = validateDeviceInput({ ...body, target_packages: body.target_packages || DEFAULT_TARGETS_JSON });
    if (!input.ok) return redirect('/devices/new?error=' + encodeURIComponent(input.error));

    const id = newId();
    const now = nowMs();
    const code = newPairingCode();
    const v = input.value;
    await run(
      `INSERT INTO devices (id, name, owner_label, platform, status, locked, pairing_code_hash, pairing_expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', 1, ?, ?, ?, ?)`,
      [id, v.name, v.owner_label || null, v.platform, hashPairingCode(code), now + PAIRING_TTL_MS, now, now],
    );
    await run(
      `INSERT INTO limits (device_id, daily_limit, currency, target_packages, block_mode, grace_seconds, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, v.daily_limit, v.currency, v.target_packages, v.block_mode, v.grace_seconds, now],
    );
    await audit('admin', admin.id, 'device_create', 'device', id, { platform: v.platform });
    const res = redirect(`/devices/${id}/pairing?new=1`);
    res.headers.append(
      'Set-Cookie',
      revealCookie(
        PAIRING_REVEAL_COOKIE,
        sealReveal({ adminId: admin.id, deviceId: id, name: v.name, code, exp: now + PAIRING_TTL_MS }),
      ),
    );
    return res;
  } catch (err) {
    return apiError(err);
  }
};

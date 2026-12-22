import type { APIRoute } from 'astro';
import { hashPairingCode, newPairingCode, pairingHtml, validateDeviceInput, PAIRING_TTL_MS } from '../../../../lib/device-admin';
import { newId, nowMs, run } from '../../../../lib/db';
import { apiError, readBody } from '../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../lib/guard';
import { audit } from '../../../../lib/security';
import { DEFAULT_TARGETS_JSON } from '../../../../lib/device';

export const POST: APIRoute = async ({ request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const input = validateDeviceInput({ ...body, target_packages: body.target_packages || DEFAULT_TARGETS_JSON });
    if (!input.ok) return new Response(input.error, { status: 400 });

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
    return pairingHtml(id, v.name, code, now + PAIRING_TTL_MS);
  } catch (err) {
    return apiError(err);
  }
};

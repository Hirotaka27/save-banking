import type { APIRoute } from 'astro';
import { nowMs, one, run } from '../../../../lib/db';
import type { OverrideRow } from '../../../../lib/device';
import { apiError, readBody, redirect } from '../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../lib/guard';
import { audit } from '../../../../lib/security';

export const POST: APIRoute = async ({ params, request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    const id = params.id || '';
    const override = await one<OverrideRow>('SELECT * FROM override_requests WHERE id = ?', [id]);
    const returnTo = body.return_to === '/requests' || body.return_to === '/' ? body.return_to : null;
    const back = (key: 'ok' | 'error', value: string) => {
      if (returnTo) return redirect(`${returnTo}?${key}=${encodeURIComponent(value)}`);
      return redirect(`/devices/${override?.device_id ?? ''}?${key}=${encodeURIComponent(value)}`);
    };
    if (!override) return redirect('/?error=' + encodeURIComponent('Request tidak ditemukan.'));
    if (override.status !== 'pending') {
      return back('error', 'Request sudah diproses.');
    }

    const now = nowMs();
    const action = body.action;
    if (action === 'reject') {
      await run(
        "UPDATE override_requests SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'",
        [admin.id, now, id],
      );
      await audit('admin', admin.id, 'override_reject', 'override_request', id, { device_id: override.device_id });
      return back('ok', 'override_reject');
    }

    if (action !== 'approve') {
      return back('error', 'Aksi tidak dikenal.');
    }

    const scope = body.scope === 'one_transaction' ? 'one_transaction' : 'timed_unlock';
    let durationMinutes: number | null = null;
    let expiresAt: number;
    if (scope === 'timed_unlock') {
      const d = Number(body.duration_minutes ?? '30');
      if (!Number.isInteger(d) || d < 1 || d > 1440) {
        return back('error', 'Durasi harus 1-1440 menit.');
      }
      durationMinutes = d;
      expiresAt = now + d * 60_000;
    } else {
      expiresAt = now + 10 * 60_000;
    }

    await run(
      `UPDATE override_requests
       SET status = 'approved', scope = ?, duration_minutes = ?, expires_at = ?, decided_by = ?, decided_at = ?
       WHERE id = ? AND status = 'pending'`,
      [scope, durationMinutes, expiresAt, admin.id, now, id],
    );
    await audit('admin', admin.id, 'override_approve', 'override_request', id, {
      device_id: override.device_id,
      scope,
      duration_minutes: durationMinutes,
    });
    return back('ok', 'override_approve');
  } catch (err) {
    return apiError(err);
  }
};

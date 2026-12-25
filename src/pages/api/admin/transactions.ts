import type { APIRoute } from 'astro';
import { nowMs, one } from '../../../lib/db';
import { apiError, readBody, redirect } from '../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../lib/guard';
import { audit } from '../../../lib/security';
import { recordTransaction } from '../../../lib/transactions';

export const GET: APIRoute = () => redirect('/transactions/new');

export const POST: APIRoute = async ({ request }) => {
  try {
    const { admin, session } = await requireAdmin(request, { full: true });
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);

    const deviceId = (body.device_id || '').trim();
    const device = await one<{ id: string; status: string }>(
      'SELECT id, status FROM devices WHERE id = ?',
      [deviceId],
    );
    if (!device) return redirect('/transactions/new?error=' + encodeURIComponent('Perangkat tidak ditemukan.'));
    if (device.status === 'revoked') {
      return redirect('/transactions/new?error=' + encodeURIComponent('Perangkat sudah di-revoke.'));
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e15) {
      return redirect('/transactions/new?error=' + encodeURIComponent('Nominal harus lebih dari 0.'));
    }
    const merchant = (body.merchant || '').trim().slice(0, 120) || null;
    const category = (body.category || '').trim().slice(0, 40) || null;
    const sourceApp = (body.source_app || '').trim().slice(0, 160) || null;
    const now = nowMs();
    let occurredAt = body.occurred_at ? Date.parse(body.occurred_at) : now;
    if (!Number.isFinite(occurredAt)) occurredAt = now;
    if (occurredAt > now + 5 * 60_000) {
      return redirect('/transactions/new?error=' + encodeURIComponent('Waktu transaksi tidak boleh di masa depan.'));
    }

    const limit = await one<{ currency: string }>('SELECT currency FROM limits WHERE device_id = ?', [deviceId]);
    const result = await recordTransaction({
      deviceId,
      amount,
      currency: limit?.currency || 'IDR',
      merchant,
      category,
      sourceApp,
      source: 'admin',
      rawHash: null,
      occurredAt,
      now,
    });
    await audit('admin', admin.id, 'transaction_manual_create', 'transaction', result.id, {
      device_id: deviceId,
      amount,
    });
    return redirect(`/transactions?device=${encodeURIComponent(deviceId)}&ok=transaction_added`);
  } catch (err) {
    return apiError(err);
  }
};

import type { APIRoute } from 'astro';
import { nowMs, one } from '../../../lib/db';
import { apiError, HttpError, json, readBody, redirect } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';
import { recordTransaction } from '../../../lib/transactions';
import { syncWebDevice } from '../../../lib/user-app';
import {
  assertUserCsrf,
  isJsonRequest,
  requireUserSession,
  userCsrfFromRequest,
} from '../../../lib/user-session';

function parseAmount(raw: string | undefined): number {
  const value = (raw || '').trim();
  if (!value) return Number.NaN;
  if (/^\d+(\.\d{1,2})?$/.test(value)) return Number(value);
  const digits = value.replace(/[^\d]/g, '');
  return digits ? Number(digits) : Number.NaN;
}

export const POST: APIRoute = async ({ request }) => {
  const isJson = isJsonRequest(request);
  try {
    const session = await requireUserSession(request);
    const body = await readBody(request);
    assertUserCsrf(session, request, userCsrfFromRequest(request, body.csrf));

    const rl = await rateLimit(`tx:user:${session.device.id}`, 60, 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak transaksi tercatat dalam waktu singkat.');

    const amount = parseAmount(body.amount);
    if (!Number.isFinite(amount) || amount < 1 || amount > 1e15) {
      throw new HttpError(400, 'Nominal harus lebih dari 0.');
    }
    const merchant = (body.merchant || '').trim().slice(0, 120) || null;
    const category = (body.category || '').trim().slice(0, 40) || null;
    const sourceApp = (body.source_app || '').trim().slice(0, 160) || null;
    const now = nowMs();
    const limit = await one<{ currency: string }>('SELECT currency FROM limits WHERE device_id = ?', [
      session.device.id,
    ]);

    const result = await recordTransaction({
      deviceId: session.device.id,
      amount,
      currency: limit?.currency || 'IDR',
      merchant,
      category,
      sourceApp,
      source: 'manual',
      rawHash: null,
      occurredAt: now,
      now,
    });
    const state = await syncWebDevice(session.device, now);

    if (isJson) {
      return json(
        {
          ok: true,
          duplicate: result.duplicate,
          transaction_id: result.id,
          occurred_at: result.occurredAt,
          ...state,
        },
        201,
      );
    }
    return redirect('/app?ok=transaction');
  } catch (err) {
    if (isJson) return apiError(err);
    if (err instanceof HttpError && err.status === 401) {
      return redirect('/app/pair?error=' + encodeURIComponent('Sesi pengguna berakhir. Silakan pairing ulang.'));
    }
    const message = err instanceof HttpError ? err.message : 'Gagal menyimpan transaksi.';
    return redirect('/app/transactions/new?error=' + encodeURIComponent(message));
  }
};

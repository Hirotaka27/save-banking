import type { APIRoute } from 'astro';
import { nowMs } from '../../../lib/db';
import { apiError, HttpError, json, readBody } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';
import { syncWebDevice } from '../../../lib/user-app';
import { assertUserCsrf, requireUserSession, userCsrfFromRequest } from '../../../lib/user-session';

export const POST: APIRoute = async ({ request }) => {
  try {
    const session = await requireUserSession(request);
    const rl = await rateLimit(`user-hb:${session.device.id}`, 120, 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak request.');
    const body = await readBody(request);
    assertUserCsrf(session, request, userCsrfFromRequest(request, body.csrf));
    const state = await syncWebDevice(session.device, nowMs());
    return json({ ok: true, ...state });
  } catch (err) {
    return apiError(err);
  }
};

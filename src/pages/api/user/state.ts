import type { APIRoute } from 'astro';
import { nowMs } from '../../../lib/db';
import { apiError, json } from '../../../lib/http';
import { getUserAppState } from '../../../lib/user-app';
import { requireUserSession } from '../../../lib/user-session';

export const GET: APIRoute = async ({ request }) => {
  try {
    const session = await requireUserSession(request);
    const state = await getUserAppState(session.device, nowMs());
    return json({ ok: true, ...state });
  } catch (err) {
    return apiError(err);
  }
};

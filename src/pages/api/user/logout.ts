import type { APIRoute } from 'astro';
import { apiError, json, readBody, redirect } from '../../../lib/http';
import {
  assertUserCsrf,
  clearUserSessionCookie,
  getUserSession,
  isJsonRequest,
  userCsrfFromRequest,
} from '../../../lib/user-session';

export const POST: APIRoute = async ({ request }) => {
  const isJson = isJsonRequest(request);
  try {
    const session = await getUserSession(request);
    if (session) {
      const body = await readBody(request);
      assertUserCsrf(session, request, userCsrfFromRequest(request, body.csrf));
    }
    const res = isJson ? json({ ok: true }) : redirect('/app/pair?ok=logged_out');
    res.headers.append('Set-Cookie', clearUserSessionCookie());
    return res;
  } catch (err) {
    return apiError(err);
  }
};

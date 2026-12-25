import type { APIRoute } from 'astro';
import { clearSessionCookie, destroySession, getAdminSession, parseCsrf } from '../../../lib/auth';
import { apiError, readBody, redirect, sameOrigin } from '../../../lib/http';
import { audit } from '../../../lib/security';

export const POST: APIRoute = async ({ request }) => {
  try {
    if (!sameOrigin(request)) return redirect('/login');
    const session = await getAdminSession(request);
    if (session) {
      const body = await readBody(request);
      if (!parseCsrf(session.session, request, body.csrf)) return redirect('/');
      await audit('admin', session.admin.id, 'admin_logout');
    }
    await destroySession(request);
    return redirect('/login', { 'Set-Cookie': clearSessionCookie() });
  } catch (err) {
    return apiError(err);
  }
};

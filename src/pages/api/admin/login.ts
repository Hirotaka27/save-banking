import type { APIRoute } from 'astro';
import {
  assertAuthConfig,
  createSession,
  destroyAllAdminSessions,
  getAdminByEmail,
  sessionCookie,
  verifyPassword,
  type AdminRow,
} from '../../../lib/auth';
import { nowMs, run } from '../../../lib/db';
import { apiError, clientIp, logHash, readBody, redirect, sameOrigin } from '../../../lib/http';
import { audit, rateLimit } from '../../../lib/security';

function fail(msg = 'Email atau password tidak valid.') {
  return redirect('/login?error=' + encodeURIComponent(msg));
}

export const POST: APIRoute = async ({ request }) => {
  try {
    if (!sameOrigin(request)) return fail('Origin tidak diizinkan.');
    assertAuthConfig();
    const ip = clientIp(request);
    const ipRl = await rateLimit(`login:ip:${logHash(ip)}`, 20, 15 * 60_000, 15 * 60_000);
    if (!ipRl.allowed) return fail('Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');

    const body = await readBody(request);
    const email = (body.email || '').trim().toLowerCase().slice(0, 254);
    const password = (body.password || '').slice(0, 256);

    if (email) {
      const acctRl = await rateLimit(`login:acct:${logHash(email)}`, 5, 15 * 60_000, 15 * 60_000);
      if (!acctRl.allowed) {
        await audit('system', null, 'admin_login_throttled', 'admin', null, { email_hash: logHash(email) });
        return fail('Terlalu banyak percobaan untuk akun ini. Coba lagi nanti.');
      }
    }

    const admin = await getAdminByEmail(email);
    const now = nowMs();
    if (admin?.locked_until && admin.locked_until > now) {
      await audit('system', null, 'admin_login_locked', 'admin', admin.id);
      return fail('Akun terkunci sementara. Coba lagi nanti.');
    }

    const passwordOk = await verifyPassword(admin?.password_hash ?? null, password);
    if (!admin || !passwordOk) {
      if (admin) await registerFailure(admin, now);
      await audit('system', null, 'admin_login_failed', 'admin', admin?.id ?? null, { email_hash: logHash(email) });
      return fail();
    }

    await destroyAllAdminSessions(admin.id);
    await run(
      'UPDATE admins SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
      [now, admin.id],
    );
    const session = await createSession(admin.id, true, request);
    await audit('admin', admin.id, 'admin_login_success');
    return redirect('/', { 'Set-Cookie': sessionCookie(session.token, session.maxAgeSec) });
  } catch (err) {
    return apiError(err);
  }
};

async function registerFailure(admin: AdminRow, now: number): Promise<void> {
  const attempts = Number(admin.failed_attempts || 0) + 1;
  if (attempts >= 5) {
    await run(
      'UPDATE admins SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE id = ?',
      [now + 15 * 60_000, now, admin.id],
    );
  } else {
    await run('UPDATE admins SET failed_attempts = ?, updated_at = ? WHERE id = ?', [attempts, now, admin.id]);
  }
}

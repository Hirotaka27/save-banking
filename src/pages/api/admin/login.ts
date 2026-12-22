import type { APIRoute } from 'astro';
import {
  assertAuthConfig,
  consumeBackupCode,
  createSession,
  decryptSecret,
  destroyAllAdminSessions,
  getAdminByEmail,
  sessionCookie,
  verifyPassword,
  verifyTotp,
  type AdminRow,
} from '../../../lib/auth';
import { nowMs, run } from '../../../lib/db';
import { apiError, clientIp, logHash, readBody, redirect, sameOrigin } from '../../../lib/http';
import { audit, rateLimit } from '../../../lib/security';

function fail(msg = 'Email, password, atau kode MFA tidak valid.') {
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
    const code = (body.code || '').trim().slice(0, 40);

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

    if (!admin.mfa_enabled) {
      const session = await createSession(admin.id, false, request);
      await audit('admin', admin.id, 'admin_login_password_ok_mfa_pending');
      return redirect('/setup-mfa', { 'Set-Cookie': sessionCookie(session.token, session.maxAgeSec) });
    }

    if (!code) return fail('Masukkan kode MFA dari aplikasi authenticator.');

    let verified = false;
    let newLastStep: number | null = admin.last_totp_step;
    if (/^\d{6}$/.test(code)) {
      const secret = decryptSecret(admin.mfa_secret_enc || '');
      const res = verifyTotp(secret, code, admin.last_totp_step);
      if (res.ok) {
        verified = true;
        newLastStep = res.timeStep;
      }
    } else {
      const remaining = consumeBackupCode(admin, code);
      if (remaining) {
        verified = true;
        await run('UPDATE admins SET backup_codes = ?, updated_at = ? WHERE id = ?', [
          JSON.stringify(remaining),
          now,
          admin.id,
        ]);
      }
    }

    if (!verified) {
      await registerFailure(admin, now);
      await audit('admin', admin.id, 'admin_login_mfa_failed');
      return fail();
    }

    await destroyAllAdminSessions(admin.id);
    await run(
      'UPDATE admins SET failed_attempts = 0, locked_until = NULL, last_totp_step = ?, updated_at = ? WHERE id = ?',
      [newLastStep, now, admin.id],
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

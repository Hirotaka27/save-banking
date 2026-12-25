import type { APIRoute } from 'astro';
import {
  createSession,
  decryptSecret,
  destroyAllAdminSessions,
  generateBackupCodes,
  sessionCookie,
  verifyTotp,
} from '../../../../lib/auth';
import { nowMs, run } from '../../../../lib/db';
import { apiError, readBody, redirect } from '../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../lib/guard';
import { audit } from '../../../../lib/security';
import { MFA_BACKUP_COOKIE, REVEAL_TTL_SEC, revealCookie, sealReveal } from '../../../../lib/reveal';

export const POST: APIRoute = async ({ request }) => {
  try {
    const { admin, session } = await requireAdmin(request);
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    if (admin.mfa_enabled) return redirect('/');

    const code = (body.code || '').trim();
    const secret = decryptSecret(admin.mfa_secret_enc || '');
    const totp = verifyTotp(secret, code);
    if (!totp.ok) {
      return redirect('/setup-mfa?error=' + encodeURIComponent('Kode MFA tidak valid. Coba lagi.'));
    }

    const now = nowMs();
    const { plain, hashed } = generateBackupCodes();
    await run(
      'UPDATE admins SET mfa_enabled = 1, backup_codes = ?, last_totp_step = ?, updated_at = ? WHERE id = ?',
      [JSON.stringify(hashed), totp.timeStep, now, admin.id],
    );
    await destroyAllAdminSessions(admin.id);
    const fresh = await createSession(admin.id, true, request);
    await audit('admin', admin.id, 'admin_mfa_enabled');

    const reveal = sealReveal({ adminId: admin.id, codes: plain, exp: now + REVEAL_TTL_SEC * 1000 });
    const res = redirect('/mfa-backup');
    res.headers.append('Set-Cookie', sessionCookie(fresh.token, fresh.maxAgeSec));
    res.headers.append('Set-Cookie', revealCookie(MFA_BACKUP_COOKIE, reveal));
    return res;
  } catch (err) {
    return apiError(err);
  }
};

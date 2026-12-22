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
import { apiError, escapeHtml, htmlPage, readBody, redirect } from '../../../../lib/http';
import { assertCsrf, requireAdmin } from '../../../../lib/guard';
import { audit } from '../../../../lib/security';

export const POST: APIRoute = async ({ request }) => {
  try {
    const { admin, session } = await requireAdmin(request);
    const body = await readBody(request);
    assertCsrf(session, request, body.csrf);
    if (admin.mfa_enabled) return redirect('/');

    const code = (body.code || '').trim();
    const secret = decryptSecret(admin.mfa_secret_enc || '');
    const res = verifyTotp(secret, code);
    if (!res.ok) {
      return redirect('/setup-mfa?error=' + encodeURIComponent('Kode MFA tidak valid. Coba lagi.'));
    }

    const now = nowMs();
    const { plain, hashed } = generateBackupCodes();
    await run(
      'UPDATE admins SET mfa_enabled = 1, backup_codes = ?, last_totp_step = ?, updated_at = ? WHERE id = ?',
      [JSON.stringify(hashed), res.timeStep, now, admin.id],
    );
    await destroyAllAdminSessions(admin.id);
    const fresh = await createSession(admin.id, true, request);
    await audit('admin', admin.id, 'admin_mfa_enabled');

    const codes = plain.map((c) => `<li><code>${escapeHtml(c)}</code></li>`).join('');
    return htmlPage(
      'MFA Aktif',
      `<main style="font-family:system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem">
        <h1>MFA Aktif</h1>
        <p>Simpan backup code berikut di tempat aman. Masing-masing hanya bisa dipakai sekali:</p>
        <ul>${codes}</ul>
        <p><a href="/">Lanjut ke Dashboard</a></p>
      </main>`,
      200,
      { 'Set-Cookie': sessionCookie(fresh.token, fresh.maxAgeSec) },
    );
  } catch (err) {
    return apiError(err);
  }
};

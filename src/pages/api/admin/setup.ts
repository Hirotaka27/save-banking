import { timingSafeEqual } from 'node:crypto';
import type { APIRoute } from 'astro';
import {
  adminCount,
  assertAuthConfig,
  createSession,
  encryptSecret,
  generateMfaSecret,
  hashPassword,
  isBreachedPassword,
  sessionCookie,
  validatePassword,
} from '../../../lib/auth';
import { newId, nowMs, run } from '../../../lib/db';
import { env } from '../../../lib/config';
import { apiError, clientIp, HttpError, readBody, redirect, sameOrigin } from '../../../lib/http';
import { audit, rateLimit } from '../../../lib/security';

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export const POST: APIRoute = async ({ request }) => {
  try {
    if (!sameOrigin(request)) throw new HttpError(403, 'Origin tidak diizinkan');
    const rl = await rateLimit(`setup:ip:${clientIp(request)}`, 10, 15 * 60_000, 15 * 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
    if ((await adminCount()) > 0) throw new HttpError(409, 'Admin sudah terdaftar.');

    const setupToken = env('ADMIN_SETUP_TOKEN');
    if (setupToken.length < 16) {
      throw new HttpError(503, 'Setup dinonaktifkan: ADMIN_SETUP_TOKEN belum diatur (min 16 karakter).');
    }
    assertAuthConfig();

    const body = await readBody(request);
    const token = body.setup_token || '';
    if (!token || token.length !== setupToken.length) {
      throw new HttpError(403, 'Setup token tidak valid.');
    }
    if (!timingSafeEqual(Buffer.from(token), Buffer.from(setupToken))) {
      throw new HttpError(403, 'Setup token tidak valid.');
    }

    const email = (body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return redirect('/setup?error=' + encodeURIComponent('Email tidak valid.'));
    }
    const password = body.password || '';
    const issue = validatePassword(password, email);
    if (issue) return redirect('/setup?error=' + encodeURIComponent(issue));
    if (await isBreachedPassword(password)) {
      return redirect('/setup?error=' + encodeURIComponent('Password ditemukan di kebocoran data. Gunakan password lain.'));
    }

    const now = nowMs();
    const adminId = newId();
    const passwordHash = await hashPassword(password);
    const secret = generateMfaSecret();
    await run(
      `INSERT INTO admins (id, email, password_hash, mfa_secret_enc, mfa_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
      [adminId, email, passwordHash, encryptSecret(secret), now, now],
    );
    await audit('system', null, 'admin_setup', 'admin', adminId);

    const session = await createSession(adminId, false, request);
    return redirect('/setup-mfa', { 'Set-Cookie': sessionCookie(session.token, session.maxAgeSec) });
  } catch (err) {
    return apiError(err);
  }
};

import { timingSafeEqual } from 'node:crypto';
import type { APIRoute } from 'astro';
import { env } from '../../lib/config';
import { db } from '../../lib/db';
import { apiError, json } from '../../lib/http';

const EXPECTED = ['admins', 'admin_sessions', 'rate_limits', 'devices', 'limits', 'override_requests', 'audit_log'];

export const GET: APIRoute = async ({ request }) => {
  try {
    const token = request.headers.get('x-setup-token') || '';
    const expectedToken = env('ADMIN_SETUP_TOKEN');
    if (
      expectedToken.length < 16 ||
      token.length !== expectedToken.length ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expectedToken))
    ) {
      return json({ error: 'Forbidden' }, 403);
    }

    const rawUrl = env('TURSO_DATABASE_URL');
    const urlKind = !rawUrl
      ? 'missing (fallback file:local.db)'
      : rawUrl.startsWith('libsql://') || rawUrl.startsWith('https://')
        ? 'remote'
        : rawUrl.startsWith('file:')
          ? 'local-file'
          : 'unknown';
    let dbHost = '';
    try {
      dbHost = rawUrl ? new URL(rawUrl).host : '';
    } catch {
      dbHost = '';
    }

    try {
      const res = await db().execute("SELECT name FROM sqlite_master WHERE type='table'");
      const tables = res.rows.map((r) => String((r as unknown as { name: string }).name)).sort();
      const missing = EXPECTED.filter((t) => !tables.includes(t));
      return json({
        ok: missing.length === 0,
        db_url_kind: urlKind,
        db_host: dbHost,
        tables,
        missing_tables: missing,
        env: {
          session_secret: env('SESSION_SECRET').length >= 32,
          mfa_key: Boolean(env('MFA_ENCRYPTION_KEY') || env('SESSION_SECRET')),
          admin_setup_token: expectedToken.length >= 16,
        },
        server_time: Date.now(),
      });
    } catch (err) {
      const e = err as { name?: string; code?: string; message?: string };
      return json({
        ok: false,
        db_url_kind: urlKind,
        error: e?.name || 'Error',
        code: e?.code ?? null,
        message: String(e?.message || err).slice(0, 300),
      });
    }
  } catch (err) {
    return apiError(err);
  }
};

import type { APIRoute } from 'astro';
import { pairDevice } from '../../../lib/device-pairing';
import { apiError, clientIp, HttpError, json, logHash, readBody, redirect, sameOrigin } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';
import { createUserSessionCookie, isJsonRequest } from '../../../lib/user-session';

function detectPlatform(userAgent: string): 'android' | 'ios' {
  return /iphone|ipad|ipod/i.test(userAgent) ? 'ios' : 'android';
}

export const GET: APIRoute = () => redirect('/app/pair');

export const POST: APIRoute = async ({ request }) => {
  const isJson = isJsonRequest(request);
  try {
    if (!sameOrigin(request)) throw new HttpError(403, 'Origin tidak diizinkan');
    const rl = await rateLimit(`pair:ip:${logHash(clientIp(request))}`, 20, 10 * 60_000, 10 * 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak percobaan pairing.');
    const body = await readBody(request);
    const platform = (body.platform || detectPlatform(request.headers.get('user-agent') || '')).trim().toLowerCase();
    const paired = await pairDevice({
      code: body.code || '',
      name: body.name,
      platform,
    });
    const session = createUserSessionCookie(paired.device, paired.token, paired.now);

    if (isJson) {
      const res = json(
        {
          ok: true,
          device_id: paired.device.id,
          server_time: paired.now,
          expires_at: session.expiresAt,
        },
        200,
      );
      res.headers.append('Set-Cookie', session.cookie);
      return res;
    }

    const res = redirect('/app?ok=paired');
    res.headers.append('Set-Cookie', session.cookie);
    return res;
  } catch (err) {
    if (isJson) return apiError(err);
    const message = err instanceof HttpError ? err.message : 'Gagal melakukan pairing.';
    return redirect('/app/pair?error=' + encodeURIComponent(message));
  }
};

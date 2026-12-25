import { defineMiddleware } from 'astro:middleware';
import { ensureDb } from './lib/db';
import { isProd } from './lib/config';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; " +
  "form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'";

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.url.pathname !== '/api/diag') {
    try {
      await ensureDb();
    } catch (err) {
      console.error('db init failed', err);
      return new Response('Service unavailable', { status: 503 });
    }
  }
  const res = await next();
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (isProd()) {
    res.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.headers.set('Content-Security-Policy', CSP);
  }
  return res;
});

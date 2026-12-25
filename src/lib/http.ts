import { createHash } from 'node:crypto';
import { env } from './config';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message = 'Permintaan tidak valid') {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json; charset=utf-8');
  h.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function redirect(location: string, headers: HeadersInit = {}, status = 303): Response {
  const h = new Headers(headers);
  h.set('Location', location);
  h.set('Cache-Control', 'no-store');
  return new Response(null, { status, headers: h });
}

export function apiError(err: unknown): Response {
  if (err instanceof HttpError) return json({ error: err.message }, err.status);
  const ref = crypto.randomUUID();
  console.error(`[request_id=${ref}]`, err);
  return json({ error: 'Terjadi kesalahan internal', request_id: ref }, 500);
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function htmlPage(title: string, body: string, status = 200, headers: HeadersInit = {}): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'text/html; charset=utf-8');
  h.set('Cache-Control', 'no-store');
  return new Response(
    `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title></head><body>${body}</body></html>`,
    { status, headers: h },
  );
}

export async function readBody(request: Request): Promise<Record<string, string>> {
  const ct = request.headers.get('content-type') || '';
  const out: Record<string, string> = {};
  if (ct.includes('application/json')) {
    const raw = await request.text();
    if (raw.length > 16_384) throw new HttpError(413, 'Payload terlalu besar');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = String(v);
        }
      }
    } catch {
      throw new HttpError(400, 'JSON tidak valid');
    }
    return out;
  }
  const form = await request.formData();
  for (const [k, v] of form.entries()) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return request.headers.get('x-real-ip') || '0.0.0.0';
}

export function logHash(value: string): string {
  return createHash('sha256')
    .update(`${env('SESSION_SECRET', 'dev-only-secret')}|${value}`)
    .digest('hex');
}

export function sameOrigin(request: Request): boolean {
  const site = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  if (origin === 'null') return site === 'same-origin';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

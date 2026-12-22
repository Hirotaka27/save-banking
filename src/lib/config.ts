export function env(key: string, fallback = ''): string {
  return process.env[key] ?? fallback;
}

export function isProd(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export function cookieSecure(): boolean {
  return isProd();
}

export const SESSION_COOKIE = 'sb_session';
export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const PENDING_SESSION_MS = 15 * 60 * 1000;

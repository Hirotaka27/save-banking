import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { assertAuthConfig, getCookie, randomToken, safeEqual } from './auth';
import { env, isProd } from './config';
import { nowMs } from './db';
import { getDeviceByTokenValue, type DeviceRow } from './device';
import { HttpError, sameOrigin } from './http';

export const USER_COOKIE = 'sb_user';
export const USER_SESSION_TTL_MS = 30 * 86_400_000;

export interface UserSessionPayload {
  v: 1;
  deviceId: string;
  token: string;
  csrf: string;
  exp: number;
}

export interface UserSession {
  device: DeviceRow;
  token: string;
  csrf: string;
  expiresAt: number;
}

function sessionKey(): Buffer {
  const secret = env('SESSION_SECRET');
  if (!secret) {
    if (isProd()) throw new HttpError(503, 'Konfigurasi server belum lengkap');
    return createHash('sha256').update('dev-only-user-session').digest();
  }
  return createHash('sha256').update(`sb-user-session|${secret}`).digest();
}

export function sealUserSession(payload: UserSessionPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sessionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ciphertext.toString('base64')}`;
}

export function openUserSession(raw: string | null): UserSessionPayload | null {
  if (!raw) return null;
  try {
    const [ivB64, tagB64, ciphertextB64] = raw.split('.');
    if (!ivB64 || !tagB64 || !ciphertextB64) return null;
    const decipher = createDecipheriv('aes-256-gcm', sessionKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(ciphertextB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    const payload = JSON.parse(plain) as Partial<UserSessionPayload>;
    if (
      payload.v !== 1 ||
      typeof payload.deviceId !== 'string' ||
      typeof payload.token !== 'string' ||
      typeof payload.csrf !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowMs()
    ) {
      return null;
    }
    return payload as UserSessionPayload;
  } catch {
    return null;
  }
}

export function userSessionCookie(sealed: string, maxAgeSec: number): string {
  const secure = isProd() ? '; Secure' : '';
  return `${USER_COOKIE}=${encodeURIComponent(sealed)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`;
}

export function clearUserSessionCookie(): string {
  const secure = isProd() ? '; Secure' : '';
  return `${USER_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export function createUserSessionCookie(
  device: Pick<DeviceRow, 'id'>,
  token: string,
  now = nowMs(),
): { cookie: string; csrf: string; expiresAt: number } {
  assertAuthConfig();
  const csrf = randomToken(32);
  const exp = now + USER_SESSION_TTL_MS;
  const sealed = sealUserSession({ v: 1, deviceId: device.id, token, csrf, exp });
  return {
    cookie: userSessionCookie(sealed, Math.floor(USER_SESSION_TTL_MS / 1000)),
    csrf,
    expiresAt: exp,
  };
}

export async function getUserSession(request: Request): Promise<UserSession | null> {
  const payload = openUserSession(getCookie(request, USER_COOKIE));
  if (!payload) return null;
  const device = await getDeviceByTokenValue(payload.token);
  if (!device || device.id !== payload.deviceId) return null;
  return {
    device,
    token: payload.token,
    csrf: payload.csrf,
    expiresAt: payload.exp,
  };
}

export async function requireUserSession(request: Request): Promise<UserSession> {
  const session = await getUserSession(request);
  if (!session) throw new HttpError(401, 'Sesi pengguna berakhir. Silakan pairing ulang.');
  return session;
}

export function assertUserCsrf(session: Pick<UserSession, 'csrf'>, request: Request, csrf: string | undefined): void {
  if (!sameOrigin(request)) throw new HttpError(403, 'Origin tidak diizinkan');
  if (!csrf || !safeEqual(session.csrf, csrf)) throw new HttpError(403, 'CSRF token tidak valid');
}

export function isJsonRequest(request: Request): boolean {
  return (request.headers.get('content-type') || '').includes('application/json');
}

export function userCsrfFromRequest(request: Request, bodyCsrf?: string): string {
  return bodyCsrf || request.headers.get('x-csrf-token') || '';
}

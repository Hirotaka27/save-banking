import { decryptSecret, encryptSecret } from './auth';
import { isProd } from './config';

export const MFA_BACKUP_COOKIE = 'sb_mfa_backup';
export const PAIRING_REVEAL_COOKIE = 'sb_pairing_reveal';
export const REVEAL_TTL_SEC = 5 * 60;

export function sealReveal(data: unknown): string {
  return encryptSecret(JSON.stringify(data));
}

export function openReveal<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(decryptSecret(value)) as T;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function revealCookie(name: string, sealed: string, maxAgeSec = REVEAL_TTL_SEC): string {
  const secure = isProd() ? '; Secure' : '';
  return `${name}=${encodeURIComponent(sealed)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`;
}

export function clearRevealCookie(name: string): string {
  const secure = isProd() ? '; Secure' : '';
  return `${name}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

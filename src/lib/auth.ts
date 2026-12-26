import { createHash, createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto';
import { hash, verify, Algorithm } from '@node-rs/argon2';
import { generateSecret, generateURI, verifySync } from 'otplib';
import { env, isProd, SESSION_COOKIE, SESSION_IDLE_MS, SESSION_ABSOLUTE_MS, PENDING_SESSION_MS } from './config';
import { newId, nowMs, one, run } from './db';
import { HttpError, logHash } from './http';

export interface AdminRow {
  id: string;
  email: string;
  password_hash: string;
  mfa_secret_enc: string | null;
  mfa_enabled: number;
  backup_codes: string | null;
  failed_attempts: number;
  locked_until: number | null;
  last_totp_step: number | null;
  created_at: number;
  updated_at: number;
}

export interface SessionRow {
  id_hash: string;
  admin_id: string;
  csrf_token: string;
  full: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
}

export interface AdminSession {
  admin: AdminRow;
  session: SessionRow;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function assertAuthConfig(): void {
  if (isProd() && env('SESSION_SECRET').length < 32) {
    throw new HttpError(503, 'Konfigurasi server belum lengkap');
  }
}

const COMMON_PASSWORDS = new Set([
  'password1234', '123456789012', 'qwertyuiop12', 'administrator', 'letmein12345',
  'password12345', 'iloveyou1234', 'welcome12345', 'adminadmin12', 'savebanking123',
]);

export function normalizePassword(pw: string): string {
  return pw.normalize('NFKC');
}

export function validatePassword(pw: string, email = ''): string | null {
  const p = normalizePassword(pw);
  if (p.length < 12) return 'Password minimal 12 karakter.';
  if (p.length > 128) return 'Password maksimal 128 karakter.';
  if (COMMON_PASSWORDS.has(p.toLowerCase())) return 'Password terlalu umum.';
  if (email && p.toLowerCase() === email.toLowerCase()) return 'Password tidak boleh sama dengan email.';
  return null;
}

export async function isBreachedPassword(pw: string): Promise<boolean> {
  try {
    const digest = createHash('sha1').update(pw).digest('hex').toUpperCase();
    const prefix = digest.slice(0, 5);
    const suffix = digest.slice(5);
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'save-banking-admin' },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return false;
    const text = await res.text();
    return text.split('\n').some((line) => {
      const [s, count] = line.trim().split(':');
      return s === suffix && Number(count) > 0;
    });
  } catch {
    return false;
  }
}

export async function hashPassword(pw: string): Promise<string> {
  return hash(normalizePassword(pw), {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hash('dummy-password-for-timing-normalization', {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  return dummyHashPromise;
}

export async function verifyPassword(hashed: string | null, pw: string): Promise<boolean> {
  const target = hashed ?? (await dummyHash());
  try {
    const ok = await verify(target, normalizePassword(pw));
    return hashed ? ok : false;
  } catch {
    return false;
  }
}

function mfaKey(): Buffer {
  const raw = env('MFA_ENCRYPTION_KEY') || env('SESSION_SECRET') || 'dev-only-mfa-key';
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  return createHash('sha256').update(raw).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mfaKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`;
}

export function decryptSecret(enc: string): string {
  const [ivB64, tagB64, ctB64] = enc.split('.');
  if (!ivB64 || !tagB64 || !ctB64) throw new Error('invalid secret');
  const decipher = createDecipheriv('aes-256-gcm', mfaKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}

export function generateMfaSecret(): string {
  return generateSecret();
}

export function mfaUri(email: string, secret: string): string {
  return generateURI({ issuer: 'SaveBanking', label: email, secret });
}

export function verifyTotp(
  secret: string,
  token: string,
  afterStep: number | null = null,
): { ok: boolean; timeStep: number | null } {
  const clean = token.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return { ok: false, timeStep: null };
  try {
    const res = verifySync({
      secret,
      token: clean,
      epochTolerance: 30,
      ...(afterStep ? { afterTimeStep: afterStep } : {}),
    }) as { valid: boolean; timeStep?: number };
    return { ok: Boolean(res.valid), timeStep: res.timeStep ?? null };
  } catch {
    return { ok: false, timeStep: null };
  }
}

export function generateBackupCodes(): { plain: string[]; hashed: string[] } {
  const plain: string[] = [];
  const hashed: string[] = [];
  for (let i = 0; i < 8; i++) {
    const code = randomBytes(5).toString('hex');
    plain.push(`${code.slice(0, 5)}-${code.slice(5)}`);
    hashed.push(sha256hex(code));
  }
  return { plain, hashed };
}

export function consumeBackupCode(admin: AdminRow, input: string): string[] | null {
  const code = input.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
  if (code.length !== 10) return null;
  const hashes: string[] = admin.backup_codes ? JSON.parse(admin.backup_codes) : [];
  const target = sha256hex(code);
  const idx = hashes.findIndex((h) => safeEqual(h, target));
  if (idx === -1) return null;
  hashes.splice(idx, 1);
  return hashes;
}

export async function getAdminByEmail(email: string): Promise<AdminRow | null> {
  return one<AdminRow>('SELECT * FROM admins WHERE email = ?', [email.trim().toLowerCase()]);
}

export async function getAdminById(id: string): Promise<AdminRow | null> {
  return one<AdminRow>('SELECT * FROM admins WHERE id = ?', [id]);
}

export async function createSession(
  adminId: string,
  full: boolean,
  request: Request,
): Promise<{ token: string; csrf: string; maxAgeSec: number }> {
  const token = randomToken(32);
  const csrf = randomToken(32);
  const now = nowMs();
  const ttl = full ? SESSION_ABSOLUTE_MS : PENDING_SESSION_MS;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '';
  const ua = request.headers.get('user-agent') || '';
  await run(
    `INSERT INTO admin_sessions (id_hash, admin_id, csrf_token, full, created_at, last_seen_at, expires_at, ip_hash, ua_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [sha256hex(token), adminId, csrf, full ? 1 : 0, now, now, now + ttl, logHash(ip), logHash(ua)],
  );
  return { token, csrf, maxAgeSec: Math.floor(ttl / 1000) };
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSec: number): string {
  const secure = isProd() ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = isProd() ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

export function parseCsrf(session: SessionRow, request: Request, value: string | undefined): boolean {
  if (!value || !safeEqual(session.csrf_token, value)) return false;
  return true;
}

export function csrfTokenFromRequest(request: Request, bodyCsrf?: string): string {
  return bodyCsrf || request.headers.get('x-csrf-token') || '';
}

export async function getAdminSession(request: Request): Promise<AdminSession | null> {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const idHash = sha256hex(token);
  const session = await one<SessionRow>('SELECT * FROM admin_sessions WHERE id_hash = ?', [idHash]);
  if (!session) return null;
  const now = nowMs();
  if (now > session.expires_at || now - session.last_seen_at > SESSION_IDLE_MS) {
    await run('DELETE FROM admin_sessions WHERE id_hash = ?', [idHash]);
    return null;
  }
  const admin = await getAdminById(session.admin_id);
  if (!admin) {
    await run('DELETE FROM admin_sessions WHERE id_hash = ?', [idHash]);
    return null;
  }
  await run('UPDATE admin_sessions SET last_seen_at = ? WHERE id_hash = ?', [now, idHash]);
  if (!session.full) {
    // MFA tidak lagi diwajibkan; sesi pending dari alur lama langsung dianggap penuh.
    await run('UPDATE admin_sessions SET full = 1 WHERE id_hash = ?', [idHash]);
    session.full = 1;
  }
  return { admin, session };
}

export async function destroySession(request: Request): Promise<void> {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) await run('DELETE FROM admin_sessions WHERE id_hash = ?', [sha256hex(token)]);
}

export async function destroyAllAdminSessions(adminId: string): Promise<void> {
  await run('DELETE FROM admin_sessions WHERE admin_id = ?', [adminId]);
}

export function signDeviceToken(token: string): string {
  const pepper = env('DEVICE_TOKEN_PEPPER');
  return createHmac('sha256', pepper || 'device-token').update(token).digest('hex');
}

export function newDeviceToken(): string {
  return `sb_${randomToken(32)}`;
}

export async function adminCount(): Promise<number> {
  const row = await one<{ c: number }>('SELECT COUNT(*) AS c FROM admins');
  return Number(row?.c ?? 0);
}

export async function auditAdmin(admin: AdminRow, action: string, targetType?: string, targetId?: string, meta?: Record<string, unknown>) {
  const { audit } = await import('./security');
  await audit('admin', admin.id, action, targetType ?? null, targetId ?? null, meta ?? null);
}

export function newRecordId(): string {
  return newId();
}

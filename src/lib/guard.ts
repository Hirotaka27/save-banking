import { getAdminSession, parseCsrf, type AdminSession, type SessionRow } from './auth';
import { HttpError, sameOrigin } from './http';

export async function requireAdmin(request: Request, opts: { full?: boolean } = {}): Promise<AdminSession> {
  const session = await getAdminSession(request);
  if (!session) throw new HttpError(401, 'Silakan login sebagai admin');
  if (opts.full && !session.session.full) throw new HttpError(403, 'Selesaikan setup MFA terlebih dahulu');
  return session;
}

export function assertCsrf(session: SessionRow, request: Request, csrf: string | undefined): void {
  if (!sameOrigin(request)) throw new HttpError(403, 'Origin tidak diizinkan');
  if (!parseCsrf(session, request, csrf)) throw new HttpError(403, 'CSRF token tidak valid');
}

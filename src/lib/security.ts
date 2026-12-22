import { all, newId, nowMs, one, run } from './db';

export async function audit(
  actorType: 'admin' | 'device' | 'system',
  actorId: string | null,
  action: string,
  targetType: string | null = null,
  targetId: string | null = null,
  meta: Record<string, unknown> | null = null,
): Promise<void> {
  try {
    await run(
      `INSERT INTO audit_log (id, actor_type, actor_id, action, target_type, target_id, meta, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId(), actorType, actorId, action, targetType, targetId, meta ? JSON.stringify(meta) : null, nowMs()],
    );
  } catch (err) {
    console.error('audit failed', err);
  }
}

export type RateLimitResult = { allowed: boolean; retryAfterMs: number };

export async function rateLimit(key: string, max: number, windowMs: number, lockMs = 0): Promise<RateLimitResult> {
  const now = nowMs();
  const row = await one<{ count: number; window_start: number; locked_until: number | null }>(
    'SELECT count, window_start, locked_until FROM rate_limits WHERE key = ?',
    [key],
  );
  if (row?.locked_until && row.locked_until > now) {
    return { allowed: false, retryAfterMs: row.locked_until - now };
  }
  if (!row || now - row.window_start >= windowMs) {
    await run(
      `INSERT INTO rate_limits (key, count, window_start, locked_until) VALUES (?, 1, ?, NULL)
       ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start, locked_until = NULL`,
      [key, now],
    );
    return { allowed: true, retryAfterMs: 0 };
  }
  if (row.count >= max) {
    const lockedUntil = lockMs > 0 ? now + lockMs : row.window_start + windowMs;
    await run('UPDATE rate_limits SET locked_until = ? WHERE key = ?', [lockedUntil, key]);
    return { allowed: false, retryAfterMs: lockedUntil - now };
  }
  await run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', [key]);
  return { allowed: true, retryAfterMs: 0 };
}

export async function recentAudit(limit = 100) {
  return all<{
    id: string;
    actor_type: string;
    actor_id: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    meta: string | null;
    created_at: number;
  }>('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?', [Math.min(limit, 200)]);
}

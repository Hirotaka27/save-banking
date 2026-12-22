import { all, newId, one, run } from './db';

const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3_600_000;

export interface TransactionRow {
  id: string;
  device_id: string;
  amount: number;
  currency: string;
  merchant: string | null;
  category: string | null;
  source_app: string | null;
  source: string;
  raw_hash: string | null;
  occurred_at: number;
  created_at: number;
}

export interface TransactionWithDevice extends TransactionRow {
  device_name: string;
  owner_label: string | null;
}

export interface RecordTransactionInput {
  deviceId: string;
  amount: number;
  currency?: string;
  merchant?: string | null;
  category?: string | null;
  sourceApp?: string | null;
  source: 'notification' | 'accessibility' | 'manual' | 'admin';
  rawHash?: string | null;
  occurredAt: number;
  now?: number;
}

export function startOfDayWib(ms: number): number {
  return Math.floor((ms + WIB_OFFSET_MS) / DAY_MS) * DAY_MS - WIB_OFFSET_MS;
}

export function endOfDayWib(ms: number): number {
  return startOfDayWib(ms) + DAY_MS;
}

export async function getTodayTotal(deviceId: string, now: number): Promise<number> {
  const row = await one<{ total: number | null }>(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE device_id = ? AND occurred_at >= ? AND occurred_at < ?',
    [deviceId, startOfDayWib(now), endOfDayWib(now)],
  );
  return Number(row?.total ?? 0);
}

export async function recordTransaction(
  input: RecordTransactionInput,
): Promise<{ id: string; duplicate: boolean; occurredAt: number }> {
  const now = input.now ?? Date.now();
  const rawHash = input.rawHash || null;

  if (rawHash) {
    const existing = await one<{ id: string; occurred_at: number }>(
      'SELECT id, occurred_at FROM transactions WHERE device_id = ? AND raw_hash = ?',
      [input.deviceId, rawHash],
    );
    if (existing) return { id: existing.id, duplicate: true, occurredAt: Number(existing.occurred_at) };
  }

  const id = newId();
  await run(
    `INSERT INTO transactions (id, device_id, amount, currency, merchant, category, source_app, source, raw_hash, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.deviceId,
      input.amount,
      input.currency || 'IDR',
      input.merchant || null,
      input.category || null,
      input.sourceApp || null,
      input.source,
      rawHash,
      input.occurredAt,
      now,
    ],
  );

  const todayTotal = await getTodayTotal(input.deviceId, now);
  await run('UPDATE devices SET today_total = ?, updated_at = ? WHERE id = ?', [todayTotal, now, input.deviceId]);
  return { id, duplicate: false, occurredAt: input.occurredAt };
}

export async function listTransactions(deviceId: string | null, limit = 200): Promise<TransactionWithDevice[]> {
  const take = Math.max(1, Math.min(500, Math.trunc(limit)));
  if (deviceId) {
    return all<TransactionWithDevice>(
      `SELECT t.*, d.name AS device_name, d.owner_label
       FROM transactions t JOIN devices d ON d.id = t.device_id
       WHERE t.device_id = ?
       ORDER BY t.occurred_at DESC, t.created_at DESC LIMIT ?`,
      [deviceId, take],
    );
  }
  return all<TransactionWithDevice>(
    `SELECT t.*, d.name AS device_name, d.owner_label
     FROM transactions t JOIN devices d ON d.id = t.device_id
     ORDER BY t.occurred_at DESC, t.created_at DESC LIMIT ?`,
    [take],
  );
}

export async function todayTransactionSummary(
  now: number,
  deviceId: string | null = null,
): Promise<{ count: number; total: number }> {
  const args: (string | number)[] = [startOfDayWib(now), endOfDayWib(now)];
  let sql =
    'SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM transactions WHERE occurred_at >= ? AND occurred_at < ?';
  if (deviceId) {
    sql += ' AND device_id = ?';
    args.push(deviceId);
  }
  const row = await one<{ count: number; total: number }>(sql, args);
  return { count: Number(row?.count ?? 0), total: Number(row?.total ?? 0) };
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'notification':
      return 'Notifikasi otomatis';
    case 'accessibility':
      return 'Deteksi layar';
    case 'manual':
      return 'Input pengguna';
    case 'admin':
      return 'Koreksi admin';
    default:
      return source;
  }
}

export function sourceBadgeClass(source: string): string {
  switch (source) {
    case 'notification':
      return 'badge ok';
    case 'accessibility':
      return 'badge info';
    case 'manual':
      return 'badge pending';
    case 'admin':
      return 'badge muted';
    default:
      return 'badge muted';
  }
}

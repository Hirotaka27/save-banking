import { signDeviceToken } from './auth';
import { one } from './db';
import { HttpError } from './http';

export interface DeviceRow {
  id: string;
  name: string;
  owner_label: string | null;
  platform: string;
  device_token_hash: string | null;
  token_prefix: string | null;
  status: string;
  locked: number;
  last_seen_at: number | null;
  app_version: string | null;
  today_total: number | null;
  pairing_code_hash: string | null;
  pairing_expires_at: number | null;
  created_at: number;
  updated_at: number;
}

export interface LimitRow {
  device_id: string;
  daily_limit: number;
  currency: string;
  target_packages: string;
  block_mode: string;
  grace_seconds: number;
  updated_at: number;
}

export interface OverrideRow {
  id: string;
  device_id: string;
  reason: string;
  status: string;
  scope: string | null;
  duration_minutes: number | null;
  expires_at: number | null;
  consumed_at: number | null;
  decided_by: string | null;
  decided_at: number | null;
  created_at: number;
}

export interface TargetApp {
  name: string;
  android: string;
  ios: string;
}

export const DEFAULT_TARGETS: TargetApp[] = [
  { name: 'BCA mobile', android: 'com.bca', ios: 'BCA mobile' },
  { name: 'myBCA', android: 'com.bca.mybca', ios: 'myBCA' },
  { name: 'BRImo', android: 'id.co.bri.brimo', ios: 'BRImo' },
  { name: "Livin' by Mandiri", android: 'id.bmri.livin', ios: "Livin' by Mandiri" },
  { name: 'BNI Mobile', android: 'id.co.bni.mobile', ios: 'BNI Mobile' },
  { name: 'GoPay', android: 'com.gojek.gopay', ios: 'GoPay' },
  { name: 'OVO', android: 'id.co.ovo', ios: 'OVO' },
  { name: 'DANA', android: 'id.dana', ios: 'DANA' },
  { name: 'ShopeePay', android: 'com.shopeepay.id', ios: 'ShopeePay' },
  { name: 'LinkAja', android: 'com.linkaja.personal', ios: 'LinkAja' },
];

export const DEFAULT_TARGETS_JSON = JSON.stringify(DEFAULT_TARGETS);

export function parseTargets(raw: string | null | undefined): TargetApp[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({
        name: String(x.name ?? '').slice(0, 80),
        android: String(x.android ?? '').slice(0, 160),
        ios: String(x.ios ?? '').slice(0, 160),
      }))
      .filter((x) => x.name || x.android || x.ios);
  } catch {
    return [];
  }
}

export async function getDeviceByTokenValue(token: string): Promise<DeviceRow | null> {
  if (!/^sb_[A-Za-z0-9_-]+$/.test(token)) return null;
  const hash = signDeviceToken(token);
  return one<DeviceRow>(
    "SELECT * FROM devices WHERE device_token_hash = ? AND status = 'active'",
    [hash],
  );
}

export async function getDeviceByToken(request: Request): Promise<DeviceRow> {
  const header = request.headers.get('authorization') || '';
  const match = /^Bearer\s+(sb_[A-Za-z0-9_-]+)$/.exec(header);
  if (!match) throw new HttpError(401, 'Token device tidak valid');
  const device = await getDeviceByTokenValue(match[1]);
  if (!device) throw new HttpError(401, 'Token device tidak valid');
  return device;
}

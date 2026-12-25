import { run } from './db';
import type { DeviceRow } from './device';
import { getDeviceState, type DeviceState } from './device-state';
import { endOfDayWib, getTodayTotal, startOfDayWib } from './transactions';

export interface UserAppState {
  server_time: number;
  device_id: string;
  device_name: string;
  owner_label: string | null;
  platform: string;
  today_total: number;
  daily_limit: number;
  currency: string;
  remaining: number;
  overage: number;
  percentage: number;
  locked: boolean;
  active_override: DeviceState['active_override'];
  day_start: number;
  day_end: number;
}

type DeviceIdentity = Pick<DeviceRow, 'id' | 'name' | 'owner_label' | 'platform'>;

export async function getUserAppState(device: DeviceIdentity, now: number): Promise<UserAppState> {
  const state = await getDeviceState(device.id, now);
  const todayTotal = await getTodayTotal(device.id, now);
  const dailyLimit = Number(state.limit.daily_limit);
  const hasOverride = Boolean(state.active_override);
  const locked = todayTotal >= dailyLimit && !hasOverride;
  const percentage = dailyLimit <= 0 ? 100 : Math.min(100, Math.round((todayTotal / dailyLimit) * 100));
  return {
    server_time: now,
    device_id: device.id,
    device_name: device.name,
    owner_label: device.owner_label,
    platform: device.platform,
    today_total: todayTotal,
    daily_limit: dailyLimit,
    currency: state.limit.currency,
    remaining: Math.max(0, dailyLimit - todayTotal),
    overage: Math.max(0, todayTotal - dailyLimit),
    percentage,
    locked,
    active_override: state.active_override,
    day_start: startOfDayWib(now),
    day_end: endOfDayWib(now),
  };
}

export async function syncWebDevice(device: DeviceIdentity, now: number): Promise<UserAppState> {
  const state = await getUserAppState(device, now);
  await run(
    `UPDATE devices SET locked = ?, today_total = ?, last_seen_at = ?, app_version = ?, updated_at = ?
     WHERE id = ?`,
    [state.locked ? 1 : 0, state.today_total, now, 'web', now, device.id],
  );
  return state;
}

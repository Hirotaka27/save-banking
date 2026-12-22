import { all, one } from './db';
import { parseTargets, type LimitRow, type OverrideRow, type TargetApp } from './device';

export interface DeviceState {
  limit: {
    daily_limit: number;
    currency: string;
    target_packages: TargetApp[];
    block_mode: string;
    grace_seconds: number;
  };
  active_override: {
    id: string;
    scope: string | null;
    expires_at: number | null;
    duration_minutes: number | null;
  } | null;
  latest_request: {
    id: string;
    reason: string;
    status: string;
    scope: string | null;
    duration_minutes: number | null;
    expires_at: number | null;
    decided_at: number | null;
    created_at: number;
  } | null;
}

export async function getDeviceState(deviceId: string, now: number): Promise<DeviceState> {
  const limit = await one<LimitRow>('SELECT * FROM limits WHERE device_id = ?', [deviceId]);
  const active = await one<OverrideRow>(
    `SELECT * FROM override_requests
     WHERE device_id = ? AND status = 'approved' AND consumed_at IS NULL
       AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY created_at DESC LIMIT 1`,
    [deviceId, now],
  );
  const latest = await one<OverrideRow>(
    'SELECT * FROM override_requests WHERE device_id = ? ORDER BY created_at DESC LIMIT 1',
    [deviceId],
  );
  return {
    limit: {
      daily_limit: Number(limit?.daily_limit ?? 50000),
      currency: limit?.currency ?? 'IDR',
      target_packages: parseTargets(limit?.target_packages),
      block_mode: limit?.block_mode ?? 'bounce',
      grace_seconds: Number(limit?.grace_seconds ?? 0),
    },
    active_override: active
      ? {
          id: active.id,
          scope: active.scope,
          expires_at: active.expires_at,
          duration_minutes: active.duration_minutes,
        }
      : null,
    latest_request: latest
      ? {
          id: latest.id,
          reason: latest.reason,
          status: latest.status,
          scope: latest.scope,
          duration_minutes: latest.duration_minutes,
          expires_at: latest.expires_at,
          decided_at: latest.decided_at,
          created_at: latest.created_at,
        }
      : null,
  };
}

export async function listDevices() {
  return all<{
    id: string;
    name: string;
    owner_label: string | null;
    platform: string;
    status: string;
    locked: number;
    last_seen_at: number | null;
    app_version: string | null;
    today_total: number | null;
    token_prefix: string | null;
    daily_limit: number | null;
    currency: string | null;
    block_mode: string | null;
    grace_seconds: number | null;
    pairing_expires_at: number | null;
  }>(
    `SELECT d.id, d.name, d.owner_label, d.platform, d.status, d.locked, d.last_seen_at,
            d.app_version, d.today_total, d.token_prefix, d.pairing_expires_at,
            l.daily_limit, l.currency, l.block_mode, l.grace_seconds
     FROM devices d LEFT JOIN limits l ON l.device_id = d.id
     ORDER BY d.created_at DESC`,
  );
}

import type { APIRoute } from 'astro';
import { parseTargets } from '../../../lib/device';
import { pairDevice } from '../../../lib/device-pairing';
import { apiError, clientIp, HttpError, json, logHash, readBody } from '../../../lib/http';
import { rateLimit } from '../../../lib/security';

export const POST: APIRoute = async ({ request }) => {
  try {
    const rl = await rateLimit(`pair:ip:${logHash(clientIp(request))}`, 20, 10 * 60_000, 10 * 60_000);
    if (!rl.allowed) throw new HttpError(429, 'Terlalu banyak percobaan pairing.');
    const body = await readBody(request);
    const paired = await pairDevice({
      code: body.code || '',
      name: body.name,
      platform: body.platform || 'android',
    });
    return json(
      {
        device_id: paired.device.id,
        device_token: paired.token,
        server_time: paired.now,
        config: {
          daily_limit: Number(paired.limit.daily_limit),
          currency: paired.limit.currency,
          target_packages: parseTargets(paired.limit.target_packages),
          block_mode: paired.limit.block_mode,
          grace_seconds: Number(paired.limit.grace_seconds),
        },
      },
      200,
    );
  } catch (err) {
    return apiError(err);
  }
};

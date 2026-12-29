import { redis } from './redis.js';

/**
 * Returns the YYYY-MM-DD date key in BRT (UTC-3), ensuring daily send limits
 * reset at midnight Brazil time instead of 21:00 BRT (UTC midnight).
 */
export function getBrtDateKey(now: Date = new Date()): string {
  const brt = new Date(now.getTime() - 3 * 3600 * 1000);
  return brt.toISOString().slice(0, 10);
}

export function instanceDailyKey(instanceId: string, now: Date = new Date()): string {
  return `instance_daily:${instanceId}:${getBrtDateKey(now)}`;
}

export async function getInstanceDailyCount(
  instanceId: string,
  now: Date = new Date(),
): Promise<number> {
  const key = instanceDailyKey(instanceId, now);
  const raw = await redis.get(key).catch(() => '0');
  return Math.max(0, Number(raw || '0') || 0);
}

export async function incrementInstanceDailyCount(
  instanceId: string,
  now: Date = new Date(),
): Promise<void> {
  const key = instanceDailyKey(instanceId, now);
  await redis.multi().incr(key).expire(key, 60 * 60 * 36).exec().catch(() => {});
}

export function canResumeFunnelExecution(status: string): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'paused' || s === 'failed';
}

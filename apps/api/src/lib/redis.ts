import { Redis } from 'ioredis';

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

redis.on('error', (err) => {
  console.error('[Redis] Connection error:', err.message);
});

/**
 * Creates a dedicated ioredis connection for BullMQ Workers/Queues so blocking
 * BRPOPLPUSH/BZPOPMIN commands never starve the shared application Redis client.
 */
export function createBullMqConnection(): Redis {
  const conn = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
  });
  conn.on('error', (err) => {
    console.error('[BullMQ Redis] Connection error:', err.message);
  });
  return conn;
}

import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { createBullMqConnection } from '../lib/redis.js';

const defaultJobOptions = {
  removeOnComplete: { count: 1000, age: 60 * 60 * 24 },
  removeOnFail: { count: 5000, age: 60 * 60 * 24 * 7 },
};

let sharedQueueConnection: Redis | null = null;
const instantiatedQueues: Queue[] = [];

function getQueueConnection(): Redis {
  if (!sharedQueueConnection) {
    sharedQueueConnection = createBullMqConnection();
  }
  return sharedQueueConnection;
}

/**
 * Lazily instantiates BullMQ Queue instances on first property access so
 * importing modules in pure unit tests never opens eager Redis sockets.
 */
function createLazyQueue(name: string): Queue {
  let instance: Queue | null = null;
  const getInstance = (): Queue => {
    if (!instance) {
      instance = new Queue(name, {
        connection: getQueueConnection() as never,
        defaultJobOptions,
      });
      instantiatedQueues.push(instance);
    }
    return instance;
  };

  return new Proxy({} as Queue, {
    get(_target, prop, receiver) {
      const q = getInstance();
      const value = Reflect.get(q, prop, receiver);
      return typeof value === 'function' ? value.bind(q) : value;
    },
  });
}

export async function closeQueues(): Promise<void> {
  await Promise.allSettled(instantiatedQueues.map((q) => q.close()));
  instantiatedQueues.length = 0;
  if (sharedQueueConnection) {
    await sharedQueueConnection.quit().catch(() => sharedQueueConnection?.disconnect());
    sharedQueueConnection = null;
  }
}

export const groupOpsQueue = createLazyQueue('group-ops');
export const schedulerQueue = createLazyQueue('scheduler');
export const blastQueue = createLazyQueue('blast-1x1');
export const funnelQueue = createLazyQueue('funnel-engine');

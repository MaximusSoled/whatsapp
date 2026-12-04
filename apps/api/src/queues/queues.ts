import { Queue } from 'bullmq';
import { redis } from '../lib/redis.js';

const connection = redis as never;

export const groupOpsQueue = new Queue('group-ops', { connection });
export const schedulerQueue = new Queue('scheduler', { connection });
export const blastQueue = new Queue('blast-1x1', { connection });
export const funnelQueue = new Queue('funnel-engine', { connection });

import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { instancesRoutes } from './modules/instances/instances.routes.js';
import { uazapiWebhookRoutes } from './modules/webhooks/uazapi.webhook.js';
import { evolutionWebhookRoutes } from './modules/webhooks/evolution.webhook.js';
import { checkoutWebhookRoutes } from './modules/webhooks/checkout.webhook.js';
import { redirectorRoutes } from './modules/redirector/redirector.routes.js';
import { campaignsRoutes } from './modules/campaigns/campaigns.routes.js';
import { schedulerRoutes } from './modules/scheduler/scheduler.routes.js';
import { broadcastsRoutes } from './modules/broadcasts/broadcasts.routes.js';
import { funnelsRoutes } from './modules/funnels/funnels.routes.js';
import { analyticsRoutes } from './modules/analytics/analytics.routes.js';
import { leadsRoutes } from './modules/leads/leads.routes.js';
import { uploadsRoutes } from './modules/uploads/uploads.routes.js';
import { externalRoutes } from './modules/external/external.routes.js';
import { followupsRoutes } from './modules/external/followups.routes.js';

const app = Fastify({
  logger: true,
  bodyLimit: 25 * 1024 * 1024,
});

await app.register(cors, {
  origin: process.env.WEB_URL || 'http://localhost:3000',
  credentials: true,
});

await app.register(cookie);

await app.register(jwt, {
  secret: process.env.JWT_SECRET || 'dev_secret_change_in_production',
  cookie: {
    cookieName: 'wa_token',
    signed: false,
  },
});

app.get('/health', async (_request, reply) => {
  let dbStatus = 'disconnected';
  let redisStatus = 'disconnected';

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch (err) {
    app.log.error({ err }, 'PostgreSQL healthcheck failed');
  }

  try {
    const pong = await redis.ping();
    if (pong === 'PONG') {
      redisStatus = 'connected';
    }
  } catch (err) {
    app.log.error({ err }, 'Redis healthcheck failed');
  }

  const healthy = dbStatus === 'connected' && redisStatus === 'connected';
  return reply.code(healthy ? 200 : 503).send({
    status: healthy ? 'ok' : 'degraded',
    db: dbStatus,
    redis: redisStatus,
    timestamp: new Date().toISOString(),
  });
});

await app.register(authRoutes);
await app.register(instancesRoutes);
await app.register(uazapiWebhookRoutes);
await app.register(evolutionWebhookRoutes);
await app.register(checkoutWebhookRoutes);
await app.register(redirectorRoutes);
await app.register(campaignsRoutes);
await app.register(schedulerRoutes);
await app.register(broadcastsRoutes);
await app.register(funnelsRoutes);
await app.register(analyticsRoutes);
await app.register(leadsRoutes);
await app.register(uploadsRoutes);
await app.register(externalRoutes);
await app.register(followupsRoutes);

const port = Number(process.env.PORT || 3333);

try {
  await app.listen({ port, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

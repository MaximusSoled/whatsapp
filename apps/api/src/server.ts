import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { validateRuntimeEnv } from './lib/env.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { closeQueues } from './queues/queues.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { instancesRoutes } from './modules/instances/instances.routes.js';
import { uazapiWebhookRoutes } from './modules/webhooks/uazapi.webhook.js';
import { evolutionWebhookRoutes } from './modules/webhooks/evolution.webhook.js';
import { metaWebhookRoutes } from './modules/webhooks/meta.webhook.js';
import { checkoutWebhookRoutes } from './modules/webhooks/checkout.webhook.js';
import { integrationsRoutes } from './modules/webhooks/integrations.routes.js';
import { redirectorRoutes } from './modules/redirector/redirector.routes.js';
import { campaignsRoutes } from './modules/campaigns/campaigns.routes.js';
import { surveyRoutes } from './modules/campaigns/survey.routes.js';
import { schedulerRoutes } from './modules/scheduler/scheduler.routes.js';
import { broadcastsRoutes } from './modules/broadcasts/broadcasts.routes.js';
import { funnelsRoutes } from './modules/funnels/funnels.routes.js';
import { analyticsRoutes } from './modules/analytics/analytics.routes.js';
import { leadsRoutes } from './modules/leads/leads.routes.js';
import { uploadsRoutes } from './modules/uploads/uploads.routes.js';
import { externalRoutes } from './modules/external/external.routes.js';
import { followupsRoutes } from './modules/external/followups.routes.js';
import { projectsRoutes } from './modules/projects/projects.routes.js';
import { tagsRoutes } from './modules/tags/tags.routes.js';
import { ensureDefaultProjectAndBackfill } from './modules/projects/project-context.js';

const env = validateRuntimeEnv();

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers["x-api-key"]',
        'req.headers["x-webhook-secret"]',
        'req.headers.cookie',
      ],
      censor: '[REDACTED]',
    },
  },
  trustProxy: env.trustProxy,
  bodyLimit: 1 * 1024 * 1024, // 1MB global default; media routes opt into 25MB explicitly
});

await app.register(helmet, {
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

await app.register(rateLimit, {
  max: 240,
  timeWindow: '1 minute',
  allowList: (req) => req.url === '/health',
});

await app.register(cors, {
  origin: env.corsOrigins.length === 1 ? env.corsOrigins[0] : env.corsOrigins,
  credentials: true,
});

await app.register(cookie);

await app.register(jwt, {
  secret: env.jwtSecret,
  cookie: {
    cookieName: 'wa_token',
    signed: false,
  },
});

app.setErrorHandler((err: unknown, request, reply) => {
  if (err instanceof ZodError) {
    return reply.code(400).send({
      error: 'Dados de entrada inválidos.',
      details: err.flatten(),
    });
  }

  if (err instanceof URIError) {
    return reply.code(400).send({ error: 'Parâmetro de URL malformado.' });
  }

  const fastifyErr = err as { statusCode?: number; code?: string; message?: string };

  if (fastifyErr?.code === 'P2025') {
    return reply.code(404).send({ error: 'Recurso não encontrado.' });
  }
  if (fastifyErr?.code === 'P2002') {
    return reply.code(409).send({ error: 'Registro duplicado.' });
  }
  if (fastifyErr?.code === 'P2003') {
    return reply.code(400).send({ error: 'Referência inválida.' });
  }
  if (fastifyErr?.code === 'P2023') {
    return reply.code(400).send({ error: 'Identificador inválido.' });
  }

  const statusCode =
    typeof fastifyErr?.statusCode === 'number' && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 600
      ? fastifyErr.statusCode
      : 500;

  if (statusCode >= 500) {
    request.log.error({ err }, 'Unhandled server error');
    return reply.code(statusCode).send({
      error: 'Erro interno no servidor.',
    });
  }

  return reply.code(statusCode).send({
    error: fastifyErr?.message || 'Requisição inválida.',
  });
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
await app.register(metaWebhookRoutes);
await app.register(checkoutWebhookRoutes);
await app.register(integrationsRoutes);
await app.register(redirectorRoutes);
await app.register(campaignsRoutes);
await app.register(surveyRoutes);
await app.register(schedulerRoutes);
await app.register(broadcastsRoutes);
await app.register(funnelsRoutes);
await app.register(analyticsRoutes);
await app.register(leadsRoutes);
await app.register(uploadsRoutes);
await app.register(externalRoutes);
await app.register(followupsRoutes);
await app.register(projectsRoutes);
await app.register(tagsRoutes);

let shuttingDown = false;
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Graceful shutdown initiated');
  try {
    await app.close();
  } catch (err) {
    app.log.error({ err }, 'Error closing Fastify server');
  }
  await Promise.allSettled([closeQueues(), prisma.$disconnect(), redis.quit()]);
  process.exit(0);
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));

try {
  await ensureDefaultProjectAndBackfill().catch((err) => {
    app.log.warn({ err }, 'Project bootstrap deferred (table may still be migrating)');
  });
  await app.listen({ port: env.port, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

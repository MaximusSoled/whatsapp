import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.guard.js';
import {
  buildSimulatedCheckoutPayload,
  resolvePlatformId,
} from './checkout-platforms.js';
import { processCheckoutEvent } from './checkout.webhook.js';
import { resolveRequestProject } from '../projects/project-context.js';
import {
  listIntegrations,
  listWebhookLogs,
  updateIntegrationConfig,
} from './integrations.service.js';

const updateIntegrationSchema = z.object({
  enabled: z.boolean().optional(),
  secret: z.string().max(256).optional(),
});

const simulateEventSchema = z.object({
  eventType: z.enum([
    'abandoned_cart',
    'pix_pending',
    'boleto_pending',
    'purchase_approved',
    'purchase_refunded',
    'subscription_canceled',
  ]),
  phone: z.string().min(8).max(32),
  name: z.string().max(120).optional(),
  email: z.string().email().max(254).optional().or(z.literal('')),
  productName: z.string().max(120).optional(),
  amountReais: z.number().positive().max(1_000_000).optional(),
  triggerFunnels: z.boolean().default(false),
});

function resolveApiBaseUrl(request: { protocol: string; host: string; headers: Record<string, string | string[] | undefined> }): string {
  const envUrl = (process.env.API_PUBLIC_URL || process.env.PUBLIC_API_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const forwardedProto = request.headers['x-forwarded-proto'];
  const proto = typeof forwardedProto === 'string' && forwardedProto ? forwardedProto.split(',')[0].trim() : request.protocol;
  const host = request.host;
  return `${proto}://${host}`;
}

export async function integrationsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/integrations', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const apiBaseUrl = resolveApiBaseUrl(request);
    const data = await listIntegrations(apiBaseUrl, undefined, project.isDefault ? null : project.id);
    return { ...data, apiBaseUrl };
  });

  app.get('/api/integrations/logs', async (request) => {
    const query = (request.query || {}) as { provider?: string; limit?: string };
    const rawLimit = Number(query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 60) : 50;
    const logs = await listWebhookLogs(query.provider || undefined, limit);
    return { logs };
  });

  app.patch('/api/integrations/:provider', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { provider } = request.params as { provider: string };
    const parsed = updateIntegrationSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', details: parsed.error.flatten() });
    }

    const providerId = resolvePlatformId(provider);
    await updateIntegrationConfig(providerId, parsed.data);

    const apiBaseUrl = resolveApiBaseUrl(request);
    const { platforms } = await listIntegrations(apiBaseUrl, undefined, project.isDefault ? null : project.id);
    const updated = platforms.find((p) => p.id === providerId);
    return { platform: updated };
  });

  app.post('/api/integrations/:provider/test', async (request, reply) => {
    const { provider } = request.params as { provider: string };
    const parsed = simulateEventSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Verifique os dados da simulação (telefone válido obrigatório).',
        details: parsed.error.flatten(),
      });
    }

    const providerId = resolvePlatformId(provider);
    const body = buildSimulatedCheckoutPayload(providerId, {
      eventType: parsed.data.eventType,
      phone: parsed.data.phone,
      name: parsed.data.name,
      email: parsed.data.email || undefined,
      productName: parsed.data.productName,
      amountReais: parsed.data.amountReais,
    });

    const result = await processCheckoutEvent({
      provider: providerId,
      body,
      triggerFunnels: parsed.data.triggerFunnels,
      isSimulation: true,
    });

    return { ok: true, result };
  });
}

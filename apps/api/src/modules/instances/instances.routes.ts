import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { getProvider } from '../../providers/provider.factory.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { authenticate } from '../auth/auth.guard.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import { resolveRequestProject } from '../projects/project-context.js';

const createInstanceSchema = z.object({
  name: z.string().min(2).max(80),
  provider: z.enum(['evolution', 'uazapi', 'meta_cloud']).default('evolution'),
  apiToken: z.string().optional(),
  dailyLimit: z.number().int().min(1).max(10000).default(300),
});

const connectSchema = z.object({
  phone: z.string().optional(),
});

export async function instancesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/instances', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const instances = await prisma.instance.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        provider: true,
        externalId: true,
        phoneNumber: true,
        status: true,
        dailyLimit: true,
        lastSeenAt: true,
        createdAt: true,
      },
    });
    return { instances };
  });

  app.get('/api/instances/debug/polls', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const projectInstances = await prisma.instance.findMany({
      where: { projectId: project.id },
      select: { apiToken: true },
    });
    const allowedTokens = new Set(projectInstances.map((i) => i.apiToken));

    const { redis } = await import('../../lib/redis.js');
    const raw = await redis.lrange('debug:evolution:poll_events', 0, 49).catch(() => [] as string[]);
    const events = raw
      .map((item) => {
        try {
          return JSON.parse(item) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter((ev): ev is Record<string, unknown> => {
        if (!ev) return false;
        const inst = typeof ev.instance === 'string' ? ev.instance : '';
        return Boolean(inst && allowedTokens.has(inst));
      })
      .slice(0, 20);
    return { count: events.length, events };
  });

  app.post('/api/instances', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = createInstanceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const { name, provider, apiToken, dailyLimit } = parsed.data;
    let resolvedToken = apiToken?.trim() || '';
    let externalId: string | undefined;

    if ((provider === 'uazapi' || provider === 'evolution') && !resolvedToken) {
      try {
        const created = await getProvider(provider).createInstance(name);
        resolvedToken = created.token;
        externalId = created.externalId;
      } catch (err) {
        return reply.code(502).send({
          error:
            err instanceof Error
              ? err.message
              : `Falha ao criar instância no provedor ${provider}`,
        });
      }
    }

    if (!resolvedToken) {
      return reply.code(400).send({
        error: 'Informe o token da instância ou configure EVOLUTION_BASE_URL / UAZAPI_ADMIN_TOKEN',
      });
    }

    const instance = await prisma.instance.create({
      data: {
        projectId: project.id,
        name,
        provider,
        externalId,
        apiToken: resolvedToken,
        dailyLimit,
        status: 'disconnected',
      },
      select: {
        id: true,
        name: true,
        provider: true,
        externalId: true,
        phoneNumber: true,
        status: true,
        dailyLimit: true,
        createdAt: true,
      },
    });

    return reply.code(201).send({ instance });
  });

  app.post('/api/instances/:id/connect', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = connectSchema.safeParse(request.body ?? {});
    const phone = parsed.success ? parsed.data.phone : undefined;

    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    if (instance.provider === 'meta_cloud') {
      return reply.code(400).send({ error: 'QR Code disponível apenas para Evolution API ou Uazapi' });
    }

    try {
      const result = await getProvider(instance.provider).connect(instance.apiToken, phone);
      await prisma.instance.update({
        where: { id },
        data: {
          status: result.status,
          lastSeenAt: result.status === 'connected' ? new Date() : undefined,
        },
      });
      return result;
    } catch (err) {
      request.log.error({ err, instanceId: id, provider: instance.provider }, 'Failed to connect instance');
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao conectar instância',
      });
    }
  });

  app.post('/api/instances/:id/sync-webhook', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }
    if (instance.provider !== 'evolution') {
      return reply.code(400).send({ error: 'Sincronização de webhook disponível apenas para Evolution API' });
    }
    try {
      const { EvolutionProvider } = await import('../../providers/evolution.provider.js');
      const result = await new EvolutionProvider().syncWebhook(instance.apiToken);
      return { ok: true, events: result.events };
    } catch (err) {
      request.log.error({ err, instanceId: id }, 'Failed to sync Evolution webhook');
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao sincronizar webhook',
      });
    }
  });

  app.get('/api/instances/:id/status', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    if (instance.provider === 'meta_cloud') {
      return { status: instance.status, phoneNumber: instance.phoneNumber };
    }

    try {
      const result = await getProvider(instance.provider).getStatus(instance.apiToken);
      await prisma.instance.update({
        where: { id },
        data: {
          status: result.status,
          phoneNumber: result.phoneNumber ?? instance.phoneNumber,
          lastSeenAt: result.status === 'connected' ? new Date() : instance.lastSeenAt,
        },
      });
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao consultar status da instância',
      });
    }
  });

  app.delete('/api/instances/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findFirst({
      where: { id, projectId: project.id },
      include: { campaigns: { select: { redirectLinks: { select: { slug: true } } } } },
    });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    const slugs = instance.campaigns.flatMap((c) => c.redirectLinks.map((l) => l.slug));
    await prisma.instance.delete({ where: { id } });
    await Promise.all(slugs.map((slug) => refreshRedirectCache(slug).catch(() => {})));
    return { ok: true };
  });

  app.get('/api/instances/:id/groups', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    const provider = getProvider(instance.provider);
    if (!(provider instanceof EvolutionProvider)) {
      return reply.code(400).send({ error: 'Listagem de grupos disponível para Evolution API v2' });
    }

    try {
      const groups = await provider.fetchAllGroups(instance.apiToken);
      return { groups };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao buscar grupos no WhatsApp',
      });
    }
  });

  app.get('/api/instances/:id/contacts', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    const provider = getProvider(instance.provider);
    if (!(provider instanceof EvolutionProvider)) {
      return reply.code(400).send({ error: 'Importação de contatos disponível para Evolution API v2' });
    }

    try {
      const contacts = await provider.fetchContacts(instance.apiToken);
      return { contacts };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao buscar contatos no WhatsApp',
      });
    }
  });

  app.get('/api/instances/:id/groups/:groupJid/participants', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id, groupJid } = request.params as { id: string; groupJid: string };
    const instance = await prisma.instance.findFirst({ where: { id, projectId: project.id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    let decodedJid: string;
    try {
      decodedJid = decodeURIComponent(groupJid);
    } catch {
      return reply.code(400).send({ error: 'groupJid malformado' });
    }

    try {
      const phones = await getProvider(instance.provider).getGroupParticipants(
        instance.apiToken,
        decodedJid,
      );
      return { phones };
    } catch (err) {
      request.log.error({ err, instanceId: id }, 'Failed to fetch group participants');
      return reply.code(502).send({
        error: 'Erro ao buscar participantes do grupo',
      });
    }
  });
}

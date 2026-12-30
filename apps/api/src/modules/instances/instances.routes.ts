import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { fetchWithTimeout } from '../../lib/http.js';
import { prisma } from '../../lib/prisma.js';
import { getProvider } from '../../providers/provider.factory.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { encodeMetaCredentials } from '../../providers/meta-cloud.provider.js';
import { authenticate } from '../auth/auth.guard.js';
import { refreshRedirectCache } from '../redirector/redirector.service.js';
import { resolveRequestProject } from '../projects/project-context.js';
import { getInstanceDailyCount } from '../../lib/daily-limit.js';
import { classifyInstanceHealth } from '../campaigns/campaign-growth.js';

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

  app.get('/api/instances/health', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const since24h = new Date(Date.now() - 24 * 3600 * 1000);
    const [instances, campaigns, funnels, broadcastGroups, scheduledActions24h] = await Promise.all([
      prisma.instance.findMany({
        where: { projectId: project.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          provider: true,
          phoneNumber: true,
          status: true,
          dailyLimit: true,
          lastSeenAt: true,
        },
      }),
      prisma.campaign.findMany({
        where: { projectId: project.id, status: { not: 'finished' } },
        select: {
          id: true,
          name: true,
          status: true,
          instanceId: true,
          autoProvisionConfig: true,
        },
      }),
      prisma.funnel.findMany({
        where: { projectId: project.id, active: true, instanceId: { not: null } },
        select: { id: true, instanceId: true },
      }),
      prisma.broadcastItem.groupBy({
        by: ['instanceId', 'status'],
        where: {
          instanceId: { not: null },
          broadcast: { projectId: project.id },
          createdAt: { gte: since24h },
          status: { in: ['sent', 'failed'] },
        },
        _count: { _all: true },
      }),
      prisma.scheduledAction.findMany({
        where: {
          campaign: { projectId: project.id },
          executedAt: { gte: since24h },
          status: { in: ['done', 'failed'] },
        },
        select: {
          status: true,
          campaign: { select: { instanceId: true } },
        },
      }),
    ]);

    const dailyCounts = await Promise.all(
      instances.map(async (inst) => [inst.id, await getInstanceDailyCount(inst.id)] as const),
    );
    const dailyMap = new Map<string, number>(dailyCounts);

    const bSent = new Map<string, number>();
    const bFail = new Map<string, number>();
    for (const row of broadcastGroups) {
      if (!row.instanceId) continue;
      if (row.status === 'sent') bSent.set(row.instanceId, (bSent.get(row.instanceId) || 0) + row._count._all);
      if (row.status === 'failed') bFail.set(row.instanceId, (bFail.get(row.instanceId) || 0) + row._count._all);
    }

    const sDone = new Map<string, number>();
    const sFail = new Map<string, number>();
    for (const sa of scheduledActions24h) {
      const iid = sa.campaign.instanceId;
      if (!iid) continue;
      if (sa.status === 'done') sDone.set(iid, (sDone.get(iid) || 0) + 1);
      if (sa.status === 'failed') sFail.set(iid, (sFail.get(iid) || 0) + 1);
    }

    const items = instances.map((inst) => {
      const dailyUsed = dailyMap.get(inst.id) || 0;
      const sent24h = (bSent.get(inst.id) || 0) + (sDone.get(inst.id) || 0);
      const failed24h = (bFail.get(inst.id) || 0) + (sFail.get(inst.id) || 0);
      const { dailyPct, errorRate24h, healthStatus } = classifyInstanceHealth({
        status: inst.status,
        dailyUsed,
        dailyLimit: inst.dailyLimit,
        sent24h,
        failed24h,
      });

      const dependentCampaigns = campaigns
        .map((c) => {
          const isPrimary = c.instanceId === inst.id;
          const cfg =
            c.autoProvisionConfig && typeof c.autoProvisionConfig === 'object' && !Array.isArray(c.autoProvisionConfig)
              ? (c.autoProvisionConfig as Record<string, unknown>)
              : {};
          const backups = Array.isArray(cfg.backupInstanceIds)
            ? cfg.backupInstanceIds.filter((x): x is string => typeof x === 'string')
            : [];
          const isBackup = !isPrimary && backups.includes(inst.id);
          if (!isPrimary && !isBackup) return null;
          return {
            id: c.id,
            name: c.name,
            status: c.status,
            role: isPrimary ? ('primary' as const) : ('backup' as const),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const dependentFunnels = funnels.filter((f) => f.instanceId === inst.id).length;

      return {
        id: inst.id,
        name: inst.name,
        provider: inst.provider,
        phoneNumber: inst.phoneNumber,
        status: inst.status,
        lastSeenAt: inst.lastSeenAt,
        dailyUsed,
        dailyLimit: inst.dailyLimit,
        dailyPct,
        sent24h,
        failed24h,
        errorRate24h,
        healthStatus,
        dependentCampaigns,
        dependentFunnels,
      };
    });

    return {
      summary: {
        total: items.length,
        healthy: items.filter((i) => i.healthStatus === 'healthy').length,
        warning: items.filter((i) => i.healthStatus === 'warning').length,
        critical: items.filter((i) => i.healthStatus === 'critical').length,
        totalSentToday: items.reduce((acc, i) => acc + i.dailyUsed, 0),
        totalFailed24h: items.reduce((acc, i) => acc + i.failed24h, 0),
      },
      instances: items,
    };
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

  app.get('/api/instances/meta/config', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const appId = (process.env.META_APP_ID || '1212423138010150').trim();
    const configId = (process.env.META_CONFIG_ID || '2206147639997727').trim();
    const configured = Boolean((process.env.META_APP_SECRET || '').trim());

    return { appId, configId, configured };
  });

  app.post('/api/instances/meta/embedded-signup', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const schema = z.object({
      code: z.string().min(4),
      wabaId: z.string().optional(),
      phoneNumberId: z.string().optional(),
      name: z.string().min(2).max(80).optional(),
      dailyLimit: z.number().int().min(1).max(10000).default(300),
    });

    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const appId = (process.env.META_APP_ID || '1212423138010150').trim();
    const appSecret = (process.env.META_APP_SECRET || '').trim();
    const apiVersion = (process.env.META_API_VERSION || 'v21.0').trim();

    if (!appSecret) {
      return reply.code(400).send({
        error: 'Chave secreta do app da Meta (META_APP_SECRET) ainda não configurada no servidor.',
      });
    }

    const { code, dailyLimit } = parsed.data;
    let wabaId = (parsed.data.wabaId || '').trim();
    let phoneNumberId = (parsed.data.phoneNumberId || '').trim();

    // 1. Exchange OAuth code for permanent System User Access Token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      code,
    });
    const tokenRes = await fetchWithTimeout(
      `https://graph.facebook.com/${apiVersion}/oauth/access_token?${tokenParams.toString()}`,
      {},
      20_000,
    );
    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: { message?: string };
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      return reply.code(502).send({
        error:
          tokenData.error?.message ||
          'Não foi possível concluir a autorização com a Meta. Tente novamente.',
      });
    }

    const accessToken = tokenData.access_token.trim();

    // 2. Discover WABA ID from debug_token if not provided by session info listener
    if (!wabaId) {
      const debugParams = new URLSearchParams({
        input_token: accessToken,
        access_token: `${appId}|${appSecret}`,
      });
      const debugRes = await fetchWithTimeout(
        `https://graph.facebook.com/${apiVersion}/debug_token?${debugParams.toString()}`,
        {},
        15_000,
      );
      const debugData = (await debugRes.json().catch(() => ({}))) as {
        data?: {
          granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
        };
      };
      const wabaScope = debugData.data?.granular_scopes?.find(
        (s) =>
          s.scope === 'whatsapp_business_management' || s.scope === 'whatsapp_business_messaging',
      );
      wabaId = wabaScope?.target_ids?.[0]?.trim() || '';
    }

    if (!wabaId) {
      return reply.code(400).send({
        error: 'Nenhuma conta do WhatsApp Business foi selecionada na autorização da Meta.',
      });
    }

    // 3. Subscribe app to WABA webhooks
    await fetchWithTimeout(
      `https://graph.facebook.com/${apiVersion}/${wabaId}/subscribed_apps`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      15_000,
    ).catch((err) => {
      request.log.warn({ err, wabaId }, 'Failed to auto-subscribe Meta WABA webhooks');
    });

    // 4. Fetch phone numbers in the WABA to resolve display_phone_number & verified_name
    const phonesRes = await fetchWithTimeout(
      `https://graph.facebook.com/${apiVersion}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      15_000,
    );
    const phonesData = (await phonesRes.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; display_phone_number?: string; verified_name?: string }>;
    };

    const matchedPhone =
      phonesData.data?.find((p) => p.id === phoneNumberId) || phonesData.data?.[0];

    if (!phoneNumberId && matchedPhone?.id) {
      phoneNumberId = matchedPhone.id;
    }

    if (!phoneNumberId) {
      return reply.code(400).send({
        error: 'Nenhum número de telefone encontrado na conta do WhatsApp selecionada.',
      });
    }

    const cleanPhone = matchedPhone?.display_phone_number
      ? matchedPhone.display_phone_number.replace(/\D/g, '')
      : undefined;
    const resolvedName =
      parsed.data.name?.trim() ||
      matchedPhone?.verified_name?.trim() ||
      (cleanPhone ? `WhatsApp Oficial ${cleanPhone.slice(-4)}` : 'WhatsApp Oficial');

    const encodedToken = encodeMetaCredentials({
      accessToken,
      phoneNumberId,
      wabaId,
    });

    const existing = await prisma.instance.findFirst({
      where: {
        projectId: project.id,
        provider: 'meta_cloud',
        externalId: phoneNumberId,
      },
    });

    const selectFields = {
      id: true,
      name: true,
      provider: true,
      externalId: true,
      phoneNumber: true,
      status: true,
      dailyLimit: true,
      createdAt: true,
    };

    const instance = existing
      ? await prisma.instance.update({
          where: { id: existing.id },
          data: {
            name: resolvedName,
            phoneNumber: cleanPhone ?? existing.phoneNumber,
            apiToken: encodedToken,
            status: 'connected',
            lastSeenAt: new Date(),
          },
          select: selectFields,
        })
      : await prisma.instance.create({
          data: {
            projectId: project.id,
            name: resolvedName,
            provider: 'meta_cloud',
            externalId: phoneNumberId,
            phoneNumber: cleanPhone,
            apiToken: encodedToken,
            dailyLimit,
            status: 'connected',
            lastSeenAt: new Date(),
          },
          select: selectFields,
        });

    return reply.code(existing ? 200 : 201).send({ instance });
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

    if (instance.provider === 'meta_cloud' && !instance.externalId) {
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

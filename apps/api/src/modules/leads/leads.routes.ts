import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { startFunnelExecution, triggerFunnelsByEvent } from '../funnels/funnel-engine.js';
import { extractTrackingParams, trackLeadEvent } from './tracking.service.js';
import { resolveRequestProject } from '../projects/project-context.js';

const PUBLIC_TRACK_EVENT_TYPES = [
  'page_view',
  'view_content',
  'scroll_depth',
  'cta_click',
  'video_play',
  'video_progress',
  'form_start',
  'form_submit',
  'checkout_click',
  'custom_pixel',
] as const;

const trackEventSchema = z
  .object({
    phone: z.string().max(32).optional(),
    email: z.string().email().max(254).optional().or(z.literal('')),
    name: z.string().max(120).optional(),
    sessionId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{8,64}$/)
      .optional(),
    eventType: z.enum(PUBLIC_TRACK_EVENT_TYPES).default('page_view'),
    title: z.string().max(200).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const CRM_STAGE_LABELS: Record<string, string> = {
  new: 'Novo Lead',
  qualified: 'Qualificado',
  in_funnel: 'Em Funil 1x1',
  pending_pay: 'PIX / Boleto',
  abandoned: 'Carrinho Abandonado',
  buyer: 'Comprador',
  lost: 'Perdido',
};

const crmStageEnum = z.enum(['new', 'qualified', 'in_funnel', 'pending_pay', 'abandoned', 'buyer', 'lost']);

const updateLeadSchema = z.object({
  name: z.string().max(120).nullable().optional(),
  email: z.string().email().max(254).or(z.literal('')).nullable().optional(),
  origin: z.string().max(80).optional(),
  tags: z.array(z.string().max(60)).max(50).optional(),
  customFields: z.record(z.string(), z.unknown()).optional(),
  stage: crmStageEnum.optional(),
});

const createNoteSchema = z.object({
  text: z.string().trim().min(1, 'Texto da nota é obrigatório').max(1000),
});

export async function leadsRoutes(app: FastifyInstance) {
  // Public Pixel / Landing Page tracking endpoint (rate-limited & size-capped)
  app.post(
    '/api/track/event',
    {
      bodyLimit: 16 * 1024,
      config: {
        rateLimit: {
          max: 45,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = trackEventSchema.safeParse(request.body || {});
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Payload de evento inválido' });
      }

      const body = parsed.data;
      const metadataStr = body.metadata ? JSON.stringify(body.metadata) : '';
      if (metadataStr.length > 8192) {
        return reply.code(400).send({ error: 'Metadata excede o limite de 8KB' });
      }

      const tracking = extractTrackingParams(body as Record<string, unknown>, request.headers, request.ip);
      const eventType = body.eventType || 'page_view';
      const title = body.title?.trim() || `Evento: ${eventType}`;

      const ev = await trackLeadEvent({
        phone: body.phone,
        email: body.email || undefined,
        name: body.name,
        sessionId: body.sessionId,
        eventType,
        title,
        origin: tracking.utmSource ? 'landing_page' : 'pixel',
        tracking,
        url: tracking.landingUrl,
        metadata: body.metadata,
      });

      return reply.code(201).send({ ok: true, eventId: ev.id, contactId: ev.contactId });
    },
  );

  // Protected CRM / Lead 360 endpoints
  app.get('/api/leads', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const query = request.query as {
      q?: string;
      utmSource?: string;
      origin?: string;
      tag?: string;
      temperature?: string;
      survey?: string;
      minScore?: string;
      sort?: string;
      limit?: string;
    };

    const andConditions: Prisma.ContactWhereInput[] = [{ projectId: project.id }];
    if (query.q && query.q.trim()) {
      const term = query.q.trim().slice(0, 120);
      andConditions.push({
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { phone: { contains: term } },
          { email: { contains: term, mode: 'insensitive' } },
          { utmCampaign: { contains: term, mode: 'insensitive' } },
        ],
      });
    }
    if (query.utmSource) andConditions.push({ utmSource: query.utmSource });
    if (query.origin) andConditions.push({ origin: query.origin });
    if (query.tag) andConditions.push({ tags: { has: query.tag } });
    if (query.survey === 'completed') andConditions.push({ tags: { has: 'respondeu-pesquisa' } });

    if (query.temperature === 'hot' || query.temperature === 'warm' || query.temperature === 'cold') {
      const tagMap = { hot: 'lead-quente', warm: 'lead-morno', cold: 'lead-frio' } as const;
      andConditions.push({
        OR: [
          { tags: { has: tagMap[query.temperature] } },
          { customFields: { path: ['leadTemperature'], equals: query.temperature } },
        ],
      });
    }

    const minScoreNum = Number(query.minScore);
    if (Number.isFinite(minScoreNum) && minScoreNum > 0) {
      andConditions.push({ leadScore: { gte: Math.floor(minScoreNum) } });
    }

    const where: Prisma.ContactWhereInput = { AND: andConditions };

    const orderBy: Prisma.ContactOrderByWithRelationInput[] =
      query.sort === 'score'
        ? [{ leadScore: 'desc' }, { lastEventAt: 'desc' }, { updatedAt: 'desc' }]
        : [{ lastEventAt: 'desc' }, { updatedAt: 'desc' }];

    const rawLimit = Number(query.limit);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 1000) : 100;

    const [
      leads,
      totalLeads,
      trackedUtmCount,
      buyersCount,
      surveyCompletedCount,
      hotLeadsCount,
      ltvAgg,
      sourcesRaw,
    ] = await Promise.all([
      prisma.contact.findMany({
        where,
        orderBy,
        take,
        include: {
          _count: { select: { events: true, funnelExecutions: true } },
        },
      }),
      prisma.contact.count({ where: { projectId: project.id } }),
      prisma.contact.count({
        where: {
          projectId: project.id,
          OR: [{ utmSource: { not: null } }, { fbclid: { not: null } }, { gclid: { not: null } }],
        },
      }),
      prisma.contact.count({ where: { projectId: project.id, ltvCents: { gt: 0 } } }),
      prisma.contact.count({ where: { projectId: project.id, tags: { has: 'respondeu-pesquisa' } } }),
      prisma.contact.count({
        where: {
          projectId: project.id,
          OR: [
            { tags: { has: 'lead-quente' } },
            { customFields: { path: ['leadTemperature'], equals: 'hot' } },
          ],
        },
      }),
      prisma.contact.aggregate({
        where: { projectId: project.id },
        _sum: { ltvCents: true },
      }),
      prisma.contact.findMany({
        where: { projectId: project.id, utmSource: { not: null } },
        select: { utmSource: true },
        distinct: ['utmSource'],
        take: 30,
      }),
    ]);

    return {
      leads,
      summary: {
        totalLeads,
        trackedUtmCount,
        buyersCount,
        surveyCompletedCount,
        hotLeadsCount,
        totalLtvCents: ltvAgg._sum.ltvCents || 0,
      },
      utmSources: sourcesRaw.map((s) => s.utmSource).filter(Boolean),
    };
  });

  const createLeadSchema = z.object({
    name: z.string().trim().min(1, 'Informe o nome do lead.').max(120),
    phone: z
      .string()
      .trim()
      .min(10, 'Informe um WhatsApp válido com DDI/DDD.')
      .max(32),
    email: z.string().trim().email('E-mail inválido.').max(254).optional().or(z.literal('')),
    stage: crmStageEnum.optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    note: z.string().trim().max(1000).optional(),
  });

  app.post('/api/leads', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = createLeadSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const digits = parsed.data.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      return reply.code(400).send({ error: 'Informe um número de WhatsApp válido (10 a 15 dígitos).' });
    }
    const normalizedPhone = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;

    const existing = await prisma.contact.findUnique({
      where: { phone: normalizedPhone },
      select: { id: true, projectId: true },
    });
    if (existing) {
      if (existing.projectId === project.id) {
        return reply.code(409).send({
          error: 'Já existe um lead cadastrado com este WhatsApp neste cliente.',
          existingLeadId: existing.id,
        });
      }
      return reply.code(409).send({
        error: 'Este WhatsApp já está cadastrado em outro cliente/projeto da sua conta.',
      });
    }

    const stage = parsed.data.stage || 'new';
    const cleanTags = Array.from(
      new Set((parsed.data.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean)),
    );

    const lead = await prisma.contact.create({
      data: {
        projectId: project.id,
        name: parsed.data.name,
        phone: normalizedPhone,
        email: parsed.data.email || null,
        origin: 'manual',
        tags: cleanTags,
        customFields: { crmStage: stage },
        lastEventAt: new Date(),
      },
      include: {
        _count: { select: { events: true, funnelExecutions: true } },
      },
    });

    await prisma.leadEvent.create({
      data: {
        contactId: lead.id,
        eventType: 'manual_create',
        title: `Lead adicionado manualmente na etapa ${CRM_STAGE_LABELS[stage] || stage}`,
        metadata: { source: 'crm_manual', note: parsed.data.note || null },
      },
    });

    return reply.code(201).send({ lead });
  });

  app.get('/api/leads/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };

    const lead = await prisma.contact.findFirst({
      where: { id, projectId: project.id },
      include: {
        events: {
          orderBy: { createdAt: 'desc' },
          take: 200,
        },
        funnelExecutions: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { funnel: { select: { id: true, name: true } } },
        },
        broadcastItems: {
          orderBy: { createdAt: 'desc' },
          take: 30,
          include: { broadcast: { select: { id: true, name: true } } },
        },
      },
    });

    if (!lead) {
      return reply.code(404).send({ error: 'Lead não encontrado' });
    }

    const funnels = await prisma.funnel.findMany({
      where: { active: true, projectId: project.id },
      select: { id: true, name: true },
      orderBy: { updatedAt: 'desc' },
    });

    return { lead, availableFunnels: funnels };
  });

  app.patch('/api/leads/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = updateLeadSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const body = parsed.data;

    const existing = await prisma.contact.findFirst({
      where: { id, projectId: project.id },
      include: { _count: { select: { funnelExecutions: true } } },
    });
    if (!existing) return reply.code(404).send({ error: 'Lead não encontrado' });

    const existingCustomFields =
      existing.customFields && typeof existing.customFields === 'object' && !Array.isArray(existing.customFields)
        ? (existing.customFields as Record<string, unknown>)
        : {};

    const inferredPrevStage = (() => {
      if (typeof existingCustomFields.crmStage === 'string') return existingCustomFields.crmStage;
      const orig = (existing.origin || '').toLowerCase();
      const tagsStr = existing.tags.join(' ').toLowerCase();
      if (existing.ltvCents > 0 || tagsStr.includes('comprador') || orig.includes('approved')) return 'buyer';
      if (orig.includes('abandoned') || tagsStr.includes('carrinho')) return 'abandoned';
      if (orig.includes('pix') || orig.includes('boleto') || tagsStr.includes('pix')) return 'pending_pay';
      if (existing._count.funnelExecutions > 0) return 'in_funnel';
      return 'new';
    })();

    const nextCustomFields: Record<string, unknown> | undefined =
      body.customFields !== undefined || body.stage !== undefined
        ? {
            ...existingCustomFields,
            ...(body.customFields || {}),
            ...(body.stage !== undefined ? { crmStage: body.stage } : {}),
          }
        : undefined;

    const lead = await prisma.contact.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.email !== undefined ? { email: body.email || null } : {}),
        ...(body.origin !== undefined ? { origin: body.origin } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(nextCustomFields !== undefined
          ? { customFields: nextCustomFields as Prisma.InputJsonValue }
          : {}),
      },
      include: {
        _count: { select: { events: true, funnelExecutions: true } },
      },
    });

    if (body.stage !== undefined && inferredPrevStage !== body.stage) {
      await trackLeadEvent({
        contactId: id,
        eventType: 'stage_changed',
        title: `Movido no Kanban para ${CRM_STAGE_LABELS[body.stage] || body.stage}`,
        origin: 'crm_kanban',
        metadata: {
          fromStage: inferredPrevStage,
          toStage: body.stage,
        },
      }).catch(() => {});
      await triggerFunnelsByEvent('stage_changed', id, body.stage).catch(() => {});
    }

    if (body.tags !== undefined) {
      const addedTags = body.tags.filter(
        (tag) => !existing.tags.some((prev) => prev.toLowerCase() === tag.toLowerCase()),
      );
      for (const addedTag of addedTags) {
        await trackLeadEvent({
          contactId: id,
          eventType: 'tag_added',
          title: `Tag adicionada: ${addedTag}`,
          origin: 'crm_manual',
          metadata: { tag: addedTag },
        }).catch(() => {});
        await triggerFunnelsByEvent('tag_added', id, addedTag).catch(() => {});
      }
    }

    return { lead };
  });

  app.post('/api/leads/:id/notes', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = createNoteSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Texto da nota é obrigatório' });
    }

    const existing = await prisma.contact.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Lead não encontrado' });

    const event = await trackLeadEvent({
      contactId: id,
      eventType: 'note_added',
      title: parsed.data.text,
      origin: 'crm_manual',
    });

    return reply.code(201).send({ event });
  });

  app.post('/api/leads/:id/trigger-funnel', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const { funnelId } = (request.body || {}) as { funnelId?: string };

    if (!funnelId) {
      return reply.code(400).send({ error: 'funnelId é obrigatório' });
    }

    const lead = await prisma.contact.findFirst({ where: { id, projectId: project.id } });
    if (!lead) return reply.code(404).send({ error: 'Lead não encontrado' });

    const funnel = await prisma.funnel.findFirst({ where: { id: funnelId, projectId: project.id } });
    if (!funnel) return reply.code(404).send({ error: 'Funil não encontrado' });

    await startFunnelExecution(funnelId, id);
    await trackLeadEvent({
      contactId: id,
      eventType: 'funnel_started',
      title: `Funil iniciado manualmente: ${funnel.name}`,
      metadata: { funnelId, funnelName: funnel.name },
    });

    return { ok: true };
  });

  app.delete('/api/leads/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.contact.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Lead não encontrado' });

    await prisma.contact.delete({ where: { id } });
    return { ok: true };
  });
}

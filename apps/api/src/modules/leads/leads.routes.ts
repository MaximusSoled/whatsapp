import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { startFunnelExecution } from '../funnels/funnel-engine.js';
import { extractTrackingParams, trackLeadEvent } from './tracking.service.js';

export async function leadsRoutes(app: FastifyInstance) {
  // Public Pixel / Landing Page tracking endpoint
  app.post('/api/track/event', async (request, reply) => {
    const body = (request.body || {}) as Record<string, unknown>;
    const tracking = extractTrackingParams(body, request.headers, request.ip);

    const phone = typeof body.phone === 'string' ? body.phone : undefined;
    const email = typeof body.email === 'string' ? body.email : undefined;
    const name = typeof body.name === 'string' ? body.name : undefined;
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : undefined;
    const eventType = typeof body.eventType === 'string' ? body.eventType : 'page_view';
    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : `Evento: ${eventType}`;

    const ev = await trackLeadEvent({
      phone,
      email,
      name,
      sessionId,
      eventType,
      title,
      origin: tracking.utmSource ? 'landing_page' : 'pixel',
      tracking,
      url: tracking.landingUrl,
      metadata: (body.metadata as Record<string, unknown>) || undefined,
    });

    return reply.code(201).send({ ok: true, eventId: ev.id, contactId: ev.contactId });
  });

  // Protected CRM / Lead 360 endpoints
  app.get('/api/leads', { preHandler: [authenticate] }, async (request) => {
    const query = request.query as {
      q?: string;
      utmSource?: string;
      origin?: string;
      tag?: string;
      limit?: string;
    };

    const where: Prisma.ContactWhereInput = {};
    if (query.q && query.q.trim()) {
      const term = query.q.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term } },
        { email: { contains: term, mode: 'insensitive' } },
        { utmCampaign: { contains: term, mode: 'insensitive' } },
      ];
    }
    if (query.utmSource) where.utmSource = query.utmSource;
    if (query.origin) where.origin = query.origin;
    if (query.tag) where.tags = { has: query.tag };

    const take = Math.min(Number(query.limit || 100), 250);

    const [leads, totalLeads, trackedUtmCount, buyersCount, ltvAgg, sourcesRaw] = await Promise.all([
      prisma.contact.findMany({
        where,
        orderBy: [{ lastEventAt: 'desc' }, { updatedAt: 'desc' }],
        take,
        include: {
          _count: { select: { events: true, funnelExecutions: true } },
        },
      }),
      prisma.contact.count(),
      prisma.contact.count({
        where: { OR: [{ utmSource: { not: null } }, { fbclid: { not: null } }, { gclid: { not: null } }] },
      }),
      prisma.contact.count({ where: { ltvCents: { gt: 0 } } }),
      prisma.contact.aggregate({ _sum: { ltvCents: true } }),
      prisma.contact.findMany({
        where: { utmSource: { not: null } },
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
        totalLtvCents: ltvAgg._sum.ltvCents || 0,
      },
      utmSources: sourcesRaw.map((s) => s.utmSource).filter(Boolean),
    };
  });

  app.get('/api/leads/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };

    const lead = await prisma.contact.findUnique({
      where: { id },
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
      where: { active: true },
      select: { id: true, name: true },
      orderBy: { updatedAt: 'desc' },
    });

    return { lead, availableFunnels: funnels };
  });

  app.patch('/api/leads/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as {
      name?: string;
      email?: string;
      origin?: string;
      tags?: string[];
      customFields?: Record<string, unknown>;
    };

    const existing = await prisma.contact.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Lead não encontrado' });

    const lead = await prisma.contact.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
        ...(body.origin !== undefined ? { origin: body.origin } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.customFields !== undefined
          ? { customFields: body.customFields as Prisma.InputJsonValue }
          : {}),
      },
    });

    return { lead };
  });

  app.post('/api/leads/:id/notes', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { text } = (request.body || {}) as { text?: string };

    if (!text?.trim()) {
      return reply.code(400).send({ error: 'Texto da nota é obrigatório' });
    }

    const event = await trackLeadEvent({
      contactId: id,
      eventType: 'note_added',
      title: text.trim(),
      origin: 'crm_manual',
    });

    return reply.code(201).send({ event });
  });

  app.post('/api/leads/:id/trigger-funnel', { preHandler: [authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { funnelId } = (request.body || {}) as { funnelId?: string };

    if (!funnelId) {
      return reply.code(400).send({ error: 'funnelId é obrigatório' });
    }

    const lead = await prisma.contact.findUnique({ where: { id } });
    if (!lead) return reply.code(404).send({ error: 'Lead não encontrado' });

    const funnel = await prisma.funnel.findUnique({ where: { id: funnelId } });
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
}

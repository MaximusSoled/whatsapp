import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { findContactByBrPhone, normalizeBrPhone } from '../../lib/phone-utils.js';
import { authenticate } from '../auth/auth.guard.js';
import { blastQueue } from '../../queues/queues.js';
import { filterInstanceIdsForProject, resolveRequestProject } from '../projects/project-context.js';

const FOREIGN_PHONE_CONFLICT_MSG =
  'Este telefone já está cadastrado em outro cliente/projeto. Na Fase 1, o número de WhatsApp é único globalmente.';

const createBroadcastSchema = z.object({
  name: z.string().min(2).max(100),
  minDelaySec: z.number().int().min(3).max(300).default(15),
  maxDelaySec: z.number().int().min(5).max(600).default(45),
  scheduledFor: z.string().datetime().optional(),
  instanceIds: z.array(z.string().uuid()).min(1),
  contacts: z.array(
    z.object({
      phone: z.string().min(8),
      name: z.string().optional(),
    }),
  ).min(1),
  messagePayload: z.object({
    type: z
      .enum(['text', 'image', 'video', 'audio', 'ptt', 'document', 'menu', 'poll', 'funnel'])
      .transform((t) => (t === 'audio' ? 'ptt' : t)),
    funnelId: z.string().uuid().optional(),
    text: z.string().optional(),
    fileUrl: z.string().optional(),
    fileName: z.string().max(180).optional(),
    choices: z.array(z.string()).optional(),
    buttonMode: z.enum(['native_buttons', 'poll', 'text_menu']).default('poll'),
    objective: z
      .enum(['reativacao', 'convite', 'oferta', 'pesquisa', 'aviso', 'funil', 'outro'])
      .optional(),
    audienceLabel: z.string().max(120).optional(),
    goalNote: z.string().max(240).optional(),
  }),
});

export async function broadcastsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/broadcasts', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const broadcasts = await prisma.broadcast.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { items: true } },
      },
    });

    const broadcastIds = broadcasts.map((b) => b.id);
    if (broadcastIds.length === 0) {
      return { broadcasts: [] };
    }

    const stats = await prisma.broadcastItem.groupBy({
      by: ['broadcastId', 'status'],
      where: { broadcastId: { in: broadcastIds } },
      _count: { _all: true },
    });

    const statsMap = new Map<
      string,
      { sent: number; failed: number; queued: number; interacted: number }
    >();
    for (const s of stats) {
      const entry = statsMap.get(s.broadcastId) || {
        sent: 0,
        failed: 0,
        queued: 0,
        interacted: 0,
      };
      if (s.status === 'sent') entry.sent += s._count._all;
      else if (s.status === 'failed') entry.failed += s._count._all;
      else entry.queued += s._count._all;
      statsMap.set(s.broadcastId, entry);
    }

    const sentItems = await prisma.broadcastItem.findMany({
      where: { broadcastId: { in: broadcastIds }, status: 'sent', sentAt: { not: null } },
      select: { broadcastId: true, contactId: true, sentAt: true },
    });

    if (sentItems.length > 0) {
      const contactIds = Array.from(new Set(sentItems.map((i) => i.contactId)));
      const minSentAt = sentItems.reduce(
        (min, i) => (i.sentAt && i.sentAt < min ? i.sentAt : min),
        sentItems[0].sentAt!,
      );
      const replyEvents = await prisma.leadEvent.findMany({
        where: {
          eventType: 'message_received',
          contactId: { in: contactIds },
          createdAt: { gte: minSentAt },
        },
        select: { contactId: true, createdAt: true },
      });

      const repliesByContact = new Map<string, Date[]>();
      for (const ev of replyEvents) {
        if (!ev.contactId) continue;
        const arr = repliesByContact.get(ev.contactId) || [];
        arr.push(ev.createdAt);
        repliesByContact.set(ev.contactId, arr);
      }

      const counted = new Set<string>();
      for (const item of sentItems) {
        const key = `${item.broadcastId}:${item.contactId}`;
        if (counted.has(key) || !item.sentAt) continue;
        const times = repliesByContact.get(item.contactId);
        if (times && times.some((t) => t >= item.sentAt!)) {
          counted.add(key);
          const entry = statsMap.get(item.broadcastId) || {
            sent: 0,
            failed: 0,
            queued: 0,
            interacted: 0,
          };
          entry.interacted += 1;
          statsMap.set(item.broadcastId, entry);
        }
      }
    }

    return {
      broadcasts: broadcasts.map((b) => ({
        ...b,
        stats: statsMap.get(b.id) || { sent: 0, failed: 0, queued: 0, interacted: 0 },
      })),
    };
  });

  app.get('/api/broadcasts/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const broadcast = await prisma.broadcast.findFirst({
      where: { id, projectId: project.id },
      include: {
        items: {
          take: 300,
          orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
          include: {
            contact: {
              select: {
                id: true,
                name: true,
                phone: true,
                leadScore: true,
                tags: true,
              },
            },
            instance: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!broadcast) return reply.code(404).send({ error: 'Disparo não encontrado' });

    const payload =
      broadcast.messagePayload && typeof broadcast.messagePayload === 'object'
        ? (broadcast.messagePayload as Record<string, unknown>)
        : {};
    const funnelId = typeof payload.funnelId === 'string' ? payload.funnelId : null;

    const contactIds = Array.from(new Set(broadcast.items.map((i) => i.contactId)));
    const sentDates = broadcast.items
      .map((i) => i.sentAt)
      .filter((d): d is Date => d instanceof Date);
    const minSentAt = sentDates.length > 0 ? new Date(Math.min(...sentDates.map((d) => d.getTime()))) : null;

    const repliesByContact = new Map<string, Array<{ createdAt: Date; title: string }>>();
    if (contactIds.length > 0 && minSentAt) {
      const replyEvents = await prisma.leadEvent.findMany({
        where: {
          eventType: 'message_received',
          contactId: { in: contactIds },
          createdAt: { gte: minSentAt },
        },
        orderBy: { createdAt: 'desc' },
        select: { contactId: true, createdAt: true, title: true },
      });
      for (const ev of replyEvents) {
        if (!ev.contactId) continue;
        const arr = repliesByContact.get(ev.contactId) || [];
        arr.push({ createdAt: ev.createdAt, title: ev.title });
        repliesByContact.set(ev.contactId, arr);
      }
    }

    const funnelStatusByContact = new Map<string, string>();
    if (funnelId && contactIds.length > 0) {
      const execs = await prisma.funnelExecution.findMany({
        where: { funnelId, funnel: { projectId: project.id }, contactId: { in: contactIds } },
        orderBy: { updatedAt: 'desc' },
        select: { contactId: true, status: true },
      });
      for (const ex of execs) {
        if (!funnelStatusByContact.has(ex.contactId)) {
          funnelStatusByContact.set(ex.contactId, ex.status);
        }
      }
    }

    let sent = 0;
    let failed = 0;
    let queued = 0;
    let interacted = 0;

    const enrichedItems = broadcast.items.map((item) => {
      if (item.status === 'sent') sent += 1;
      else if (item.status === 'failed') failed += 1;
      else queued += 1;

      const reply =
        item.status === 'sent' && item.sentAt
          ? (repliesByContact.get(item.contactId) || []).find((ev) => ev.createdAt >= item.sentAt!)
          : undefined;
      if (reply) interacted += 1;

      return {
        ...item,
        interacted: Boolean(reply),
        lastReplyAt: reply ? reply.createdAt.toISOString() : null,
        lastReplyPreview: reply ? reply.title : null,
        funnelStatus: funnelStatusByContact.get(item.contactId) || null,
      };
    });

    return {
      broadcast: {
        ...broadcast,
        items: enrichedItems,
        summary: {
          total: enrichedItems.length,
          sent,
          failed,
          queued,
          interacted,
          notInteracted: Math.max(0, sent - interacted),
        },
      },
    };
  });

  app.post('/api/broadcasts', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = createBroadcastSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const { name, minDelaySec, maxDelaySec, scheduledFor, instanceIds, contacts, messagePayload } =
      parsed.data;

    const uniqueInstanceIds = Array.from(new Set(instanceIds));
    const { foreign: foreignInstances } = await filterInstanceIdsForProject(uniqueInstanceIds, project.id);
    if (foreignInstances.length > 0) {
      return reply.code(400).send({
        error: 'Uma ou mais instâncias/chips selecionadas não pertencem a este cliente/projeto.',
      });
    }

    if (messagePayload.funnelId) {
      const funnel = await prisma.funnel.findFirst({
        where: { id: messagePayload.funnelId, projectId: project.id },
        select: { id: true },
      });
      if (!funnel) {
        return reply.code(404).send({ error: 'Funil selecionado não encontrado neste cliente/projeto.' });
      }
    }

    const seenPhones = new Set<string>();
    const validContacts: Array<{ cleanPhone: string; name?: string }> = [];
    for (const c of contacts) {
      const cleanPhone = normalizeBrPhone(c.phone);
      if (!cleanPhone || cleanPhone.length < 10 || seenPhones.has(cleanPhone)) continue;
      seenPhones.add(cleanPhone);
      validContacts.push({ cleanPhone, name: c.name });
    }

    if (validContacts.length === 0) {
      return reply.code(400).send({ error: 'Nenhum contato com telefone válido (mínimo 10 dígitos).' });
    }

    const resolvedContacts: Array<{ id: string }> = [];
    for (const { cleanPhone, name: contactName } of validContacts) {
      const existing = await findContactByBrPhone(cleanPhone);
      if (existing) {
        if (existing.projectId && existing.projectId !== project.id) {
          return reply.code(409).send({ error: FOREIGN_PHONE_CONFLICT_MSG });
        }
        const updated = await prisma.contact.update({
          where: { id: existing.id },
          data: {
            ...(!existing.projectId ? { projectId: project.id } : {}),
            ...(contactName && !existing.name ? { name: contactName } : {}),
          },
          select: { id: true },
        });
        resolvedContacts.push(updated);
      } else {
        try {
          const created = await prisma.contact.create({
            data: { projectId: project.id, phone: cleanPhone, name: contactName },
            select: { id: true },
          });
          resolvedContacts.push(created);
        } catch (err) {
          if ((err as { code?: string })?.code === 'P2002') {
            return reply.code(409).send({ error: FOREIGN_PHONE_CONFLICT_MSG });
          }
          throw err;
        }
      }
    }

    const broadcast = await prisma.broadcast.create({
      data: {
        projectId: project.id,
        name,
        status: 'draft',
        minDelaySec,
        maxDelaySec: Math.max(minDelaySec, maxDelaySec),
        scheduledFor: scheduledFor ? new Date(scheduledFor) : null,
        messagePayload,
      },
    });

    for (let i = 0; i < resolvedContacts.length; i++) {
      const assignedInstanceId = uniqueInstanceIds[i % uniqueInstanceIds.length];

      await prisma.broadcastItem.create({
        data: {
          broadcastId: broadcast.id,
          contactId: resolvedContacts[i].id,
          instanceId: assignedInstanceId,
          status: 'queued',
        },
      });
    }

    return reply.code(201).send({ broadcast });
  });

  app.post('/api/broadcasts/:id/start', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const broadcast = await prisma.broadcast.findFirst({ where: { id, projectId: project.id } });
    if (!broadcast) return reply.code(404).send({ error: 'Disparo não encontrado' });

    if (broadcast.status === 'running' || broadcast.status === 'scheduled') {
      return reply.code(409).send({ error: 'Este disparo já está em execução ou agendado.' });
    }

    const delayMs = broadcast.scheduledFor
      ? Math.max(0, broadcast.scheduledFor.getTime() - Date.now())
      : 0;
    const nextStatus = delayMs > 0 ? 'scheduled' : 'running';

    await prisma.broadcast.update({ where: { id }, data: { status: nextStatus } });

    const existingJob = await blastQueue.getJob(`blast_${id}`).catch(() => null);
    if (existingJob) {
      await existingJob.remove().catch(() => {});
    }
    await blastQueue.add(
      'process-broadcast',
      { broadcastId: id },
      { jobId: `blast_${id}`, ...(delayMs > 0 ? { delay: delayMs } : {}) },
    );
    return { status: nextStatus, scheduledDelayMs: delayMs };
  });

  app.post('/api/broadcasts/:id/pause', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const broadcast = await prisma.broadcast.findFirst({ where: { id, projectId: project.id } });
    if (!broadcast) return reply.code(404).send({ error: 'Disparo não encontrado' });

    await prisma.broadcast.update({ where: { id }, data: { status: 'paused' } });
    return { status: 'paused' };
  });

  app.delete('/api/broadcasts/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.broadcast.findFirst({ where: { id, projectId: project.id } });
    if (!existing) return reply.code(404).send({ error: 'Disparo não encontrado' });
    await prisma.broadcast.delete({ where: { id } });
    return { ok: true };
  });
}

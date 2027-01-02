import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isAllowedMediaRef } from '../../lib/media-resolver.js';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { resolveRequestProject } from '../projects/project-context.js';
import { schedulerQueue } from '../../queues/queues.js';
import {
  collectDownstreamStandaloneActionIds,
  isScheduleExpired,
  isScheduleHeldByCanvasOrPause,
  wouldCreateRelativeCycle,
} from '../campaigns/scheduler-enhancements.js';

const mediaRefSchema = z
  .string()
  .min(1)
  .refine(isAllowedMediaRef, 'Envie um arquivo ou informe uma URL http(s) válida');

const scheduleBlockSchema = z
  .object({
    type: z
      .enum(['text', 'image', 'video', 'audio', 'ptt', 'document', 'poll'])
      .transform((t) => (t === 'audio' ? 'ptt' : t)),
    text: z.string().max(4000).optional(),
    fileUrl: mediaRefSchema.optional(),
    fileName: z.string().max(180).optional(),
    choices: z.array(z.string().min(1).max(100)).max(12).optional(),
    mentionAll: z.boolean().optional(),
    delaySec: z.number().int().min(1).max(15).optional(),
  })
  .superRefine((block, ctx) => {
    if (block.type === 'poll') {
      const validChoices = (block.choices || []).map((c) => c.trim()).filter(Boolean);
      if (validChoices.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['choices'],
          message: 'Enquetes precisam de pelo menos 2 opções preenchidas.',
        });
      }
    }
    if (block.type !== 'text' && block.type !== 'poll' && !block.fileUrl?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fileUrl'],
        message: 'Informe uma mídia válida para este bloco.',
      });
    }
  });

const schedulePayloadSchema = z.object({
  title: z.string().max(120).optional(),
  phaseTag: z.string().max(60).optional(),
  messageType: z
    .enum(['text', 'image', 'video', 'audio', 'ptt', 'document', 'poll'])
    .transform((t) => (t === 'audio' ? 'ptt' : t))
    .optional(),
  text: z.string().max(4000).optional(),
  fileUrl: mediaRefSchema.optional(),
  fileName: z.string().max(180).optional(),
  choices: z.array(z.string().min(1).max(100)).max(12).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  blocks: z.array(scheduleBlockSchema).max(8).optional(),
  metaKind: z.enum(['rename', 'description', 'photo', 'bundle']).optional(),
  namePrefix: z.string().max(80).optional(),
  nameTemplate: z.string().max(120).optional(),
  description: z.string().max(512).optional(),
  photoUrl: mediaRefSchema.optional(),
  groupAccess: z.enum(['keep', 'open', 'close']).optional(),
  followUpText: z.string().max(4000).optional(),
  targetGroupIds: z.array(z.string().uuid()).max(200).optional(),
  mentionAll: z.boolean().optional(),
  speed: z.enum(['safe', 'normal', 'fast']).optional(),
  autoTrackLinks: z.boolean().optional(),
  requirePhoneConfirm: z.boolean().optional(),
  scheduleMode: z.enum(['fixed', 'relative']).optional(),
  relativeToId: z.string().uuid().nullable().optional(),
  relativeOffsetMin: z.number().int().min(1).max(10080).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  targetFilter: z.enum(['inherit', 'only_open', 'only_first', 'paused']).optional(),
  disconnected: z.boolean().optional(),
  standaloneAction: z.boolean().optional(),
  standaloneTimer: z.boolean().optional(),
  abTestEnabled: z.boolean().optional(),
  abVariantBText: z.string().max(4000).optional(),
});

const createScheduleSchema = z
  .object({
    campaignId: z.string().uuid(),
    actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']),
    scheduledFor: z.string().datetime().optional(),
    sendNow: z.boolean().optional(),
    recurrenceRule: z.enum(['none', 'daily', 'weekdays', 'weekly']).optional(),
    payload: schedulePayloadSchema,
  })
  .superRefine((val, ctx) => {
    if (
      val.actionType === 'send_message' &&
      val.payload.abTestEnabled &&
      !String(val.payload.abVariantBText || '').trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payload', 'abVariantBText'],
        message: 'Informe o texto da Variante B para ativar o Teste A/B.',
      });
    }
  });

const updateScheduleSchema = z
  .object({
    actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']).optional(),
    scheduledFor: z.string().datetime().optional(),
    recurrenceRule: z.enum(['none', 'daily', 'weekdays', 'weekly']).optional(),
    payload: schedulePayloadSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (
      (val.actionType === undefined || val.actionType === 'send_message') &&
      val.payload?.abTestEnabled &&
      !String(val.payload?.abVariantBText || '').trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payload', 'abVariantBText'],
        message: 'Informe o texto da Variante B para ativar o Teste A/B.',
      });
    }
  });

async function removeScheduleJob(scheduleId: string) {
  const existingJob = await schedulerQueue.getJob(`sched_${scheduleId}`).catch(() => null);
  if (existingJob) {
    await existingJob.remove().catch(() => {});
  }
}

async function replaceScheduleJob(scheduleId: string, delayMs: number) {
  await removeScheduleJob(scheduleId);
  await schedulerQueue.add(
    'execute-scheduled-action',
    { scheduledActionId: scheduleId },
    { delay: Math.max(0, delayMs), jobId: `sched_${scheduleId}` },
  );
}

async function syncPendingJobForPayload(scheduleId: string, scheduledFor: Date, payload: Record<string, unknown>) {
  if (isScheduleHeldByCanvasOrPause(payload)) {
    await removeScheduleJob(scheduleId);
    return;
  }
  if (isScheduleExpired(payload.expiresAt)) {
    await removeScheduleJob(scheduleId);
    return;
  }
  await replaceScheduleJob(scheduleId, Math.max(0, scheduledFor.getTime() - Date.now()));
}

async function recalcRelativeChildren(campaignId: string, rootParentId: string) {
  const allPending = await prisma.scheduledAction.findMany({
    where: { campaignId, status: 'pending' },
    select: { id: true, scheduledFor: true, payload: true },
  });
  const byId = new Map(allPending.map((a) => [a.id, a]));
  const queue = [rootParentId];
  const visited = new Set<string>([rootParentId]);

  while (queue.length > 0) {
    const parentId = queue.shift()!;
    const parent = byId.get(parentId);
    if (!parent) continue;
    for (const child of allPending) {
      if (visited.has(child.id)) continue;
      const p =
        child.payload && typeof child.payload === 'object'
          ? (child.payload as Record<string, unknown>)
          : {};
      if (p.scheduleMode === 'relative' && p.relativeToId === parentId) {
        const offsetMin =
          typeof p.relativeOffsetMin === 'number' && Number.isFinite(p.relativeOffsetMin)
            ? Math.max(1, Math.min(10080, Math.round(p.relativeOffsetMin)))
            : 15;
        const nextDate = new Date(parent.scheduledFor.getTime() + offsetMin * 60_000);
        await prisma.scheduledAction.update({
          where: { id: child.id },
          data: { scheduledFor: nextDate },
        });
        child.scheduledFor = nextDate;
        await syncPendingJobForPayload(child.id, nextDate, p);
        visited.add(child.id);
        queue.push(child.id);
      }
    }
  }
}

export async function schedulerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/campaigns/:campaignId/schedules', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { campaignId } = request.params as { campaignId: string };
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const schedules = await prisma.scheduledAction.findMany({
      where: { campaignId },
      orderBy: { scheduledFor: 'asc' },
    });
    return { schedules };
  });

  app.post('/api/schedules', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const parsed = createScheduleSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id: parsed.data.campaignId, projectId: project.id },
      select: { id: true, status: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });
    if (['ended', 'closed', 'archived'].includes(String(campaign.status || '').toLowerCase())) {
      return reply.code(400).send({
        error: 'Não é possível agendar ações em uma campanha encerrada.',
      });
    }

    const sendNow = Boolean(parsed.data.sendNow);
    const payloadData = { ...parsed.data.payload } as Record<string, unknown>;
    let scheduledDate = sendNow
      ? new Date()
      : parsed.data.scheduledFor
        ? new Date(parsed.data.scheduledFor)
        : new Date();

    if (!sendNow && payloadData.scheduleMode === 'relative' && payloadData.relativeToId) {
      const parent = await prisma.scheduledAction.findFirst({
        where: {
          id: String(payloadData.relativeToId),
          campaignId: parsed.data.campaignId,
          campaign: { projectId: project.id },
        },
        select: { scheduledFor: true },
      });
      if (!parent) {
        return reply.code(400).send({ error: 'Horário anterior não encontrado nesta campanha.' });
      }
      const offsetMin =
        typeof payloadData.relativeOffsetMin === 'number'
          ? Math.max(1, Math.min(10080, Math.round(payloadData.relativeOffsetMin)))
          : 15;
      scheduledDate = new Date(parent.scheduledFor.getTime() + offsetMin * 60_000);
    }

    const rec =
      !sendNow && parsed.data.recurrenceRule && parsed.data.recurrenceRule !== 'none'
        ? parsed.data.recurrenceRule
        : null;

    const schedule = await prisma.scheduledAction.create({
      data: {
        campaignId: parsed.data.campaignId,
        actionType: parsed.data.actionType,
        scheduledFor: scheduledDate,
        recurrenceRule: rec,
        payload: payloadData as object,
        status: 'pending',
      },
    });

    await syncPendingJobForPayload(schedule.id, scheduledDate, payloadData);
    return reply.code(201).send({ schedule });
  });

  app.patch('/api/schedules/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    const parsed = updateScheduleSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = await prisma.scheduledAction.findFirst({
      where: { id, campaign: { projectId: project.id } },
    });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });
    if (existing.status !== 'pending' && existing.status !== 'failed') {
      return reply.code(409).send({ error: 'Apenas agendamentos pendentes ou com falha podem ser editados.' });
    }

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const { executionReport: _oldReport, ...cleanPrev } = prevPayload;
    const nextPayload = parsed.data.payload
      ? ({ ...cleanPrev, ...parsed.data.payload } as Record<string, unknown>)
      : ({ ...cleanPrev } as Record<string, unknown>);

    let nextScheduledFor = parsed.data.scheduledFor
      ? new Date(parsed.data.scheduledFor)
      : existing.scheduledFor;

    if (nextPayload.scheduleMode === 'relative' && nextPayload.relativeToId) {
      const candidateParentId = String(nextPayload.relativeToId);
      const siblings = await prisma.scheduledAction.findMany({
        where: { campaignId: existing.campaignId },
        select: { id: true, scheduledFor: true, payload: true },
      });
      const parentMap = new Map<string, string>();
      for (const s of siblings) {
        const p = s.payload && typeof s.payload === 'object' ? (s.payload as Record<string, unknown>) : {};
        if (p.scheduleMode === 'relative' && typeof p.relativeToId === 'string') {
          parentMap.set(s.id, p.relativeToId);
        }
      }
      if (wouldCreateRelativeCycle(id, candidateParentId, parentMap)) {
        return reply.code(400).send({
          error: 'Não é possível depender desse horário porque criaria um ciclo.',
        });
      }
      const parent = siblings.find((s) => s.id === candidateParentId);
      if (!parent) {
        return reply.code(400).send({ error: 'Horário anterior não encontrado nesta campanha.' });
      }
      const offsetMin =
        typeof nextPayload.relativeOffsetMin === 'number'
          ? Math.max(1, Math.min(10080, Math.round(nextPayload.relativeOffsetMin)))
          : 15;
      nextScheduledFor = new Date(parent.scheduledFor.getTime() + offsetMin * 60_000);
    }

    const nextRec =
      parsed.data.recurrenceRule !== undefined
        ? parsed.data.recurrenceRule === 'none'
          ? null
          : parsed.data.recurrenceRule
        : existing.recurrenceRule;

    const schedule = await prisma.scheduledAction.update({
      where: { id },
      data: {
        ...(parsed.data.actionType ? { actionType: parsed.data.actionType } : {}),
        scheduledFor: nextScheduledFor,
        recurrenceRule: nextRec,
        payload: nextPayload as object,
        status: 'pending',
        errorMessage: null,
      },
    });

    await syncPendingJobForPayload(schedule.id, nextScheduledFor, nextPayload);
    if (nextScheduledFor.getTime() !== existing.scheduledFor.getTime()) {
      await recalcRelativeChildren(existing.campaignId, schedule.id);
    }

    // Propagate Horário edits to connected pending standaloneAction nodes (NO-07/NO-09)
    const timeChanged = nextScheduledFor.getTime() !== existing.scheduledFor.getTime();
    const recChanged = nextRec !== existing.recurrenceRule;
    const expChanged = (nextPayload.expiresAt ?? null) !== (prevPayload.expiresAt ?? null);
    if ((timeChanged || recChanged || expChanged) && nextPayload.standaloneAction !== true) {
      const campaignRow = await prisma.campaign.findUnique({
        where: { id: existing.campaignId },
        select: {
          autoProvisionConfig: true,
          scheduledActions: {
            select: { id: true, status: true, payload: true },
          },
        },
      });
      const cfg =
        campaignRow?.autoProvisionConfig && typeof campaignRow.autoProvisionConfig === 'object'
          ? (campaignRow.autoProvisionConfig as Record<string, unknown>)
          : {};
      const canvasState =
        cfg.canvasState && typeof cfg.canvasState === 'object'
          ? (cfg.canvasState as Record<string, unknown>)
          : {};
      const customEdges = Array.isArray(canvasState.customEdges)
        ? (canvasState.customEdges as Array<{ from: string; to: string }>)
        : [];
      if (customEdges.length > 0 && campaignRow) {
        const downstreamIds = collectDownstreamStandaloneActionIds({
          sourceNodeId: `timer_${schedule.id}`,
          customEdges,
          actions: campaignRow.scheduledActions.map((a) => {
            const p = a.payload && typeof a.payload === 'object' ? (a.payload as Record<string, unknown>) : {};
            return {
              id: a.id,
              status: a.status,
              standaloneAction: p.standaloneAction === true,
            };
          }),
        });
        const isPast = nextScheduledFor.getTime() <= Date.now();
        for (const childId of downstreamIds) {
          const child = campaignRow.scheduledActions.find((a) => a.id === childId);
          if (!child || child.status !== 'pending') continue;
          const cp =
            child.payload && typeof child.payload === 'object'
              ? (child.payload as Record<string, unknown>)
              : {};
          const nextChildPayload = {
            ...cp,
            standaloneAction: true,
            disconnected: false,
            targetFilter: isPast ? 'paused' : 'inherit',
            expiresAt: nextPayload.expiresAt ?? null,
          };
          await prisma.scheduledAction.update({
            where: { id: childId },
            data: {
              scheduledFor: nextScheduledFor,
              recurrenceRule: nextRec,
              payload: nextChildPayload as object,
            },
          });
          await syncPendingJobForPayload(childId, nextScheduledFor, nextChildPayload);
        }
      }
    }

    return { schedule };
  });

  app.post('/api/schedules/:id/run-now', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findFirst({
      where: { id, campaign: { projectId: project.id } },
    });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });
    if (existing.status === 'processing') {
      return reply.code(409).send({ error: 'Esta ação já está em execução.' });
    }

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const { executionReport: _oldReport, ...cleanPayload } = prevPayload;

    const schedule = await prisma.scheduledAction.update({
      where: { id },
      data: {
        status: 'pending',
        scheduledFor: new Date(),
        errorMessage: null,
        payload: cleanPayload as object,
      },
    });

    await replaceScheduleJob(schedule.id, 0);
    return { schedule };
  });

  app.post('/api/schedules/:id/duplicate', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    const body = (request.body && typeof request.body === 'object' ? request.body : {}) as {
      offsetHours?: number;
      offsetDays?: number;
      keepPaused?: boolean;
    };
    const existing = await prisma.scheduledAction.findFirst({
      where: { id, campaign: { projectId: project.id } },
    });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const {
      executionReport: _oldReport,
      retryGroupIds: _oldRetry,
      ...cleanPayload
    } = prevPayload;
    if (isScheduleExpired(cleanPayload.expiresAt)) {
      delete cleanPayload.expiresAt;
    }
    const baseTitle =
      typeof cleanPayload.title === 'string' && cleanPayload.title
        ? `${cleanPayload.title} (Cópia)`
        : undefined;
    const keepPaused = body.keepPaused === true;
    const deltaHours =
      typeof body.offsetDays === 'number' && Number.isFinite(body.offsetDays)
        ? body.offsetDays * 24
        : typeof body.offsetHours === 'number' && Number.isFinite(body.offsetHours)
          ? body.offsetHours
          : keepPaused
            ? 0
            : 1;
    const nextDate =
      keepPaused && deltaHours === 0
        ? new Date(existing.scheduledFor.getTime())
        : new Date(
            Math.max(Date.now() + 60_000, existing.scheduledFor.getTime() + deltaHours * 3600 * 1000),
          );

    const isTimerOnly = cleanPayload.standaloneTimer === true;
    const nextPayload: Record<string, unknown> = {
      ...cleanPayload,
      ...(baseTitle ? { title: baseTitle } : {}),
      ...(keepPaused
        ? {
            disconnected: true,
            targetFilter: 'paused',
            ...(isTimerOnly ? { standaloneTimer: true } : { standaloneAction: true }),
          }
        : {}),
    };

    const schedule = await prisma.scheduledAction.create({
      data: {
        campaignId: existing.campaignId,
        actionType: existing.actionType,
        scheduledFor: nextDate,
        recurrenceRule: existing.recurrenceRule,
        payload: nextPayload as object,
        status: 'pending',
      },
    });

    if (!isScheduleHeldByCanvasOrPause(nextPayload)) {
      await replaceScheduleJob(schedule.id, Math.max(0, nextDate.getTime() - Date.now()));
    }
    return reply.code(201).send({ schedule });
  });

  app.post('/api/campaigns/:campaignId/schedules/bulk', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { campaignId } = request.params as { campaignId: string };
    const bulkSchema = z.object({
      items: z
        .array(
          z.object({
            actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']),
            scheduledFor: z.string().datetime(),
            recurrenceRule: z.enum(['none', 'daily', 'weekdays', 'weekly']).optional(),
            payload: schedulePayloadSchema,
          }),
        )
        .min(1)
        .max(60),
    });
    const parsed = bulkSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const created = [];
    for (const item of parsed.data.items) {
      const scheduledDate = new Date(item.scheduledFor);
      const delayMs = Math.max(0, scheduledDate.getTime() - Date.now());
      const rec =
        item.recurrenceRule && item.recurrenceRule !== 'none' ? item.recurrenceRule : null;
      const schedule = await prisma.scheduledAction.create({
        data: {
          campaignId,
          actionType: item.actionType,
          scheduledFor: scheduledDate,
          recurrenceRule: rec,
          payload: item.payload,
          status: 'pending',
        },
      });
      await replaceScheduleJob(schedule.id, delayMs);
      created.push(schedule);
    }

    return reply.code(201).send({ count: created.length, schedules: created });
  });

  app.post('/api/campaigns/:campaignId/schedules/shift', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { campaignId } = request.params as { campaignId: string };
    const shiftSchema = z.object({
      offsetMinutes: z.number().int().min(-60 * 24 * 90).max(60 * 24 * 90),
    });
    const parsed = shiftSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId: project.id },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const pending = await prisma.scheduledAction.findMany({
      where: { campaignId, status: 'pending' },
    });
    const offsetMs = parsed.data.offsetMinutes * 60 * 1000;
    const minMs = Date.now() + 60_000;
    let updatedCount = 0;

    for (const sched of pending) {
      const nextDate = new Date(Math.max(minMs, sched.scheduledFor.getTime() + offsetMs));
      await prisma.scheduledAction.update({
        where: { id: sched.id },
        data: { scheduledFor: nextDate },
      });
      await replaceScheduleJob(sched.id, Math.max(0, nextDate.getTime() - Date.now()));
      updatedCount++;
    }

    return { ok: true, shifted: updatedCount };
  });

  app.post('/api/schedules/:id/retry', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findFirst({
      where: { id, campaign: { projectId: project.id } },
    });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const report = prevPayload.executionReport as
      | { results?: Array<{ groupId: string; ok: boolean }> }
      | undefined;

    const failedIds = Array.isArray(report?.results)
      ? report.results.filter((r) => !r.ok && r.groupId).map((r) => r.groupId)
      : [];

    const { executionReport: _oldReport, retryGroupIds: _oldRetry, ...cleanPayload } = prevPayload;
    const nextPayload =
      failedIds.length > 0 ? { ...cleanPayload, retryGroupIds: failedIds } : cleanPayload;

    const schedule = await prisma.scheduledAction.update({
      where: { id },
      data: {
        status: 'pending',
        errorMessage: null,
        scheduledFor: new Date(),
        payload: nextPayload as object,
      },
    });

    await replaceScheduleJob(schedule.id, 0);
    return { schedule, retriedGroups: failedIds.length || 'all' };
  });

  app.delete('/api/schedules/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findFirst({
      where: { id, campaign: { projectId: project.id } },
    });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const job = await schedulerQueue.getJob(`sched_${id}`).catch(() => null);
    if (job) await job.remove().catch(() => {});

    await prisma.scheduledAction.delete({ where: { id } });
    return { ok: true };
  });
}

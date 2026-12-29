import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isAllowedMediaRef } from '../../lib/media-resolver.js';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { resolveRequestProject } from '../projects/project-context.js';
import { schedulerQueue } from '../../queues/queues.js';
import {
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
});

const createScheduleSchema = z.object({
  campaignId: z.string().uuid(),
  actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']),
  scheduledFor: z.string().datetime().optional(),
  sendNow: z.boolean().optional(),
  recurrenceRule: z.enum(['none', 'daily', 'weekdays', 'weekly']).optional(),
  payload: schedulePayloadSchema,
});

const updateScheduleSchema = z.object({
  actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']).optional(),
  scheduledFor: z.string().datetime().optional(),
  recurrenceRule: z.enum(['none', 'daily', 'weekdays', 'weekly']).optional(),
  payload: schedulePayloadSchema.optional(),
});

const optionalHttpUrl = z
  .string()
  .url()
  .refine((v) => /^https?:\/\//i.test(v), 'Informe um link http:// ou https:// válido')
  .optional()
  .or(z.literal(''));

const playbookSchema = z.object({
  launchType: z.enum(['free_cpls', 'paid_immersion', 'meteoric']).default('meteoric'),
  launchAt: z.string().datetime(),
  closeAt: z.string().datetime().optional(),
  classDates: z.array(z.string().datetime()).max(4).optional(),
  day1At: z.string().datetime().optional(),
  day2At: z.string().datetime().optional(),
  productName: z.string().trim().min(2).max(100),
  classUrl: optionalHttpUrl,
  offerUrl: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'Informe um link http:// ou https:// válido'),
  openGroupPrefix: z.string().trim().max(90).optional(),
  openDescription: z.string().max(512).optional(),
  openPhotoUrl: mediaRefSchema.optional().or(z.literal('')),
  livePhotoUrl: mediaRefSchema.optional().or(z.literal('')),
  closeGroupPrefix: z.string().trim().max(90).optional(),
  closeDescription: z.string().max(512).optional(),
  closePhotoUrl: mediaRefSchema.optional().or(z.literal('')),
  includeWarmup: z.boolean().default(true),
  includeMetaChanges: z.boolean().default(true),
  speed: z.enum(['safe', 'normal', 'fast']).default('normal'),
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
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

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
    const baseTitle = typeof cleanPayload.title === 'string' && cleanPayload.title ? `${cleanPayload.title} (Cópia)` : undefined;
    const deltaHours =
      typeof body.offsetDays === 'number' && Number.isFinite(body.offsetDays)
        ? body.offsetDays * 24
        : typeof body.offsetHours === 'number' && Number.isFinite(body.offsetHours)
          ? body.offsetHours
          : 1;
    const nextDate = new Date(
      Math.max(Date.now() + 60_000, existing.scheduledFor.getTime() + deltaHours * 3600 * 1000),
    );

    const schedule = await prisma.scheduledAction.create({
      data: {
        campaignId: existing.campaignId,
        actionType: existing.actionType,
        scheduledFor: nextDate,
        recurrenceRule: existing.recurrenceRule,
        payload: {
          ...cleanPayload,
          ...(baseTitle ? { title: baseTitle } : {}),
        } as object,
        status: 'pending',
      },
    });

    await replaceScheduleJob(schedule.id, Math.max(0, nextDate.getTime() - Date.now()));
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

  app.post('/api/campaigns/:campaignId/playbook', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;
    const { campaignId } = request.params as { campaignId: string };
    const parsed = playbookSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId: project.id },
      select: { id: true, name: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const {
      launchType,
      launchAt,
      closeAt,
      classDates,
      day1At,
      day2At,
      productName,
      classUrl,
      offerUrl,
      openGroupPrefix,
      openDescription,
      openPhotoUrl,
      livePhotoUrl,
      closeGroupPrefix,
      closeDescription,
      closePhotoUrl,
      includeWarmup,
      includeMetaChanges,
      speed,
    } = parsed.data;
    const launchMs = new Date(launchAt).getTime();
    const minValidMs = Date.now() + 60_000;
    const hour = 3600_000;
    const day = 24 * hour;

    const fmtTime = (ms: number) =>
      new Date(ms).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo',
      });
    const launchTimeLabel = fmtTime(launchMs);

    const blueprints: Array<{
      at: number;
      actionType: 'send_message' | 'open_group' | 'close_group' | 'update_meta';
      payload: Record<string, unknown>;
    }> = [];

    const makeIdentityBundle = (opts: {
      title: string;
      phaseTag: string;
      nameTemplate: string;
      description?: string;
      photoUrl?: string;
      groupAccess?: 'keep' | 'open' | 'close';
      followUpText?: string;
    }) => ({
      title: opts.title,
      phaseTag: opts.phaseTag,
      metaKind: 'bundle',
      nameTemplate: opts.nameTemplate,
      ...(opts.description ? { description: opts.description } : {}),
      ...(opts.photoUrl ? { photoUrl: opts.photoUrl } : {}),
      groupAccess: opts.groupAccess || 'keep',
      ...(opts.followUpText ? { followUpText: opts.followUpText } : {}),
      speed,
    });

    const cleanOpenPhoto = openPhotoUrl?.trim() || undefined;
    const cleanLivePhoto = livePhotoUrl?.trim() || cleanOpenPhoto;
    const cleanClosePhoto = closePhotoUrl?.trim() || undefined;
    const effectiveClassUrl = classUrl?.trim() || offerUrl;

    if (launchType === 'free_cpls') {
      const sortedClasses = (classDates || [])
        .map((d) => new Date(d).getTime())
        .filter((ms) => Number.isFinite(ms))
        .sort((a, b) => a - b);

      if (includeWarmup && sortedClasses[0]) {
        blueprints.push({
          at: sortedClasses[0] - day,
          actionType: 'send_message',
          payload: {
            title: 'D-1 · Véspera + Enquete',
            phaseTag: 'Aquecimento',
            messageType: 'poll',
            speed,
            text: `Amanhã começam as aulas gratuitas de *${productName}*! Você já ativou as notificações do grupo?`,
            choices: ['Já estou pronto(a)!', 'Me avise 1h antes', 'Vou assistir pelo celular'],
          },
        });
      }

      sortedClasses.forEach((clsMs, idx) => {
        const aulaNum = idx + 1;
        const hora = fmtTime(clsMs);
        if (includeMetaChanges) {
          blueprints.push({
            at: clsMs - 3 * hour,
            actionType: 'update_meta',
            payload: makeIdentityBundle({
              title: `Aula ${aulaNum} · Capa/Título do Dia`,
              phaseTag: `Aula ${aulaNum}`,
              nameTemplate: `📅 AULA ${aulaNum} ÀS ${hora} | {{campanha}} #{{numero}}`,
              description: `Aula ${aulaNum} de ${productName} hoje às ${hora}. Link oficial: ${effectiveClassUrl}`,
              photoUrl: cleanLivePhoto,
              followUpText: `Faltam *3 horas* para a *Aula ${aulaNum}* de *${productName}* (às *${hora}*)!\n\nJá deixa o link salvo:\n${effectiveClassUrl}`,
            }),
          });
          blueprints.push({
            at: clsMs - 10 * 60_000,
            actionType: 'update_meta',
            payload: makeIdentityBundle({
              title: `Aula ${aulaNum} · Virada AO VIVO`,
              phaseTag: 'Ao Vivo',
              nameTemplate: `🔴 AO VIVO AULA ${aulaNum} | {{campanha}} #{{numero}}`,
              description: `ESTAMOS AO VIVO na Aula ${aulaNum}! Entre agora: ${effectiveClassUrl}`,
              photoUrl: cleanLivePhoto,
              followUpText: `🔴 *ESTAMOS AO VIVO — AULA ${aulaNum}!*\n\nEntre agora para não perder o conteúdo de *${productName}*:\n${effectiveClassUrl}`,
            }),
          });
        } else {
          blueprints.push({
            at: clsMs - 10 * 60_000,
            actionType: 'send_message',
            payload: {
              title: `Aula ${aulaNum} · Estamos AO VIVO`,
              phaseTag: 'Ao Vivo',
              messageType: 'text',
              speed,
              text: `🔴 *ESTAMOS AO VIVO — AULA ${aulaNum}!*\n\nEntre agora em *${productName}*:\n${effectiveClassUrl}`,
            },
          });
        }
      });

      const closeMs = closeAt ? new Date(closeAt).getTime() : launchMs + 48 * hour;
      if (includeMetaChanges) {
        blueprints.push({
          at: launchMs - 5 * 60_000,
          actionType: 'update_meta',
          payload: makeIdentityBundle({
            title: 'Abertura · Carrinho Aberto (Capa + Título + Link)',
            phaseTag: 'Carrinho Aberto',
            nameTemplate: openGroupPrefix?.trim() || `🟢 CARRINHO ABERTO | ${productName} #{{numero}}`,
            description:
              openDescription?.trim() ||
              `Inscrições ABERTAS para ${productName}! Garanta sua vaga com bônus: ${offerUrl}`,
            photoUrl: cleanOpenPhoto,
            followUpText: `🟢 *INSCRIÇÕES ABERTAS — ${productName}*!\n\nA condição especial para quem está no grupo já está liberada:\n${offerUrl}\n\nGaranta sua vaga agora antes que os bônus encerrem.`,
          }),
        });
      } else {
        blueprints.push({
          at: launchMs,
          actionType: 'send_message',
          payload: {
            title: 'Abertura de Carrinho',
            phaseTag: 'Carrinho Aberto',
            messageType: 'text',
            speed,
            text: `🟢 *INSCRIÇÕES ABERTAS — ${productName}*!\n\n${offerUrl}`,
          },
        });
      }

      blueprints.push({
        at: launchMs + 24 * hour,
        actionType: 'send_message',
        payload: {
          title: 'D+1 · Prova Social & Dúvidas',
          phaseTag: 'Carrinho Aberto',
          messageType: 'text',
          speed,
          text: `Muitas pessoas do grupo já garantiram a vaga em *${productName}*!\n\nO link oficial com as condições do lançamento segue ativo:\n${offerUrl}`,
        },
      });

      blueprints.push({
        at: closeMs - 4 * hour,
        actionType: includeMetaChanges ? 'update_meta' : 'send_message',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Últimas Horas · Capa + Título',
              phaseTag: 'Últimas Horas',
              nameTemplate: `⏳ ÚLTIMAS HORAS | ${productName} #{{numero}}`,
              description: `Últimas horas para entrar em ${productName}: ${offerUrl}`,
              photoUrl: cleanOpenPhoto,
              followUpText: `⏳ *ÚLTIMAS HORAS!*\n\nAs inscrições de *${productName}* encerram em breve. Garanta sua vaga:\n${offerUrl}`,
            })
          : {
              title: 'Últimas Horas',
              phaseTag: 'Últimas Horas',
              messageType: 'text',
              speed,
              text: `⏳ *Últimas horas* para entrar em *${productName}*!\n\n${offerUrl}`,
            },
      });

      blueprints.push({
        at: closeMs,
        actionType: includeMetaChanges ? 'update_meta' : 'close_group',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Encerramento · Fechar & Renomear Grupos',
              phaseTag: 'Encerramento',
              nameTemplate: closeGroupPrefix?.trim() || `🔒 ENCERRADO | ${productName} #{{numero}}`,
              description: closeDescription?.trim() || `Inscrições encerradas para ${productName}.`,
              photoUrl: cleanClosePhoto,
              groupAccess: 'close',
            })
          : { title: 'Encerrar & Fechar Grupos', phaseTag: 'Encerramento', speed },
      });
    } else if (launchType === 'paid_immersion') {
      const d1Ms = day1At ? new Date(day1At).getTime() : launchMs - 6 * hour;
      const d2Ms = day2At ? new Date(day2At).getTime() : null;
      const closeMs = closeAt ? new Date(closeAt).getTime() : launchMs + 36 * hour;

      if (includeWarmup) {
        blueprints.push({
          at: d1Ms - day,
          actionType: 'send_message',
          payload: {
            title: 'Véspera · Boas-vindas & Checklist',
            phaseTag: 'Aquecimento',
            messageType: 'text',
            speed,
            text: `É *amanhã* a nossa imersão *${productName}*! Começamos às *${fmtTime(d1Ms)}*.\n\nPrepare papel, caneta e reserve seu espaço na sala:\n${effectiveClassUrl}`,
          },
        });
      }

      blueprints.push({
        at: d1Ms - 10 * 60_000,
        actionType: includeMetaChanges ? 'update_meta' : 'send_message',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Dia 1 · Virada AO VIVO',
              phaseTag: 'Ao Vivo',
              nameTemplate: `🔴 AO VIVO DIA 1 | ${productName} #{{numero}}`,
              description: `Sala ao vivo do Dia 1 de ${productName}: ${effectiveClassUrl}`,
              photoUrl: cleanLivePhoto,
              followUpText: `🔴 *COMEÇANDO — DIA 1 DE ${productName}!*\n\nEntre na sala ao vivo agora:\n${effectiveClassUrl}`,
            })
          : {
              title: 'Dia 1 · Abertura da Sala',
              phaseTag: 'Ao Vivo',
              messageType: 'text',
              speed,
              text: `🔴 *COMEÇANDO — DIA 1 DE ${productName}!*\n\n${effectiveClassUrl}`,
            },
      });

      if (d2Ms && Number.isFinite(d2Ms)) {
        blueprints.push({
          at: d2Ms - 10 * 60_000,
          actionType: includeMetaChanges ? 'update_meta' : 'send_message',
          payload: includeMetaChanges
            ? makeIdentityBundle({
                title: 'Dia 2 · Virada AO VIVO',
                phaseTag: 'Ao Vivo',
                nameTemplate: `🔴 AO VIVO DIA 2 | ${productName} #{{numero}}`,
                description: `Sala ao vivo do Dia 2 de ${productName}: ${effectiveClassUrl}`,
                photoUrl: cleanLivePhoto,
                followUpText: `🔴 *DIA 2 AO VIVO — ${productName}!*\n\nEntre na sala agora:\n${effectiveClassUrl}`,
              })
            : {
                title: 'Dia 2 · Abertura da Sala',
                phaseTag: 'Ao Vivo',
                messageType: 'text',
                speed,
                text: `🔴 *DIA 2 AO VIVO — ${productName}!*\n\n${effectiveClassUrl}`,
              },
        });
      }

      blueprints.push({
        at: launchMs,
        actionType: includeMetaChanges ? 'update_meta' : 'send_message',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Oferta Liberada · Capa + Título + Link',
              phaseTag: 'Carrinho Aberto',
              nameTemplate: openGroupPrefix?.trim() || `🟢 VAGAS ABERTAS | ${productName} #{{numero}}`,
              description:
                openDescription?.trim() ||
                `Aplicações e inscrições abertas para ${productName}: ${offerUrl}`,
              photoUrl: cleanOpenPhoto,
              followUpText: `🟢 *CONDIÇÃO EXCLUSIVA DA IMERSÃO LIBERADA!*\n\nQuem estiver na turma garante acesso especial a *${productName}*:\n${offerUrl}`,
            })
          : {
              title: 'Oferta Liberada',
              phaseTag: 'Carrinho Aberto',
              messageType: 'text',
              speed,
              text: `🟢 *CONDIÇÃO EXCLUSIVA LIBERADA — ${productName}!*\n\n${offerUrl}`,
            },
      });

      blueprints.push({
        at: closeMs - 3 * hour,
        actionType: includeMetaChanges ? 'update_meta' : 'send_message',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Últimas Horas da Condição da Imersão',
              phaseTag: 'Últimas Horas',
              nameTemplate: `⏳ ÚLTIMAS HORAS | ${productName} #{{numero}}`,
              description: `Últimas horas da condição especial: ${offerUrl}`,
              photoUrl: cleanOpenPhoto,
              followUpText: `⏳ *ÚLTIMAS HORAS!*\n\nA condição especial liberada na imersão *${productName}* encerra em breve:\n${offerUrl}`,
            })
          : {
              title: 'Últimas Horas',
              phaseTag: 'Últimas Horas',
              messageType: 'text',
              speed,
              text: `⏳ *Últimas horas* para garantir *${productName}*:\n${offerUrl}`,
            },
      });

      blueprints.push({
        at: closeMs,
        actionType: includeMetaChanges ? 'update_meta' : 'close_group',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Encerramento da Imersão',
              phaseTag: 'Encerramento',
              nameTemplate: closeGroupPrefix?.trim() || `🔒 ENCERRADO | ${productName} #{{numero}}`,
              description: closeDescription?.trim() || `Imersão e inscrições encerradas — ${productName}.`,
              photoUrl: cleanClosePhoto,
              groupAccess: 'close',
            })
          : { title: 'Fechar Grupos', phaseTag: 'Encerramento', speed },
      });
    } else {
      // meteoric launch
      if (includeWarmup) {
        blueprints.push({
          at: launchMs - 2 * day,
          actionType: 'send_message',
          payload: {
            title: 'D-2 · Aquecimento & Expectativa',
            phaseTag: 'Aquecimento',
            messageType: 'text',
            speed,
            text: `{Oi|Olá}, pessoal! Aqui é do time *${productName}*.\n\nDaqui a 2 dias, às *${launchTimeLabel}*, vamos liberar uma condição especial *exclusiva para quem estiver neste grupo*.\n\nDeixe as notificações ativadas para não perder o link assim que abrir.`,
          },
        });
        blueprints.push({
          at: launchMs - day,
          actionType: 'send_message',
          payload: {
            title: 'D-1 · Véspera + Enquete',
            phaseTag: 'Aquecimento',
            messageType: 'poll',
            speed,
            text: `Amanhã às ${launchTimeLabel} abrimos as inscrições do ${productName}! Como você está?`,
            choices: ['Já estou pronto(a)!', 'Quero ver os bônus', 'Me avise 1h antes'],
          },
        });
      }

      blueprints.push({
        at: launchMs - hour,
        actionType: 'send_message',
        payload: {
          title: 'Dia D -1h · Lembrete Final',
          phaseTag: 'Aquecimento',
          messageType: 'text',
          speed,
          text: `Falta apenas *1 hora* para a abertura oficial de *${productName}*!\n\nÀs *${launchTimeLabel}* enviamos o link direto aqui no grupo. Fique atento.`,
        },
      });

      if (includeMetaChanges) {
        blueprints.push({
          at: launchMs - 10 * 60_000,
          actionType: 'update_meta',
          payload: makeIdentityBundle({
            title: 'Dia D -10min · Virada Carrinho Aberto',
            phaseTag: 'Carrinho Aberto',
            nameTemplate: openGroupPrefix?.trim() || `🟢 CARRINHO ABERTO | ${productName} #{{numero}}`,
            description:
              openDescription?.trim() ||
              `Inscrições ABERTAS para ${productName}! Link oficial: ${offerUrl}`,
            photoUrl: cleanOpenPhoto,
          }),
        });
      }

      blueprints.push({
        at: launchMs,
        actionType: 'send_message',
        payload: {
          title: 'Dia D · Abertura de Carrinho',
          phaseTag: 'Carrinho Aberto',
          messageType: 'text',
          speed,
          text: `*INSCRIÇÕES ABERTAS — ${productName}*!\n\nA condição especial para este grupo já está liberada:\n${offerUrl}\n\nGaranta sua vaga agora enquanto os bônus estão ativos.`,
        },
      });

      blueprints.push({
        at: launchMs + 4 * hour,
        actionType: 'send_message',
        payload: {
          title: 'Dia D +4h · Prova Social & Dúvidas',
          phaseTag: 'Carrinho Aberto',
          messageType: 'text',
          speed,
          text: `Muitas pessoas do grupo já garantiram a vaga em *${productName}*!\n\nSe ainda ficou com alguma dúvida antes de finalizar, o link oficial segue ativo aqui:\n${offerUrl}`,
        },
      });

      const closeMs = closeAt ? new Date(closeAt).getTime() : launchMs + 14 * hour;
      blueprints.push({
        at: Math.max(launchMs + 6 * hour, closeMs - 2 * hour),
        actionType: includeMetaChanges ? 'update_meta' : 'send_message',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Últimas Horas · Capa + Título',
              phaseTag: 'Últimas Horas',
              nameTemplate: `⏳ ÚLTIMAS HORAS | ${productName} #{{numero}}`,
              description: `Últimas horas para entrar em ${productName}: ${offerUrl}`,
              photoUrl: cleanOpenPhoto,
              followUpText: `⏳ *Últimas horas!* O prazo da condição especial de *${productName}* encerra em breve.\n\nAcesse antes de fechar:\n${offerUrl}`,
            })
          : {
              title: 'Dia D +12h · Últimas Horas',
              phaseTag: 'Últimas Horas',
              messageType: 'text',
              speed,
              text: `*Últimas horas!* O prazo da condição especial de *${productName}* encerra em breve.\n\nAcesse antes de fechar:\n${offerUrl}`,
            },
      });

      blueprints.push({
        at: closeMs,
        actionType: includeMetaChanges ? 'update_meta' : 'close_group',
        payload: includeMetaChanges
          ? makeIdentityBundle({
              title: 'Encerramento · Fechar & Renomear Grupos',
              phaseTag: 'Encerramento',
              nameTemplate: closeGroupPrefix?.trim() || `🔒 ENCERRADO | ${productName} #{{numero}}`,
              description: closeDescription?.trim() || `Lançamento encerrado — ${productName}.`,
              photoUrl: cleanClosePhoto,
              groupAccess: 'close',
            })
          : { title: 'Dia D +14h · Encerrar & Fechar Grupos', phaseTag: 'Encerramento', speed },
      });
    }

    const createdSchedules = [];
    for (const bp of blueprints) {
      if (bp.at < minValidMs) continue;
      const scheduledDate = new Date(bp.at);
      const created = await prisma.scheduledAction.create({
        data: {
          campaignId,
          actionType: bp.actionType,
          scheduledFor: scheduledDate,
          recurrenceRule: null,
          payload: bp.payload as object,
          status: 'pending',
        },
      });
      await replaceScheduleJob(created.id, Math.max(0, bp.at - Date.now()));
      createdSchedules.push(created);
    }

    return reply.code(201).send({
      created: createdSchedules.length,
      skippedPast: blueprints.length - createdSchedules.length,
      schedules: createdSchedules,
    });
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

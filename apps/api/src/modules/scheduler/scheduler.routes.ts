import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isAllowedMediaRef } from '../../lib/media-resolver.js';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { schedulerQueue } from '../../queues/queues.js';

const mediaRefSchema = z
  .string()
  .min(1)
  .refine(isAllowedMediaRef, 'Envie um arquivo ou informe uma URL http(s) válida');

const schedulePayloadSchema = z.object({
  title: z.string().max(120).optional(),
  messageType: z
    .enum(['text', 'image', 'video', 'audio', 'ptt', 'document', 'poll'])
    .optional(),
  text: z.string().max(4000).optional(),
  fileUrl: mediaRefSchema.optional(),
  fileName: z.string().max(180).optional(),
  choices: z.array(z.string().min(1).max(100)).max(12).optional(),
  metaKind: z.enum(['rename', 'description', 'photo']).optional(),
  namePrefix: z.string().max(80).optional(),
  description: z.string().max(512).optional(),
  photoUrl: mediaRefSchema.optional(),
  targetGroupIds: z.array(z.string().uuid()).max(200).optional(),
  speed: z.enum(['safe', 'normal', 'fast']).optional(),
});

const createScheduleSchema = z.object({
  campaignId: z.string().uuid(),
  actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']),
  scheduledFor: z.string().datetime().optional(),
  sendNow: z.boolean().optional(),
  recurrenceRule: z.enum(['none', 'daily', 'weekdays']).optional(),
  payload: schedulePayloadSchema,
});

const updateScheduleSchema = z.object({
  actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']).optional(),
  scheduledFor: z.string().datetime().optional(),
  recurrenceRule: z.enum(['none', 'daily', 'weekdays']).optional(),
  payload: schedulePayloadSchema.optional(),
});

const playbookSchema = z.object({
  launchAt: z.string().datetime(),
  productName: z.string().trim().min(2).max(100),
  offerUrl: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'Informe um link http:// ou https:// válido'),
  openGroupPrefix: z.string().trim().max(70).optional(),
  includeWarmup: z.boolean().default(true),
  includeMetaChanges: z.boolean().default(true),
  speed: z.enum(['safe', 'normal', 'fast']).default('normal'),
});

async function replaceScheduleJob(scheduleId: string, delayMs: number) {
  const existingJob = await schedulerQueue.getJob(`sched_${scheduleId}`).catch(() => null);
  if (existingJob) {
    await existingJob.remove().catch(() => {});
  }
  await schedulerQueue.add(
    'execute-scheduled-action',
    { scheduledActionId: scheduleId },
    { delay: Math.max(0, delayMs), jobId: `sched_${scheduleId}` },
  );
}

export async function schedulerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/campaigns/:campaignId/schedules', async (request) => {
    const { campaignId } = request.params as { campaignId: string };
    const schedules = await prisma.scheduledAction.findMany({
      where: { campaignId },
      orderBy: { scheduledFor: 'asc' },
    });
    return { schedules };
  });

  app.post('/api/schedules', async (request, reply) => {
    const parsed = createScheduleSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findUnique({
      where: { id: parsed.data.campaignId },
      select: { id: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const sendNow = Boolean(parsed.data.sendNow);
    const scheduledDate = sendNow
      ? new Date()
      : parsed.data.scheduledFor
        ? new Date(parsed.data.scheduledFor)
        : new Date();
    const delayMs = sendNow ? 0 : Math.max(0, scheduledDate.getTime() - Date.now());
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
        payload: parsed.data.payload,
        status: 'pending',
      },
    });

    await replaceScheduleJob(schedule.id, delayMs);
    return reply.code(201).send({ schedule });
  });

  app.patch('/api/schedules/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateScheduleSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });
    if (existing.status !== 'pending' && existing.status !== 'failed') {
      return reply.code(409).send({ error: 'Apenas agendamentos pendentes ou com falha podem ser editados.' });
    }

    const nextScheduledFor = parsed.data.scheduledFor
      ? new Date(parsed.data.scheduledFor)
      : existing.scheduledFor;
    const nextRec =
      parsed.data.recurrenceRule !== undefined
        ? parsed.data.recurrenceRule === 'none'
          ? null
          : parsed.data.recurrenceRule
        : existing.recurrenceRule;

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const { executionReport: _oldReport, ...cleanPrev } = prevPayload;
    const nextPayload = parsed.data.payload ? { ...cleanPrev, ...parsed.data.payload } : cleanPrev;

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

    const delayMs = Math.max(0, nextScheduledFor.getTime() - Date.now());
    await replaceScheduleJob(schedule.id, delayMs);
    return { schedule };
  });

  app.post('/api/schedules/:id/run-now', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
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
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const prevPayload =
      existing.payload && typeof existing.payload === 'object'
        ? (existing.payload as Record<string, unknown>)
        : {};
    const { executionReport: _oldReport, ...cleanPayload } = prevPayload;
    const baseTitle = typeof cleanPayload.title === 'string' && cleanPayload.title ? `${cleanPayload.title} (Cópia)` : undefined;
    const nextDate = new Date(Math.max(Date.now(), existing.scheduledFor.getTime()) + 60 * 60 * 1000);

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

  app.post('/api/schedules/:id/retry', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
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

    const { executionReport: _oldReport, ...cleanPayload } = prevPayload;
    const nextPayload =
      failedIds.length > 0 ? { ...cleanPayload, targetGroupIds: failedIds } : cleanPayload;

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
    const { campaignId } = request.params as { campaignId: string };
    const parsed = playbookSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, name: true },
    });
    if (!campaign) return reply.code(404).send({ error: 'Campanha não encontrada' });

    const { launchAt, productName, offerUrl, openGroupPrefix, includeWarmup, includeMetaChanges, speed } =
      parsed.data;
    const launchMs = new Date(launchAt).getTime();
    const minValidMs = Date.now() + 60_000;
    const hour = 3600_000;
    const day = 24 * hour;

    const launchTimeLabel = new Date(launchMs).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });

    const blueprints: Array<{
      at: number;
      actionType: 'send_message' | 'open_group' | 'close_group' | 'update_meta';
      payload: Record<string, unknown>;
    }> = [];

    if (includeWarmup) {
      blueprints.push({
        at: launchMs - 2 * day,
        actionType: 'send_message',
        payload: {
          title: 'D-2 · Aquecimento & Expectativa',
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
        messageType: 'text',
        speed,
        text: `Falta apenas *1 hora* para a abertura oficial de *${productName}*!\n\nÀs *${launchTimeLabel}* enviamos o link direto aqui no grupo. Fique atento.`,
      },
    });

    if (includeMetaChanges) {
      blueprints.push({
        at: launchMs - 10 * 60_000,
        actionType: 'update_meta',
        payload: {
          title: 'Dia D -10min · Renomear Grupos (Aberto)',
          metaKind: 'rename',
          namePrefix: openGroupPrefix || `[ABERTO] ${productName}`,
          speed,
        },
      });
    }

    blueprints.push({
      at: launchMs,
      actionType: 'send_message',
      payload: {
        title: 'Dia D · Abertura de Carrinho',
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
        messageType: 'text',
        speed,
        text: `Muitas pessoas do grupo já garantiram a vaga em *${productName}*!\n\nSe ainda ficou com alguma dúvida antes de finalizar, o link oficial segue ativo aqui:\n${offerUrl}`,
      },
    });

    blueprints.push({
      at: launchMs + 12 * hour,
      actionType: 'send_message',
      payload: {
        title: 'Dia D +12h · Últimas Horas',
        messageType: 'text',
        speed,
        text: `*Últimas horas!* O prazo da condição especial de *${productName}* encerra em breve.\n\nAcesse antes de fechar:\n${offerUrl}`,
      },
    });

    blueprints.push({
      at: launchMs + 14 * hour,
      actionType: 'close_group',
      payload: {
        title: 'Dia D +14h · Encerrar & Fechar Grupos',
        speed,
      },
    });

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
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const job = await schedulerQueue.getJob(`sched_${id}`).catch(() => null);
    if (job) await job.remove().catch(() => {});

    await prisma.scheduledAction.delete({ where: { id } });
    return { ok: true };
  });
}

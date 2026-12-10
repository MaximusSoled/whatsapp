import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { schedulerQueue } from '../../queues/queues.js';

const createScheduleSchema = z.object({
  campaignId: z.string().uuid(),
  actionType: z.enum(['send_message', 'open_group', 'close_group', 'update_meta']),
  scheduledFor: z.string().datetime(),
  recurrenceRule: z.enum(['none', 'daily', 'weekdays']).optional(),
  payload: z.object({
    messageType: z.enum(['text', 'image', 'video', 'audio', 'ptt', 'document', 'poll', 'menu']).optional(),
    text: z.string().optional(),
    fileUrl: z.string().optional(),
    choices: z.array(z.string()).optional(),
    mentionAll: z.boolean().optional(),
    namePrefix: z.string().optional(),
    description: z.string().optional(),
  }),
});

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

    const scheduledDate = new Date(parsed.data.scheduledFor);
    const delayMs = Math.max(0, scheduledDate.getTime() - Date.now());
    const rec =
      parsed.data.recurrenceRule && parsed.data.recurrenceRule !== 'none'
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

    await schedulerQueue.add(
      'execute-scheduled-action',
      { scheduledActionId: schedule.id },
      { delay: delayMs, jobId: `sched_${schedule.id}` },
    );

    return reply.code(201).send({ schedule });
  });

  app.delete('/api/schedules/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.scheduledAction.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Agendamento não encontrado' });

    const job = await schedulerQueue.getJob(`sched_${id}`);
    if (job) await job.remove();

    await prisma.scheduledAction.delete({ where: { id } });
    return { ok: true };
  });
}

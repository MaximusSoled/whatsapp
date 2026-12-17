import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.guard.js';
import { analyzeAzaGroups, runScheduledAzaMonitor } from './aza-monitor.service.js';
import {
  cancelFollowupTask,
  createFollowupTask,
  listConnectedGroups,
  listFollowupTasks,
  processFollowupTasks,
  toggleFollowupTaskStatus,
} from './followup-tasks.service.js';

const createTaskSchema = z.object({
  contactName: z.string().min(1),
  groupNameMatch: z.string().min(1),
  groupJid: z.string().optional(),
  topic: z.string().min(2),
  alertGroupName: z.string().optional(),
  intervalMinutes: z.number().int().min(15).max(1440).optional(),
  firstFollowupMinutes: z.number().int().min(0).max(1440).optional(),
  startHour: z.number().int().min(0).max(23).optional(),
  endHour: z.number().int().min(1).max(24).optional(),
  maxFollowups: z.number().int().min(1).max(20).optional(),
});

export async function followupsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/followups', async () => {
    const tasks = await listFollowupTasks();
    return { tasks };
  });

  app.get('/api/followups/groups', async (_request, reply) => {
    try {
      const groups = await listConnectedGroups();
      return { groups };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao listar grupos do WhatsApp',
      });
    }
  });

  app.post('/api/followups', async (request, reply) => {
    const parsed = createTaskSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Preencha todos os campos obrigatórios corretamente.' });
    }
    const task = await createFollowupTask(parsed.data);
    return reply.code(201).send({ task });
  });

  app.patch('/api/followups/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const task = await toggleFollowupTaskStatus(id);
    if (!task) return reply.code(404).send({ error: 'Tarefa não encontrada' });
    return { task };
  });

  app.delete('/api/followups/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const ok = await cancelFollowupTask(id);
    if (!ok) return reply.code(404).send({ error: 'Tarefa não encontrada' });
    return { ok: true };
  });

  app.post('/api/followups/check', async (_request, reply) => {
    try {
      return await processFollowupTasks();
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao verificar tarefas',
      });
    }
  });

  app.get('/api/aza-monitor', async (_request, reply) => {
    try {
      const report = await analyzeAzaGroups();
      if (!report) {
        return reply.code(404).send({ error: 'Nenhuma instância Evolution conectada encontrada' });
      }
      return report;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao analisar grupos AZA',
      });
    }
  });

  app.post('/api/aza-monitor/notify', async (_request, reply) => {
    try {
      return await runScheduledAzaMonitor(true);
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao enviar alerta AZA',
      });
    }
  });
}

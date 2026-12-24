import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/auth.guard.js';
import { analyzeAzaGroups, runScheduledAzaMonitor } from './aza-monitor.service.js';
import {
  getAzaMonitorSettings,
  getAzaWhitelist,
  removeAzaClient,
  updateAzaClient,
  updateAzaMonitorSettings,
  upsertAzaClient,
} from './aza-whitelist.service.js';
import {
  cancelFollowupTask,
  createFollowupTask,
  listConnectedGroups,
  listFollowupTasks,
  processFollowupTasks,
  toggleFollowupTaskStatus,
} from './followup-tasks.service.js';

const createTaskSchema = z.object({
  contactName: z.string().min(1).max(120),
  groupNameMatch: z.string().min(1).max(160),
  groupJid: z.string().max(120).optional(),
  topic: z.string().min(2).max(500),
  alertGroupName: z.string().max(160).optional(),
  intervalMinutes: z.number().int().min(15).max(1440).optional(),
  firstFollowupMinutes: z.number().int().min(0).max(1440).optional(),
  startHour: z.number().int().min(0).max(23).optional(),
  endHour: z.number().int().min(1).max(24).optional(),
  maxFollowups: z.number().int().min(1).max(20).optional(),
});

const upsertWhitelistClientSchema = z.object({
  groupJid: z.string().min(5).max(120),
  name: z.string().min(1).max(120),
  groupName: z.string().max(160).optional(),
  adAccountId: z.string().max(64).optional(),
  crm: z.enum(['Kinbox', 'Rise Ops']).optional(),
  crmEnvVar: z.string().max(80).optional(),
  active: z.boolean().optional(),
});

const updateWhitelistClientSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  groupName: z.string().max(160).optional(),
  adAccountId: z.string().max(64).optional(),
  crm: z.enum(['Kinbox', 'Rise Ops']).nullable().optional(),
  crmEnvVar: z.string().max(80).nullable().optional(),
  active: z.boolean().optional(),
});

const updateAzaSettingsSchema = z.object({
  alertGroupName: z.string().min(1).max(160).optional(),
  alertGroupJid: z.string().max(120).nullable().optional(),
  nonUrgentWaitMinutes: z.number().int().min(1).max(240).optional(),
  businessIntervalMinutes: z.number().int().min(5).max(360).optional(),
  offHoursIntervalMinutes: z.number().int().min(15).max(720).optional(),
});

export async function followupsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/followups', async () => {
    const tasks = await listFollowupTasks();
    return { tasks };
  });

  app.get('/api/followups/groups', async (request, reply) => {
    try {
      const groups = await listConnectedGroups();
      return { groups };
    } catch (err) {
      request.log.error({ err }, 'Failed to list connected WhatsApp groups');
      return reply.code(502).send({ error: 'Erro ao listar grupos do WhatsApp' });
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

  app.post('/api/followups/check', async (request, reply) => {
    try {
      return await processFollowupTasks();
    } catch (err) {
      request.log.error({ err }, 'Failed to process followup tasks');
      return reply.code(502).send({ error: 'Erro ao verificar tarefas' });
    }
  });

  app.get('/api/aza-monitor', async (request, reply) => {
    try {
      const report = await analyzeAzaGroups();
      if (!report) {
        return reply.code(404).send({ error: 'Nenhuma instância Evolution conectada encontrada' });
      }
      return report;
    } catch (err) {
      request.log.error({ err }, 'Failed to analyze AZA groups');
      return reply.code(502).send({ error: 'Erro ao analisar grupos AZA' });
    }
  });

  app.post('/api/aza-monitor/notify', async (request, reply) => {
    try {
      return await runScheduledAzaMonitor(true);
    } catch (err) {
      request.log.error({ err }, 'Failed to send AZA alert');
      return reply.code(502).send({ error: 'Erro ao enviar alerta AZA' });
    }
  });

  // Flexible AZA Whitelist & Monitor Settings CRUD
  app.get('/api/aza-whitelist', async () => {
    const [clients, settings] = await Promise.all([
      getAzaWhitelist(true),
      getAzaMonitorSettings(),
    ]);
    return { clients, settings };
  });

  app.post('/api/aza-whitelist', async (request, reply) => {
    const parsed = upsertWhitelistClientSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados do cliente/grupo inválidos.', details: parsed.error.flatten() });
    }
    const client = await upsertAzaClient(parsed.data);
    return reply.code(201).send({ client });
  });

  app.patch('/api/aza-whitelist/:groupJid', async (request, reply) => {
    const rawJid = (request.params as { groupJid: string }).groupJid;
    let groupJid: string;
    try {
      groupJid = decodeURIComponent(rawJid);
    } catch {
      return reply.code(400).send({ error: 'groupJid malformado' });
    }

    const parsed = updateWhitelistClientSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Dados inválidos.', details: parsed.error.flatten() });
    }

    const updated = await updateAzaClient(groupJid, {
      ...parsed.data,
      crm: parsed.data.crm === null ? undefined : parsed.data.crm,
      crmEnvVar: parsed.data.crmEnvVar === null ? '' : parsed.data.crmEnvVar,
    });
    if (!updated) return reply.code(404).send({ error: 'Grupo não encontrado na Whitelist' });
    return { client: updated };
  });

  app.delete('/api/aza-whitelist/:groupJid', async (request, reply) => {
    const rawJid = (request.params as { groupJid: string }).groupJid;
    let groupJid: string;
    try {
      groupJid = decodeURIComponent(rawJid);
    } catch {
      return reply.code(400).send({ error: 'groupJid malformado' });
    }

    const removed = await removeAzaClient(groupJid);
    if (!removed) return reply.code(404).send({ error: 'Grupo não encontrado na Whitelist' });
    return { ok: true };
  });

  app.patch('/api/aza-settings', async (request, reply) => {
    const parsed = updateAzaSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Configurações inválidas.', details: parsed.error.flatten() });
    }
    const settings = await updateAzaMonitorSettings(parsed.data);
    return { settings };
  });
}

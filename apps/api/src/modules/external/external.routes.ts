import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { timingSafeStringEqual } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { getProvider } from '../../providers/provider.factory.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { authenticate } from '../auth/auth.guard.js';
import { extractRequestedProjectId, resolveOptionalProjectId } from '../projects/project-context.js';
import { analyzeAzaGroups, getAzaTeamReport, runScheduledAzaMonitor } from './aza-monitor.service.js';
import {
  getAzaMonitorSettings,
  getAzaWhitelist,
  removeAzaClient,
  upsertAzaClient,
} from './aza-whitelist.service.js';
import {
  cancelFollowupTask,
  createFollowupTask,
  listFollowupTasks,
  processFollowupTasks,
} from './followup-tasks.service.js';
import {
  AUTOMATION_GROUP_JID,
  debugAutomationGroup,
  markAutomationMessageAsBot,
  pollAutomationGroupCommands,
} from './group-command.service.js';

async function externalAuthenticate(request: FastifyRequest, reply: FastifyReply) {
  const expectedKey = (process.env.EXTERNAL_API_KEY || '').trim();
  const headerKey = String(request.headers['x-api-key'] || '').trim();
  const authHeader = String(request.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (
    expectedKey &&
    ((headerKey && timingSafeStringEqual(headerKey, expectedKey)) ||
      (bearerToken && timingSafeStringEqual(bearerToken, expectedKey)))
  ) {
    return;
  }

  try {
    await authenticate(request, reply);
    return;
  } catch {
    if (!reply.sent) {
      return reply.code(401).send({
        error: 'Unauthorized. Provide x-api-key (EXTERNAL_API_KEY) or a valid Bearer JWT from POST /api/auth/login.',
      });
    }
  }
}

const httpUrlSchema = z.string().url().refine(isValidHttpUrl, 'Apenas URLs http:// ou https:// são permitidas');

const sendMessageSchema = z.object({
  to: z.string().min(4),
  text: z.string().min(1).optional(),
  mediaUrl: httpUrlSchema.optional(),
  imageUrl: httpUrlSchema.optional(),
  imageBase64: z.string().min(16).optional(),
  mediaBase64: z.string().min(16).optional(),
  mediaType: z.enum(['image', 'video', 'audio', 'ptt', 'document']).default('image'),
  caption: z.string().optional(),
  docName: z.string().optional(),
  mentionAll: z.boolean().optional(),
  mentions: z.union([z.enum(['all']), z.array(z.string().min(4))]).optional(),
  instanceId: z.string().uuid().optional(),
});

function normalizeBase64Media(raw: string): { base64: string; mimeType?: string } {
  const trimmed = raw.trim();
  const match = /^data:([^;]+);base64,(.+)$/i.exec(trimmed);
  if (match) {
    return { mimeType: match[1].trim(), base64: match[2].trim() };
  }
  return { base64: trimmed };
}

async function resolveInstance(instanceId?: string, projectId?: string) {
  if (instanceId) {
    return prisma.instance.findFirst({
      where: { id: instanceId, ...(projectId ? { projectId } : {}) },
    });
  }
  const connected = await prisma.instance.findFirst({
    where: { status: 'connected', ...(projectId ? { projectId } : {}) },
    orderBy: { lastSeenAt: 'desc' },
  });
  if (connected) return connected;
  return prisma.instance.findFirst({
    where: projectId ? { projectId } : undefined,
    orderBy: { createdAt: 'desc' },
  });
}

export async function externalRoutes(app: FastifyInstance) {
  app.addHook('preHandler', externalAuthenticate);

  app.get('/api/external/instances', async (request) => {
    const reqProj = extractRequestedProjectId(request);
    const projectId = reqProj.provided ? await resolveOptionalProjectId(request) : undefined;
    const instances = await prisma.instance.findMany({
      where: projectId ? { projectId } : undefined,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        provider: true,
        phoneNumber: true,
        status: true,
        lastSeenAt: true,
      },
    });
    return { instances };
  });

  app.get('/api/external/groups', async (request, reply) => {
    const { instanceId } = request.query as { instanceId?: string };
    const reqProj = extractRequestedProjectId(request);
    const projectId = reqProj.provided ? await resolveOptionalProjectId(request) : undefined;
    const instance = await resolveInstance(instanceId, projectId);

    if (!instance) {
      return reply.code(404).send({ error: 'Nenhuma instância encontrada' });
    }

    const provider = getProvider(instance.provider);
    if (!(provider instanceof EvolutionProvider)) {
      return reply.code(400).send({ error: 'Listagem de grupos disponível apenas para Evolution API v2' });
    }

    try {
      const groups = await provider.fetchAllGroups(instance.apiToken);
      return {
        instance: {
          id: instance.id,
          name: instance.name,
          phoneNumber: instance.phoneNumber,
          status: instance.status,
        },
        groups,
      };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao buscar grupos no WhatsApp',
      });
    }
  });

  app.post(
    '/api/external/send-message',
    { bodyLimit: 25 * 1024 * 1024 },
    async (request, reply) => {
    const parsed = sendMessageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const {
      to,
      text,
      mediaUrl,
      imageUrl,
      imageBase64,
      mediaBase64,
      mediaType,
      caption,
      docName,
      mentionAll,
      mentions,
      instanceId,
    } = parsed.data;

    const normalizedBase64 = imageBase64
      ? normalizeBase64Media(imageBase64)
      : mediaBase64
        ? normalizeBase64Media(mediaBase64)
        : undefined;

    const resolvedMedia = imageUrl || mediaUrl || normalizedBase64?.base64;
    const resolvedMediaType = imageUrl || imageBase64 ? 'image' : mediaType;

    if (!text && !resolvedMedia) {
      return reply.code(400).send({
        error: 'Informe "text", "imageUrl", "imageBase64" ou "mediaUrl" para enviar a mensagem',
      });
    }

    const reqProj = extractRequestedProjectId(request);
    const projectId = reqProj.provided ? await resolveOptionalProjectId(request) : undefined;
    const instance = await resolveInstance(instanceId, projectId);
    if (!instance) {
      return reply.code(404).send({ error: 'Nenhuma instância encontrada' });
    }

    const provider = getProvider(instance.provider);

    const resolvedMentions: string | string[] | undefined = Array.isArray(mentions) ? mentions : undefined;

    try {
      const result = resolvedMedia
        ? await provider.sendMedia(instance.apiToken, {
            to,
            type: resolvedMediaType,
            fileUrl: resolvedMedia,
            caption: caption ?? text,
            docName,
            mimeType: normalizedBase64?.mimeType,
            mentions: resolvedMentions,
          })
        : await provider.sendText(instance.apiToken, {
            to,
            text: text!,
            mentions: resolvedMentions,
          });

      if (to === AUTOMATION_GROUP_JID) {
        await markAutomationMessageAsBot(result.messageId, caption ?? text);
      }

      return {
        ok: true,
        instanceId: instance.id,
        to,
        messageId: result.messageId ?? null,
        mentionedCount: Array.isArray(resolvedMentions) ? resolvedMentions.length : undefined,
      };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao enviar mensagem no WhatsApp',
      });
    }
  });

  app.get('/api/external/aza-monitor', async (_request, reply) => {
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

  app.get('/api/external/aza-team', async (_request, reply) => {
    try {
      const report = await getAzaTeamReport();
      if (!report) {
        return reply.code(404).send({ error: 'Nenhuma instância Evolution conectada encontrada' });
      }
      return report;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao mapear equipe nos grupos',
      });
    }
  });

  app.post('/api/external/aza-monitor/notify', async (request, reply) => {
    const body = (request.body || {}) as { force?: boolean; to?: string };
    try {
      const result = await runScheduledAzaMonitor(body.force ?? true, body.to);
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao executar monitor AZA',
      });
    }
  });

  app.get('/api/external/followups', async () => {
    const tasks = await listFollowupTasks();
    return { tasks };
  });

  app.post('/api/external/followups', async (request, reply) => {
    const schema = z.object({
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
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const task = await createFollowupTask(parsed.data);
    return reply.code(201).send({ task });
  });

  app.delete('/api/external/followups/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const removed = await cancelFollowupTask(id);
    if (!removed) return reply.code(404).send({ error: 'Tarefa não encontrada' });
    return { ok: true };
  });

  app.post('/api/external/followups/check', async (_request, reply) => {
    try {
      const result = await processFollowupTasks();
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao verificar tarefas de follow-up',
      });
    }
  });

  app.get('/api/external/debug-automation', async () => {
    return debugAutomationGroup();
  });

  app.post('/api/external/group-commands/poll', async (request) => {
    const body = (request.body || {}) as { forceLatest?: boolean };
    return pollAutomationGroupCommands(Boolean(body.forceLatest));
  });

  app.get('/api/external/messages', async (request, reply) => {
    const schema = z.object({
      to: z.string().min(4),
      limit: z.coerce.number().int().min(1).max(100).default(30),
      instanceId: z.string().uuid().optional(),
    });
    const parsed = schema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const { to, limit, instanceId } = parsed.data;
    const reqProj = extractRequestedProjectId(request);
    const projectId = reqProj.provided ? await resolveOptionalProjectId(request) : undefined;
    const instance = await resolveInstance(instanceId, projectId);
    if (!instance) {
      return reply.code(404).send({ error: 'Nenhuma instância encontrada' });
    }

    const provider = getProvider(instance.provider);
    if (!(provider instanceof EvolutionProvider)) {
      return reply.code(400).send({ error: 'Leitura de mensagens disponível apenas para instâncias Evolution' });
    }

    try {
      const normalizedTo = to.includes('@') ? to : `${to.replace(/\D/g, '')}@s.whatsapp.net`;
      const rawMessages = await provider.fetchGroupMessages(instance.apiToken, normalizedTo, limit);
      const messages = rawMessages.map((m) => ({
        id: m.id,
        fromMe: m.fromMe,
        sender: m.pushName || m.participant || (m.fromMe ? instance.name : normalizedTo),
        pushName: m.pushName ?? null,
        participant: m.participant ?? null,
        text: m.text,
        hasAudio: Boolean(m.hasAudio),
        timestamp: m.timestamp,
      }));
      return {
        ok: true,
        instanceId: instance.id,
        instanceName: instance.name,
        to: normalizedTo,
        count: messages.length,
        messages,
      };
    } catch (err) {
      request.log.error({ err }, 'Failed to fetch external WhatsApp messages');
      return reply.code(502).send({
        error: 'Erro ao buscar mensagens do WhatsApp',
      });
    }
  });

  app.get('/api/external/aza-whitelist', async () => {
    const [clients, settings] = await Promise.all([
      getAzaWhitelist(true),
      getAzaMonitorSettings(),
    ]);
    return { ok: true, count: clients.length, clients, settings };
  });

  app.post('/api/external/aza-whitelist', async (request, reply) => {
    const schema = z.object({
      groupJid: z.string().min(5).max(120),
      name: z.string().min(1).max(120),
      groupName: z.string().max(160).optional(),
      adAccountId: z.string().max(64).optional(),
      crm: z.enum(['Kinbox', 'Rise Ops']).optional(),
      crmEnvVar: z.string().max(80).optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const client = await upsertAzaClient(parsed.data);
    return reply.code(201).send({ ok: true, client });
  });

  app.delete('/api/external/aza-whitelist/:groupJid', async (request, reply) => {
    let groupJid: string;
    try {
      groupJid = decodeURIComponent((request.params as { groupJid: string }).groupJid);
    } catch {
      return reply.code(400).send({ error: 'groupJid malformado' });
    }
    const removed = await removeAzaClient(groupJid);
    if (!removed) return reply.code(404).send({ error: 'Grupo não encontrado na Whitelist' });
    return { ok: true };
  });
}

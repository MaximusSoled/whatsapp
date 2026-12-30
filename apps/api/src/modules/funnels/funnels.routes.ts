import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { funnelQueue } from '../../queues/queues.js';
import { cancelFunnelExecutionJobs, startFunnelExecution } from './funnel-engine.js';
import { resolveRequestProject } from '../projects/project-context.js';

const FOREIGN_PHONE_CONFLICT_MSG =
  'Este telefone já está cadastrado em outro cliente/projeto. Na Fase 1, o número de WhatsApp é único globalmente.';

async function validateFunnelProjectRefs(
  projectId: string,
  campaignId?: string | null,
  instanceId?: string | null,
): Promise<string | null> {
  if (campaignId) {
    const campaign = await prisma.campaign.findFirst({
      where: { id: campaignId, projectId },
      select: { id: true },
    });
    if (!campaign) return 'Campanha não encontrada neste cliente/projeto.';
  }
  if (instanceId) {
    const instance = await prisma.instance.findFirst({
      where: { id: instanceId, projectId },
      select: { id: true },
    });
    if (!instance) return 'Instância/chip não encontrada neste cliente/projeto.';
  }
  return null;
}

const saveFunnelSchema = z.object({
  name: z.string().min(2).max(100),
  folder: z.string().min(1).max(60).default('Geral'),
  campaignId: z.string().uuid().nullable().optional(),
  instanceId: z.string().uuid().nullable().optional(),
  productFilter: z.string().nullable().optional(),
  triggerType: z.string().default('manual'),
  triggerKey: z.string().optional(),
  priority: z.number().int().min(1).max(9999).default(100),
  active: z.boolean().default(true),
  nodes: z.array(
    z.object({
      id: z.string(),
      type: z.enum([
        'start',
        'content',
        'message',
        'audio',
        'menu',
        'delay',
        'wait_reply',
        'condition',
        'randomizer',
        'tag',
        'subfunnel',
        'webhook',
        'group_action',
        'end',
      ]),
      label: z.string().optional(),
      position: z.object({ x: z.number(), y: z.number() }),
      data: z.record(z.string(), z.unknown()),
    }),
  ),
  edges: z.array(
    z.object({
      sourceNodeId: z.string(),
      targetNodeId: z.string(),
      sourceHandle: z.string().nullable().optional(),
      label: z.string().optional(),
    }),
  ),
});

export async function funnelsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/funnels', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const funnels = await prisma.funnel.findMany({
      where: { projectId: project.id },
      orderBy: [{ folder: 'asc' }, { updatedAt: 'desc' }],
      include: { _count: { select: { nodes: true, executions: true } } },
    });
    return { funnels };
  });

  app.get('/api/funnels/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    let funnel = await prisma.funnel.findFirst({
      where: { id, projectId: project.id },
      include: { nodes: true, edges: true },
    });
    if (!funnel) return reply.code(404).send({ error: 'Funil não encontrado' });
    if (!funnel.webhookToken) {
      funnel = await prisma.funnel.update({
        where: { id },
        data: { webhookToken: crypto.randomBytes(12).toString('hex') },
        include: { nodes: true, edges: true },
      });
    }
    return { funnel };
  });

  // Creates a NEW checkout recovery X1 flow ONLY on explicit user click (never alters existing flows — NO-09)
  app.post('/api/funnels/templates/checkout-recovery', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const bodySchema = z.object({
      campaignId: z.string().uuid().optional().nullable(),
      checkoutUrl: z.string().url().optional().or(z.literal('')),
      productName: z.string().trim().max(80).optional(),
      waitMinutes: z.number().int().min(5).max(1440).default(30),
      triggerType: z.enum(['link_clicked', 'checkout_abandoned']).default('link_clicked'),
    });
    const parsed = bodySchema.safeParse(request.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const { campaignId, checkoutUrl, productName, waitMinutes, triggerType } = parsed.data;
    if (campaignId) {
      const camp = await prisma.campaign.findFirst({
        where: { id: campaignId, projectId: project.id },
        select: { id: true },
      });
      if (!camp) return reply.code(404).send({ error: 'Campanha não encontrada neste cliente/projeto.' });
    }

    const startId = 'start';
    const waitId = `delay_${crypto.randomBytes(4).toString('hex')}`;
    const condId = `cond_${crypto.randomBytes(4).toString('hex')}`;
    const endBoughtId = `end_ok_${crypto.randomBytes(4).toString('hex')}`;
    const msgRec1Id = `msg_r1_${crypto.randomBytes(4).toString('hex')}`;
    const wait2Id = `delay2_${crypto.randomBytes(4).toString('hex')}`;
    const cond2Id = `cond2_${crypto.randomBytes(4).toString('hex')}`;
    const endBought2Id = `end_ok2_${crypto.randomBytes(4).toString('hex')}`;
    const msgRec2Id = `msg_r2_${crypto.randomBytes(4).toString('hex')}`;
    const endFinalId = `end_fin_${crypto.randomBytes(4).toString('hex')}`;

    const prodLabel = productName?.trim() || 'sua inscrição';
    const safeCheckout = checkoutUrl?.trim() || '{{checkout_url}}';

    const funnel = await prisma.funnel.create({
      data: {
        projectId: project.id,
        name: `Acompanhamento de checkout${productName ? ` — ${productName}` : ''}`,
        folder: 'Recuperação',
        campaignId: campaignId || null,
        productFilter: productName?.trim() || null,
        triggerType,
        active: true,
        nodes: {
          create: [
            {
              id: startId,
              type: 'start',
              label: 'Início',
              position: { x: 80, y: 200 },
              data: {
                quietHoursEnabled: true,
                quietStartHour: 8,
                quietEndHour: 21,
                excludeBuyers: true,
                excludeTags: ['comprador'],
              },
            },
            {
              id: waitId,
              type: 'delay',
              label: `Esperar ${waitMinutes} min`,
              position: { x: 320, y: 200 },
              data: { seconds: waitMinutes * 60, windowStartHour: 8, windowEndHour: 21 },
            },
            {
              id: condId,
              type: 'condition',
              label: 'Já comprou?',
              position: { x: 560, y: 200 },
              data: {
                combinator: 'OR',
                rules: [
                  { field: 'tag', operator: 'has', value: 'comprador' },
                  { field: 'crm_stage', operator: 'equals', value: 'buyer' },
                ],
              },
            },
            {
              id: endBoughtId,
              type: 'end',
              label: 'Já comprou — encerrar',
              position: { x: 820, y: 80 },
              data: {},
            },
            {
              id: msgRec1Id,
              type: 'content',
              label: 'Mensagem 1 · Ajuda',
              position: { x: 820, y: 280 },
              data: {
                items: [
                  {
                    kind: 'text',
                    text: `Oi, {{primeiro_nome}}! Vi que você deu uma olhada em *${prodLabel}*, mas ainda não finalizou.\n\nFicou alguma dúvida sobre o acesso, formas de pagamento ou bônus? Se quiser retomar de onde parou, é só responder aqui que eu te ajudo.`,
                  },
                  ...(safeCheckout.startsWith('http')
                    ? [{ kind: 'link', label: 'Retomar checkout', url: safeCheckout, text: 'Link seguro para finalizar:' }]
                    : []),
                ],
              },
            },
            {
              id: wait2Id,
              type: 'delay',
              label: 'Esperar 4 horas',
              position: { x: 1080, y: 280 },
              data: { seconds: 4 * 3600, windowStartHour: 8, windowEndHour: 21 },
            },
            {
              id: cond2Id,
              type: 'condition',
              label: 'Comprou depois?',
              position: { x: 1320, y: 280 },
              data: {
                combinator: 'OR',
                rules: [
                  { field: 'tag', operator: 'has', value: 'comprador' },
                  { field: 'crm_stage', operator: 'equals', value: 'buyer' },
                ],
              },
            },
            {
              id: endBought2Id,
              type: 'end',
              label: 'Comprou — encerrar',
              position: { x: 1580, y: 170 },
              data: {},
            },
            {
              id: msgRec2Id,
              type: 'content',
              label: 'Mensagem 2 · Lembrete final',
              position: { x: 1580, y: 360 },
              data: {
                items: [
                  {
                    kind: 'text',
                    text: `{{primeiro_nome}}, passando rapidinho para lembrar que sua vaga em *${prodLabel}* continua disponível por pouco tempo.\n\nQualquer dúvida sobre Pix ou parcelamento, me chama por aqui.`,
                  },
                  ...(safeCheckout.startsWith('http')
                    ? [{ kind: 'link', label: 'Último lembrete checkout', url: safeCheckout, text: 'Garantir minha vaga:' }]
                    : []),
                ],
              },
            },
            {
              id: endFinalId,
              type: 'end',
              label: 'Fim do fluxo',
              position: { x: 1840, y: 360 },
              data: {},
            },
          ],
        },
        edges: {
          create: [
            { sourceNodeId: startId, targetNodeId: waitId },
            { sourceNodeId: waitId, targetNodeId: condId },
            { sourceNodeId: condId, targetNodeId: endBoughtId, sourceHandle: 'true', label: 'Comprou' },
            { sourceNodeId: condId, targetNodeId: msgRec1Id, sourceHandle: 'false', label: 'Não comprou' },
            { sourceNodeId: msgRec1Id, targetNodeId: wait2Id },
            { sourceNodeId: wait2Id, targetNodeId: cond2Id },
            { sourceNodeId: cond2Id, targetNodeId: endBought2Id, sourceHandle: 'true', label: 'Comprou' },
            { sourceNodeId: cond2Id, targetNodeId: msgRec2Id, sourceHandle: 'false', label: 'Não comprou' },
            { sourceNodeId: msgRec2Id, targetNodeId: endFinalId },
          ],
        },
      },
      include: { nodes: true, edges: true },
    });

    return reply.code(201).send({ funnel });
  });

  app.get('/api/funnels/:id/executions', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const funnel = await prisma.funnel.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!funnel) return reply.code(404).send({ error: 'Funil não encontrado' });

    const executions = await prisma.funnelExecution.findMany({
      where: { funnelId: id },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { contact: { select: { id: true, name: true, phone: true } } },
    });
    return { executions };
  });

  app.post('/api/funnels/:id/executions/:execId/:action', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id, execId, action } = request.params as {
      id: string;
      execId: string;
      action: 'pause' | 'resume' | 'cancel';
    };
    const exec = await prisma.funnelExecution.findFirst({
      where: { id: execId, funnelId: id, funnel: { projectId: project.id } },
    });
    if (!exec) return reply.code(404).send({ error: 'Execução não encontrada' });

    if (action === 'pause') {
      await cancelFunnelExecutionJobs(exec.id);
      const updated = await prisma.funnelExecution.update({
        where: { id: exec.id },
        data: { status: 'paused' },
      });
      return { execution: updated };
    }
    if (action === 'cancel') {
      await cancelFunnelExecutionJobs(exec.id);
      const updated = await prisma.funnelExecution.update({
        where: { id: exec.id },
        data: { status: 'canceled' },
      });
      return { execution: updated };
    }
    if (action === 'resume') {
      const { canResumeFunnelExecution } = await import('../../lib/daily-limit.js');
      if (!canResumeFunnelExecution(exec.status)) {
        return reply.code(400).send({
          error: 'Apenas execuções pausadas ou com falha podem ser retomadas.',
        });
      }
      const updated = await prisma.funnelExecution.update({
        where: { id: exec.id },
        data: { status: 'running' },
      });
      await funnelQueue.add(
        'step-funnel',
        { executionId: exec.id },
        { jobId: `funnel-resume-${exec.id}-${Date.now()}` },
      );
      return { execution: updated };
    }
    return reply.code(400).send({ error: 'Ação inválida' });
  });

  app.post('/api/funnels', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = saveFunnelSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const { name, folder, campaignId, instanceId, productFilter, triggerType, triggerKey, priority, active, nodes, edges } =
      parsed.data;
    const refError = await validateFunnelProjectRefs(project.id, campaignId, instanceId);
    if (refError) return reply.code(400).send({ error: refError });

    const nodeIdMap = new Map(nodes.map((n) => [n.id, crypto.randomUUID()]));

    const funnel = await prisma.funnel.create({
      data: {
        projectId: project.id,
        name,
        folder,
        campaignId: campaignId ?? null,
        instanceId: instanceId ?? null,
        productFilter: productFilter ?? null,
        webhookToken: crypto.randomBytes(12).toString('hex'),
        triggerType,
        triggerKey,
        priority,
        active,
        nodes: {
          create: nodes.map((n) => ({
            id: nodeIdMap.get(n.id) || crypto.randomUUID(),
            type: n.type,
            label: n.label,
            position: n.position,
            data: n.data as object,
          })),
        },
        edges: {
          create: edges.map((e) => ({
            sourceNodeId: nodeIdMap.get(e.sourceNodeId) || e.sourceNodeId,
            targetNodeId: nodeIdMap.get(e.targetNodeId) || e.targetNodeId,
            sourceHandle: e.sourceHandle ?? null,
            label: e.label,
          })),
        },
      },
      include: { nodes: true, edges: true },
    });

    return reply.code(201).send({ funnel });
  });

  app.put('/api/funnels/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const parsed = saveFunnelSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = await prisma.funnel.findFirst({ where: { id, projectId: project.id } });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const { name, folder, campaignId, instanceId, productFilter, triggerType, triggerKey, priority, active, nodes, edges } =
      parsed.data;
    const refError = await validateFunnelProjectRefs(project.id, campaignId, instanceId);
    if (refError) return reply.code(400).send({ error: refError });

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const candidateIds = nodes.map((n) => n.id).filter((nid) => UUID_RE.test(nid));
    const existingGlobalNodes =
      candidateIds.length > 0
        ? await prisma.funnelNode.findMany({
            where: { id: { in: candidateIds } },
            select: { id: true, funnelId: true },
          })
        : [];
    const foreignNodeIds = new Set(
      existingGlobalNodes.filter((en) => en.funnelId !== id).map((en) => en.id),
    );
    const seenNodeIds = new Set<string>();
    const nodeIdMap = new Map<string, string>();
    for (const n of nodes) {
      const needsRemap = !UUID_RE.test(n.id) || foreignNodeIds.has(n.id) || seenNodeIds.has(n.id);
      const nextId = needsRemap ? crypto.randomUUID() : n.id;
      seenNodeIds.add(nextId);
      nodeIdMap.set(n.id, nextId);
    }

    await prisma.$transaction([
      prisma.funnelEdge.deleteMany({ where: { funnelId: id } }),
      prisma.funnelNode.deleteMany({ where: { funnelId: id } }),
      prisma.funnel.update({
        where: { id },
        data: {
          name,
          folder,
          campaignId: campaignId ?? null,
          instanceId: instanceId ?? null,
          productFilter: productFilter ?? null,
          webhookToken: existing.webhookToken || crypto.randomBytes(12).toString('hex'),
          triggerType,
          triggerKey,
          priority,
          active,
          nodes: {
            create: nodes.map((n) => ({
              id: nodeIdMap.get(n.id)!,
              type: n.type,
              label: n.label,
              position: n.position,
              data: n.data as object,
            })),
          },
          edges: {
            create: edges.map((e) => ({
              sourceNodeId: nodeIdMap.get(e.sourceNodeId) || e.sourceNodeId,
              targetNodeId: nodeIdMap.get(e.targetNodeId) || e.targetNodeId,
              sourceHandle: e.sourceHandle ?? null,
              label: e.label,
            })),
          },
        },
      }),
    ]);

    const updated = await prisma.funnel.findUnique({
      where: { id },
      include: { nodes: true, edges: true },
    });
    return { funnel: updated };
  });

  app.patch('/api/funnels/:id/toggle', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findFirst({ where: { id, projectId: project.id } });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const funnel = await prisma.funnel.update({
      where: { id },
      data: { active: !existing.active },
    });
    return { funnel };
  });

  app.post('/api/funnels/:id/duplicate', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findFirst({
      where: { id, projectId: project.id },
      include: { nodes: true, edges: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const idMap = new Map<string, string>();
    for (const n of existing.nodes) {
      idMap.set(n.id, crypto.randomUUID());
    }

    const copy = await prisma.funnel.create({
      data: {
        projectId: project.id,
        name: `${existing.name} (Cópia)`,
        folder: existing.folder,
        campaignId: existing.campaignId,
        instanceId: existing.instanceId,
        productFilter: existing.productFilter,
        priority: existing.priority,
        webhookToken: crypto.randomBytes(32).toString('hex'),
        triggerType: existing.triggerType,
        triggerKey: existing.triggerKey,
        active: false,
        nodes: {
          create: existing.nodes.map((n) => ({
            id: idMap.get(n.id)!,
            type: n.type,
            label: n.label,
            position: n.position as object,
            data: n.data as object,
          })),
        },
        edges: {
          create: existing.edges.map((e) => ({
            sourceNodeId: idMap.get(e.sourceNodeId) || e.sourceNodeId,
            targetNodeId: idMap.get(e.targetNodeId) || e.targetNodeId,
            sourceHandle: e.sourceHandle,
            label: e.label,
          })),
        },
      },
    });

    return reply.code(201).send({ funnel: copy });
  });

  app.post('/api/funnels/:id/trigger', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const funnel = await prisma.funnel.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!funnel) return reply.code(404).send({ error: 'Funil não encontrado' });

    const { phone, name, instanceId } = (request.body || {}) as {
      phone?: string;
      name?: string;
      instanceId?: string;
    };
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (cleanPhone.length < 8 || cleanPhone.length > 20) {
      return reply.code(400).send({ error: 'Informe um telefone válido para o contato' });
    }

    if (instanceId) {
      const refErr = await validateFunnelProjectRefs(project.id, null, instanceId);
      if (refErr) return reply.code(400).send({ error: refErr });
    }

    const existingContact = await prisma.contact.findUnique({ where: { phone: cleanPhone } });
    if (existingContact && existingContact.projectId && existingContact.projectId !== project.id) {
      return reply.code(409).send({ error: FOREIGN_PHONE_CONFLICT_MSG });
    }

    let contactId: string;
    if (existingContact) {
      await prisma.contact.update({
        where: { id: existingContact.id },
        data: {
          ...(!existingContact.projectId ? { projectId: project.id } : {}),
          ...(name ? { name: String(name).slice(0, 120) } : {}),
        },
      });
      contactId = existingContact.id;
    } else {
      try {
        const created = await prisma.contact.create({
          data: {
            projectId: project.id,
            phone: cleanPhone,
            name: name ? String(name).slice(0, 120) : undefined,
          },
          select: { id: true },
        });
        contactId = created.id;
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          return reply.code(409).send({ error: FOREIGN_PHONE_CONFLICT_MSG });
        }
        throw err;
      }
    }

    const execution = await startFunnelExecution(id, contactId, instanceId);
    if (!execution) return reply.code(404).send({ error: 'Funil inativo ou sem nós' });
    return { execution };
  });

  app.delete('/api/funnels/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findFirst({
      where: { id, projectId: project.id },
      include: { executions: { where: { status: { in: ['running', 'waiting_delay', 'waiting_reply', 'paused'] } }, select: { id: true } } },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Funil não encontrado' });
    }
    await Promise.all(existing.executions.map((e) => cancelFunnelExecutionJobs(e.id)));
    await prisma.funnel.delete({ where: { id } });
    return { ok: true };
  });
}

import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { funnelQueue } from '../../queues/queues.js';
import { cancelFunnelExecutionJobs, startFunnelExecution } from './funnel-engine.js';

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
      data: z.record(z.unknown()),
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

  app.get('/api/funnels', async () => {
    const funnels = await prisma.funnel.findMany({
      orderBy: [{ folder: 'asc' }, { updatedAt: 'desc' }],
      include: { _count: { select: { nodes: true, executions: true } } },
    });
    return { funnels };
  });

  app.get('/api/funnels/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    let funnel = await prisma.funnel.findUnique({
      where: { id },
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

  app.get('/api/funnels/:id/executions', async (request) => {
    const { id } = request.params as { id: string };
    const executions = await prisma.funnelExecution.findMany({
      where: { funnelId: id },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { contact: { select: { id: true, name: true, phone: true } } },
    });
    return { executions };
  });

  app.post('/api/funnels/:id/executions/:execId/:action', async (request, reply) => {
    const { id, execId, action } = request.params as {
      id: string;
      execId: string;
      action: 'pause' | 'resume' | 'cancel';
    };
    const exec = await prisma.funnelExecution.findFirst({
      where: { id: execId, funnelId: id },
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
      const updated = await prisma.funnelExecution.update({
        where: { id: exec.id },
        data: { status: 'running' },
      });
      await funnelQueue.add('step-funnel', { executionId: exec.id });
      return { execution: updated };
    }
    return reply.code(400).send({ error: 'Ação inválida' });
  });

  app.post('/api/funnels', async (request, reply) => {
    const parsed = saveFunnelSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const { name, folder, campaignId, instanceId, productFilter, triggerType, triggerKey, priority, active, nodes, edges } =
      parsed.data;
    const nodeIdMap = new Map(nodes.map((n) => [n.id, crypto.randomUUID()]));

    const funnel = await prisma.funnel.create({
      data: {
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
    const { id } = request.params as { id: string };
    const parsed = saveFunnelSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = await prisma.funnel.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const { name, folder, campaignId, instanceId, productFilter, triggerType, triggerKey, priority, active, nodes, edges } =
      parsed.data;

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
    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findUnique({ where: { id } });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const funnel = await prisma.funnel.update({
      where: { id },
      data: { active: !existing.active },
    });
    return { funnel };
  });

  app.post('/api/funnels/:id/duplicate', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findUnique({
      where: { id },
      include: { nodes: true, edges: true },
    });
    if (!existing) return reply.code(404).send({ error: 'Funil não encontrado' });

    const idMap = new Map<string, string>();
    for (const n of existing.nodes) {
      idMap.set(n.id, crypto.randomUUID());
    }

    const copy = await prisma.funnel.create({
      data: {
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
    const { id } = request.params as { id: string };
    const { phone, name, instanceId } = (request.body || {}) as {
      phone?: string;
      name?: string;
      instanceId?: string;
    };
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    if (cleanPhone.length < 8 || cleanPhone.length > 20) {
      return reply.code(400).send({ error: 'Informe um telefone válido para o contato' });
    }

    const contact = await prisma.contact.upsert({
      where: { phone: cleanPhone },
      update: { ...(name ? { name: String(name).slice(0, 120) } : {}) },
      create: { phone: cleanPhone, name: name ? String(name).slice(0, 120) : undefined },
    });

    const execution = await startFunnelExecution(id, contact.id, instanceId);
    if (!execution) return reply.code(404).send({ error: 'Funil inativo ou sem nós' });
    return { execution };
  });

  app.delete('/api/funnels/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.funnel.findUnique({
      where: { id },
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

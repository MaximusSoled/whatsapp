import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { UazapiProvider } from '../../providers/uazapi.provider.js';
import { authenticate } from '../auth/auth.guard.js';

const createInstanceSchema = z.object({
  name: z.string().min(2).max(80),
  provider: z.enum(['uazapi', 'meta_cloud']).default('uazapi'),
  apiToken: z.string().optional(),
  dailyLimit: z.number().int().min(1).max(10000).default(300),
});

const connectSchema = z.object({
  phone: z.string().optional(),
});

const uazapi = new UazapiProvider();

export async function instancesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/instances', async () => {
    const instances = await prisma.instance.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        provider: true,
        externalId: true,
        phoneNumber: true,
        status: true,
        dailyLimit: true,
        lastSeenAt: true,
        createdAt: true,
      },
    });
    return { instances };
  });

  app.post('/api/instances', async (request, reply) => {
    const parsed = createInstanceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const { name, provider, apiToken, dailyLimit } = parsed.data;
    let resolvedToken = apiToken?.trim() || '';
    let externalId: string | undefined;

    if (provider === 'uazapi' && !resolvedToken) {
      try {
        const created = await uazapi.createInstance(name);
        resolvedToken = created.token;
        externalId = created.externalId;
      } catch (err) {
        return reply.code(502).send({
          error: err instanceof Error ? err.message : 'Falha ao criar instância na Uazapi',
        });
      }
    }

    if (!resolvedToken) {
      return reply.code(400).send({ error: 'Informe o token da instância ou configure UAZAPI_ADMIN_TOKEN' });
    }

    const instance = await prisma.instance.create({
      data: {
        name,
        provider,
        externalId,
        apiToken: resolvedToken,
        dailyLimit,
        status: 'disconnected',
      },
      select: {
        id: true,
        name: true,
        provider: true,
        externalId: true,
        phoneNumber: true,
        status: true,
        dailyLimit: true,
        createdAt: true,
      },
    });

    return reply.code(201).send({ instance });
  });

  app.post('/api/instances/:id/connect', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = connectSchema.safeParse(request.body ?? {});
    const phone = parsed.success ? parsed.data.phone : undefined;

    const instance = await prisma.instance.findUnique({ where: { id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    if (instance.provider !== 'uazapi') {
      return reply.code(400).send({ error: 'QR Code disponível apenas para instâncias Uazapi' });
    }

    try {
      const result = await uazapi.connect(instance.apiToken, phone);
      await prisma.instance.update({
        where: { id },
        data: {
          status: result.status,
          lastSeenAt: result.status === 'connected' ? new Date() : undefined,
        },
      });
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao conectar instância na Uazapi',
      });
    }
  });

  app.get('/api/instances/:id/status', async (request, reply) => {
    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findUnique({ where: { id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    if (instance.provider !== 'uazapi') {
      return { status: instance.status, phoneNumber: instance.phoneNumber };
    }

    try {
      const result = await uazapi.getStatus(instance.apiToken);
      await prisma.instance.update({
        where: { id },
        data: {
          status: result.status,
          phoneNumber: result.phoneNumber ?? instance.phoneNumber,
          lastSeenAt: result.status === 'connected' ? new Date() : instance.lastSeenAt,
        },
      });
      return result;
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? err.message : 'Erro ao consultar status na Uazapi',
      });
    }
  });

  app.delete('/api/instances/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const instance = await prisma.instance.findUnique({ where: { id } });
    if (!instance) {
      return reply.code(404).send({ error: 'Instância não encontrada' });
    }

    await prisma.instance.delete({ where: { id } });
    return { ok: true };
  });
}

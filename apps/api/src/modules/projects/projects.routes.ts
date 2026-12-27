import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import {
  ALLOWED_PROJECT_COLORS,
  ensureDefaultProjectAndBackfill,
  isValidUuid,
  slugifyProjectName,
} from './project-context.js';

const createProjectSchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres.').max(60),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Use apenas letras minúsculas, números e hífen.')
    .max(48)
    .optional(),
  color: z.enum(ALLOWED_PROJECT_COLORS).default('emerald'),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter pelo menos 2 caracteres.').max(60).optional(),
  color: z.enum(ALLOWED_PROJECT_COLORS).optional(),
});

async function uniqueProjectSlug(base: string): Promise<string> {
  let candidate = slugifyProjectName(base);
  const exists = await prisma.project.findUnique({ where: { slug: candidate }, select: { id: true } });
  if (!exists) return candidate;
  for (let i = 2; i <= 99; i++) {
    const next = `${candidate.slice(0, 44)}-${i}`;
    const taken = await prisma.project.findUnique({ where: { slug: next }, select: { id: true } });
    if (!taken) return next;
  }
  return `${candidate.slice(0, 40)}-${Date.now().toString(36)}`;
}

export async function projectsRoutes(app: FastifyInstance) {
  app.get('/api/projects', { preHandler: [authenticate] }, async () => {
    await ensureDefaultProjectAndBackfill();
    const projects = await prisma.project.findMany({
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: {
        _count: {
          select: {
            instances: true,
            campaigns: true,
            contacts: true,
            broadcasts: true,
            funnels: true,
          },
        },
      },
    });
    return { projects };
  });

  app.post('/api/projects', { preHandler: [authenticate] }, async (request, reply) => {
    const body = createProjectSchema.parse(request.body);
    const slug = body.slug ? await uniqueProjectSlug(body.slug) : await uniqueProjectSlug(body.name);

    const project = await prisma.project.create({
      data: {
        name: body.name,
        slug,
        color: body.color,
        isDefault: false,
      },
      include: {
        _count: {
          select: {
            instances: true,
            campaigns: true,
            contacts: true,
            broadcasts: true,
            funnels: true,
          },
        },
      },
    });

    return reply.code(201).send({ project });
  });

  app.patch<{ Params: { id: string } }>(
    '/api/projects/:id',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { id } = request.params;
      if (!isValidUuid(id)) {
        return reply.code(400).send({ error: 'Identificador de projeto inválido.' });
      }
      const body = updateProjectSchema.parse(request.body);
      const existing = await prisma.project.findUnique({ where: { id } });
      if (!existing) {
        return reply.code(404).send({ error: 'Projeto/cliente não encontrado.' });
      }

      const project = await prisma.project.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.color !== undefined ? { color: body.color } : {}),
        },
        include: {
          _count: {
            select: {
              instances: true,
              campaigns: true,
              contacts: true,
              broadcasts: true,
              funnels: true,
            },
          },
        },
      });

      return { project };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/projects/:id',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { id } = request.params;
      if (!isValidUuid(id)) {
        return reply.code(400).send({ error: 'Identificador de projeto inválido.' });
      }
      const existing = await prisma.project.findUnique({
        where: { id },
        include: {
          _count: {
            select: {
              instances: true,
              campaigns: true,
              contacts: true,
              broadcasts: true,
              funnels: true,
              shortLinks: true,
            },
          },
        },
      });
      if (!existing) {
        return reply.code(404).send({ error: 'Projeto/cliente não encontrado.' });
      }
      if (existing.isDefault) {
        return reply.code(400).send({ error: 'O projeto Principal não pode ser excluído.' });
      }
      const total =
        existing._count.instances +
        existing._count.campaigns +
        existing._count.contacts +
        existing._count.broadcasts +
        existing._count.funnels +
        existing._count.shortLinks;
      if (total > 0) {
        return reply.code(409).send({
          error: `Este cliente ainda possui ${total} registro(s) vinculado(s). Remova ou mova os dados antes de excluir.`,
        });
      }

      await prisma.project.delete({ where: { id } });
      return { ok: true };
    },
  );
}

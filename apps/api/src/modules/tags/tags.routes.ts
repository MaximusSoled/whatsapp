import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { isValidUuid, resolveRequestProject } from '../projects/project-context.js';
import {
  createTagSchema,
  deleteTagQuerySchema,
  mergeProjectTagsWithContacts,
  normalizeTagName,
  removeTagFromList,
  renameTagInList,
  updateTagSchema,
} from './tags.service.js';

export async function tagsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/tags', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const [catalogTags, contacts] = await Promise.all([
      prisma.projectTag.findMany({
        where: { projectId: project.id },
        orderBy: { name: 'asc' },
      }),
      prisma.contact.findMany({
        where: { projectId: project.id },
        select: { tags: true },
      }),
    ]);

    const tags = mergeProjectTagsWithContacts(
      catalogTags,
      contacts.map((c) => c.tags || []),
    );

    return { tags };
  });

  app.post('/api/tags', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const parsed = createTagSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos para criar etiqueta.',
      });
    }

    const { name, color, description } = parsed.data;
    const normalizedName = normalizeTagName(name);

    const existing = await prisma.projectTag.findUnique({
      where: {
        projectId_normalizedName: {
          projectId: project.id,
          normalizedName,
        },
      },
    });
    if (existing) {
      return reply.code(409).send({
        error: `A etiqueta "${existing.name}" já existe neste projeto.`,
        tag: existing,
      });
    }

    const tag = await prisma.projectTag.create({
      data: {
        projectId: project.id,
        name,
        normalizedName,
        color,
        description: description || null,
      },
    });

    return reply.code(201).send({
      tag: {
        id: tag.id,
        name: tag.name,
        normalizedName: tag.normalizedName,
        color: tag.color,
        description: tag.description,
        leadsCount: 0,
        inCatalog: true,
        createdAt: tag.createdAt.toISOString(),
        updatedAt: tag.updatedAt.toISOString(),
      },
    });
  });

  app.patch('/api/tags/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) {
      return reply.code(400).send({ error: 'Identificador de etiqueta inválido.' });
    }

    const existing = await prisma.projectTag.findFirst({
      where: { id, projectId: project.id },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Etiqueta não encontrada neste projeto.' });
    }

    const parsed = updateTagSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Dados inválidos para atualizar etiqueta.',
      });
    }

    const nextName = parsed.data.name ?? existing.name;
    const nextNormalized = normalizeTagName(nextName);

    if (nextNormalized !== existing.normalizedName) {
      const conflict = await prisma.projectTag.findUnique({
        where: {
          projectId_normalizedName: {
            projectId: project.id,
            normalizedName: nextNormalized,
          },
        },
      });
      if (conflict && conflict.id !== existing.id) {
        return reply.code(409).send({
          error: `Já existe outra etiqueta chamada "${conflict.name}" neste projeto.`,
        });
      }
    }

    const updated = await prisma.projectTag.update({
      where: { id: existing.id },
      data: {
        name: nextName,
        normalizedName: nextNormalized,
        ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
        ...(parsed.data.description !== undefined
          ? { description: parsed.data.description || null }
          : {}),
      },
    });

    let syncedContacts = 0;
    if (parsed.data.syncContacts && nextNormalized !== existing.normalizedName) {
      const contacts = await prisma.contact.findMany({
        where: { projectId: project.id },
        select: { id: true, tags: true },
      });
      for (const c of contacts) {
        const currentTags = c.tags || [];
        if (!currentTags.some((t) => normalizeTagName(t) === existing.normalizedName)) continue;
        const nextTags = renameTagInList(currentTags, existing.normalizedName, nextName);
        await prisma.contact.update({
          where: { id: c.id },
          data: { tags: nextTags },
        });
        syncedContacts += 1;
      }
    } else if (parsed.data.syncContacts && nextName !== existing.name) {
      const contacts = await prisma.contact.findMany({
        where: { projectId: project.id },
        select: { id: true, tags: true },
      });
      for (const c of contacts) {
        const currentTags = c.tags || [];
        if (!currentTags.some((t) => normalizeTagName(t) === existing.normalizedName && t !== nextName)) {
          continue;
        }
        const nextTags = renameTagInList(currentTags, existing.normalizedName, nextName);
        await prisma.contact.update({
          where: { id: c.id },
          data: { tags: nextTags },
        });
        syncedContacts += 1;
      }
    }

    return { tag: updated, syncedContacts };
  });

  app.delete('/api/tags/:id', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const { id } = request.params as { id: string };
    if (!isValidUuid(id)) {
      return reply.code(400).send({ error: 'Identificador de etiqueta inválido.' });
    }

    const existing = await prisma.projectTag.findFirst({
      where: { id, projectId: project.id },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Etiqueta não encontrada neste projeto.' });
    }

    const parsedQuery = deleteTagQuerySchema.safeParse(request.query || {});
    const removeFromContacts = parsedQuery.success ? parsedQuery.data.removeFromContacts : false;

    await prisma.projectTag.delete({ where: { id: existing.id } });

    let removedFromContactsCount = 0;
    if (removeFromContacts) {
      const contacts = await prisma.contact.findMany({
        where: { projectId: project.id },
        select: { id: true, tags: true },
      });
      for (const c of contacts) {
        const currentTags = c.tags || [];
        const nextTags = removeTagFromList(currentTags, existing.normalizedName);
        if (nextTags.length === currentTags.length) continue;
        await prisma.contact.update({
          where: { id: c.id },
          data: { tags: nextTags },
        });
        removedFromContactsCount += 1;
      }
    }

    return { ok: true, removedFromContactsCount };
  });
}

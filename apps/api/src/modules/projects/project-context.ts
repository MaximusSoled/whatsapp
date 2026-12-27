import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../../lib/prisma.js';

export const PROJECT_HEADER = 'x-project-id';
export const DEFAULT_PROJECT_SLUG = 'principal';
export const DEFAULT_PROJECT_NAME = 'Principal';

export const ALLOWED_PROJECT_COLORS = [
  'emerald',
  'sky',
  'cyan',
  'teal',
  'amber',
  'orange',
  'rose',
  'zinc',
] as const;

export type ProjectColor = (typeof ALLOWED_PROJECT_COLORS)[number];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function slugifyProjectName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'projeto';
}

export function extractRequestedProjectId(request: FastifyRequest): {
  provided: boolean;
  value: string | null;
} {
  const rawHeader = request.headers[PROJECT_HEADER];
  const headerVal = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof headerVal === 'string' && headerVal.trim().length > 0) {
    return { provided: true, value: headerVal.trim() };
  }

  const query = request.query as Record<string, unknown> | undefined;
  if (query && typeof query.projectId === 'string' && query.projectId.trim().length > 0) {
    return { provided: true, value: query.projectId.trim() };
  }

  return { provided: false, value: null };
}

export async function getOrCreateDefaultProject() {
  const existingDefault = await prisma.project.findFirst({
    where: { isDefault: true },
    orderBy: { createdAt: 'asc' },
  });
  if (existingDefault) return existingDefault;

  const bySlug = await prisma.project.findUnique({
    where: { slug: DEFAULT_PROJECT_SLUG },
  });
  if (bySlug) {
    return prisma.project.update({
      where: { id: bySlug.id },
      data: { isDefault: true },
    });
  }

  return prisma.project.create({
    data: {
      name: DEFAULT_PROJECT_NAME,
      slug: DEFAULT_PROJECT_SLUG,
      color: 'emerald',
      isDefault: true,
    },
  });
}

let backfillDone = false;
let backfillInFlight: Promise<string> | null = null;

/**
 * Idempotent bootstrap: ensures the default "Principal" project exists
 * and assigns any legacy records with projectId = NULL to it without altering
 * any other fields (NO-08 / NO-09).
 * Uses single-flight caching and resets on error so if the API starts before
 * `deploy.yml` creates the columns, the very next request executes the backfill.
 */
export async function ensureDefaultProjectAndBackfill(force = false): Promise<string> {
  if (backfillDone && !force) {
    const def = await getOrCreateDefaultProject();
    return def.id;
  }

  if (backfillInFlight) {
    return backfillInFlight;
  }

  backfillInFlight = (async () => {
    try {
      const def = await getOrCreateDefaultProject();
      const data = { projectId: def.id };

      await Promise.all([
        prisma.instance.updateMany({ where: { projectId: null }, data }),
        prisma.campaign.updateMany({ where: { projectId: null }, data }),
        prisma.contact.updateMany({ where: { projectId: null }, data }),
        prisma.broadcast.updateMany({ where: { projectId: null }, data }),
        prisma.funnel.updateMany({ where: { projectId: null }, data }),
        prisma.shortLink.updateMany({ where: { projectId: null }, data }),
      ]);

      backfillDone = true;
      return def.id;
    } catch (err) {
      backfillDone = false;
      throw err;
    } finally {
      backfillInFlight = null;
    }
  })();

  return backfillInFlight;
}

/**
 * Resolves the active project for authenticated dashboard routes.
 * - Ensures any legacy records with projectId = NULL are attached to "Principal" first.
 * - If header `x-project-id` (or `?projectId=`) is omitted -> falls back to default "Principal".
 * - If provided with invalid UUID -> returns 400.
 * - If provided with unknown UUID -> returns 404 (never silently falls back to another client!).
 */
export async function resolveRequestProject(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<{ id: string; name: string; slug: string; color: string; isDefault: boolean } | null> {
  await ensureDefaultProjectAndBackfill();
  const { provided, value } = extractRequestedProjectId(request);

  if (!provided || !value) {
    return getOrCreateDefaultProject();
  }

  if (!isValidUuid(value)) {
    void reply.code(400).send({ error: 'Identificador de projeto inválido.' });
    return null;
  }

  const project = await prisma.project.findUnique({
    where: { id: value },
  });

  if (!project) {
    void reply.code(404).send({ error: 'Projeto/cliente não encontrado.' });
    return null;
  }

  return project;
}

/**
 * Safe helper for Prisma `where` clauses in single-tenant fallback scenarios
 * (e.g. legacy tests or `/api/external/*` without header).
 */
export async function resolveOptionalProjectId(request: FastifyRequest): Promise<string> {
  const { provided, value } = extractRequestedProjectId(request);
  if (provided && value && isValidUuid(value)) {
    const found = await prisma.project.findUnique({
      where: { id: value },
      select: { id: true },
    });
    if (found) return found.id;
  }
  const def = await getOrCreateDefaultProject();
  return def.id;
}

/**
 * Validates that a list of backup instance IDs all belong to the specified project (NO-04).
 */
export async function filterInstanceIdsForProject(
  instanceIds: string[],
  projectId: string,
): Promise<{ valid: string[]; foreign: string[] }> {
  if (instanceIds.length === 0) return { valid: [], foreign: [] };
  const rows = await prisma.instance.findMany({
    where: { id: { in: instanceIds } },
    select: { id: true, projectId: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r.projectId]));
  const valid: string[] = [];
  const foreign: string[] = [];
  for (const id of instanceIds) {
    if (byId.get(id) === projectId) valid.push(id);
    else foreign.push(id);
  }
  return { valid, foreign };
}

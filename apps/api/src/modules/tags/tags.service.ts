import { z } from 'zod';

export const ALLOWED_TAG_COLORS = [
  'emerald',
  'teal',
  'sky',
  'amber',
  'orange',
  'rose',
  'zinc',
] as const;

export type TagColor = (typeof ALLOWED_TAG_COLORS)[number];

export const tagColorSchema = z.enum(ALLOWED_TAG_COLORS);

export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanTagDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export const createTagSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanTagDisplayName(v))
    .refine((v) => v.length >= 1, 'Nome da etiqueta é obrigatório.')
    .refine((v) => v.length <= 60, 'Nome da etiqueta deve ter no máximo 60 caracteres.'),
  color: tagColorSchema.default('teal'),
  description: z
    .string()
    .trim()
    .max(160, 'Descrição deve ter no máximo 160 caracteres.')
    .optional()
    .nullable(),
});

export const updateTagSchema = z.object({
  name: z
    .string()
    .transform((v) => cleanTagDisplayName(v))
    .refine((v) => v.length >= 1, 'Nome da etiqueta é obrigatório.')
    .refine((v) => v.length <= 60, 'Nome da etiqueta deve ter no máximo 60 caracteres.')
    .optional(),
  color: tagColorSchema.optional(),
  description: z
    .string()
    .trim()
    .max(160, 'Descrição deve ter no máximo 160 caracteres.')
    .optional()
    .nullable(),
  syncContacts: z.boolean().optional().default(false),
});

export const deleteTagQuerySchema = z.object({
  removeFromContacts: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export interface CatalogTagRecord {
  id: string;
  projectId: string;
  name: string;
  normalizedName: string;
  color: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MergedTagDto {
  id: string | null;
  name: string;
  normalizedName: string;
  color: TagColor;
  description: string | null;
  leadsCount: number;
  inCatalog: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

function toSafeTagColor(color?: string | null): TagColor {
  if (color && (ALLOWED_TAG_COLORS as readonly string[]).includes(color)) {
    return color as TagColor;
  }
  return 'zinc';
}

/**
 * Merges saved ProjectTag rows with raw tags already stored on Contact.tags
 * inside the active project so legacy tags never vanish and every entry shows
 * its real leadsCount (NO-09 / MUST-16 / MUST-23).
 */
export function mergeProjectTagsWithContacts(
  catalogTags: CatalogTagRecord[],
  contactTagsList: Array<string[]>,
): MergedTagDto[] {
  const counts = new Map<string, { displayName: string; count: number }>();

  for (const tags of contactTagsList) {
    const seenInContact = new Set<string>();
    for (const raw of tags || []) {
      const display = cleanTagDisplayName(String(raw || ''));
      const norm = normalizeTagName(display);
      if (!norm || seenInContact.has(norm)) continue;
      seenInContact.add(norm);
      const prev = counts.get(norm);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(norm, { displayName: display, count: 1 });
      }
    }
  }

  const byNorm = new Map<string, MergedTagDto>();

  for (const row of catalogTags) {
    const countInfo = counts.get(row.normalizedName);
    byNorm.set(row.normalizedName, {
      id: row.id,
      name: row.name,
      normalizedName: row.normalizedName,
      color: toSafeTagColor(row.color),
      description: row.description,
      leadsCount: countInfo?.count ?? 0,
      inCatalog: true,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  for (const [norm, info] of counts.entries()) {
    if (byNorm.has(norm)) continue;
    byNorm.set(norm, {
      id: null,
      name: info.displayName,
      normalizedName: norm,
      color: 'zinc',
      description: null,
      leadsCount: info.count,
      inCatalog: false,
      createdAt: null,
      updatedAt: null,
    });
  }

  return Array.from(byNorm.values()).sort((a, b) => {
    if (a.inCatalog !== b.inCatalog) return a.inCatalog ? -1 : 1;
    if (b.leadsCount !== a.leadsCount) return b.leadsCount - a.leadsCount;
    return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
  });
}

export function renameTagInList(tags: string[], prevNorm: string, nextName: string): string[] {
  const nextNorm = normalizeTagName(nextName);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const clean = cleanTagDisplayName(raw);
    const norm = normalizeTagName(clean);
    if (!norm) continue;
    const candidate = norm === prevNorm ? nextName : clean;
    const candidateNorm = norm === prevNorm ? nextNorm : norm;
    if (seen.has(candidateNorm)) continue;
    seen.add(candidateNorm);
    out.push(candidate);
  }
  return out;
}

export function removeTagFromList(tags: string[], targetNorm: string): string[] {
  return tags.filter((raw) => normalizeTagName(raw) !== targetNorm);
}

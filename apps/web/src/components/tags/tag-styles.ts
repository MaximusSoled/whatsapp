export const TAG_COLORS = [
  {
    id: 'emerald',
    label: 'Esmeralda',
    dotClass: 'bg-emerald-400',
    pillClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'teal',
    label: 'Verde-água',
    dotClass: 'bg-teal-400',
    pillClass: 'border-teal-500/35 bg-teal-500/15 text-teal-300',
  },
  {
    id: 'sky',
    label: 'Azul céu',
    dotClass: 'bg-sky-400',
    pillClass: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'amber',
    label: 'Âmbar',
    dotClass: 'bg-amber-400',
    pillClass: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
  },
  {
    id: 'orange',
    label: 'Laranja',
    dotClass: 'bg-orange-400',
    pillClass: 'border-orange-500/35 bg-orange-500/15 text-orange-300',
  },
  {
    id: 'rose',
    label: 'Coral',
    dotClass: 'bg-rose-400',
    pillClass: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
  },
  {
    id: 'zinc',
    label: 'Grafite',
    dotClass: 'bg-zinc-400',
    pillClass: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
  },
] as const;

export type TagColorId = (typeof TAG_COLORS)[number]['id'];

export interface ProjectTagItem {
  id: string | null;
  name: string;
  normalizedName: string;
  color: TagColorId;
  description: string | null;
  leadsCount: number;
  inCatalog: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

const COLOR_MAP = new Map<string, (typeof TAG_COLORS)[number]>(
  TAG_COLORS.map((c) => [c.id, c]),
);

export function getTagColorMeta(color?: string | null) {
  return COLOR_MAP.get(color || '') || TAG_COLORS[TAG_COLORS.length - 1];
}

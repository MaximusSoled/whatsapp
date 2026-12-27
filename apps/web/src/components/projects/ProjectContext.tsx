'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { apiFetch, getStoredProjectId, setStoredProjectId } from '@/lib/api';

export type ProjectColor =
  | 'emerald'
  | 'sky'
  | 'cyan'
  | 'teal'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'zinc';

export const PROJECT_COLORS: readonly ProjectColor[] = [
  'emerald',
  'sky',
  'cyan',
  'teal',
  'amber',
  'orange',
  'rose',
  'zinc',
] as const;

export interface ProjectCounts {
  instances: number;
  campaigns: number;
  contacts: number;
  broadcasts: number;
  funnels: number;
}

export interface Project {
  id: string;
  name: string;
  slug: string;
  color: ProjectColor;
  isDefault: boolean;
  _count?: ProjectCounts;
}

export interface ProjectColorStyle {
  label: string;
  dot: string;
  swatch: string;
  ring: string;
  bgSoft: string;
  text: string;
  border: string;
}

export const PROJECT_COLOR_STYLES: Record<ProjectColor, ProjectColorStyle> = {
  emerald: {
    label: 'Esmeralda',
    dot: 'bg-emerald-400',
    swatch: 'bg-emerald-500 hover:bg-emerald-400',
    ring: 'ring-emerald-400/70',
    bgSoft: 'bg-emerald-500/15',
    text: 'text-emerald-400',
    border: 'border-emerald-500/40',
  },
  sky: {
    label: 'Azul',
    dot: 'bg-sky-400',
    swatch: 'bg-sky-500 hover:bg-sky-400',
    ring: 'ring-sky-400/70',
    bgSoft: 'bg-sky-500/15',
    text: 'text-sky-400',
    border: 'border-sky-500/40',
  },
  cyan: {
    label: 'Ciano',
    dot: 'bg-cyan-400',
    swatch: 'bg-cyan-500 hover:bg-cyan-400',
    ring: 'ring-cyan-400/70',
    bgSoft: 'bg-cyan-500/15',
    text: 'text-cyan-400',
    border: 'border-cyan-500/40',
  },
  teal: {
    label: 'Turquesa',
    dot: 'bg-teal-400',
    swatch: 'bg-teal-500 hover:bg-teal-400',
    ring: 'ring-teal-400/70',
    bgSoft: 'bg-teal-500/15',
    text: 'text-teal-400',
    border: 'border-teal-500/40',
  },
  amber: {
    label: 'Âmbar',
    dot: 'bg-amber-400',
    swatch: 'bg-amber-500 hover:bg-amber-400',
    ring: 'ring-amber-400/70',
    bgSoft: 'bg-amber-500/15',
    text: 'text-amber-400',
    border: 'border-amber-500/40',
  },
  orange: {
    label: 'Laranja',
    dot: 'bg-orange-400',
    swatch: 'bg-orange-500 hover:bg-orange-400',
    ring: 'ring-orange-400/70',
    bgSoft: 'bg-orange-500/15',
    text: 'text-orange-400',
    border: 'border-orange-500/40',
  },
  rose: {
    label: 'Coral',
    dot: 'bg-rose-400',
    swatch: 'bg-rose-500 hover:bg-rose-400',
    ring: 'ring-rose-400/70',
    bgSoft: 'bg-rose-500/15',
    text: 'text-rose-400',
    border: 'border-rose-500/40',
  },
  zinc: {
    label: 'Grafite',
    dot: 'bg-zinc-400',
    swatch: 'bg-zinc-500 hover:bg-zinc-400',
    ring: 'ring-zinc-300/70',
    bgSoft: 'bg-zinc-500/15',
    text: 'text-zinc-300',
    border: 'border-zinc-500/40',
  },
};

export function getProjectColorStyle(color?: string | null): ProjectColorStyle {
  if (color && color in PROJECT_COLOR_STYLES) {
    return PROJECT_COLOR_STYLES[color as ProjectColor];
  }
  return PROJECT_COLOR_STYLES.emerald;
}

export interface CreateProjectInput {
  name: string;
  color: ProjectColor;
  slug?: string;
}

export interface UpdateProjectInput {
  name?: string;
  color?: ProjectColor;
}

interface ProjectContextValue {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: string | null;
  loading: boolean;
  error: string | null;
  switchProject: (id: string) => void;
  refreshProjects: () => Promise<Project[]>;
  createProject: (data: CreateProjectInput) => Promise<Project>;
  updateProject: (id: string, data: UpdateProjectInput) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

function pickFallbackProject(list: Project[]): Project | null {
  if (list.length === 0) return null;
  return list.find((p) => p.isDefault) ?? list[0] ?? null;
}

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    activeIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncSelection = useCallback((list: Project[], preferredId?: string | null) => {
    const candidateId = preferredId ?? getStoredProjectId() ?? activeIdRef.current;
    const valid = candidateId ? list.find((p) => p.id === candidateId) : undefined;
    const chosen = valid ?? pickFallbackProject(list);
    const chosenId = chosen?.id ?? null;

    setStoredProjectId(chosenId);
    activeIdRef.current = chosenId;
    if (mountedRef.current) {
      setActiveProjectId(chosenId);
    }
  }, []);

  const refreshProjects = useCallback(async (): Promise<Project[]> => {
    try {
      const data = await apiFetch<{ projects: Project[] }>('/api/projects');
      const list = Array.isArray(data?.projects) ? data.projects : [];
      if (mountedRef.current) {
        setProjects(list);
        setError(null);
      }
      syncSelection(list);
      return list;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível carregar os clientes.';
      if (mountedRef.current) {
        setError(message);
      }
      return [];
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [syncSelection]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  const switchProject = useCallback(
    (id: string) => {
      const trimmed = id.trim();
      if (!trimmed || trimmed === activeIdRef.current) return;
      const exists = projects.some((p) => p.id === trimmed);
      if (!exists && projects.length > 0) return;

      setStoredProjectId(trimmed);
      activeIdRef.current = trimmed;
      setActiveProjectId(trimmed);
      void refreshProjects();
    },
    [projects, refreshProjects],
  );

  const createProject = useCallback(
    async (data: CreateProjectInput): Promise<Project> => {
      const res = await apiFetch<{ project: Project }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      const created = res.project;

      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== created.id);
        return [...next, created];
      });
      setStoredProjectId(created.id);
      activeIdRef.current = created.id;
      setActiveProjectId(created.id);
      setError(null);

      void refreshProjects();
      return created;
    },
    [refreshProjects],
  );

  const updateProject = useCallback(
    async (id: string, data: UpdateProjectInput): Promise<Project> => {
      const res = await apiFetch<{ project: Project }>(`/api/projects/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      const updated = res.project;

      setProjects((prev) =>
        prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
      );
      setError(null);

      void refreshProjects();
      return updated;
    },
    [refreshProjects],
  );

  const deleteProject = useCallback(
    async (id: string): Promise<void> => {
      await apiFetch<{ ok: true }>(`/api/projects/${id}`, {
        method: 'DELETE',
      });

      const remaining = projects.filter((p) => p.id !== id);
      setProjects(remaining);

      if (activeIdRef.current === id) {
        const fallback = pickFallbackProject(remaining);
        const nextId = fallback?.id ?? null;
        setStoredProjectId(nextId);
        activeIdRef.current = nextId;
        setActiveProjectId(nextId);
      }

      setError(null);
      void refreshProjects();
    },
    [projects, refreshProjects],
  );

  const activeProject = useMemo(() => {
    if (!activeProjectId) return pickFallbackProject(projects);
    return projects.find((p) => p.id === activeProjectId) ?? pickFallbackProject(projects);
  }, [projects, activeProjectId]);

  const value = useMemo<ProjectContextValue>(
    () => ({
      projects,
      activeProject,
      activeProjectId,
      loading,
      error,
      switchProject,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
    }),
    [
      projects,
      activeProject,
      activeProjectId,
      loading,
      error,
      switchProject,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
    ],
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) {
    throw new Error('useProject deve ser usado dentro de <ProjectProvider>.');
  }
  return ctx;
}

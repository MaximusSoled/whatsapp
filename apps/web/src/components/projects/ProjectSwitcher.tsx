'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronsUpDown,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  PROJECT_COLORS,
  PROJECT_COLOR_STYLES,
  getProjectColorStyle,
  useProject,
  type Project,
  type ProjectColor,
} from './ProjectContext';

interface ProjectSwitcherProps {
  onSwitch?: () => void;
}

type ModalMode = 'create' | 'edit';

function formatProjectMeta(project: Project): string {
  const counts = project._count;
  if (!counts) return project.isDefault ? 'Padrão' : project.slug;
  const chipsLabel = `${counts.instances} ${counts.instances === 1 ? 'chip' : 'chips'}`;
  const campLabel = `${counts.campaigns} camp.`;
  return `${chipsLabel} · ${campLabel}`;
}

export function ProjectSwitcher({ onSwitch }: ProjectSwitcherProps) {
  const {
    projects,
    activeProject,
    activeProjectId,
    loading,
    switchProject,
    createProject,
    updateProject,
    deleteProject,
  } = useProject();

  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>('create');
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState<ProjectColor>('emerald');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!modalOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving && !deleting) {
        setModalOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      window.cancelAnimationFrame(frame);
    };
  }, [modalOpen, saving, deleting]);

  function openCreateModal() {
    setOpen(false);
    setModalMode('create');
    setEditingProject(null);
    setName('');
    setColor('emerald');
    setConfirmDelete(false);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(project: Project, event: React.MouseEvent) {
    event.stopPropagation();
    event.preventDefault();
    setOpen(false);
    setModalMode('edit');
    setEditingProject(project);
    setName(project.name);
    setColor(
      project.color in PROJECT_COLOR_STYLES ? project.color : 'emerald',
    );
    setConfirmDelete(false);
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving || deleting) return;
    setModalOpen(false);
    setConfirmDelete(false);
    setFormError(null);
  }

  function handleSelect(project: Project) {
    setOpen(false);
    if (project.id !== activeProjectId) {
      switchProject(project.id);
      onSwitch?.();
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Informe um nome para o cliente.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (modalMode === 'create') {
        await createProject({ name: trimmedName, color });
        onSwitch?.();
      } else if (editingProject) {
        await updateProject(editingProject.id, { name: trimmedName, color });
      }
      setModalOpen(false);
      setConfirmDelete(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o cliente. Tente novamente.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editingProject || editingProject.isDefault) return;
    setDeleting(true);
    setFormError(null);
    try {
      await deleteProject(editingProject.id);
      setModalOpen(false);
      setConfirmDelete(false);
      if (editingProject.id === activeProjectId) {
        onSwitch?.();
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir este cliente.',
      );
    } finally {
      setDeleting(false);
    }
  }

  const activeStyle = getProjectColorStyle(activeProject?.color);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={loading && !activeProject}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Selecionar cliente ou projeto"
        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
          open
            ? 'border-zinc-700 bg-zinc-900 text-zinc-100'
            : 'border-zinc-800/80 bg-[#111114] text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900/90'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {loading && !activeProject ? (
            <>
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-zinc-700" />
              <span className="h-3 w-24 animate-pulse rounded bg-zinc-800" />
            </>
          ) : (
            <>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${activeStyle.dot}`}
                aria-hidden="true"
              />
              <span className="truncate text-[12.5px] font-medium">
                {activeProject?.name ?? 'Principal'}
              </span>
            </>
          )}
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Lista de clientes"
          className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-zinc-800 bg-[#111114] p-1.5 shadow-2xl shadow-black/75"
        >
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Clientes
            </span>
            <span className="text-[10px] text-zinc-500">{projects.length}</span>
          </div>

          <div className="max-h-60 space-y-0.5 overflow-y-auto py-0.5">
            {projects.length === 0 ? (
              <div className="px-2 py-3 text-center text-[11.5px] text-zinc-500">
                Nenhum cliente encontrado.
              </div>
            ) : (
              projects.map((project) => {
                const isActive = project.id === (activeProject?.id ?? activeProjectId);
                const style = getProjectColorStyle(project.color);

                return (
                  <div
                    key={project.id}
                    className={`group flex items-center gap-1 rounded-lg px-1.5 py-1.5 transition ${
                      isActive
                        ? 'bg-zinc-800/85 text-zinc-100'
                        : 'text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                    }`}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => handleSelect(project)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium leading-tight">
                          {project.name}
                        </span>
                        <span className="block truncate text-[10px] leading-tight text-zinc-500">
                          {formatProjectMeta(project)}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => openEditModal(project, e)}
                      aria-label={`Editar ${project.name}`}
                      title="Editar cliente"
                      className="shrink-0 rounded-md p-1 text-zinc-500 opacity-60 transition hover:bg-zinc-800 hover:text-zinc-200 focus:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>

                    {isActive && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="my-1 border-t border-zinc-800/80" />

          <button
            type="button"
            onClick={openCreateModal}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] font-medium text-emerald-400 transition hover:bg-emerald-500/10"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Novo cliente</span>
          </button>
        </div>
      )}

      {mounted &&
        modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-modal-title"
          >
            <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0c0c0e] p-5 shadow-2xl shadow-black/80">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="project-modal-title"
                    className="text-sm font-semibold text-zinc-100"
                  >
                    {modalMode === 'create' ? 'Novo cliente' : 'Editar cliente'}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Separe chips, campanhas, funis, leads e disparos deste cliente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving || deleting}
                  aria-label="Fechar modal"
                  className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="project-name-input"
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    Nome do cliente
                  </label>
                  <input
                    ref={inputRef}
                    id="project-name-input"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                    placeholder="Ex: Clínica Vida, Lançamento Alfa..."
                    disabled={saving || deleting}
                    className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 outline-none transition focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/30 disabled:opacity-60"
                  />
                </div>

                <div>
                  <span className="mb-2 block text-xs font-medium text-zinc-300">
                    Cor de identificação
                  </span>
                  <div className="grid grid-cols-8 gap-2">
                    {PROJECT_COLORS.map((swatchColor) => {
                      const style = PROJECT_COLOR_STYLES[swatchColor];
                      const selected = color === swatchColor;
                      return (
                        <button
                          key={swatchColor}
                          type="button"
                          onClick={() => setColor(swatchColor)}
                          disabled={saving || deleting}
                          aria-label={`Cor ${style.label}`}
                          aria-pressed={selected}
                          title={style.label}
                          className={`flex h-8 w-full items-center justify-center rounded-lg transition ${style.swatch} ${
                            selected
                              ? `ring-2 ring-offset-2 ring-offset-[#0c0c0e] ${style.ring}`
                              : 'opacity-75 hover:opacity-100'
                          }`}
                        >
                          {selected && (
                            <Check className="h-3.5 w-3.5 text-zinc-950" strokeWidth={3} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {modalMode === 'edit' && editingProject?.isDefault && (
                  <p className="rounded-lg border border-zinc-800/80 bg-[#111114] px-3 py-2 text-[11.5px] text-zinc-400">
                    Este é o projeto padrão da conta e não pode ser excluído.
                  </p>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
                  >
                    {formError}
                  </div>
                )}

                {modalMode === 'edit' && editingProject && !editingProject.isDefault && (
                  <div className="border-t border-zinc-800/80 pt-3">
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDelete(true);
                          setFormError(null);
                        }}
                        disabled={saving || deleting}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-rose-400 transition hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Excluir cliente</span>
                      </button>
                    ) : (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3">
                        <p className="text-xs text-zinc-300">
                          Confirmar exclusão de{' '}
                          <span className="font-semibold text-zinc-100">
                            {editingProject.name}
                          </span>
                          ?
                        </p>
                        <div className="mt-2.5 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            disabled={deleting}
                            className="rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-50"
                          >
                            Manter
                          </button>
                          <button
                            type="button"
                            onClick={handleDelete}
                            disabled={deleting}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:opacity-60"
                          >
                            {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
                            <span>Confirmar exclusão</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeModal}
                    disabled={saving || deleting}
                    className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || deleting || !name.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {modalMode === 'create' ? 'Criar cliente' : 'Salvar alterações'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

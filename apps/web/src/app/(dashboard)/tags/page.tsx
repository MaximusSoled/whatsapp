'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useProject } from '@/components/projects/ProjectContext';
import {
  getTagColorMeta,
  TAG_COLORS,
  type ProjectTagItem,
  type TagColorId,
} from '@/components/tags/tag-styles';

export default function TagsPage() {
  const { activeProjectId, activeProject, loading: projectLoading } = useProject();
  const [tags, setTags] = useState<ProjectTagItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'catalog' | 'discovered'>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<ProjectTagItem | null>(null);
  const [formName, setFormName] = useState('');
  const [formColor, setFormColor] = useState<TagColorId>('teal');
  const [formDesc, setFormDesc] = useState('');
  const [syncContacts, setSyncContacts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation modal
  const [deletingTag, setDeletingTag] = useState<ProjectTagItem | null>(null);
  const [removeFromContacts, setRemoveFromContacts] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadTags = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ tags: ProjectTagItem[] }>('/api/tags');
      setTags(Array.isArray(res.tags) ? res.tags : []);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar etiquetas.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (projectLoading) return;
    void loadTags();
  }, [activeProjectId, projectLoading, loadTags]);

  useEffect(() => {
    if (!modalOpen && !deletingTag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deletingTag && !deleting) setDeletingTag(null);
        else if (modalOpen && !saving) setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, deletingTag, deleting, saving]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tags.filter((t) => {
      if (filterMode === 'catalog' && !t.inCatalog) return false;
      if (filterMode === 'discovered' && t.inCatalog) return false;
      if (
        q &&
        !t.normalizedName.includes(q) &&
        !(t.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tags, search, filterMode]);

  const catalogCount = useMemo(() => tags.filter((t) => t.inCatalog).length, [tags]);
  const discoveredCount = useMemo(() => tags.filter((t) => !t.inCatalog).length, [tags]);

  function openCreate() {
    setEditingTag(null);
    setFormName('');
    setFormColor('teal');
    setFormDesc('');
    setSyncContacts(false);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(tag: ProjectTagItem) {
    setEditingTag(tag);
    setFormName(tag.name);
    setFormColor(tag.color || 'teal');
    setFormDesc(tag.description || '');
    setSyncContacts(false);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = formName.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      setFormError('Informe o nome da etiqueta.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (editingTag?.id) {
        const res = await apiFetch<{ syncedContacts?: number }>(
          `/api/tags/${editingTag.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: cleanName,
              color: formColor,
              description: formDesc.trim() || null,
              syncContacts,
            }),
          },
        );
        const synced = res.syncedContacts ?? 0;
        setFeedback({
          type: 'ok',
          text:
            synced > 0
              ? `Etiqueta "${cleanName}" atualizada (${synced} lead(s) sincronizado(s)).`
              : `Etiqueta "${cleanName}" atualizada.`,
        });
      } else {
        await apiFetch('/api/tags', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            color: formColor,
            description: formDesc.trim() || null,
          }),
        });
        setFeedback({
          type: 'ok',
          text: `Etiqueta "${cleanName}" salva no catálogo.`,
        });
      }
      setModalOpen(false);
      await loadTags();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar etiqueta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickPromote(tag: ProjectTagItem) {
    try {
      await apiFetch('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ name: tag.name, color: 'teal' }),
      });
      setFeedback({ type: 'ok', text: `Etiqueta "${tag.name}" salva no catálogo.` });
      await loadTags();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar etiqueta no catálogo.',
      });
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTag?.id) return;
    setDeleting(true);
    try {
      const qs = removeFromContacts ? '?removeFromContacts=true' : '';
      const res = await apiFetch<{ removedFromContactsCount?: number }>(
        `/api/tags/${deletingTag.id}${qs}`,
        { method: 'DELETE' },
      );
      const removed = res.removedFromContactsCount ?? 0;
      setFeedback({
        type: 'ok',
        text:
          removed > 0
            ? `Etiqueta "${deletingTag.name}" excluída e removida de ${removed} lead(s).`
            : `Etiqueta "${deletingTag.name}" excluída do catálogo.`,
      });
      setDeletingTag(null);
      setRemoveFromContacts(false);
      await loadTags();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao excluir etiqueta.',
      });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Etiquetas</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Organize e segmente leads {activeProject ? `em "${activeProject.name}"` : ''}. Todas ficam disponíveis direto ao montar os fluxos.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          Nova Etiqueta
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Pills + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-[#111113] p-1 text-xs">
          {(
            [
              { id: 'all', label: `Todas (${tags.length})` },
              { id: 'catalog', label: `No catálogo (${catalogCount})` },
              { id: 'discovered', label: `Em uso nos leads (${discoveredCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`rounded-md px-3 py-1 font-medium transition ${
                filterMode === tab.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar etiqueta..."
            className="w-full rounded-lg border border-zinc-800 bg-[#111113] py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] px-6 py-12 text-center text-xs text-zinc-500">
          Carregando etiquetas...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111113]/60 px-6 py-14 text-center">
          <Tag className="h-8 w-8 text-zinc-600" />
          <h2 className="mt-3 text-sm font-semibold text-zinc-200">
            {tags.length === 0
              ? 'Nenhuma etiqueta cadastrada ainda'
              : 'Nenhuma etiqueta encontrada'}
          </h2>
          <p className="mt-1 max-w-md text-xs text-zinc-500">
            {tags.length === 0
              ? 'Crie etiquetas para marcar compradores, VIPs, interessados e usar direto nos seus fluxos 1x1 e filtros do CRM.'
              : 'Limpe a busca ou troque o filtro acima.'}
          </p>
          {tags.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" />
              Criar primeira etiqueta
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-[11px] uppercase text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Etiqueta</th>
                <th className="px-4 py-2.5">Descrição</th>
                <th className="px-4 py-2.5">Leads</th>
                <th className="px-4 py-2.5">Origem</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filtered.map((tag) => {
                const meta = getTagColorMeta(tag.color);
                return (
                  <tr key={tag.normalizedName} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${meta.pillClass}`}
                      >
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                        {tag.name}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-zinc-400">
                      {tag.description || <span className="text-zinc-600">—</span>}
                    </td>

                    <td className="px-4 py-3">
                      <Link
                        href={`/leads?tag=${encodeURIComponent(tag.name)}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] font-medium tabular-nums text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                        title={`Ver leads com a etiqueta ${tag.name}`}
                      >
                        <Users className="h-3 w-3 text-zinc-500" />
                        {tag.leadsCount}
                      </Link>
                    </td>

                    <td className="px-4 py-3">
                      {tag.inCatalog ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                          <Check className="h-2.5 w-2.5" />
                          Catálogo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                          Em uso nos leads
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!tag.inCatalog ? (
                          <button
                            type="button"
                            onClick={() => void handleQuickPromote(tag)}
                            className="rounded-md border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-300 transition hover:bg-teal-500/20"
                          >
                            Salvar no catálogo
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(tag)}
                              title="Editar etiqueta"
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
                            >
                              <Pencil className="h-3 w-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRemoveFromContacts(false);
                                setDeletingTag(tag);
                              }}
                              title="Excluir etiqueta"
                              className="rounded-md border border-zinc-800 p-1.5 text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  {editingTag ? 'Editar Etiqueta' : 'Nova Etiqueta'}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Disponível imediatamente nos fluxos 1x1 e filtros de leads.
                </p>
              </div>
              <button
                type="button"
                aria-label="Fechar janela de etiqueta"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Nome da etiqueta *
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex: cliente-vip"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-zinc-300">Cor</label>
                <div className="flex flex-wrap gap-2">
                  {TAG_COLORS.map((c) => {
                    const active = formColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setFormColor(c.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          active
                            ? `${c.pillClass} ring-1 ring-current`
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        <span className={`h-2 w-2 rounded-full ${c.dotClass}`} />
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Descrição (opcional)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Ex: Leads que concluíram a compra no lançamento"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              {editingTag &&
                formName.trim().replace(/\s+/g, ' ').toLowerCase() !==
                  editingTag.normalizedName && (
                  <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-[11px] text-amber-200">
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="checkbox"
                        checked={syncContacts}
                        onChange={(e) => setSyncContacts(e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                      />
                      <span>
                        Atualizar também nos leads que já possuem &ldquo;{editingTag.name}&rdquo; neste projeto.
                      </span>
                    </label>
                    <p className="text-[10px] text-amber-300/80">
                      Aviso: fluxos já salvos com o nome antigo não são reescritos automaticamente.
                    </p>
                  </div>
                )}

              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : editingTag ? 'Salvar alterações' : 'Criar etiqueta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingTag && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setDeletingTag(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl"
          >
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Excluir etiqueta &ldquo;{deletingTag.name}&rdquo;?
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Ela será removida do catálogo deste projeto. Fluxos já salvos não são alterados automaticamente.
              </p>
            </div>

            {deletingTag.leadsCount > 0 && (
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={removeFromContacts}
                  onChange={(e) => setRemoveFromContacts(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-rose-500"
                />
                <span>
                  Remover também de <strong>{deletingTag.leadsCount}</strong> lead(s) que estão com essa etiqueta agora.
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
              <button
                type="button"
                onClick={() => setDeletingTag(null)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="rounded-lg bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {deleting ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

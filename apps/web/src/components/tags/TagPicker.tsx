'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  getTagColorMeta,
  TAG_COLORS,
  type ProjectTagItem,
  type TagColorId,
} from './tag-styles';

interface TagPickerProps {
  value?: string;
  values?: string[];
  multi?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  onChange?: (nextTag: string) => void;
  onChangeMulti?: (nextTags: string[]) => void;
  /** Dispatched when a tag is created so sibling pickers refresh immediately */
  showManageLink?: boolean;
}

const TAG_CACHE_EVENT = 'zaplaunch:tags-updated';

function emitTagsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TAG_CACHE_EVENT));
  }
}

export function TagPicker({
  value = '',
  values = [],
  multi = false,
  placeholder = 'Selecionar ou criar etiqueta...',
  ariaLabel = 'Selecionar etiqueta',
  onChange,
  onChangeMulti,
  showManageLink = true,
}: TagPickerProps) {
  const [open, setOpen] = useState(false);
  const [tags, setTags] = useState<ProjectTagItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [newColor, setNewColor] = useState<TagColorId>('teal');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadTags = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ tags: ProjectTagItem[] }>('/api/tags');
      setTags(Array.isArray(res.tags) ? res.tags : []);
    } catch {
      // Keep current list on transient fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTags();
    const handler = () => {
      void loadTags();
    };
    window.addEventListener(TAG_CACHE_EVENT, handler);
    return () => window.removeEventListener(TAG_CACHE_EVENT, handler);
  }, [loadTags]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => searchInputRef.current?.focus());

    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const trimmedQuery = query.trim().replace(/\s+/g, ' ');
  const queryNorm = trimmedQuery.toLowerCase();

  const filtered = useMemo(() => {
    if (!queryNorm) return tags;
    return tags.filter(
      (t) =>
        t.normalizedName.includes(queryNorm) ||
        (t.description || '').toLowerCase().includes(queryNorm),
    );
  }, [tags, queryNorm]);

  const exactExists = useMemo(
    () => Boolean(queryNorm && tags.some((t) => t.normalizedName === queryNorm)),
    [tags, queryNorm],
  );

  const selectedSet = useMemo(
    () =>
      new Set(
        (multi ? values : value ? [value] : [])
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    [multi, value, values],
  );

  const selectedColorMeta = useMemo(() => {
    if (multi || !value.trim()) return null;
    const found = tags.find((t) => t.normalizedName === value.trim().toLowerCase());
    return found ? getTagColorMeta(found.color) : getTagColorMeta('zinc');
  }, [multi, tags, value]);

  function selectTag(tagName: string) {
    setError('');
    if (multi) {
      const norm = tagName.trim().toLowerCase();
      const exists = values.some((t) => t.trim().toLowerCase() === norm);
      const next = exists
        ? values.filter((t) => t.trim().toLowerCase() !== norm)
        : [...values, tagName];
      onChangeMulti?.(next);
      return;
    }
    onChange?.(tagName);
    setOpen(false);
    setQuery('');
  }

  async function handleCreateInline() {
    if (!trimmedQuery || creating) return;
    setCreating(true);
    setError('');
    try {
      const res = await apiFetch<{ tag: ProjectTagItem }>('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ name: trimmedQuery, color: newColor }),
      });
      const createdName = res.tag?.name || trimmedQuery;
      await loadTags();
      emitTagsUpdated();
      if (multi) {
        const exists = values.some(
          (t) => t.trim().toLowerCase() === createdName.toLowerCase(),
        );
        if (!exists) onChangeMulti?.([...values, createdName]);
      } else {
        onChange?.(createdName);
        setOpen(false);
      }
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar etiqueta.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div ref={rootRef} className="relative space-y-1.5">
      {multi && values.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {values.map((tagName) => {
            const match = tags.find((t) => t.normalizedName === tagName.trim().toLowerCase());
            const meta = getTagColorMeta(match?.color);
            return (
              <span
                key={tagName}
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${meta.pillClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                <span className="max-w-[140px] truncate">{tagName}</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeMulti?.(
                      values.filter(
                        (t) => t.trim().toLowerCase() !== tagName.trim().toLowerCase(),
                      ),
                    )
                  }
                  className="opacity-70 hover:opacity-100"
                  aria-label={`Remover ${tagName}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-left text-xs text-zinc-200 transition hover:border-zinc-700 focus:border-emerald-500/60 focus:outline-none"
      >
        <span className="flex min-w-0 items-center gap-2">
          {!multi && value.trim() ? (
            <>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${selectedColorMeta?.dotClass || 'bg-teal-400'}`}
              />
              <span className="truncate font-medium text-zinc-100">{value}</span>
            </>
          ) : (
            <span className="truncate text-zinc-500">
              {multi && values.length > 0 ? 'Adicionar outra etiqueta...' : placeholder}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform ${
            open ? 'rotate-180 text-emerald-400' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-[75] mt-1 overflow-hidden rounded-xl border border-zinc-700/90 bg-[#111114] shadow-2xl"
        >
          <div className="flex items-center gap-2 border-b border-zinc-800/80 px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!exactExists && trimmedQuery) {
                    void handleCreateInline();
                  } else if (filtered[0]) {
                    selectTag(filtered[0].name);
                  }
                }
              }}
              placeholder="Buscar ou digitar nova etiqueta..."
              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>

          <div className="max-h-48 overflow-y-auto p-1">
            {loading && tags.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-[11px] text-zinc-500">
                Carregando etiquetas...
              </p>
            ) : filtered.length === 0 ? (
              <p className="px-2.5 py-2.5 text-center text-[11px] text-zinc-500">
                {trimmedQuery
                  ? 'Nenhuma etiqueta encontrada. Crie abaixo!'
                  : 'Nenhuma etiqueta criada ainda.'}
              </p>
            ) : (
              filtered.map((tag) => {
                const isSelected = selectedSet.has(tag.normalizedName);
                const meta = getTagColorMeta(tag.color);
                return (
                  <button
                    key={tag.normalizedName}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => selectTag(tag.name)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition ${
                      isSelected
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'text-zinc-200 hover:bg-zinc-800/80'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                      <span className="truncate text-xs font-medium">{tag.name}</span>
                      {!tag.inCatalog && (
                        <span className="shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-500">
                          em uso
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[10px] tabular-nums text-zinc-500">
                        {tag.leadsCount}
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {trimmedQuery && !exactExists && (
            <div className="space-y-2 border-t border-zinc-800/80 bg-[#0b0b0e] p-2.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] text-zinc-500">Cor:</span>
                <div className="flex items-center gap-1.5">
                  {TAG_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      title={c.label}
                      onClick={() => setNewColor(c.id)}
                      className={`h-4 w-4 rounded-full transition ${c.dotClass} ${
                        newColor === c.id
                          ? 'ring-2 ring-zinc-100 ring-offset-1 ring-offset-[#0b0b0e]'
                          : 'opacity-55 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCreateInline()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {creating ? 'Criando...' : `Criar etiqueta "${trimmedQuery}"`}
              </button>
            </div>
          )}

          {error && (
            <div className="border-t border-rose-500/20 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] text-rose-300">
              {error}
            </div>
          )}

          {showManageLink && (
            <div className="border-t border-zinc-800/80 bg-[#09090b] px-2.5 py-1.5">
              <a
                href="/tags"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-zinc-400 transition hover:text-emerald-300"
              >
                Gerenciar etiquetas
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

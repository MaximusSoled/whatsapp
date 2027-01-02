'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dispatch, FormEvent, MutableRefObject, SetStateAction } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  Copy,
  Eye,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { MediaUploadField } from '../MediaUploadField';
import { WhatsAppPreview } from '../WhatsAppPreview';
import type { CampaignDetail } from '../types';
import {
  MAX_SCHEDULE_BLOCKS,
  MEDIA_TYPES,
  PHASE_TAG_OPTIONS,
  toLocalDatetimeInput,
  type ComposerBlock,
  type MsgType,
} from './scheduler-utils';

interface SchedulerComposerDrawerProps {
  open: boolean;
  canvasOnly: boolean;
  campaign: CampaignDetail;
  editingId: string | null;
  actionType: 'send_message' | 'open_group' | 'close_group';
  setActionType: (val: 'send_message' | 'open_group' | 'close_group') => void;
  title: string;
  setTitle: (val: string) => void;
  phaseTag: string;
  setPhaseTag: (val: string) => void;
  blocks: ComposerBlock[];
  focusedBlockIdx: number;
  setFocusedBlockIdx: (idx: number) => void;
  focusedBlock: ComposerBlock | undefined;
  showCanvasPreview: boolean;
  setShowCanvasPreview: Dispatch<SetStateAction<boolean>>;
  headerBusy: 'duplicate' | 'retry' | null;
  canRetryEditing: boolean;
  onQuickAction: (action: 'duplicate' | 'retry') => void;
  textAreaRefs: MutableRefObject<Record<string, HTMLTextAreaElement | null>>;
  textHeights: Record<string, number>;
  setTextHeights: Dispatch<SetStateAction<Record<string, number>>>;
  autoTrackLinks: boolean;
  setAutoTrackLinks: (val: boolean) => void;
  requirePhoneConfirm: boolean;
  setRequirePhoneConfirm: (val: boolean) => void;
  abTestEnabled: boolean;
  setAbTestEnabled: (val: boolean) => void;
  abVariantBText: string;
  setAbVariantBText: (val: string) => void;
  targetAll: boolean;
  setTargetAll: (val: boolean) => void;
  selectedGroupIds: string[];
  setSelectedGroupIds: Dispatch<SetStateAction<string[]>>;
  sendMode: 'schedule' | 'now';
  setSendMode: (val: 'schedule' | 'now') => void;
  speed: 'safe' | 'normal' | 'fast';
  setSpeed: (val: 'safe' | 'normal' | 'fast') => void;
  recurrenceRule: 'none' | 'daily' | 'weekdays' | 'weekly';
  setRecurrenceRule: (val: 'none' | 'daily' | 'weekdays' | 'weekly') => void;
  scheduledFor: string;
  setScheduledFor: (val: string) => void;
  hasExpiresAt: boolean;
  setHasExpiresAt: (val: boolean) => void;
  expiresAt: string;
  setExpiresAt: (val: string) => void;
  submitting: boolean;
  previewGroup: { name: string; sortOrder: number };
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  onInsertToken: (token: string, blockIdx: number) => void;
  onWrapSelection: (marker: string, blockIdx: number) => void;
  onUpdateBlock: (idx: number, patch: Partial<ComposerBlock>) => void;
  onAddBlock: (type?: MsgType) => void;
  onMoveBlock: (idx: number, dir: -1 | 1) => void;
  onRemoveBlock: (idx: number) => void;
}

export function SchedulerComposerDrawer({
  open,
  canvasOnly,
  campaign,
  editingId,
  actionType,
  setActionType,
  title,
  setTitle,
  phaseTag,
  setPhaseTag,
  blocks,
  focusedBlockIdx,
  setFocusedBlockIdx,
  focusedBlock,
  showCanvasPreview,
  setShowCanvasPreview,
  headerBusy,
  canRetryEditing,
  onQuickAction,
  textAreaRefs,
  textHeights,
  setTextHeights,
  autoTrackLinks,
  setAutoTrackLinks,
  requirePhoneConfirm,
  setRequirePhoneConfirm,
  abTestEnabled,
  setAbTestEnabled,
  abVariantBText,
  setAbVariantBText,
  targetAll,
  setTargetAll,
  selectedGroupIds,
  setSelectedGroupIds,
  sendMode,
  setSendMode,
  speed,
  setSpeed,
  recurrenceRule,
  setRecurrenceRule,
  scheduledFor,
  setScheduledFor,
  hasExpiresAt,
  setHasExpiresAt,
  expiresAt,
  setExpiresAt,
  submitting,
  previewGroup,
  onClose,
  onSubmit,
  onInsertToken,
  onWrapSelection,
  onUpdateBlock,
  onAddBlock,
  onMoveBlock,
  onRemoveBlock,
}: SchedulerComposerDrawerProps) {
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [insertMenuIdx, setInsertMenuIdx] = useState<number | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      if (resizeCleanupRef.current) {
        resizeCleanupRef.current();
        resizeCleanupRef.current = null;
      }
      setAdvancedOpen(false);
      setInsertMenuIdx(null);
      setAddMenuOpen(false);
    }
  }, [open]);

  // 2-level Escape: close local popovers (+ Inserir / + Adicionar bloco) before closing the modal
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (insertMenuIdx !== null || addMenuOpen)) {
        e.preventDefault();
        e.stopPropagation();
        setInsertMenuIdx(null);
        setAddMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, insertMenuIdx, addMenuOpen]);

  useEffect(() => {
    return () => {
      if (resizeCleanupRef.current) {
        resizeCleanupRef.current();
        resizeCleanupRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const canvasTitle =
    actionType === 'open_group'
      ? 'Abrir Grupos'
      : actionType === 'close_group'
        ? 'Fechar Grupos'
        : 'Configurar WhatsApp';

  const activeAdvancedBadges: string[] = [];
  if (autoTrackLinks) activeAdvancedBadges.push('Rastreio');
  if (abTestEnabled) activeAdvancedBadges.push('A/B');
  if (title.trim()) activeAdvancedBadges.push('Título');
  if (phaseTag) activeAdvancedBadges.push('Fase');
  if (!targetAll) activeAdvancedBadges.push(`${selectedGroupIds.length}g`);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className={`fixed inset-0 z-50 flex backdrop-blur-md ${
        canvasOnly ? 'items-center justify-center bg-black/65 p-3 sm:p-6' : 'justify-end bg-black/75'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex flex-col overflow-hidden border-zinc-800 shadow-2xl ${
          canvasOnly
            ? 'max-h-[90vh] w-full max-w-[540px] rounded-2xl border bg-[#141417]'
            : 'h-full w-full max-w-5xl border-l bg-[#0d0d10]'
        }`}
        onClick={() => {
          if (insertMenuIdx !== null) setInsertMenuIdx(null);
          if (addMenuOpen) setAddMenuOpen(false);
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100">
              {canvasOnly
                ? canvasTitle
                : editingId
                  ? 'Editar Ação na Linha do Tempo'
                  : 'Nova Mensagem / Controle de Grupos'}
            </h2>
            {!canvasOnly && (
              <p className="truncate text-[11px] text-zinc-400">
                Veja a prévia real no WhatsApp antes de enviar ou agendar.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canvasOnly && (
              <button
                type="button"
                onClick={() => setShowCanvasPreview((v) => !v)}
                title={showCanvasPreview ? 'Voltar para edição' : 'Ver prévia no WhatsApp'}
                aria-label={showCanvasPreview ? 'Editar' : 'Prévia'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  showCanvasPreview
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{showCanvasPreview ? 'Editar' : 'Prévia'}</span>
              </button>
            )}
            {editingId && (
              <>
                <button
                  type="button"
                  disabled={headerBusy !== null}
                  onClick={() => onQuickAction('duplicate')}
                  title={
                    canvasOnly
                      ? 'Duplicar este bloco ao lado'
                      : 'Duplicar para +1 dia (sem disparar agora)'
                  }
                  aria-label="Duplicar"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50 sm:px-2.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {!canvasOnly && (
                    <span className="hidden sm:inline">
                      {headerBusy === 'duplicate' ? 'Duplicando...' : 'Duplicar'}
                    </span>
                  )}
                </button>
                {canRetryEditing && (
                  <button
                    type="button"
                    disabled={headerBusy !== null}
                    onClick={() => onQuickAction('retry')}
                    title="Reexecutar apenas os grupos que falharam"
                    aria-label="Reexecutar falhos"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50 sm:px-2.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {!canvasOnly && (
                      <span className="hidden sm:inline">
                        {headerBusy === 'retry' ? 'Reexecutando...' : 'Reexecutar falhos'}
                      </span>
                    )}
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form
          id="scheduler-composer-form"
          onSubmit={onSubmit}
          className={`grid min-h-0 flex-1 grid-cols-1 overflow-y-auto ${
            canvasOnly ? '' : 'lg:grid-cols-12'
          }`}
        >
          <div
            className={`min-w-0 space-y-4 p-5 ${
              canvasOnly
                ? showCanvasPreview
                  ? 'hidden'
                  : ''
                : 'lg:col-span-7 lg:overflow-y-auto'
            }`}
          >
            {!canvasOnly && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'send_message', label: 'Mensagem' },
                      { id: 'open_group', label: 'Abrir Grupos' },
                      { id: 'close_group', label: 'Fechar Grupos' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setActionType(opt.id)}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                        actionType === opt.id
                          ? 'border-emerald-500/60 bg-emerald-500/10 text-zinc-100'
                          : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Título interno (opcional)
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Ex: Lembrete Aula 1 · 19h"
                      className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Fase</label>
                    <ObsidianSelect
                      compact
                      ariaLabel="Fase da ação"
                      value={phaseTag}
                      onChange={setPhaseTag}
                      options={PHASE_TAG_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    />
                  </div>
                </div>
              </>
            )}

            {(actionType === 'open_group' || actionType === 'close_group') && blocks[0] && (
              <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] text-zinc-300">
                    {actionType === 'open_group'
                      ? 'Mensagem enviada logo após ABRIR os grupos (opcional)'
                      : 'Mensagem enviada logo após FECHAR os grupos (opcional)'}
                  </label>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => onInsertToken('{{grupo}}', 0)}
                      className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400"
                    >
                      + Grupo
                    </button>
                    <button
                      type="button"
                      onClick={() => onInsertToken('{{link_pesquisa}}', 0)}
                      className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400"
                    >
                      + Pesquisa
                    </button>
                    <button
                      type="button"
                      onClick={() => onInsertToken('{Oi|Olá|Fala}', 0)}
                      className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400"
                    >
                      + Variação
                    </button>
                  </div>
                </div>
                <textarea
                  ref={(el) => {
                    textAreaRefs.current[blocks[0].id] = el;
                  }}
                  rows={3}
                  value={blocks[0].text}
                  onFocus={() => setFocusedBlockIdx(0)}
                  onChange={(e) => onUpdateBlock(0, { text: e.target.value })}
                  placeholder={
                    actionType === 'open_group'
                      ? 'Grupo aberto! Mandem suas dúvidas aqui até às 20h 👇'
                      : 'Grupo fechado por hoje! Obrigado pela participação, amanhã voltamos com tudo!'
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            )}

            {actionType === 'send_message' && (
              <div className="space-y-3">
                {blocks.map((blk, bIdx) => {
                  const isFocused = focusedBlockIdx === bIdx;
                  const showFrame = blocks.length > 1;
                  return (
                    <div
                      key={blk.id}
                      onClick={() => setFocusedBlockIdx(bIdx)}
                      className={`space-y-3 transition ${
                        showFrame
                          ? `rounded-xl border p-3.5 ${
                              isFocused
                                ? 'border-emerald-500/50 bg-[#111114]'
                                : 'border-zinc-800/80 bg-[#0f0f12]'
                            }`
                          : ''
                      }`}
                    >
                      {showFrame && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                              Bloco {bIdx + 1}
                            </span>
                            {bIdx > 0 && (
                              <label
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1.5 text-[10.5px] text-zinc-400"
                              >
                                <span>Aguardar</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={15}
                                  value={blk.delaySec}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    onUpdateBlock(bIdx, {
                                      delaySec: Number.isFinite(val)
                                        ? Math.min(15, Math.max(1, Math.round(val)))
                                        : 2,
                                    });
                                  }}
                                  className="w-12 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-center font-mono text-[10.5px] text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                                />
                                <span>s antes</span>
                              </label>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={bIdx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                onMoveBlock(bIdx, -1);
                              }}
                              title="Mover para cima"
                              className="rounded border border-zinc-800 p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={bIdx === blocks.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                onMoveBlock(bIdx, 1);
                              }}
                              title="Mover para baixo"
                              className="rounded border border-zinc-800 p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveBlock(bIdx);
                              }}
                              title="Remover bloco"
                              className="rounded border border-zinc-800 p-1 text-zinc-500 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      {canvasOnly ? (
                        <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-[#0e0e11] p-1 sm:grid-cols-6">
                          {MEDIA_TYPES.map((mt) => {
                            const Icon = mt.icon;
                            const active = blk.type === mt.id;
                            return (
                              <button
                                key={mt.id}
                                type="button"
                                onClick={() =>
                                  onUpdateBlock(bIdx, {
                                    type: mt.id,
                                    fileUrl: mt.id === blk.type ? blk.fileUrl : '',
                                    fileName: mt.id === blk.type ? blk.fileName : '',
                                  })
                                }
                                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                                  active
                                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40'
                                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{mt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {MEDIA_TYPES.map((mt) => {
                            const Icon = mt.icon;
                            return (
                              <button
                                key={mt.id}
                                type="button"
                                onClick={() =>
                                  onUpdateBlock(bIdx, {
                                    type: mt.id,
                                    fileUrl: mt.id === blk.type ? blk.fileUrl : '',
                                    fileName: mt.id === blk.type ? blk.fileName : '',
                                  })
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                  blk.type === mt.id
                                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5" />
                                {mt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {blk.type !== 'text' && blk.type !== 'poll' && (
                        <MediaUploadField
                          kind={blk.type}
                          value={blk.fileUrl}
                          fileName={blk.fileName}
                          onChange={(url, name) => {
                            onUpdateBlock(bIdx, {
                              fileUrl: url,
                              ...(name !== undefined ? { fileName: name } : {}),
                            });
                          }}
                        />
                      )}

                      {canvasOnly ? (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-medium text-zinc-400">
                            {blk.type === 'poll'
                              ? 'Pergunta da enquete'
                              : blk.type === 'text'
                                ? 'Mensagem'
                                : 'Legenda (opcional)'}
                          </label>
                          <div className="rounded-xl border border-zinc-800 bg-zinc-950 transition focus-within:border-emerald-500/60">
                            <textarea
                              ref={(el) => {
                                textAreaRefs.current[blk.id] = el;
                              }}
                              style={{
                                height: textHeights[blk.id] ? `${textHeights[blk.id]}px` : undefined,
                              }}
                              rows={blk.type === 'text' ? (showFrame ? 3 : 5) : 3}
                              value={blk.text}
                              onFocus={() => setFocusedBlockIdx(bIdx)}
                              onChange={(e) => onUpdateBlock(bIdx, { text: e.target.value })}
                              placeholder={
                                blk.type === 'poll'
                                  ? 'Ex: Qual horário fica melhor para a aula ao vivo?'
                                  : '{Oi|Olá}, pessoal! Hoje às 20h liberamos o link...'
                              }
                              className="min-h-[88px] max-h-[520px] w-full resize-none rounded-t-xl bg-transparent px-3.5 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                            />
                            <div className="grid grid-cols-3 items-center gap-2 rounded-b-xl border-t border-zinc-800/80 bg-[#0e0e11] px-2.5 py-1.5">
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  title="Negrito (*texto*)"
                                  onClick={() => onWrapSelection('*', bIdx)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-[11px] font-bold text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                                >
                                  B
                                </button>
                                <button
                                  type="button"
                                  title="Itálico (_texto_)"
                                  onClick={() => onWrapSelection('_', bIdx)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 text-[11px] italic text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                                >
                                  I
                                </button>
                                {blk.type !== 'poll' && (
                                  <button
                                    type="button"
                                    title="Marcar todos os participantes do grupo"
                                    aria-pressed={blk.mentionAll}
                                    onClick={() =>
                                      onUpdateBlock(bIdx, { mentionAll: !blk.mentionAll })
                                    }
                                    className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium transition ${
                                      blk.mentionAll
                                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                                    }`}
                                  >
                                    @todos
                                  </button>
                                )}
                              </div>

                              <div className="flex justify-center">
                                <button
                                  type="button"
                                  title="Arraste para aumentar ou diminuir (duplo clique ajusta ao texto)"
                                  aria-label="Redimensionar área de texto"
                                  onDoubleClick={() => {
                                    const el = textAreaRefs.current[blk.id];
                                    if (!el) return;
                                    const next = Math.max(88, Math.min(520, el.scrollHeight + 8));
                                    setTextHeights((prev) => ({ ...prev, [blk.id]: next }));
                                  }}
                                  onPointerDown={(e) => {
                                    if (e.button !== 0) return;
                                    e.preventDefault();
                                    if (resizeCleanupRef.current) {
                                      resizeCleanupRef.current();
                                      resizeCleanupRef.current = null;
                                    }
                                    const startY = e.clientY;
                                    const el = textAreaRefs.current[blk.id];
                                    const startH =
                                      textHeights[blk.id] || el?.getBoundingClientRect().height || 120;
                                    const onMove = (ev: PointerEvent) => {
                                      const next = Math.max(
                                        88,
                                        Math.min(520, Math.round(startH + (ev.clientY - startY))),
                                      );
                                      setTextHeights((prev) => ({ ...prev, [blk.id]: next }));
                                    };
                                    const cleanup = () => {
                                      window.removeEventListener('pointermove', onMove);
                                      window.removeEventListener('pointerup', cleanup);
                                      window.removeEventListener('pointercancel', cleanup);
                                      window.removeEventListener('blur', cleanup);
                                      if (resizeCleanupRef.current === cleanup) {
                                        resizeCleanupRef.current = null;
                                      }
                                    };
                                    resizeCleanupRef.current = cleanup;
                                    window.addEventListener('pointermove', onMove);
                                    window.addEventListener('pointerup', cleanup);
                                    window.addEventListener('pointercancel', cleanup);
                                    window.addEventListener('blur', cleanup);
                                  }}
                                  className="inline-flex h-5 cursor-ns-resize items-center justify-center rounded-full border border-zinc-800/80 bg-zinc-950 px-3 text-zinc-500 transition hover:border-emerald-500/40 hover:text-emerald-400"
                                >
                                  <ChevronsUpDown className="h-3 w-3" />
                                </button>
                              </div>

                              <div
                                className="relative flex justify-end"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInsertMenuIdx((cur) => (cur === bIdx ? null : bIdx))
                                  }
                                  className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-[10.5px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                                >
                                  <Plus className="h-3 w-3" />
                                  Variável
                                  <ChevronDown className="h-3 w-3 text-zinc-500" />
                                </button>
                                {insertMenuIdx === bIdx && (
                                  <div className="absolute bottom-8 right-0 z-30 w-48 rounded-xl border border-zinc-700/90 bg-[#141418] p-1.5 shadow-2xl">
                                    {[
                                      { label: 'Nome do grupo', token: '{{grupo}}' },
                                      { label: 'Nome da campanha', token: '{{campanha}}' },
                                      { label: 'Número do grupo', token: '{{numero}}' },
                                      { label: 'Link da pesquisa', token: '{{link_pesquisa}}' },
                                      { label: 'Data de hoje', token: '{{data}}' },
                                      { label: 'Variação de saudação', token: '{Oi|Olá|Fala}' },
                                    ].map((opt) => (
                                      <button
                                        key={opt.token}
                                        type="button"
                                        onClick={() => {
                                          onInsertToken(opt.token, bIdx);
                                          setInsertMenuIdx(null);
                                        }}
                                        className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-zinc-800"
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-[11px] font-medium text-zinc-400">
                              {blk.type === 'poll'
                                ? 'Pergunta da enquete'
                                : blk.type === 'text'
                                  ? 'Mensagem'
                                  : 'Legenda (opcional)'}
                            </label>
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={() => onWrapSelection('*', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-bold text-zinc-300"
                              >
                                B
                              </button>
                              <button
                                type="button"
                                onClick={() => onWrapSelection('_', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] italic text-zinc-300"
                              >
                                I
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{{grupo}}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400"
                              >
                                + Grupo
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{{campanha}}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400"
                              >
                                + Campanha
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{{numero}}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300"
                              >
                                + Nº
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{{link_pesquisa}}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400"
                              >
                                + Pesquisa
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{{data}}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300"
                              >
                                + Data
                              </button>
                              <button
                                type="button"
                                onClick={() => onInsertToken('{Oi|Olá|Fala}', bIdx)}
                                className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400"
                              >
                                + Variação
                              </button>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <textarea
                              ref={(el) => {
                                textAreaRefs.current[blk.id] = el;
                              }}
                              style={{
                                height: textHeights[blk.id] ? `${textHeights[blk.id]}px` : undefined,
                              }}
                              rows={blk.type === 'text' ? (showFrame ? 3 : 5) : 3}
                              value={blk.text}
                              onFocus={() => setFocusedBlockIdx(bIdx)}
                              onChange={(e) => onUpdateBlock(bIdx, { text: e.target.value })}
                              placeholder="{Oi|Olá}, pessoal! Hoje às 20h liberamos o link..."
                              className="min-h-[84px] max-h-[520px] w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                            />
                            <div className="flex justify-center">
                              <button
                                type="button"
                                title="Arraste para aumentar ou diminuir (duplo clique ajusta ao texto)"
                                aria-label="Redimensionar área de texto"
                                onDoubleClick={() => {
                                  const el = textAreaRefs.current[blk.id];
                                  if (!el) return;
                                  const next = Math.max(84, Math.min(520, el.scrollHeight + 8));
                                  setTextHeights((prev) => ({ ...prev, [blk.id]: next }));
                                }}
                                onPointerDown={(e) => {
                                  if (e.button !== 0) return;
                                  e.preventDefault();
                                  if (resizeCleanupRef.current) {
                                    resizeCleanupRef.current();
                                    resizeCleanupRef.current = null;
                                  }
                                  const startY = e.clientY;
                                  const el = textAreaRefs.current[blk.id];
                                  const startH =
                                    textHeights[blk.id] || el?.getBoundingClientRect().height || 120;
                                  const onMove = (ev: PointerEvent) => {
                                    const next = Math.max(
                                      84,
                                      Math.min(520, Math.round(startH + (ev.clientY - startY))),
                                    );
                                    setTextHeights((prev) => ({ ...prev, [blk.id]: next }));
                                  };
                                  const cleanup = () => {
                                    window.removeEventListener('pointermove', onMove);
                                    window.removeEventListener('pointerup', cleanup);
                                    window.removeEventListener('pointercancel', cleanup);
                                    window.removeEventListener('blur', cleanup);
                                    if (resizeCleanupRef.current === cleanup) {
                                      resizeCleanupRef.current = null;
                                    }
                                  };
                                  resizeCleanupRef.current = cleanup;
                                  window.addEventListener('pointermove', onMove);
                                  window.addEventListener('pointerup', cleanup);
                                  window.addEventListener('pointercancel', cleanup);
                                  window.addEventListener('blur', cleanup);
                                }}
                                className="inline-flex h-5 cursor-ns-resize items-center justify-center rounded-full border border-zinc-800/80 bg-zinc-950 px-3 text-zinc-500 transition hover:border-emerald-500/40 hover:text-emerald-400"
                              >
                                <ChevronsUpDown className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {!canvasOnly && blk.type !== 'poll' && (
                        <div className="space-y-2">
                          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 transition hover:border-emerald-500/30">
                            <div>
                              <p className="font-medium text-zinc-100">
                                Marcar todos do grupo (
                                <span className="text-emerald-400">@todos</span>)
                              </p>
                              <p className="text-[10.5px] text-zinc-500">
                                Usa notificação nativa de grupo compatível com celular e WhatsApp
                                Web.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={blk.mentionAll}
                              onChange={(e) => onUpdateBlock(bIdx, { mentionAll: e.target.checked })}
                              className="h-4 w-4 accent-emerald-500"
                            />
                          </label>

                          {bIdx === 0 && (
                            <div className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-950 px-3 py-2.5 text-xs">
                              <label className="flex cursor-pointer items-center justify-between gap-3 text-zinc-200">
                                <div>
                                  <p className="font-medium text-zinc-100">
                                    Rastrear links de checkout por grupo
                                  </p>
                                  <p className="text-[10.5px] text-zinc-500">
                                    Conta cliques de cada grupo automaticamente antes de abrir o
                                    destino.
                                  </p>
                                </div>
                                <input
                                  type="checkbox"
                                  checked={autoTrackLinks}
                                  onChange={(e) => setAutoTrackLinks(e.target.checked)}
                                  className="h-4 w-4 accent-emerald-500"
                                />
                              </label>

                              {autoTrackLinks && (
                                <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-zinc-800/70 pt-2 text-[11px] text-zinc-300">
                                  <span>
                                    Pedir WhatsApp antes de abrir o checkout (identifica quem
                                    clicou)
                                  </span>
                                  <input
                                    type="checkbox"
                                    checked={requirePhoneConfirm}
                                    onChange={(e) => setRequirePhoneConfirm(e.target.checked)}
                                    className="h-3.5 w-3.5 accent-emerald-500"
                                  />
                                </label>
                              )}

                              <div className="space-y-2 border-t border-zinc-800/70 pt-2.5">
                                <label className="flex cursor-pointer items-center justify-between gap-3 text-zinc-200">
                                  <div>
                                    <p className="font-medium text-zinc-100">
                                      Teste A/B entre grupos (opcional)
                                    </p>
                                    <p className="text-[10.5px] text-zinc-500">
                                      Envia a mensagem acima nos grupos ímpares (A) e a variação
                                      abaixo nos pares (B).
                                    </p>
                                  </div>
                                  <input
                                    type="checkbox"
                                    checked={abTestEnabled}
                                    onChange={(e) => setAbTestEnabled(e.target.checked)}
                                    className="h-4 w-4 accent-sky-500"
                                  />
                                </label>

                                {abTestEnabled && (
                                  <div className="space-y-1">
                                    <label className="block text-[10.5px] font-medium text-sky-300">
                                      Mensagem da Variante B (grupos pares)
                                    </label>
                                    <textarea
                                      rows={3}
                                      required={abTestEnabled}
                                      value={abVariantBText}
                                      onChange={(e) => setAbVariantBText(e.target.value)}
                                      placeholder="Escreva uma abordagem alternativa mantendo o mesmo link de checkout..."
                                      className="w-full rounded-lg border border-sky-500/30 bg-[#111114] px-3 py-2 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {blk.type === 'poll' && (
                        <div className="space-y-2">
                          {blk.choices.map((opt, optIdx) => (
                            <div key={optIdx} className="flex items-center gap-2">
                              <input
                                type="text"
                                maxLength={100}
                                value={opt}
                                onChange={(e) =>
                                  onUpdateBlock(bIdx, {
                                    choices: blk.choices.map((item, i) =>
                                      i === optIdx ? e.target.value : item,
                                    ),
                                  })
                                }
                                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
                              />
                              {blk.choices.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateBlock(bIdx, {
                                      choices: blk.choices.filter((_, i) => i !== optIdx),
                                    })
                                  }
                                  className="rounded-lg border border-zinc-800 p-1.5 text-zinc-500 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                          {blk.choices.length < 12 && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateBlock(bIdx, { choices: [...blk.choices, ''] })
                              }
                              className="text-xs font-medium text-emerald-400 hover:underline"
                            >
                              + Adicionar opção
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {blocks.length < MAX_SCHEDULE_BLOCKS ? (
                    canvasOnly ? (
                      <div className="relative" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setAddMenuOpen((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/70 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Adicionar bloco em sequência
                        </button>
                        {addMenuOpen && (
                          <div className="absolute bottom-10 left-0 z-30 grid w-64 grid-cols-2 gap-1 rounded-xl border border-zinc-700/90 bg-[#141418] p-1.5 shadow-2xl">
                            {MEDIA_TYPES.map((mt) => {
                              const Icon = mt.icon;
                              return (
                                <button
                                  key={mt.id}
                                  type="button"
                                  onClick={() => {
                                    onAddBlock(mt.id);
                                    setAddMenuOpen(false);
                                  }}
                                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-emerald-300"
                                >
                                  <Icon className="h-3.5 w-3.5 text-zinc-400" />
                                  {mt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddBlock('text')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar bloco
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] text-zinc-400">
                      Limite máximo de {MAX_SCHEDULE_BLOCKS} blocos atingido.
                    </span>
                  )}
                  {blocks.length > 1 && (
                    <span className="text-[10.5px] text-zinc-500">
                      {blocks.length}/{MAX_SCHEDULE_BLOCKS} blocos no mesmo envio
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Timing & Secondary Options: in canvasOnly EVERYTHING secondary lives inside ONE collapsed accordion */}
            {canvasOnly ? (
              <div className="overflow-hidden rounded-xl border border-zinc-800/90 bg-[#111114]">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-900/70"
                >
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <span>Configurações avançadas</span>
                    {!advancedOpen && activeAdvancedBadges.length > 0 && (
                      <span className="truncate rounded-full border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[10px] font-normal text-zinc-400">
                        {activeAdvancedBadges.join(' · ')}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                      advancedOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {advancedOpen && (
                  <div className="space-y-3.5 border-t border-zinc-800/80 p-3.5">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-zinc-400">
                          Título interno (opcional)
                        </label>
                        <input
                          type="text"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="Ex: Lembrete Aula 1 · 19h"
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Fase</label>
                        <ObsidianSelect
                          compact
                          ariaLabel="Fase da ação"
                          value={phaseTag}
                          onChange={setPhaseTag}
                          options={PHASE_TAG_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                        />
                      </div>
                    </div>

                    {actionType === 'send_message' && (
                      <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs">
                        <label className="flex cursor-pointer items-center justify-between gap-3 text-zinc-200">
                          <div>
                            <p className="font-medium text-zinc-100">Rastrear links de checkout</p>
                            <p className="text-[10.5px] text-zinc-500">
                              Conta cliques por grupo antes de abrir o destino.
                            </p>
                          </div>
                          <input
                            type="checkbox"
                            checked={autoTrackLinks}
                            onChange={(e) => setAutoTrackLinks(e.target.checked)}
                            className="h-4 w-4 accent-emerald-500"
                          />
                        </label>
                        {autoTrackLinks && (
                          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-zinc-800/70 pt-2 text-[11px] text-zinc-300">
                            <span>Pedir WhatsApp antes de abrir o checkout</span>
                            <input
                              type="checkbox"
                              checked={requirePhoneConfirm}
                              onChange={(e) => setRequirePhoneConfirm(e.target.checked)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                          </label>
                        )}
                        <div className="space-y-2 border-t border-zinc-800/70 pt-2">
                          <label className="flex cursor-pointer items-center justify-between gap-3 text-zinc-200">
                            <div>
                              <p className="font-medium text-zinc-100">Teste A/B entre grupos</p>
                              <p className="text-[10.5px] text-zinc-500">
                                Ímpares recebem A e pares recebem a variante B.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={abTestEnabled}
                              onChange={(e) => setAbTestEnabled(e.target.checked)}
                              className="h-4 w-4 accent-sky-500"
                            />
                          </label>
                          {abTestEnabled && (
                            <textarea
                              rows={3}
                              required={abTestEnabled}
                              value={abVariantBText}
                              onChange={(e) => setAbVariantBText(e.target.value)}
                              placeholder="Texto da Variante B (grupos pares)..."
                              className="w-full rounded-lg border border-sky-500/30 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-zinc-400">Grupos alvo</label>
                        <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setTargetAll(true)}
                            className={`rounded-md px-2.5 py-1 ${targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                          >
                            Todos ({campaign.groups.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setTargetAll(false)}
                            className={`rounded-md px-2.5 py-1 ${!targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                          >
                            Escolher
                          </button>
                        </div>
                      </div>
                      {!targetAll && (
                        <div className="grid max-h-28 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 sm:grid-cols-2">
                          {campaign.groups.map((g) => {
                            const checked = selectedGroupIds.includes(g.id);
                            return (
                              <label
                                key={g.id}
                                className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedGroupIds((prev) =>
                                      checked ? prev.filter((x) => x !== g.id) : [...prev, g.id],
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-emerald-500"
                                />
                                <span className="truncate">{g.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] text-zinc-400">Ritmo de envio</span>
                      <div className="w-48">
                        <ObsidianSelect
                          compact
                          ariaLabel="Ritmo de envio"
                          value={speed}
                          onChange={(v) => setSpeed(v as 'safe' | 'normal' | 'fast')}
                          options={[
                            { value: 'safe', label: 'Segura (4s–6,5s)' },
                            { value: 'normal', label: 'Equilibrada (2s–3,5s)' },
                            { value: 'fast', label: 'Rápida (1s–1,8s)' },
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-2 border-t border-zinc-800/80 pt-4">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-zinc-300">Grupos alvo</label>
                    <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTargetAll(true)}
                        className={`rounded-md px-2.5 py-1 ${targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                      >
                        Todos ({campaign.groups.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setTargetAll(false)}
                        className={`rounded-md px-2.5 py-1 ${!targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                      >
                        Escolher
                      </button>
                    </div>
                  </div>
                  {!targetAll && (
                    <div className="grid max-h-32 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-zinc-800 bg-[#111114] p-2.5 sm:grid-cols-2">
                      {campaign.groups.map((g) => {
                        const checked = selectedGroupIds.includes(g.id);
                        return (
                          <label
                            key={g.id}
                            className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedGroupIds((prev) =>
                                  checked ? prev.filter((x) => x !== g.id) : [...prev, g.id],
                                )
                              }
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            <span className="truncate">{g.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Quando</label>
                    <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
                      <button
                        type="button"
                        disabled={Boolean(editingId)}
                        onClick={() => setSendMode('schedule')}
                        className={`flex-1 rounded-md px-2 py-1.5 ${sendMode === 'schedule' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                      >
                        Agendar
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(editingId)}
                        onClick={() => setSendMode('now')}
                        className={`flex-1 rounded-md px-2 py-1.5 ${sendMode === 'now' ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400'}`}
                      >
                        Agora
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Ritmo de envio</label>
                    <ObsidianSelect
                      compact
                      ariaLabel="Ritmo de envio"
                      value={speed}
                      onChange={(v) => setSpeed(v as 'safe' | 'normal' | 'fast')}
                      options={[
                        { value: 'safe', label: 'Segura (4s–6,5s)' },
                        { value: 'normal', label: 'Equilibrada (2s–3,5s)' },
                        { value: 'fast', label: 'Rápida (1s–1,8s)' },
                      ]}
                    />
                  </div>
                  {sendMode === 'schedule' && (
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Repetir</label>
                      <ObsidianSelect
                        compact
                        ariaLabel="Repetir"
                        value={recurrenceRule}
                        onChange={(v) =>
                          setRecurrenceRule(v as 'none' | 'daily' | 'weekdays' | 'weekly')
                        }
                        options={[
                          { value: 'none', label: 'Uma vez' },
                          { value: 'daily', label: 'Todo dia' },
                          { value: 'weekdays', label: 'Seg–Sex' },
                          { value: 'weekly', label: 'Semanal' },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {(sendMode === 'schedule' || editingId) && (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Data e hora</label>
                      <input
                        type="datetime-local"
                        required
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100"
                      />
                    </div>

                    <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3">
                      <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-200">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Clock className="h-3.5 w-3.5 text-amber-400" />
                          Data e hora limite (não enviar se atrasar)
                        </span>
                        <input
                          type="checkbox"
                          checked={hasExpiresAt}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setHasExpiresAt(checked);
                            if (checked && !expiresAt) {
                              const base = new Date(scheduledFor);
                              const fallback = Number.isNaN(base.getTime())
                                ? new Date(Date.now() + 90 * 60 * 1000)
                                : new Date(base.getTime() + 30 * 60 * 1000);
                              setExpiresAt(toLocalDatetimeInput(fallback));
                            }
                          }}
                          className="h-4 w-4 accent-amber-500"
                        />
                      </label>
                      {hasExpiresAt && (
                        <div className="mt-2.5 space-y-1.5">
                          <input
                            type="datetime-local"
                            required
                            value={expiresAt}
                            onChange={(e) => setExpiresAt(e.target.value)}
                            className="w-full rounded-lg border border-amber-500/30 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                          />
                          <p className="text-[10px] text-zinc-500">
                            Se o envio atrasar além deste horário, marca como expirado em vez de
                            disparar fora da hora.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div
            className={`min-w-0 bg-[#09090b] p-5 ${
              canvasOnly
                ? showCanvasPreview
                  ? ''
                  : 'hidden'
                : 'border-t border-zinc-800/80 lg:col-span-5 lg:border-l lg:border-t-0'
            }`}
          >
            <div className="sticky top-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Prévia no WhatsApp
                </p>
                {actionType === 'send_message' && blocks.length > 1 && (
                  <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    Bloco {Math.min(focusedBlockIdx + 1, blocks.length)} de {blocks.length}
                  </span>
                )}
              </div>
              <WhatsAppPreview
                actionType={actionType}
                messageType={focusedBlock?.type || 'text'}
                groupName={previewGroup.name}
                groupSortOrder={previewGroup.sortOrder}
                campaignName={campaign.name}
                text={focusedBlock?.text || ''}
                fileUrl={focusedBlock?.fileUrl || ''}
                fileName={focusedBlock?.fileName || ''}
                choices={focusedBlock?.choices || []}
              />
            </div>
          </div>
        </form>

        <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="scheduler-composer-form"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting
              ? 'Enviando...'
              : editingId
                ? 'Salvar Alterações'
                : canvasOnly
                  ? 'Salvar mensagem'
                  : sendMode === 'now'
                    ? 'Disparar Agora'
                    : 'Agendar na Linha do Tempo'}
          </button>
        </div>
      </div>
    </div>
  );
}

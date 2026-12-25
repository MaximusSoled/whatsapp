'use client';

import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Lock,
  Mic,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Unlock,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { MediaUploadField } from './MediaUploadField';
import { WhatsAppPreview } from './WhatsAppPreview';
import type { CampaignDetail, ScheduleItem } from './types';

interface CampaignSchedulerTabProps {
  campaign: CampaignDetail;
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

type ActionType = ScheduleItem['actionType'];
type MsgType = 'text' | 'image' | 'video' | 'ptt' | 'document' | 'poll';
type MetaKind = 'rename' | 'description' | 'photo';

const ACTION_OPTIONS: Array<{ id: ActionType; label: string; desc: string }> = [
  { id: 'send_message', label: 'Mensagem', desc: 'Texto, mídia, áudio ou enquete' },
  { id: 'open_group', label: 'Abrir Grupos', desc: 'Todos podem falar' },
  { id: 'close_group', label: 'Fechar Grupos', desc: 'Somente admins' },
  { id: 'update_meta', label: 'Alterar Grupos', desc: 'Nome, capa ou descrição' },
];

const MEDIA_TYPES: Array<{ id: MsgType; label: string; icon: typeof FileText }> = [
  { id: 'text', label: 'Texto', icon: FileText },
  { id: 'image', label: 'Imagem', icon: ImageIcon },
  { id: 'video', label: 'Vídeo', icon: Video },
  { id: 'ptt', label: 'Áudio', icon: Mic },
  { id: 'document', label: 'PDF', icon: FileText },
  { id: 'poll', label: 'Enquete', icon: ListChecks },
];

function toLocalDatetimeInput(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getActionLabel(item: ScheduleItem): string {
  if (item.payload?.title) return item.payload.title;
  switch (item.actionType) {
    case 'open_group':
      return 'Abrir grupos';
    case 'close_group':
      return 'Fechar grupos';
    case 'update_meta':
      if (item.payload?.metaKind === 'photo') return 'Trocar capa dos grupos';
      if (item.payload?.metaKind === 'description') return 'Trocar descrição dos grupos';
      return 'Renomear grupos';
    default: {
      const mt = item.payload?.messageType || 'text';
      if (mt === 'poll') return 'Enquete nos grupos';
      if (mt === 'image') return 'Imagem com legenda';
      if (mt === 'video') return 'Vídeo nos grupos';
      if (mt === 'ptt' || mt === 'audio') return 'Áudio nos grupos';
      if (mt === 'document') return 'PDF / Documento';
      return 'Mensagem nos grupos';
    }
  }
}

export function CampaignSchedulerTab({
  campaign,
  onUpdated,
  onFeedback,
}: CampaignSchedulerTabProps) {
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  // Composer state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [actionType, setActionType] = useState<ActionType>('send_message');
  const [messageType, setMessageType] = useState<MsgType>('text');
  const [text, setText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [choices, setChoices] = useState<string[]>(['Sim, vou participar!', 'Quero saber mais']);
  const [metaKind, setMetaKind] = useState<MetaKind>('rename');
  const [namePrefix, setNamePrefix] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');

  // Delivery options
  const [targetAll, setTargetAll] = useState(true);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [speed, setSpeed] = useState<'safe' | 'normal' | 'fast'>('normal');
  const [sendMode, setSendMode] = useState<'schedule' | 'now'>('schedule');
  const [scheduledFor, setScheduledFor] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays'>('none');
  const [submitting, setSubmitting] = useState(false);

  // Timeline filter & details
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done' | 'failed'>('all');
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);

  // Playbook modal state
  const [playbookOpen, setPlaybookOpen] = useState(false);
  const [pbLaunchAt, setPbLaunchAt] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)),
  );
  const [pbProductName, setPbProductName] = useState(campaign.name);
  const [pbOfferUrl, setPbOfferUrl] = useState('https://');
  const [pbOpenPrefix, setPbOpenPrefix] = useState(`[ABERTO] ${campaign.name}`);
  const [pbWarmup, setPbWarmup] = useState(true);
  const [pbMeta, setPbMeta] = useState(true);
  const [pbGenerating, setPbGenerating] = useState(false);

  function resetComposer() {
    setEditingId(null);
    setTitle('');
    setActionType('send_message');
    setMessageType('text');
    setText('');
    setFileUrl('');
    setFileName('');
    setChoices(['Sim, vou participar!', 'Quero saber mais']);
    setMetaKind('rename');
    setNamePrefix('');
    setDescription('');
    setPhotoUrl('');
    setTargetAll(true);
    setSelectedGroupIds([]);
    setSpeed('normal');
    setSendMode('schedule');
    setRecurrenceRule('none');
  }

  function insertTextToken(token: string) {
    const el = textAreaRef.current;
    if (!el) {
      setText((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + token + text.slice(end);
    setText(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  }

  function wrapSelection(marker: string) {
    const el = textAreaRef.current;
    if (!el) {
      setText((prev) => `${prev}${marker}texto${marker}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const selected = text.slice(start, end) || 'texto';
    const next = text.slice(0, start) + marker + selected + marker + text.slice(end);
    setText(next);
    setTimeout(() => el.focus(), 0);
  }

  function loadScheduleIntoComposer(s: ScheduleItem) {
    setEditingId(s.id);
    setTitle(s.payload?.title || '');
    setActionType(s.actionType);
    setMessageType(
      s.payload?.messageType === 'audio'
        ? 'ptt'
        : (s.payload?.messageType as MsgType) || 'text',
    );
    setText(s.payload?.text || '');
    setFileUrl(s.payload?.fileUrl || '');
    setFileName(s.payload?.fileName || '');
    setChoices(
      Array.isArray(s.payload?.choices) && s.payload.choices.length > 0
        ? s.payload.choices
        : ['Opção 1', 'Opção 2'],
    );
    setMetaKind(s.payload?.metaKind || 'rename');
    setNamePrefix(s.payload?.namePrefix || '');
    setDescription(s.payload?.description || '');
    setPhotoUrl(s.payload?.photoUrl || '');
    const ids = s.payload?.targetGroupIds || [];
    setTargetAll(ids.length === 0);
    setSelectedGroupIds(ids);
    setSpeed(s.payload?.speed || 'normal');
    setSendMode('schedule');
    setScheduledFor(toLocalDatetimeInput(s.scheduledFor));
    setRecurrenceRule(
      s.recurrenceRule === 'daily' || s.recurrenceRule === 'weekdays' ? s.recurrenceRule : 'none',
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (campaign.groups.length === 0) {
      onFeedback({
        type: 'err',
        text: 'Adicione pelo menos 1 grupo na aba "Grupos" antes de disparar ou agendar.',
      });
      return;
    }

    if (!targetAll && selectedGroupIds.length === 0) {
      onFeedback({ type: 'err', text: 'Selecione pelo menos 1 grupo de destino.' });
      return;
    }

    if (actionType === 'send_message') {
      if (messageType === 'text' && !text.trim()) {
        onFeedback({ type: 'err', text: 'Escreva a mensagem antes de continuar.' });
        return;
      }
      if (messageType !== 'text' && messageType !== 'poll' && !fileUrl.trim()) {
        onFeedback({ type: 'err', text: 'Envie o arquivo de mídia ou informe um link válido.' });
        return;
      }
      if (messageType === 'poll' && choices.map((c) => c.trim()).filter(Boolean).length < 2) {
        onFeedback({ type: 'err', text: 'A enquete precisa de pelo menos 2 opções.' });
        return;
      }
    }

    if (actionType === 'update_meta') {
      if (metaKind === 'rename' && !namePrefix.trim()) {
        onFeedback({ type: 'err', text: 'Informe o novo nome base dos grupos.' });
        return;
      }
      if (metaKind === 'description' && !description.trim()) {
        onFeedback({ type: 'err', text: 'Informe a nova descrição dos grupos.' });
        return;
      }
      if (metaKind === 'photo' && !photoUrl.trim()) {
        onFeedback({ type: 'err', text: 'Envie a nova foto de capa dos grupos.' });
        return;
      }
    }

    const payload = {
      title: title.trim() || undefined,
      messageType: actionType === 'send_message' ? messageType : undefined,
      text: actionType === 'send_message' ? text.trim() || undefined : undefined,
      fileUrl:
        actionType === 'send_message' && messageType !== 'text' && messageType !== 'poll'
          ? fileUrl.trim() || undefined
          : undefined,
      fileName:
        actionType === 'send_message' && messageType === 'document'
          ? fileName.trim() || undefined
          : undefined,
      choices:
        actionType === 'send_message' && messageType === 'poll'
          ? choices.map((c) => c.trim()).filter(Boolean)
          : undefined,
      metaKind: actionType === 'update_meta' ? metaKind : undefined,
      namePrefix:
        actionType === 'update_meta' && metaKind === 'rename' ? namePrefix.trim() : undefined,
      description:
        actionType === 'update_meta' && metaKind === 'description' ? description.trim() : undefined,
      photoUrl:
        actionType === 'update_meta' && metaKind === 'photo' ? photoUrl.trim() : undefined,
      targetGroupIds: targetAll ? undefined : selectedGroupIds,
      speed,
    };

    setSubmitting(true);
    try {
      if (editingId) {
        await apiFetch(`/api/schedules/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            actionType,
            scheduledFor: new Date(scheduledFor).toISOString(),
            recurrenceRule,
            payload,
          }),
        });
        onFeedback({ type: 'ok', text: 'Agendamento atualizado com sucesso!' });
      } else {
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            campaignId: campaign.id,
            actionType,
            sendNow: sendMode === 'now',
            scheduledFor: sendMode === 'now' ? undefined : new Date(scheduledFor).toISOString(),
            recurrenceRule: sendMode === 'now' ? 'none' : recurrenceRule,
            payload,
          }),
        });
        onFeedback({
          type: 'ok',
          text:
            sendMode === 'now'
              ? 'Disparo enviado para a fila agora! Acompanhe o progresso abaixo.'
              : 'Ação agendada no cronograma com sucesso!',
        });
      }
      resetComposer();
      await onUpdated();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar disparo/agendamento.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGeneratePlaybook(e: React.FormEvent) {
    e.preventDefault();
    setPbGenerating(true);
    try {
      const res = await apiFetch<{ created: number; skippedPast: number }>(
        `/api/campaigns/${campaign.id}/playbook`,
        {
          method: 'POST',
          body: JSON.stringify({
            launchAt: new Date(pbLaunchAt).toISOString(),
            productName: pbProductName.trim(),
            offerUrl: pbOfferUrl.trim(),
            openGroupPrefix: pbOpenPrefix.trim() || undefined,
            includeWarmup: pbWarmup,
            includeMetaChanges: pbMeta,
            speed,
          }),
        },
      );
      setPlaybookOpen(false);
      onFeedback({
        type: 'ok',
        text: `Playbook gerado: ${res.created} etapa(s) agendada(s)${res.skippedPast > 0 ? ` (${res.skippedPast} ignorada(s) por já estarem no passado)` : ''}.`,
      });
      await onUpdated();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao gerar Playbook de lançamento.',
      });
    } finally {
      setPbGenerating(false);
    }
  }

  async function handleScheduleAction(id: string, op: 'run-now' | 'duplicate' | 'retry' | 'delete') {
    if (op === 'delete' && !window.confirm('Excluir esta ação do cronograma?')) return;
    try {
      if (op === 'delete') {
        await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
        onFeedback({ type: 'ok', text: 'Ação removida do cronograma.' });
      } else {
        await apiFetch(`/api/schedules/${id}/${op}`, { method: 'POST', body: JSON.stringify({}) });
        onFeedback({
          type: 'ok',
          text:
            op === 'run-now'
              ? 'Execução iniciada agora!'
              : op === 'duplicate'
                ? 'Ação duplicada (+1h à frente).'
                : 'Reenvio dos grupos que falharam iniciado!',
        });
      }
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao executar ação.' });
    }
  }

  const groupedSchedules = useMemo(() => {
    const filtered = campaign.scheduledActions.filter((s) =>
      statusFilter === 'all' ? true : s.status === statusFilter,
    );
    const groups = new Map<string, ScheduleItem[]>();
    for (const item of filtered) {
      const dayKey = new Date(item.scheduledFor).toLocaleDateString('pt-BR', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
      });
      const list = groups.get(dayKey) || [];
      list.push(item);
      groups.set(dayKey, list);
    }
    return Array.from(groups.entries());
  }, [campaign.scheduledActions, statusFilter]);

  const previewGroupName = campaign.groups[0]?.name || `${campaign.name} #01`;

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-[#111114] px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">
            {editingId ? 'Editando ação agendada' : 'Compositor de Disparos & Cronograma'}
          </h2>
          <p className="text-xs text-zinc-400">
            Monte a mensagem vendo exatamente como chega no celular do participante.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {editingId && (
            <button
              type="button"
              onClick={resetComposer}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
            >
              Cancelar edição
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPbProductName(campaign.name);
              setPbOpenPrefix(`[ABERTO] ${campaign.name}`);
              setPlaybookOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Gerar Playbook Meteórico
          </button>
        </div>
      </div>

      {/* Composer + Live WhatsApp Preview */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="min-w-0 space-y-5 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 xl:col-span-7"
        >
          {/* Step 1: Action Type */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-zinc-300">1. O que você quer fazer?</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ACTION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setActionType(opt.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    actionType === opt.id
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  <p className="truncate text-xs font-semibold">{opt.label}</p>
                  <p className="mt-0.5 truncate text-[10px] opacity-75">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Content */}
          <div className="space-y-3 border-t border-zinc-800/70 pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Nome interno para identificar no cronograma (opcional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Lembrete Aula 1 · 19h"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            {actionType === 'send_message' && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {MEDIA_TYPES.map((mt) => {
                    const Icon = mt.icon;
                    return (
                      <button
                        key={mt.id}
                        type="button"
                        onClick={() => {
                          setMessageType(mt.id);
                          setFileUrl('');
                          setFileName('');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                          messageType === mt.id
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

                {messageType !== 'text' && messageType !== 'poll' && (
                  <MediaUploadField
                    kind={messageType}
                    value={fileUrl}
                    fileName={fileName}
                    onChange={(url, name) => {
                      setFileUrl(url);
                      if (name !== undefined) setFileName(name);
                    }}
                  />
                )}

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-zinc-400">
                      {messageType === 'poll'
                        ? 'Pergunta da enquete'
                        : messageType === 'ptt'
                          ? 'Legenda interna (opcional — áudios PTT vão sem texto)'
                          : messageType === 'text'
                            ? 'Mensagem'
                            : 'Legenda (opcional)'}
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => wrapSelection('*')}
                        title="Negrito"
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-bold text-zinc-300 hover:bg-zinc-800"
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => wrapSelection('_')}
                        title="Itálico"
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] italic text-zinc-300 hover:bg-zinc-800"
                      >
                        I
                      </button>
                      <button
                        type="button"
                        onClick={() => insertTextToken('{{grupo}}')}
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400 hover:bg-zinc-800"
                      >
                        + Grupo
                      </button>
                      <button
                        type="button"
                        onClick={() => insertTextToken('{Oi|Olá|Fala}')}
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400 hover:bg-zinc-800"
                      >
                        + Variação
                      </button>
                    </div>
                  </div>
                  <textarea
                    ref={textAreaRef}
                    rows={messageType === 'text' ? 5 : 3}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      messageType === 'poll'
                        ? 'Ex: Qual horário fica melhor para a aula ao vivo?'
                        : '{Oi|Olá}, pessoal! Hoje às 20h liberamos o link...'
                    }
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>

                {messageType === 'poll' && (
                  <div className="space-y-2">
                    <label className="text-[11px] font-medium text-zinc-400">
                      Opções da enquete
                    </label>
                    {choices.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            setChoices((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item)),
                            )
                          }
                          placeholder={`Opção ${idx + 1}`}
                          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        />
                        {choices.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setChoices((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {choices.length < 10 && (
                      <button
                        type="button"
                        onClick={() => setChoices((prev) => [...prev, ''])}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Adicionar opção
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            {actionType === 'update_meta' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'rename', label: 'Trocar Nome' },
                      { id: 'description', label: 'Trocar Descrição' },
                      { id: 'photo', label: 'Trocar Foto de Capa' },
                    ] as const
                  ).map((mk) => (
                    <button
                      key={mk.id}
                      type="button"
                      onClick={() => setMetaKind(mk.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        metaKind === mk.id
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                      }`}
                    >
                      {mk.label}
                    </button>
                  ))}
                </div>

                {metaKind === 'rename' && (
                  <input
                    type="text"
                    value={namePrefix}
                    onChange={(e) => setNamePrefix(e.target.value)}
                    placeholder="Novo nome base (ex: [ABERTO] VIP Abril)"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                )}
                {metaKind === 'description' && (
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Nova descrição para todos os grupos selecionados..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                )}
                {metaKind === 'photo' && (
                  <MediaUploadField
                    kind="image"
                    label="Nova foto de capa"
                    value={photoUrl}
                    onChange={(url) => setPhotoUrl(url)}
                  />
                )}
              </div>
            )}

            {(actionType === 'open_group' || actionType === 'close_group') && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-xs text-zinc-400">
                {actionType === 'open_group'
                  ? 'No horário definido, o bot abrirá os grupos selecionados para todos os participantes enviarem mensagens.'
                  : 'No horário definido, o bot fechará os grupos selecionados (somente administradores enviam mensagens).'}
              </div>
            )}
          </div>

          {/* Step 3: Targets, Speed & Timing */}
          <div className="space-y-4 border-t border-zinc-800/70 pt-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-zinc-300">2. Quais grupos recebem?</label>
                <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTargetAll(true)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      targetAll ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Todos ({campaign.groups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetAll(false)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      !targetAll ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Escolher
                  </button>
                </div>
              </div>

              {!targetAll && (
                <div className="grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 sm:grid-cols-2">
                  {campaign.groups.map((g) => {
                    const checked = selectedGroupIds.includes(g.id);
                    return (
                      <label
                        key={g.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-900"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedGroupIds((prev) =>
                              checked ? prev.filter((x) => x !== g.id) : [...prev, g.id],
                            )
                          }
                          className="h-3.5 w-3.5 shrink-0 accent-emerald-500"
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
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">Quando</label>
                <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
                  <button
                    type="button"
                    disabled={Boolean(editingId)}
                    onClick={() => setSendMode('schedule')}
                    className={`flex-1 rounded-md px-2 py-1.5 transition ${
                      sendMode === 'schedule' ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'
                    }`}
                  >
                    Agendar
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(editingId)}
                    onClick={() => setSendMode('now')}
                    className={`flex-1 rounded-md px-2 py-1.5 transition ${
                      sendMode === 'now' ? 'bg-emerald-500/20 font-medium text-emerald-300' : 'text-zinc-400'
                    }`}
                  >
                    Agora
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Velocidade anti-ban
                </label>
                <select
                  value={speed}
                  onChange={(e) => setSpeed(e.target.value as 'safe' | 'normal' | 'fast')}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="safe">Segura (4s–6,5s)</option>
                  <option value="normal">Equilibrada (2s–3,5s)</option>
                  <option value="fast">Rápida (1s–1,8s)</option>
                </select>
              </div>

              {sendMode === 'schedule' && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">Repetir</label>
                  <select
                    value={recurrenceRule}
                    onChange={(e) =>
                      setRecurrenceRule(e.target.value as 'none' | 'daily' | 'weekdays')
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  >
                    <option value="none">Envio único</option>
                    <option value="daily">Todo dia</option>
                    <option value="weekdays">Seg a Sex</option>
                  </select>
                </div>
              )}
            </div>

            {sendMode === 'schedule' && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                  Data e horário de execução
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {sendMode === 'now' ? <Send className="h-3.5 w-3.5" /> : <Calendar className="h-3.5 w-3.5" />}
              {submitting
                ? 'Processando...'
                : editingId
                  ? 'Salvar Alterações'
                  : sendMode === 'now'
                    ? 'Disparar Agora nos Grupos'
                    : 'Agendar no Cronograma'}
            </button>
          </div>
        </form>

        {/* Sticky Live Preview */}
        <div className="min-w-0 xl:col-span-5">
          <div className="space-y-3 xl:sticky xl:top-6">
            <p className="text-xs font-semibold text-zinc-300">Prévia real no WhatsApp</p>
            <WhatsAppPreview
              actionType={actionType}
              messageType={messageType}
              groupName={previewGroupName}
              campaignName={campaign.name}
              text={text}
              fileUrl={fileUrl}
              fileName={fileName}
              choices={choices}
              metaKind={metaKind}
              namePrefix={namePrefix}
              description={description}
              photoUrl={photoUrl}
            />
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Envios para múltiplos grupos usam pausas aleatórias automáticas e isolamento por grupo: se um falhar, todos os outros continuam normalmente.
            </p>
          </div>
        </div>
      </div>

      {/* Timeline */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Linha do Tempo ({campaign.scheduledActions.length})
            </h3>
            <p className="text-xs text-zinc-400">
              Clique para editar, duplicar, executar antes da hora ou reenviar só para grupos com falha.
            </p>
          </div>

          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'pending', label: 'Agendados' },
                { id: 'done', label: 'Enviados' },
                { id: 'failed', label: 'Falhas' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-md px-2.5 py-1 transition ${
                  statusFilter === f.id
                    ? 'bg-zinc-800 font-medium text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {groupedSchedules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 py-10 text-center text-xs text-zinc-500">
            Nenhuma ação encontrada para este filtro. Use o compositor acima ou gere o Playbook Meteórico.
          </div>
        ) : (
          <div className="space-y-5">
            {groupedSchedules.map(([day, items]) => (
              <div key={day} className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {day}
                </p>
                <div className="space-y-2">
                  {items.map((item) => {
                    const report = item.payload?.executionReport;
                    const isExpanded = expandedReportId === item.id;
                    const timeStr = new Date(item.scheduledFor).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-zinc-800/80 bg-zinc-950 p-3.5 transition hover:border-zinc-700"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                                <Clock className="h-3 w-3 text-zinc-500" />
                                {timeStr}
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-100">
                                {item.actionType === 'open_group' && <Unlock className="h-3.5 w-3.5 text-emerald-400" />}
                                {item.actionType === 'close_group' && <Lock className="h-3.5 w-3.5 text-amber-400" />}
                                {getActionLabel(item)}
                              </span>
                              {item.recurrenceRule && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-300">
                                  <Repeat className="h-2.5 w-2.5" />
                                  {item.recurrenceRule === 'daily' ? 'Diário' : 'Dias úteis'}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  item.status === 'done'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : item.status === 'failed'
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : item.status === 'processing'
                                        ? 'bg-sky-500/15 text-sky-400'
                                        : 'bg-zinc-800 text-zinc-300'
                                }`}
                              >
                                {item.status === 'done' && <CheckCircle2 className="h-2.5 w-2.5" />}
                                {item.status === 'failed' && <AlertCircle className="h-2.5 w-2.5" />}
                                {item.status === 'processing' && <RefreshCw className="h-2.5 w-2.5 animate-spin" />}
                                {item.status === 'done'
                                  ? 'Concluído'
                                  : item.status === 'failed'
                                    ? 'Falhou'
                                    : item.status === 'processing'
                                      ? 'Enviando'
                                      : 'Agendado'}
                              </span>
                            </div>

                            {item.payload?.text && (
                              <p className="line-clamp-2 text-xs text-zinc-400">{item.payload.text}</p>
                            )}

                            {report && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                                <span className="tabular-nums text-emerald-400">
                                  Entregue: {report.delivered}/{report.total}
                                </span>
                                {report.failed > 0 && (
                                  <span className="tabular-nums text-rose-400">
                                    Falhas: {report.failed}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedReportId(isExpanded ? null : item.id)
                                  }
                                  className="text-zinc-500 underline hover:text-zinc-300"
                                >
                                  {isExpanded ? 'Ocultar detalhes' : 'Ver por grupo'}
                                </button>
                              </div>
                            )}

                            {!report && item.errorMessage && (
                              <p className="text-[11px] text-rose-400">{item.errorMessage}</p>
                            )}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            {(item.status === 'pending' || item.status === 'failed') && (
                              <button
                                type="button"
                                onClick={() => loadScheduleIntoComposer(item)}
                                title="Editar"
                                className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {item.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => void handleScheduleAction(item.id, 'run-now')}
                                title="Executar agora"
                                className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-emerald-400 hover:bg-emerald-500/10"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {(item.status === 'failed' || (report && report.failed > 0)) && (
                              <button
                                type="button"
                                onClick={() => void handleScheduleAction(item.id, 'retry')}
                                title="Reenviar apenas grupos que falharam"
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-300 hover:bg-amber-500/20"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Reenviar falhas
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleScheduleAction(item.id, 'duplicate')}
                              title="Duplicar"
                              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-zinc-100"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleScheduleAction(item.id, 'delete')}
                              title="Excluir"
                              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && report && (
                          <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-zinc-800/80 pt-3 sm:grid-cols-2">
                            {report.results.map((r) => (
                              <div
                                key={r.groupId}
                                className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-[#111114] px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="truncate text-zinc-300">{r.groupName}</span>
                                {r.ok ? (
                                  <span className="shrink-0 text-emerald-400">OK</span>
                                ) : (
                                  <span
                                    className="max-w-[160px] shrink-0 truncate text-rose-400"
                                    title={r.error}
                                  >
                                    {r.error || 'Erro'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Meteoric Launch Playbook Modal */}
      {playbookOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Playbook de Lançamento Meteórico
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Gera automaticamente toda a sequência de aquecimento, abertura e fechamento para você revisar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlaybookOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleGeneratePlaybook} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Data e hora da Abertura de Carrinho (Dia D)
                </label>
                <input
                  type="datetime-local"
                  required
                  value={pbLaunchAt}
                  onChange={(e) => setPbLaunchAt(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Nome do produto ou evento
                </label>
                <input
                  type="text"
                  required
                  value={pbProductName}
                  onChange={(e) => setPbProductName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Link oficial da oferta / checkout
                </label>
                <input
                  type="url"
                  required
                  value={pbOfferUrl}
                  onChange={(e) => setPbOfferUrl(e.target.value)}
                  placeholder="https://pay.hotmart.com/..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              {pbMeta && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Novo nome dos grupos 10 min antes da abertura
                  </label>
                  <input
                    type="text"
                    value={pbOpenPrefix}
                    onChange={(e) => setPbOpenPrefix(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-2">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs">
                  <span className="text-zinc-200">Incluir D-2 (aquecimento) e D-1 (enquete)</span>
                  <input
                    type="checkbox"
                    checked={pbWarmup}
                    onChange={(e) => setPbWarmup(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs">
                  <span className="text-zinc-200">Renomear grupos automaticamente antes de abrir</span>
                  <input
                    type="checkbox"
                    checked={pbMeta}
                    onChange={(e) => setPbMeta(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 text-[11px] leading-relaxed text-zinc-400">
                Etapas: D-2 Aquecimento · D-1 Enquete · Dia D -1h · -10min Renomear · 00min Abertura · +4h Prova Social · +12h Últimas Horas · +14h Fechar Grupos. Todas ficam editáveis na timeline.
              </div>

              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setPlaybookOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={pbGenerating}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {pbGenerating ? 'Gerando...' : 'Gerar Cronograma'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

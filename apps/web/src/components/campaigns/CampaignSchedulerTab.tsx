'use client';

import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  Layers,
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
  Trash2,
  Unlock,
  Upload,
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
  onOpenIdentityDrawer: (opts?: { phaseTag?: string; editing?: ScheduleItem | null }) => void;
  onOpenSurveyDrawer: () => void;
}

type MsgType = 'text' | 'image' | 'video' | 'ptt' | 'document' | 'poll';

const MEDIA_TYPES: Array<{ id: MsgType; label: string; icon: typeof FileText }> = [
  { id: 'text', label: 'Texto', icon: FileText },
  { id: 'image', label: 'Imagem', icon: ImageIcon },
  { id: 'video', label: 'Vídeo', icon: Video },
  { id: 'ptt', label: 'Áudio', icon: Mic },
  { id: 'document', label: 'PDF', icon: FileText },
  { id: 'poll', label: 'Enquete', icon: ListChecks },
];

const PHASE_STRIP = [
  { key: 'captacao', label: 'Captação', phaseTag: '', hint: 'Grupos enchem com nome normal' },
  { key: 'aula_20h', label: 'Aula / Aquecimento', phaseTag: 'aula_20h', hint: 'Trocar capa/título para aula' },
  { key: 'ao_vivo', label: 'AO VIVO', phaseTag: 'ao_vivo', hint: 'Sinalizar transmissão no ar' },
  { key: 'carrinho_aberto', label: 'Carrinho Aberto', phaseTag: 'carrinho_aberto', hint: 'Oferta + abrir dúvidas' },
  { key: 'ultimas_horas', label: 'Últimas Horas', phaseTag: 'ultimas_horas', hint: 'Urgência de encerramento' },
  { key: 'encerrado', label: 'Encerrado', phaseTag: 'encerrado', hint: 'Fechar e agradecer turma' },
] as const;

const PHASE_TAG_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Sem fase' },
  { value: 'captacao', label: 'Captação' },
  { value: 'aquecimento', label: 'Aquecimento' },
  { value: 'engajamento', label: 'Engajamento' },
  { value: 'aula_20h', label: 'Aula / Antecipação' },
  { value: 'ao_vivo', label: 'AO VIVO' },
  { value: 'carrinho_aberto', label: 'Oferta / Carrinho' },
  { value: 'ultimas_horas', label: 'Escassez / Últimas Horas' },
  { value: 'encerrado', label: 'Fechamento' },
  { value: 'pos_venda', label: 'Pós-fechamento' },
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
      if (item.payload?.metaKind === 'bundle') return 'Virada de identidade nos grupos';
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
  onOpenIdentityDrawer,
  onOpenSurveyDrawer,
}: CampaignSchedulerTabProps) {
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  // Timeline filter & details
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done' | 'failed'>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);

  // Bulk JSON sequence import modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkJson, setBulkJson] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [shifting, setShifting] = useState(false);

  // Message Composer Slide-Over Drawer
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [phaseTag, setPhaseTag] = useState('');
  const [actionType, setActionType] = useState<'send_message' | 'open_group' | 'close_group'>('send_message');
  const [messageType, setMessageType] = useState<MsgType>('text');
  const [text, setText] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [choices, setChoices] = useState<string[]>(['Sim, vou participar!', 'Quero saber mais']);
  const [targetAll, setTargetAll] = useState(true);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [mentionAll, setMentionAll] = useState(true);
  const [speed, setSpeed] = useState<'safe' | 'normal' | 'fast'>('normal');
  const [sendMode, setSendMode] = useState<'schedule' | 'now'>('schedule');
  const [scheduledFor, setScheduledFor] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays' | 'weekly'>('none');
  const [submitting, setSubmitting] = useState(false);

  function openNewMessage(prefill?: {
    title?: string;
    text?: string;
    phaseTag?: string;
    type?: 'send_message' | 'open_group' | 'close_group';
  }) {
    setEditingId(null);
    setTitle(prefill?.title || '');
    setPhaseTag(prefill?.phaseTag || '');
    setActionType(prefill?.type || 'send_message');
    setMessageType('text');
    setText(prefill?.text || '');
    setFileUrl('');
    setFileName('');
    setChoices(['Sim, vou participar!', 'Quero saber mais']);
    setTargetAll(true);
    setSelectedGroupIds([]);
    setMentionAll(true);
    setSpeed('normal');
    setSendMode('schedule');
    setScheduledFor(toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)));
    setRecurrenceRule('none');
    setComposerOpen(true);
  }

  function handleSendSurveyShortcut() {
    if (!campaign.surveySlug) {
      onFeedback({
        type: 'ok',
        text: 'Configure e ative o link da pesquisa primeiro para enviar nos grupos.',
      });
      onOpenSurveyDrawer();
      return;
    }
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
    const url = `${origin}/p/${campaign.surveySlug}`;
    openNewMessage({
      title: 'Enviar Pesquisa de Boas-vindas',
      phaseTag: 'captacao',
      text: `{Oi|Olá}, pessoal! 🙌\n\nPara prepararmos as aulas e o conteúdo sob medida para você no *${campaign.name}*, responda nossa pesquisa rápida (leva menos de 1 minuto):\n\n👉 ${url}\n\n_Suas respostas nos ajudam a entregar exatamente o que você precisa._`,
    });
  }

  function loadScheduleForEdit(s: ScheduleItem) {
    if (s.actionType === 'update_meta') {
      onOpenIdentityDrawer({ editing: s });
      return;
    }
    setEditingId(s.id);
    setTitle(s.payload?.title || '');
    setPhaseTag(s.payload?.phaseTag || '');
    setActionType(s.actionType);
    setMessageType(
      s.payload?.messageType === 'audio'
        ? 'ptt'
        : (s.payload?.messageType as MsgType) || 'text',
    );
    setText(s.payload?.text || s.payload?.followUpText || '');
    setFileUrl(s.payload?.fileUrl || '');
    setFileName(s.payload?.fileName || '');
    setChoices(
      Array.isArray(s.payload?.choices) && s.payload.choices.length > 0
        ? s.payload.choices
        : ['Opção 1', 'Opção 2'],
    );
    const ids = s.payload?.targetGroupIds || [];
    setTargetAll(ids.length === 0);
    setSelectedGroupIds(ids);
    setMentionAll(Boolean(s.payload?.mentionAll));
    setSpeed(s.payload?.speed || 'normal');
    setSendMode('schedule');
    setScheduledFor(toLocalDatetimeInput(s.scheduledFor));
    setRecurrenceRule(
      s.recurrenceRule === 'daily' ||
        s.recurrenceRule === 'weekdays' ||
        s.recurrenceRule === 'weekly'
        ? s.recurrenceRule
        : 'none',
    );
    setComposerOpen(true);
  }

  function insertTextToken(token: string) {
    const el = textAreaRef.current;
    if (!el) {
      setText((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    setText(text.slice(0, start) + token + text.slice(end));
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
    setText(text.slice(0, start) + marker + selected + marker + text.slice(end));
    setTimeout(() => el.focus(), 0);
  }

  async function handleSubmitComposer(e: React.FormEvent) {
    e.preventDefault();
    if (campaign.groups.length === 0) {
      onFeedback({ type: 'err', text: 'Adicione pelo menos 1 grupo na visão "Grupos" primeiro.' });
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
    if (sendMode === 'schedule' || editingId) {
      const parsedDate = new Date(scheduledFor);
      if (!scheduledFor || Number.isNaN(parsedDate.getTime())) {
        onFeedback({ type: 'err', text: 'Informe uma data e hora válidas para agendar.' });
        return;
      }
    }

    const payload = {
      title: title.trim() || undefined,
      phaseTag: phaseTag || undefined,
      messageType: actionType === 'send_message' ? messageType : undefined,
      text: text.trim() || undefined,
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
      targetGroupIds: targetAll ? undefined : selectedGroupIds,
      mentionAll:
        actionType === 'send_message' && messageType !== 'poll' ? mentionAll : undefined,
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
        onFeedback({ type: 'ok', text: 'Ação atualizada na Linha do Tempo!' });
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
              ? 'Disparo iniciado agora! Acompanhe o status na Linha do Tempo.'
              : 'Ação agendada na Linha do Tempo!',
        });
      }
      setComposerOpen(false);
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar ação.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleScheduleAction(
    id: string,
    op: 'run-now' | 'duplicate' | 'duplicate_day' | 'retry' | 'delete',
  ) {
    if (op === 'delete' && !window.confirm('Excluir esta ação da Linha do Tempo?')) return;
    try {
      if (op === 'delete') {
        await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
        onFeedback({ type: 'ok', text: 'Ação removida da Linha do Tempo.' });
      } else if (op === 'duplicate_day') {
        await apiFetch(`/api/schedules/${id}/duplicate`, {
          method: 'POST',
          body: JSON.stringify({ offsetDays: 1 }),
        });
        onFeedback({ type: 'ok', text: 'Ação duplicada para o dia seguinte (+24h).' });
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

  async function handleShiftPending(offsetDays: number) {
    const label = offsetDays > 0 ? `+${offsetDays} dia(s)` : `${offsetDays} dia(s)`;
    if (!window.confirm(`Deslocar TODOS os agendamentos pendentes em ${label}?`)) return;
    setShifting(true);
    try {
      const res = await apiFetch<{ shifted: number }>(
        `/api/campaigns/${campaign.id}/schedules/shift`,
        {
          method: 'POST',
          body: JSON.stringify({ offsetMinutes: offsetDays * 24 * 60 }),
        },
      );
      onFeedback({ type: 'ok', text: `${res.shifted} agendamento(s) deslocado(s) em ${label}.` });
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao deslocar cronograma.' });
    } finally {
      setShifting(false);
    }
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    setBulkError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(bulkJson);
    } catch {
      setBulkError('JSON inválido. Verifique as aspas, vírgulas e chaves.');
      return;
    }
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : null;
    if (!items || items.length === 0) {
      setBulkError('Envie um array JSON com pelo menos 1 ação (ou { "items": [...] }).');
      return;
    }

    setBulkSubmitting(true);
    try {
      const res = await apiFetch<{ count: number }>(
        `/api/campaigns/${campaign.id}/schedules/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ items }),
        },
      );
      setBulkOpen(false);
      setBulkJson('');
      onFeedback({ type: 'ok', text: `${res.count} ação(ões) agendada(s) em lote na Linha do Tempo!` });
      await onUpdated();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Erro ao importar lote.');
    } finally {
      setBulkSubmitting(false);
    }
  }

  const scheduledPhaseTags = useMemo(
    () => new Set(campaign.scheduledActions.map((s) => s.payload?.phaseTag).filter(Boolean)),
    [campaign.scheduledActions],
  );

  const groupedSchedules = useMemo(() => {
    const filtered = campaign.scheduledActions.filter((s) => {
      const matchStatus = statusFilter === 'all' ? true : s.status === statusFilter;
      const matchPhase =
        phaseFilter === 'all' ? true : (s.payload?.phaseTag || '') === phaseFilter;
      return matchStatus && matchPhase;
    });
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
  }, [campaign.scheduledActions, statusFilter, phaseFilter]);

  const previewGroup = campaign.groups[0] || { name: `${campaign.name} #01`, sortOrder: 1 };

  return (
    <div className="space-y-5">
      {/* Phase Strip */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Fases do Lançamento
            </h2>
            <p className="text-[11px] text-zinc-500">
              Clique em uma fase para agendar ou aplicar agora a troca de capa, título, descrição e permissão nos grupos.
            </p>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {PHASE_STRIP.map((phase, idx) => {
            const existingPhase = phase.phaseTag
              ? campaign.scheduledActions.find((s) => s.payload?.phaseTag === phase.phaseTag)
              : undefined;
            const isConfigured = Boolean(existingPhase || (phase.phaseTag && scheduledPhaseTags.has(phase.phaseTag)));
            const isCapture = phase.key === 'captacao';
            return (
              <button
                key={phase.key}
                type="button"
                onClick={() => {
                  if (isCapture) {
                    onFeedback({
                      type: 'ok',
                      text: 'Na Captação os grupos permanecem com o nome normal enquanto enchem. Use as próximas fases para viradas de Aula, Ao Vivo e Carrinho!',
                    });
                    return;
                  }
                  const canEditExisting =
                    existingPhase &&
                    (existingPhase.status === 'pending' || existingPhase.status === 'failed');
                  onOpenIdentityDrawer({
                    phaseTag: phase.phaseTag,
                    editing: canEditExisting ? existingPhase : null,
                  });
                }}
                className={`flex min-w-[148px] shrink-0 flex-col rounded-xl border px-3 py-2.5 text-left transition ${
                  isConfigured
                    ? 'border-emerald-500/40 bg-emerald-500/10 hover:border-emerald-400/60'
                    : isCapture
                      ? 'border-zinc-800 bg-zinc-950/70'
                      : 'border-zinc-800 bg-zinc-950 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-zinc-500">0{idx + 1}</span>
                  {isConfigured ? (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300">
                      Editar
                    </span>
                  ) : isCapture ? (
                    <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 text-[9.5px] text-zinc-400">
                      Padrão
                    </span>
                  ) : (
                    <span className="text-[10px] text-zinc-500">+ Agendar</span>
                  )}
                </div>
                <p className="mt-1 truncate text-xs font-semibold text-zinc-100">{phase.label}</p>
                <p className="mt-0.5 truncate text-[10px] text-zinc-500">{phase.hint}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/80 bg-[#111114] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openNewMessage()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Mensagem
          </button>
          <button
            type="button"
            onClick={() => onOpenIdentityDrawer({ editing: null })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800"
          >
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            Virada de Fase (Capa + Nome)
          </button>
          <button
            type="button"
            onClick={handleSendSurveyShortcut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <ClipboardList className="h-3.5 w-3.5 text-emerald-400" />
            Enviar Pesquisa
          </button>
          <button
            type="button"
            onClick={() => {
              setBulkError(null);
              setBulkOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <Upload className="h-3.5 w-3.5 text-sky-400" />
            Importar Lote
          </button>
          {campaign.scheduledActions.some((s) => s.status === 'pending') && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-1.5 py-1 text-[10.5px] text-zinc-400">
              <span className="px-1">Pendentes:</span>
              <button
                type="button"
                disabled={shifting}
                onClick={() => void handleShiftPending(-1)}
                className="rounded px-1.5 py-0.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                -1d
              </button>
              <button
                type="button"
                disabled={shifting}
                onClick={() => void handleShiftPending(1)}
                className="rounded px-1.5 py-0.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                +1d
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            aria-label="Filtrar por fase"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
          >
            <option value="all">Todas as fases</option>
            {PHASE_TAG_OPTIONS.filter((o) => o.value).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
          {(
            [
              { id: 'all', label: `Todos (${campaign.scheduledActions.length})` },
              {
                id: 'pending',
                label: `Na fila (${campaign.scheduledActions.filter((s) => s.status === 'pending').length})`,
              },
              {
                id: 'done',
                label: `Feitos (${campaign.scheduledActions.filter((s) => s.status === 'done').length})`,
              },
              {
                id: 'failed',
                label: `Falhas (${campaign.scheduledActions.filter((s) => s.status === 'failed').length})`,
              },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-md px-2.5 py-1 transition ${
                statusFilter === f.id ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* Main Chronological Timeline */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        {groupedSchedules.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-6 py-14 text-center">
            <Calendar className="h-8 w-8 text-zinc-600" />
            <h3 className="mt-3 text-sm font-semibold text-zinc-200">
              Sua linha do tempo está limpa
            </h3>
            <p className="mt-1 max-w-md text-xs text-zinc-500">
              Monte seu lançamento livremente: agende mensagens, viradas de fase (capa + título + descrição) ou envie o link da pesquisa para os grupos.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => openNewMessage()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Agendar Mensagem
              </button>
              <button
                type="button"
                onClick={() => onOpenIdentityDrawer({ editing: null })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <Layers className="h-3.5 w-3.5 text-sky-400" />
                Programar Virada de Fase
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {groupedSchedules.map(([dayLabel, items]) => (
              <div key={dayLabel} className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {dayLabel}
                </p>

                <div className="space-y-2.5 border-l border-zinc-800 pl-4">
                  {items.map((item) => {
                    const report = item.payload?.executionReport;
                    const isBundle = item.actionType === 'update_meta' && item.payload?.metaKind === 'bundle';
                    const timeStr = new Date(item.scheduledFor).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-4 transition hover:border-zinc-700"
                      >
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            {/* Icon or cover thumbnail */}
                            {item.payload?.photoUrl ? (
                              <img
                                src={item.payload.photoUrl}
                                alt="Capa"
                                referrerPolicy="no-referrer"
                                className="h-10 w-10 shrink-0 rounded-lg border border-zinc-800 object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-[#111114]">
                                {item.actionType === 'open_group' ? (
                                  <Unlock className="h-4 w-4 text-emerald-400" />
                                ) : item.actionType === 'close_group' ? (
                                  <Lock className="h-4 w-4 text-amber-400" />
                                ) : item.actionType === 'update_meta' ? (
                                  <Layers className="h-4 w-4 text-sky-400" />
                                ) : (
                                  <Send className="h-4 w-4 text-emerald-400" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold tabular-nums text-zinc-200">
                                  {timeStr}
                                </span>
                                <h3 className="truncate text-xs font-semibold text-zinc-100">
                                  {getActionLabel(item)}
                                </h3>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    item.status === 'done'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : item.status === 'failed'
                                        ? 'bg-rose-500/15 text-rose-400'
                                        : item.status === 'processing'
                                          ? 'bg-sky-500/15 text-sky-400'
                                          : 'bg-amber-500/15 text-amber-400'
                                  }`}
                                >
                                  {item.status === 'done' && <CheckCircle2 className="h-3 w-3" />}
                                  {item.status === 'failed' && <AlertCircle className="h-3 w-3" />}
                                  {item.status === 'pending' && <Clock className="h-3 w-3" />}
                                  {item.status === 'processing' && <RefreshCw className="h-3 w-3 animate-spin" />}
                                  {item.status === 'done'
                                    ? 'Concluído'
                                    : item.status === 'failed'
                                      ? 'Falhou'
                                      : item.status === 'processing'
                                        ? 'Executando'
                                        : 'Agendado'}
                                </span>
                                {item.recurrenceRule && item.recurrenceRule !== 'none' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
                                    <Repeat className="h-2.5 w-2.5" />
                                    {item.recurrenceRule === 'daily'
                                      ? 'Diário'
                                      : item.recurrenceRule === 'weekly'
                                        ? 'Semanal'
                                        : 'Seg–Sex'}
                                  </span>
                                )}
                                {item.payload?.phaseTag && (
                                  <span className="rounded-full border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[10px] text-zinc-300">
                                    {PHASE_TAG_OPTIONS.find((p) => p.value === item.payload?.phaseTag)?.label ||
                                      item.payload.phaseTag}
                                  </span>
                                )}
                              </div>

                              {/* Bundle chips */}
                              {isBundle && (
                                <div className="flex flex-wrap gap-1.5 text-[10px]">
                                  {(item.payload.nameTemplate || item.payload.namePrefix) && (
                                    <span className="rounded border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-sky-300">
                                      Nome: {item.payload.nameTemplate || item.payload.namePrefix}
                                    </span>
                                  )}
                                  {item.payload.photoUrl && (
                                    <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-300">
                                      Nova capa
                                    </span>
                                  )}
                                  {item.payload.description && (
                                    <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-300">
                                      Nova descrição
                                    </span>
                                  )}
                                  {item.payload.groupAccess === 'open' && (
                                    <span className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                                      Abrir grupo
                                    </span>
                                  )}
                                  {item.payload.groupAccess === 'close' && (
                                    <span className="rounded border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                                      Fechar grupo
                                    </span>
                                  )}
                                  {item.payload.followUpText && (
                                    <span className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                                      + Aviso
                                    </span>
                                  )}
                                </div>
                              )}

                              {item.payload?.text && (
                                <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                                  {item.payload.text}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-500">
                                <span>
                                  {item.payload?.targetGroupIds?.length
                                    ? `${item.payload.targetGroupIds.length} grupo(s)`
                                    : `Todos os grupos (${campaign.groups.length})`}
                                </span>
                                {report && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedReportId(expandedReportId === item.id ? null : item.id)
                                    }
                                    className="inline-flex flex-wrap items-center gap-1.5 font-medium text-sky-400 hover:underline"
                                  >
                                    {report.partial && (
                                      <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300 no-underline">
                                        Parcial
                                      </span>
                                    )}
                                    <span>
                                      {report.delivered}/{report.total} entregues
                                      {report.failed > 0 ? ` · ${report.failed} falha(s)` : ''}
                                      {report.usedInstanceName &&
                                      report.usedInstanceName !== campaign.instance.name
                                        ? ` · enviado via reserva ${report.usedInstanceName}`
                                        : ''}{' '}
                                      · ver relatório
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {item.status !== 'processing' && (
                              <button
                                type="button"
                                onClick={() => void handleScheduleAction(item.id, 'run-now')}
                                title="Executar agora"
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
                              >
                                <Play className="h-3 w-3 text-emerald-400" />
                                Agora
                              </button>
                            )}
                            {report && report.failed > 0 && (
                              <button
                                type="button"
                                onClick={() => void handleScheduleAction(item.id, 'retry')}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Reenviar falhas
                              </button>
                            )}
                            {(item.status === 'pending' || item.status === 'failed') && (
                              <button
                                type="button"
                                onClick={() => loadScheduleForEdit(item)}
                                title="Editar"
                                className="rounded-lg border border-zinc-800 bg-[#111114] p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleScheduleAction(item.id, 'duplicate_day')}
                              title="Duplicar para o dia seguinte (+24h)"
                              className="rounded-lg border border-zinc-800 bg-[#111114] px-2 py-1.5 text-[10.5px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                            >
                              +1d
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleScheduleAction(item.id, 'duplicate')}
                              title="Duplicar (+1h)"
                              className="rounded-lg border border-zinc-800 bg-[#111114] p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleScheduleAction(item.id, 'delete')}
                              title="Excluir"
                              className="rounded-lg border border-zinc-800 bg-[#111114] p-1.5 text-zinc-500 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {item.errorMessage && (
                          <p className="mt-2.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-300">
                            {item.errorMessage}
                          </p>
                        )}

                        {expandedReportId === item.id && report && (
                          <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-zinc-800/80 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                            {report.results.map((r) => (
                              <div
                                key={r.groupId}
                                className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-[#111114] px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="truncate text-zinc-300">{r.groupName}</span>
                                <span className={r.ok ? 'shrink-0 text-emerald-400' : 'shrink-0 text-rose-400'}>
                                  {r.ok ? 'OK' : r.error || 'Erro'}
                                </span>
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

      {/* Message Composer Slide-Over Drawer */}
      {composerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden border-l border-zinc-800 bg-[#0d0d10] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  {editingId ? 'Editar Ação na Linha do Tempo' : 'Nova Mensagem / Controle de Grupos'}
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Veja a prévia real no WhatsApp antes de enviar ou agendar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              id="scheduler-composer-form"
              onSubmit={handleSubmitComposer}
              className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12"
            >
              <div className="min-w-0 space-y-4 p-5 lg:col-span-7 lg:overflow-y-auto">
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
                    <label className="mb-1 block text-[11px] text-zinc-400">Título interno (opcional)</label>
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
                    <select
                      value={phaseTag}
                      onChange={(e) => setPhaseTag(e.target.value)}
                      className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    >
                      {PHASE_TAG_OPTIONS.map((o) => (
                        <option key={o.value || 'none'} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {(actionType === 'open_group' || actionType === 'close_group') && (
                  <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] text-zinc-300">
                        {actionType === 'open_group'
                          ? 'Mensagem enviada logo após ABRIR os grupos (opcional)'
                          : 'Mensagem enviada logo após FECHAR os grupos (opcional)'}
                      </label>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" onClick={() => insertTextToken('{{grupo}}')} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400">+ Grupo</button>
                        <button type="button" onClick={() => insertTextToken('{{link_pesquisa}}')} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Pesquisa</button>
                        <button type="button" onClick={() => insertTextToken('{Oi|Olá|Fala}')} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Variação</button>
                      </div>
                    </div>
                    <textarea
                      ref={textAreaRef}
                      rows={3}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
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
                                : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200'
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
                        <label className="text-[11px] text-zinc-400">
                          {messageType === 'poll' ? 'Pergunta da enquete' : messageType === 'text' ? 'Mensagem' : 'Legenda (opcional)'}
                        </label>
                        <div className="flex flex-wrap gap-1">
                          <button type="button" onClick={() => wrapSelection('*')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">B</button>
                          <button type="button" onClick={() => wrapSelection('_')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] italic text-zinc-300">I</button>
                          <button type="button" onClick={() => insertTextToken('{{grupo}}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-sky-400">+ Grupo</button>
                          <button type="button" onClick={() => insertTextToken('{{campanha}}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-sky-400">+ Campanha</button>
                          <button type="button" onClick={() => insertTextToken('{{numero}}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-zinc-300">+ Nº</button>
                          <button type="button" onClick={() => insertTextToken('{{link_pesquisa}}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-emerald-400">+ Pesquisa</button>
                          <button type="button" onClick={() => insertTextToken('{{data}}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-zinc-300">+ Data</button>
                          <button type="button" onClick={() => insertTextToken('{Oi|Olá|Fala}')} className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 text-[10px] text-emerald-400">+ Variação</button>
                        </div>
                      </div>
                      <textarea
                        ref={textAreaRef}
                        rows={messageType === 'text' ? 5 : 3}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="{Oi|Olá}, pessoal! Hoje às 20h liberamos o link..."
                        className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                      />
                    </div>

                    {messageType !== 'poll' && (
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2.5 text-xs text-zinc-200 transition hover:border-emerald-500/30">
                        <div>
                          <p className="font-medium text-zinc-100">
                            Marcar todos do grupo (<span className="text-emerald-400">@todos</span>)
                          </p>
                          <p className="text-[10.5px] text-zinc-500">
                            Usa notificação nativa de grupo compatível com celular e WhatsApp Web.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={mentionAll}
                          onChange={(e) => setMentionAll(e.target.checked)}
                          className="h-4 w-4 accent-emerald-500"
                        />
                      </label>
                    )}

                    {messageType === 'poll' && (
                      <div className="space-y-2">
                        {choices.map((opt, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={100}
                              value={opt}
                              onChange={(e) =>
                                setChoices((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
                              }
                              className="flex-1 rounded-lg border border-zinc-800 bg-[#111114] px-3 py-1.5 text-xs text-zinc-100"
                            />
                            {choices.length > 2 && (
                              <button
                                type="button"
                                onClick={() => setChoices((prev) => prev.filter((_, i) => i !== idx))}
                                className="rounded-lg border border-zinc-800 p-1.5 text-zinc-500 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        {choices.length < 12 && (
                          <button
                            type="button"
                            onClick={() => setChoices((prev) => [...prev, ''])}
                            className="text-xs font-medium text-emerald-400 hover:underline"
                          >
                            + Adicionar opção
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* Target groups */}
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
                          <label key={g.id} className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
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

                {/* Timing */}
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
                    <label className="mb-1 block text-[11px] text-zinc-400">Anti-ban</label>
                    <select
                      value={speed}
                      onChange={(e) => setSpeed(e.target.value as 'safe' | 'normal' | 'fast')}
                      className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100"
                    >
                      <option value="safe">Segura (4s–6,5s)</option>
                      <option value="normal">Equilibrada (2s–3,5s)</option>
                      <option value="fast">Rápida (1s–1,8s)</option>
                    </select>
                  </div>
                  {sendMode === 'schedule' && (
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Repetir</label>
                        <select
                          value={recurrenceRule}
                          onChange={(e) =>
                            setRecurrenceRule(e.target.value as 'none' | 'daily' | 'weekdays' | 'weekly')
                          }
                          className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-2 text-xs text-zinc-100"
                        >
                          <option value="none">Uma vez</option>
                          <option value="daily">Todo dia</option>
                          <option value="weekdays">Seg–Sex</option>
                          <option value="weekly">Semanal</option>
                        </select>
                    </div>
                  )}
                </div>

                {sendMode === 'schedule' && (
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
                )}
              </div>

              <div className="min-w-0 border-t border-zinc-800/80 bg-[#09090b] p-5 lg:col-span-5 lg:border-l lg:border-t-0">
                <div className="sticky top-5 space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Prévia no WhatsApp
                  </p>
                  <WhatsAppPreview
                    actionType={actionType}
                    messageType={messageType}
                    groupName={previewGroup.name}
                    groupSortOrder={previewGroup.sortOrder}
                    campaignName={campaign.name}
                    text={text}
                    fileUrl={fileUrl}
                    fileName={fileName}
                    choices={choices}
                  />
                </div>
              </div>
            </form>

            <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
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
                {submitting ? 'Enviando...' : sendMode === 'now' ? 'Disparar Agora' : 'Agendar na Linha do Tempo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk JSON Sequence Import Modal */}
      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleBulkImport}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Importar Sequência em Lote (JSON)</h2>
                <p className="text-[11px] text-zinc-400">
                  Agende até 60 ações de uma vez (mensagens, enquetes, aberturas/fechamentos e viradas de fase).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {bulkError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  {bulkError}
                </div>
              )}
              <textarea
                rows={12}
                required
                value={bulkJson}
                onChange={(e) => setBulkJson(e.target.value)}
                placeholder={`[\n  {\n    "actionType": "send_message",\n    "scheduledFor": "2026-12-26T12:00:00.000Z",\n    "payload": {\n      "title": "Dia 01 — Boas-vindas",\n      "phaseTag": "captacao",\n      "messageType": "text",\n      "text": "{Oi|Olá}, pessoal!"\n    }\n  }\n]`}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={bulkSubmitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {bulkSubmitting ? 'Importando...' : 'Agendar Lote'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

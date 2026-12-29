'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronsUpDown,
  ClipboardList,
  Clock,
  Columns3,
  Copy,
  Eye,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  List,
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
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { CampaignFlowCanvas } from './CampaignFlowCanvas';
import { MediaUploadField } from './MediaUploadField';
import { ScheduleTimerModal } from './ScheduleTimerModal';
import { WhatsAppPreview } from './WhatsAppPreview';
import type { CampaignDetail, ScheduleBlock, ScheduleItem } from './types';

interface CampaignSchedulerTabProps {
  campaign: CampaignDetail;
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onOpenIdentityDrawer: (opts?: { phaseTag?: string; editing?: ScheduleItem | null }) => void;
  onOpenSurveyDrawer: () => void;
  canvasOnly?: boolean;
  externalPhaseFilter?: string;
  canvasResetSignal?: number;
  canvasUndoSignal?: number;
  onCanvasUndoAvailableChange?: (canUndo: boolean) => void;
  focusScheduleId?: string | null;
  onFocusHandled?: () => void;
  onOpenGroups?: () => void;
  onOpenSettings?: () => void;
  onOpenFullScreen?: () => void;
}

type MsgType = 'text' | 'image' | 'video' | 'ptt' | 'document' | 'poll';

interface ComposerBlock {
  id: string;
  type: MsgType;
  text: string;
  fileUrl: string;
  fileName: string;
  choices: string[];
  mentionAll: boolean;
  delaySec: number;
}

const MAX_SCHEDULE_BLOCKS = 8;

let blockIdCounter = 0;
function nextBlockId(): string {
  blockIdCounter += 1;
  return `blk_${Date.now()}_${blockIdCounter}`;
}

function createEmptyBlock(overrides?: Partial<ComposerBlock>): ComposerBlock {
  return {
    id: nextBlockId(),
    type: 'text',
    text: '',
    fileUrl: '',
    fileName: '',
    choices: ['Sim, vou participar!', 'Quero saber mais'],
    mentionAll: true,
    delaySec: 2,
    ...overrides,
  };
}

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

function formatClockLimit(iso?: string | null): { short: string; full: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const short = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const full = d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return { short, full };
}

function getTrafficCounts(
  item: ScheduleItem,
  totalCampaignGroups: number,
): { pending: number; delivered: number; failed: number; targetCount: number } {
  const targetCount = item.payload?.targetGroupIds?.length
    ? item.payload.targetGroupIds.length
    : totalCampaignGroups;
  const report = item.payload?.executionReport;
  if (report) {
    const delivered = report.delivered ?? 0;
    const failed = report.failed ?? 0;
    const pending =
      item.status === 'pending' || item.status === 'processing'
        ? Math.max((report.total || targetCount) - delivered - failed, 0)
        : 0;
    return { pending, delivered, failed, targetCount };
  }
  if (item.status === 'done') {
    return { pending: 0, delivered: targetCount, failed: 0, targetCount };
  }
  if (item.status === 'failed') {
    return { pending: 0, delivered: 0, failed: targetCount, targetCount };
  }
  return { pending: targetCount, delivered: 0, failed: 0, targetCount };
}

function getCardPreviewText(item: ScheduleItem): string {
  return (
    item.payload?.text ||
    item.payload?.blocks?.find((b) => b.text?.trim())?.text ||
    item.payload?.followUpText ||
    ''
  );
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
      const mt = item.payload?.blocks?.[0]?.type || item.payload?.messageType || 'text';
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
  canvasOnly = false,
  externalPhaseFilter,
  canvasResetSignal,
  canvasUndoSignal,
  onCanvasUndoAvailableChange,
  focusScheduleId,
  onFocusHandled,
  onOpenGroups,
  onOpenSettings,
  onOpenFullScreen,
}: CampaignSchedulerTabProps) {
  const textAreaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  // Timeline filter & details
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done' | 'failed'>('all');
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'list' | 'lanes' | 'flow'>('list');
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);

  // Bulk JSON sequence import modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkJson, setBulkJson] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [shifting, setShifting] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'warning';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Message Composer Slide-Over Drawer
  const [composerOpen, setComposerOpen] = useState(false);
  const [showCanvasPreview, setShowCanvasPreview] = useState(false);
  const [timerItem, setTimerItem] = useState<ScheduleItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [phaseTag, setPhaseTag] = useState('');
  const [actionType, setActionType] = useState<'send_message' | 'open_group' | 'close_group'>('send_message');
  const [blocks, setBlocks] = useState<ComposerBlock[]>(() => [createEmptyBlock()]);
  const [focusedBlockIdx, setFocusedBlockIdx] = useState(0);
  const [targetAll, setTargetAll] = useState(true);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [speed, setSpeed] = useState<'safe' | 'normal' | 'fast'>('normal');
  const [sendMode, setSendMode] = useState<'schedule' | 'now'>('schedule');
  const [scheduledFor, setScheduledFor] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [hasExpiresAt, setHasExpiresAt] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [autoTrackLinks, setAutoTrackLinks] = useState(true);
  const [requirePhoneConfirm, setRequirePhoneConfirm] = useState(false);
  const [textHeights, setTextHeights] = useState<Record<string, number>>({});
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays' | 'weekly'>('none');
  const [submitting, setSubmitting] = useState(false);
  const [headerBusy, setHeaderBusy] = useState<'duplicate' | 'retry' | null>(null);

  useEffect(() => {
    if (!composerOpen && !bulkOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (composerOpen) setComposerOpen(false);
        else if (bulkOpen) setBulkOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [composerOpen, bulkOpen]);

  const editingItem = useMemo(
    () => (editingId ? campaign.scheduledActions.find((s) => s.id === editingId) || null : null),
    [editingId, campaign.scheduledActions],
  );

  function updateBlock(idx: number, patch: Partial<ComposerBlock>) {
    setBlocks((prev) => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }

  function addBlock() {
    setBlocks((prev) => {
      if (prev.length >= MAX_SCHEDULE_BLOCKS) return prev;
      const next = [...prev, createEmptyBlock({ type: 'text', delaySec: 2, mentionAll: false })];
      setFocusedBlockIdx(next.length - 1);
      return next;
    });
  }

  function removeBlock(idx: number) {
    setBlocks((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== idx);
      setFocusedBlockIdx((cur) => Math.min(cur, next.length - 1));
      return next;
    });
  }

  function moveBlock(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    setBlocks((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setFocusedBlockIdx((cur) => {
      if (cur === idx) return target;
      if (cur === target) return idx;
      return cur;
    });
  }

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
    setBlocks([
      createEmptyBlock({
        type: 'text',
        text: prefill?.text || '',
        mentionAll: true,
        delaySec: 2,
      }),
    ]);
    setFocusedBlockIdx(0);
    setTargetAll(true);
    setSelectedGroupIds([]);
    setSpeed('normal');
    setSendMode('schedule');
    setScheduledFor(toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)));
    setHasExpiresAt(false);
    setExpiresAt('');
    setAutoTrackLinks(true);
    setRequirePhoneConfirm(false);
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

    if (
      s.actionType === 'send_message' &&
      Array.isArray(s.payload?.blocks) &&
      s.payload.blocks.length > 0
    ) {
      setBlocks(
        s.payload.blocks.slice(0, MAX_SCHEDULE_BLOCKS).map((b, idx) =>
          createEmptyBlock({
            type: b.type === 'audio' ? 'ptt' : ((b.type as MsgType) || 'text'),
            text: b.text || '',
            fileUrl: b.fileUrl || '',
            fileName: b.fileName || '',
            choices:
              Array.isArray(b.choices) && b.choices.length > 0
                ? b.choices
                : ['Opção 1', 'Opção 2'],
            mentionAll: b.mentionAll !== undefined ? Boolean(b.mentionAll) : idx === 0,
            delaySec:
              typeof b.delaySec === 'number' && Number.isFinite(b.delaySec)
                ? Math.min(15, Math.max(1, Math.round(b.delaySec)))
                : 2,
          }),
        ),
      );
    } else {
      setBlocks([
        createEmptyBlock({
          type:
            s.payload?.messageType === 'audio'
              ? 'ptt'
              : ((s.payload?.messageType as MsgType) || 'text'),
          text: s.payload?.text || s.payload?.followUpText || '',
          fileUrl: s.payload?.fileUrl || '',
          fileName: s.payload?.fileName || '',
          choices:
            Array.isArray(s.payload?.choices) && s.payload.choices.length > 0
              ? s.payload.choices
              : ['Opção 1', 'Opção 2'],
          mentionAll: Boolean(s.payload?.mentionAll),
          delaySec: 2,
        }),
      ]);
    }
    setFocusedBlockIdx(0);

    const ids = s.payload?.targetGroupIds || [];
    setTargetAll(ids.length === 0);
    setSelectedGroupIds(ids);
    setSpeed(s.payload?.speed || 'normal');
    setSendMode('schedule');
    setScheduledFor(toLocalDatetimeInput(s.scheduledFor));
    if (s.payload?.expiresAt && !Number.isNaN(new Date(s.payload.expiresAt).getTime())) {
      setHasExpiresAt(true);
      setExpiresAt(toLocalDatetimeInput(s.payload.expiresAt));
    } else {
      setHasExpiresAt(false);
      setExpiresAt('');
    }
    setAutoTrackLinks(s.payload?.autoTrackLinks !== false);
    setRequirePhoneConfirm(Boolean(s.payload?.requirePhoneConfirm));
    setRecurrenceRule(
      s.recurrenceRule === 'daily' ||
        s.recurrenceRule === 'weekdays' ||
        s.recurrenceRule === 'weekly'
        ? s.recurrenceRule
        : 'none',
    );
    setComposerOpen(true);
  }

  function insertTextToken(token: string, blockIdx = 0) {
    const blk = blocks[blockIdx];
    if (!blk) return;
    const el = textAreaRefs.current[blk.id];
    if (!el) {
      updateBlock(blockIdx, { text: `${blk.text}${token}` });
      return;
    }
    const start = el.selectionStart ?? blk.text.length;
    const end = el.selectionEnd ?? blk.text.length;
    updateBlock(blockIdx, {
      text: blk.text.slice(0, start) + token + blk.text.slice(end),
    });
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  }

  function wrapSelection(marker: string, blockIdx = 0) {
    const blk = blocks[blockIdx];
    if (!blk) return;
    const el = textAreaRefs.current[blk.id];
    if (!el) {
      updateBlock(blockIdx, { text: `${blk.text}${marker}texto${marker}` });
      return;
    }
    const start = el.selectionStart ?? blk.text.length;
    const end = el.selectionEnd ?? blk.text.length;
    const selected = blk.text.slice(start, end) || 'texto';
    updateBlock(blockIdx, {
      text: blk.text.slice(0, start) + marker + selected + marker + blk.text.slice(end),
    });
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

    const sanitizedBlocks: ScheduleBlock[] = blocks.map((b) => {
      const cleanChoices = b.choices.map((c) => c.trim()).filter(Boolean);
      return {
        type: b.type,
        text: b.text.trim() || undefined,
        fileUrl: b.type !== 'text' && b.type !== 'poll' ? b.fileUrl.trim() || undefined : undefined,
        fileName: b.type === 'document' ? b.fileName.trim() || undefined : undefined,
        choices: b.type === 'poll' ? cleanChoices : undefined,
        mentionAll: b.type !== 'poll' ? b.mentionAll : undefined,
        delaySec: Math.min(15, Math.max(1, Math.round(b.delaySec || 2))),
      };
    });

    if (actionType === 'send_message') {
      for (let i = 0; i < sanitizedBlocks.length; i += 1) {
        const blk = sanitizedBlocks[i];
        const prefix = sanitizedBlocks.length > 1 ? `Bloco ${i + 1}: ` : '';
        if (blk.type === 'text' && !blk.text) {
          onFeedback({ type: 'err', text: `${prefix}Escreva a mensagem antes de continuar.` });
          setFocusedBlockIdx(i);
          return;
        }
        if (blk.type !== 'text' && blk.type !== 'poll' && !blk.fileUrl) {
          onFeedback({
            type: 'err',
            text: `${prefix}Envie o arquivo de mídia ou informe um link válido.`,
          });
          setFocusedBlockIdx(i);
          return;
        }
        if (blk.type === 'poll' && (blk.choices?.length || 0) < 2) {
          onFeedback({ type: 'err', text: `${prefix}A enquete precisa de pelo menos 2 opções.` });
          setFocusedBlockIdx(i);
          return;
        }
      }
    }

    if (sendMode === 'schedule' || editingId) {
      const parsedDate = new Date(scheduledFor);
      if (!scheduledFor || Number.isNaN(parsedDate.getTime())) {
        onFeedback({ type: 'err', text: 'Informe uma data e hora válidas para agendar.' });
        return;
      }
      if (hasExpiresAt) {
        const parsedExp = new Date(expiresAt);
        if (!expiresAt || Number.isNaN(parsedExp.getTime())) {
          onFeedback({ type: 'err', text: 'Informe uma data e hora limite válidas.' });
          return;
        }
        if (parsedExp.getTime() <= parsedDate.getTime()) {
          onFeedback({
            type: 'err',
            text: 'A data limite deve ser posterior ao horário agendado.',
          });
          return;
        }
      }
    }

    const primary = sanitizedBlocks[0];
    const payload = {
      title: title.trim() || undefined,
      phaseTag: phaseTag || undefined,
      messageType: actionType === 'send_message' ? primary.type : undefined,
      text: primary.text || undefined,
      fileUrl:
        actionType === 'send_message' && primary.type !== 'text' && primary.type !== 'poll'
          ? primary.fileUrl
          : undefined,
      fileName:
        actionType === 'send_message' && primary.type === 'document' ? primary.fileName : undefined,
      choices: actionType === 'send_message' && primary.type === 'poll' ? primary.choices : undefined,
      targetGroupIds: targetAll ? undefined : selectedGroupIds,
      mentionAll:
        actionType === 'send_message' && primary.type !== 'poll' ? primary.mentionAll : undefined,
      speed,
      expiresAt:
        (sendMode === 'schedule' || editingId) && hasExpiresAt && expiresAt
          ? new Date(expiresAt).toISOString()
          : null,
      autoTrackLinks: actionType === 'send_message' ? autoTrackLinks : undefined,
      requirePhoneConfirm:
        actionType === 'send_message' && autoTrackLinks ? requirePhoneConfirm : undefined,
      blocks:
        actionType === 'send_message' && sanitizedBlocks.length > 1 ? sanitizedBlocks : undefined,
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

  async function handleComposerQuickAction(op: 'duplicate' | 'retry') {
    if (!editingId) return;
    setHeaderBusy(op);
    try {
      if (op === 'duplicate') {
        await apiFetch(`/api/schedules/${editingId}/duplicate`, {
          method: 'POST',
          body: JSON.stringify({ offsetDays: 1 }),
        });
        onFeedback({
          type: 'ok',
          text: 'Cópia agendada para +1 dia (sem disparar agora).',
        });
      } else {
        await apiFetch(`/api/schedules/${editingId}/retry`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        onFeedback({ type: 'ok', text: 'Reenvio dos grupos que falharam iniciado!' });
      }
      setComposerOpen(false);
      await onUpdated();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao executar ação rápida.',
      });
    } finally {
      setHeaderBusy(null);
    }
  }

  async function executeScheduleAction(
    id: string,
    op: 'run-now' | 'duplicate' | 'duplicate_day' | 'retry' | 'delete',
  ) {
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

  function handleScheduleAction(
    id: string,
    op: 'run-now' | 'duplicate' | 'duplicate_day' | 'retry' | 'delete',
  ) {
    if (op === 'delete') {
      setConfirmState({
        title: 'Excluir esta ação?',
        description: 'A ação agendada será removida da Linha do Tempo.',
        confirmLabel: 'Excluir',
        variant: 'danger',
        action: () => executeScheduleAction(id, op),
      });
      return;
    }
    if (op === 'run-now') {
      setConfirmState({
        title: 'Executar agora?',
        description: 'Esta ação será enviada imediatamente em todos os grupos selecionados.',
        confirmLabel: 'Enviar agora',
        variant: 'warning',
        action: () => executeScheduleAction(id, op),
      });
      return;
    }
    void executeScheduleAction(id, op);
  }

  function handleDuplicateDay(dayItems: ScheduleItem[], dayLabel: string) {
    if (dayItems.length === 0) return;
    setConfirmState({
      title: `Duplicar ${dayLabel} (+24h)?`,
      description: `Serão duplicadas ${dayItems.length} ação(ões) para o dia seguinte. A campanha não será duplicada.`,
      confirmLabel: 'Duplicar dia',
      variant: 'warning',
      action: async () => {
        try {
      let count = 0;
      for (const item of dayItems) {
        await apiFetch(`/api/schedules/${item.id}/duplicate`, {
          method: 'POST',
          body: JSON.stringify({ offsetDays: 1 }),
        });
        count += 1;
      }
      onFeedback({
        type: 'ok',
        text: `${count} ação(ões) do ${dayLabel} duplicada(s) para +1 dia.`,
      });
      await onUpdated();
        } catch (err) {
          onFeedback({
            type: 'err',
            text: err instanceof Error ? err.message : 'Erro ao duplicar ações do dia.',
          });
        }
      },
    });
  }

  function handleShiftPending(offsetDays: number) {
    const label = offsetDays > 0 ? `+${offsetDays} dia(s)` : `${offsetDays} dia(s)`;
    setConfirmState({
      title: `Deslocar agendamentos em ${label}?`,
      description: 'Todos os agendamentos pendentes desta campanha serão movidos.',
      confirmLabel: 'Deslocar agora',
      variant: 'warning',
      action: async () => {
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
      },
    });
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
    const filtered = campaign.scheduledActions
      .filter((s) => {
        const matchStatus = statusFilter === 'all' ? true : s.status === statusFilter;
        const matchPhase =
          phaseFilter === 'all' ? true : (s.payload?.phaseTag || '') === phaseFilter;
        return matchStatus && matchPhase;
      })
      .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());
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
  const focusedBlock = blocks[focusedBlockIdx] || blocks[0];
  const canRetryEditing = Boolean(
    editingItem &&
      (editingItem.status === 'failed' || editingItem.payload?.executionReport?.partial),
  );
  const health = campaign.health ?? {
    connectedChips:
      campaign.instance.status === 'connected' || campaign.instance.status === 'open' ? 1 : 0,
    totalChips: 1,
    sendsLastMinute: 0,
  };

  const effectivePhaseFilter = externalPhaseFilter ?? phaseFilter;

  const filteredFlowSchedules = campaign.scheduledActions.filter((s) => {
    const matchStatus = canvasOnly || statusFilter === 'all' ? true : s.status === statusFilter;
    const matchPhase =
      effectivePhaseFilter === 'all' ? true : (s.payload?.phaseTag || '') === effectivePhaseFilter;
    return matchStatus && matchPhase;
  });

  return (
    <div className={canvasOnly ? 'flex h-full min-h-0 flex-1 flex-col' : 'space-y-5'}>
      {canvasOnly ? (
        <CampaignFlowCanvas
          fullScreen
          campaign={campaign}
          schedules={filteredFlowSchedules}
          phaseFilter={effectivePhaseFilter}
          resetSignal={canvasResetSignal}
          undoSignal={canvasUndoSignal}
          onUndoAvailableChange={onCanvasUndoAvailableChange}
          focusScheduleId={focusScheduleId}
          onFocusHandled={onFocusHandled}
          onOpenGroups={onOpenGroups}
          onOpenSettings={onOpenSettings}
          onSynced={() => void onUpdated()}
          onEditTimer={(item) => setTimerItem(item)}
          onEdit={(item) => {
            setShowCanvasPreview(false);
            loadScheduleForEdit(item);
          }}
          onDuplicate={(item) => void handleScheduleAction(item.id, 'duplicate_day')}
          onRunNow={(item) => void handleScheduleAction(item.id, 'run-now')}
          onDuplicateDay={(items, label) => void handleDuplicateDay(items, label)}
          onDelete={(item) => void handleScheduleAction(item.id, 'delete')}
          onQuickCreate={(kind) => {
            if (kind === 'update_meta') {
              onOpenIdentityDrawer({ editing: null });
            } else {
              openNewMessage({ type: kind });
            }
          }}
        />
      ) : (
        <>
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
          <ObsidianSelect
            compact
            className="min-w-[155px]"
            ariaLabel="Filtrar por fase"
            value={phaseFilter}
            onChange={setPhaseFilter}
            options={[
              { value: 'all', label: 'Todas as fases' },
              ...PHASE_TAG_OPTIONS.filter((o) => o.value).map((o) => ({
                value: o.value,
                label: o.label,
              })),
            ]}
          />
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

          {/* Consolidated view: Lista in panel + Canvas as single visual editor (MUST-17/MUST-19) */}
          {onOpenFullScreen && (
            <button
              type="button"
              onClick={onOpenFullScreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-emerald-400 transition hover:border-emerald-500/40 hover:bg-emerald-500/10"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Abrir Canvas
            </button>
          )}
        </div>
      </div>

      {/* Main Chronological Timeline */}
      <section className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#111114]">
        <div className="p-5">
        {viewMode === 'flow' ? (
          <CampaignFlowCanvas
            campaign={campaign}
            schedules={filteredFlowSchedules}
            onEdit={(item) => loadScheduleForEdit(item)}
            onDuplicate={(item) => void handleScheduleAction(item.id, 'duplicate_day')}
            onRunNow={(item) => void handleScheduleAction(item.id, 'run-now')}
            onDuplicateDay={(items, label) => void handleDuplicateDay(items, label)}
            onDelete={(item) => void handleScheduleAction(item.id, 'delete')}
            onOpenFullScreen={onOpenFullScreen}
            onQuickCreate={(kind) => {
              if (kind === 'update_meta') {
                onOpenIdentityDrawer({ editing: null });
              } else {
                openNewMessage({ type: kind });
              }
            }}
          />
        ) : groupedSchedules.length === 0 ? (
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
        ) : viewMode === 'lanes' ? (
          <div className="space-y-5">
            {groupedSchedules.map(([dayLabel, items], dayIdx) => (
              <div key={dayLabel} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                    DIA {dayIdx + 1}
                  </span>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    {dayLabel}
                  </span>
                  <span className="text-[10px] text-zinc-600">
                    · {items.length} {items.length === 1 ? 'ação' : 'ações'}
                  </span>
                </div>

                <div className="flex items-stretch gap-2 overflow-x-auto pb-2">
                  {items.map((item, idx) => {
                    const report = item.payload?.executionReport;
                    const traffic = getTrafficCounts(item, campaign.groups.length);
                    const isOrphan = traffic.targetCount === 0;
                    const blockCount = item.payload?.blocks?.length || 0;
                    const limitClock = formatClockLimit(item.payload?.expiresAt);
                    const previewText = getCardPreviewText(item);
                    const timeStr = new Date(item.scheduledFor).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div key={item.id} className="flex shrink-0 items-center gap-2">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => loadScheduleForEdit(item)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              loadScheduleForEdit(item);
                            }
                          }}
                          className={`flex h-full w-[272px] cursor-pointer flex-col justify-between gap-2.5 rounded-xl border bg-zinc-950 p-3.5 text-left transition hover:border-emerald-500/40 hover:bg-zinc-900/70 ${
                            isOrphan
                              ? 'border-dashed border-zinc-700 opacity-60'
                              : 'border-zinc-800/90'
                          }`}
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                {item.actionType === 'open_group' ? (
                                  <Unlock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                ) : item.actionType === 'close_group' ? (
                                  <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                                ) : item.actionType === 'update_meta' ? (
                                  <Layers className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                                ) : (
                                  <Send className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                )}
                                <span className="font-mono text-xs font-semibold tabular-nums text-zinc-100">
                                  {timeStr}
                                </span>
                                <span
                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                    item.status === 'done'
                                      ? 'bg-emerald-400'
                                      : item.status === 'failed'
                                        ? 'bg-rose-400'
                                        : item.status === 'processing'
                                          ? 'bg-sky-400'
                                          : 'bg-amber-400'
                                  }`}
                                  title={
                                    item.status === 'done'
                                      ? 'Concluído'
                                      : item.status === 'failed'
                                        ? 'Falhou'
                                        : item.status === 'processing'
                                          ? 'Executando'
                                          : 'Agendado'
                                  }
                                />
                              </div>

                              <span
                                title="Na fila / Entregues / Falhas"
                                className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums"
                              >
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                                  {traffic.pending}
                                </span>
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                                  {traffic.delivered}
                                </span>
                                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                                  {traffic.failed}
                                </span>
                              </span>
                            </div>

                            <h3 className="line-clamp-1 text-xs font-semibold text-zinc-100">
                              {getActionLabel(item)}
                            </h3>

                            {previewText ? (
                              <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                                {previewText}
                              </p>
                            ) : (
                              <p className="text-[11px] italic text-zinc-600">
                                {item.actionType === 'update_meta'
                                  ? 'Atualização de identidade do grupo'
                                  : item.actionType === 'open_group'
                                    ? 'Abrir envio de mensagens'
                                    : item.actionType === 'close_group'
                                      ? 'Fechar envio (apenas admins)'
                                      : 'Mídia / ação sem legenda'}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/70 pt-2 text-[10px]">
                            {isOrphan ? (
                              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-400">
                                0 grupos
                              </span>
                            ) : (
                              <span className="text-zinc-500">
                                {traffic.targetCount} {traffic.targetCount === 1 ? 'grupo' : 'grupos'}
                              </span>
                            )}
                            {report?.expired && (
                              <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-300">
                                Expirado
                              </span>
                            )}
                            {blockCount > 1 && (
                              <span className="rounded-full bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-300">
                                {blockCount} blocos
                              </span>
                            )}
                            {limitClock && (
                              <span
                                title={`Limite de envio: ${limitClock.full}`}
                                className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-1.5 py-0.5 text-amber-300/90"
                              >
                                <Clock className="h-2.5 w-2.5" />
                                Limite {limitClock.short}
                              </span>
                            )}
                          </div>
                        </div>

                        {idx < items.length - 1 && (
                          <div className="flex shrink-0 items-center text-zinc-600" aria-hidden="true">
                            <span className="h-px w-3 bg-zinc-700" />
                            <ArrowRight className="h-3.5 w-3.5 -ml-1" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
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
                    const traffic = getTrafficCounts(item, campaign.groups.length);
                    const isOrphan = traffic.targetCount === 0;
                    const blockCount = item.payload?.blocks?.length || 0;
                    const limitClock = formatClockLimit(item.payload?.expiresAt);
                    const previewText = getCardPreviewText(item);
                    const isBundle = item.actionType === 'update_meta' && item.payload?.metaKind === 'bundle';
                    const timeStr = new Date(item.scheduledFor).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    return (
                      <div
                        key={item.id}
                        onClick={() => loadScheduleForEdit(item)}
                        className={`cursor-pointer rounded-xl border bg-zinc-950 p-4 transition hover:border-zinc-700 ${
                          isOrphan
                            ? 'border-dashed border-zinc-700 opacity-60'
                            : 'border-zinc-800/90'
                        }`}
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

                                {/* Semáforo compacto [fila | ok | erro] */}
                                <span
                                  title="Na fila / Entregues / Falhas"
                                  className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums"
                                >
                                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                                    {traffic.pending}
                                  </span>
                                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                                    {traffic.delivered}
                                  </span>
                                  <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                                    {traffic.failed}
                                  </span>
                                </span>

                                {isOrphan && (
                                  <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
                                    0 grupos
                                  </span>
                                )}
                                {report?.expired && (
                                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                                    Expirado
                                  </span>
                                )}
                                {blockCount > 1 && (
                                  <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                                    {blockCount} blocos
                                  </span>
                                )}
                                {limitClock && (
                                  <span
                                    title={`Limite de envio: ${limitClock.full}`}
                                    className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-amber-300/90"
                                  >
                                    <Clock className="h-2.5 w-2.5" />
                                    Limite {limitClock.short}
                                  </span>
                                )}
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

                              {previewText && (
                                <p className="line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                                  {previewText}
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
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedReportId(expandedReportId === item.id ? null : item.id);
                                    }}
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
                          <div
                            className="flex shrink-0 flex-wrap items-center gap-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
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
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="mt-3 grid grid-cols-1 gap-1.5 border-t border-zinc-800/80 pt-3 sm:grid-cols-2 lg:grid-cols-3"
                          >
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
        </div>

        {/* Barra compacta de saúde operacional (projeto ativo) */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#0c0c0e] px-5 py-2.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-zinc-300">
              <Activity className="h-3.5 w-3.5 text-zinc-500" />
              {health.sendsLastMinute} envios/min
            </span>
            <span className="text-zinc-700" aria-hidden="true">•</span>
            <span
              className={`inline-flex items-center gap-1.5 font-mono tabular-nums ${
                health.connectedChips === 0
                  ? 'font-semibold text-rose-400'
                  : health.connectedChips < health.totalChips
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {health.connectedChips === 0 ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <Wifi className="h-3.5 w-3.5" />
              )}
              {health.connectedChips}/{health.totalChips} chips online
            </span>
          </div>
          <span className="text-[10.5px] text-zinc-500">
            Saúde operacional · chips do projeto ativo
          </span>
        </footer>
      </section>
        </>
      )}

      {/* Message Composer (Calm centered 1-col modal in canvasOnly, side drawer in panel) */}
      {composerOpen && (
        <div
          className={`fixed inset-0 z-50 flex backdrop-blur-md ${
            canvasOnly
              ? 'items-center justify-center bg-black/65 p-3 sm:p-6'
              : 'justify-end bg-black/75'
          }`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setComposerOpen(false);
          }}
        >
          <div
            className={`flex flex-col overflow-hidden border-zinc-800 shadow-2xl ${
              canvasOnly
                ? 'max-h-[90vh] w-full max-w-[620px] rounded-2xl border bg-[#141417]'
                : 'h-full w-full max-w-5xl border-l bg-[#0d0d10]'
            }`}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#111114] px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-100">
                  {editingId
                    ? canvasOnly
                      ? 'Editar Mensagem / Ação'
                      : 'Editar Ação na Linha do Tempo'
                    : 'Nova Mensagem / Controle de Grupos'}
                </h2>
                <p className="truncate text-[11px] text-zinc-400">
                  {canvasOnly
                    ? 'A agenda fica no ícone Horário separado no fluxo.'
                    : 'Veja a prévia real no WhatsApp antes de enviar ou agendar.'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {canvasOnly && (
                  <button
                    type="button"
                    onClick={() => setShowCanvasPreview((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      showCanvasPreview
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {showCanvasPreview ? 'Editar' : 'Prévia'}
                    </span>
                  </button>
                )}
                {editingId && (
                  <>
                    <button
                      type="button"
                      disabled={headerBusy !== null}
                      onClick={() => void handleComposerQuickAction('duplicate')}
                      title="Duplicar para +1 dia (sem disparar agora)"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {headerBusy === 'duplicate' ? 'Duplicando...' : 'Duplicar'}
                      </span>
                    </button>
                    {canRetryEditing && (
                      <button
                        type="button"
                        disabled={headerBusy !== null}
                        onClick={() => void handleComposerQuickAction('retry')}
                        title="Reexecutar apenas os grupos que falharam"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">
                          {headerBusy === 'retry' ? 'Reexecutando...' : 'Reexecutar falhos'}
                        </span>
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  aria-label="Fechar"
                  className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <form
              id="scheduler-composer-form"
              onSubmit={handleSubmitComposer}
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
                    <ObsidianSelect
                      compact
                      ariaLabel="Fase da ação"
                      value={phaseTag}
                      onChange={setPhaseTag}
                      options={PHASE_TAG_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    />
                  </div>
                </div>

                {(actionType === 'open_group' || actionType === 'close_group') && blocks[0] && (
                  <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] text-zinc-300">
                        {actionType === 'open_group'
                          ? 'Mensagem enviada logo após ABRIR os grupos (opcional)'
                          : 'Mensagem enviada logo após FECHAR os grupos (opcional)'}
                      </label>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" onClick={() => insertTextToken('{{grupo}}', 0)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400">+ Grupo</button>
                        <button type="button" onClick={() => insertTextToken('{{link_pesquisa}}', 0)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Pesquisa</button>
                        <button type="button" onClick={() => insertTextToken('{Oi|Olá|Fala}', 0)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Variação</button>
                      </div>
                    </div>
                    <textarea
                      ref={(el) => {
                        textAreaRefs.current[blocks[0].id] = el;
                      }}
                      rows={3}
                      value={blocks[0].text}
                      onFocus={() => setFocusedBlockIdx(0)}
                      onChange={(e) => updateBlock(0, { text: e.target.value })}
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
                                        updateBlock(bIdx, {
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
                                    moveBlock(bIdx, -1);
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
                                    moveBlock(bIdx, 1);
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
                                    removeBlock(bIdx);
                                  }}
                                  title="Remover bloco"
                                  className="rounded border border-zinc-800 p-1 text-zinc-500 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap gap-1.5">
                            {MEDIA_TYPES.map((mt) => {
                              const Icon = mt.icon;
                              return (
                                <button
                                  key={mt.id}
                                  type="button"
                                  onClick={() =>
                                    updateBlock(bIdx, {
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

                          {blk.type !== 'text' && blk.type !== 'poll' && (
                            <MediaUploadField
                              kind={blk.type}
                              value={blk.fileUrl}
                              fileName={blk.fileName}
                              onChange={(url, name) => {
                                updateBlock(bIdx, {
                                  fileUrl: url,
                                  ...(name !== undefined ? { fileName: name } : {}),
                                });
                              }}
                            />
                          )}

                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="text-[11px] text-zinc-400">
                                {blk.type === 'poll'
                                  ? 'Pergunta da enquete'
                                  : blk.type === 'text'
                                    ? 'Mensagem'
                                    : 'Legenda (opcional)'}
                              </label>
                              <div className="flex flex-wrap gap-1">
                                <button type="button" onClick={() => wrapSelection('*', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">B</button>
                                <button type="button" onClick={() => wrapSelection('_', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] italic text-zinc-300">I</button>
                                <button type="button" onClick={() => insertTextToken('{{grupo}}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400">+ Grupo</button>
                                <button type="button" onClick={() => insertTextToken('{{campanha}}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-sky-400">+ Campanha</button>
                                <button type="button" onClick={() => insertTextToken('{{numero}}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300">+ Nº</button>
                                <button type="button" onClick={() => insertTextToken('{{link_pesquisa}}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Pesquisa</button>
                                <button type="button" onClick={() => insertTextToken('{{data}}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300">+ Data</button>
                                <button type="button" onClick={() => insertTextToken('{Oi|Olá|Fala}', bIdx)} className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-emerald-400">+ Variação</button>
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
                                onChange={(e) => updateBlock(bIdx, { text: e.target.value })}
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
                                    e.preventDefault();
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
                                    const onUp = () => {
                                      window.removeEventListener('pointermove', onMove);
                                      window.removeEventListener('pointerup', onUp);
                                    };
                                    window.addEventListener('pointermove', onMove);
                                    window.addEventListener('pointerup', onUp);
                                  }}
                                  className="inline-flex h-5 cursor-ns-resize items-center justify-center rounded-full border border-zinc-800/80 bg-zinc-950 px-3 text-zinc-500 transition hover:border-emerald-500/40 hover:text-emerald-400"
                                >
                                  <ChevronsUpDown className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {blk.type !== 'poll' && (
                            <div className="space-y-2">
                              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 transition hover:border-emerald-500/30">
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
                                  checked={blk.mentionAll}
                                  onChange={(e) => updateBlock(bIdx, { mentionAll: e.target.checked })}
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
                                        Conta cliques de cada grupo automaticamente antes de abrir o destino.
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
                                      <span>Pedir WhatsApp antes de abrir o checkout (identifica quem clicou)</span>
                                      <input
                                        type="checkbox"
                                        checked={requirePhoneConfirm}
                                        onChange={(e) => setRequirePhoneConfirm(e.target.checked)}
                                        className="h-3.5 w-3.5 accent-emerald-500"
                                      />
                                    </label>
                                  )}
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
                                      updateBlock(bIdx, {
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
                                        updateBlock(bIdx, {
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
                                    updateBlock(bIdx, { choices: [...blk.choices, ''] })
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
                        <button
                          type="button"
                          onClick={addBlock}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Adicionar bloco
                        </button>
                      ) : (
                        <span className="text-[11px] text-amber-400">
                          Limite máximo de {MAX_SCHEDULE_BLOCKS} blocos atingido.
                        </span>
                      )}
                      {blocks.length > 1 && (
                        <span className="text-[10.5px] text-zinc-500">
                          {blocks.length}/{MAX_SCHEDULE_BLOCKS} blocos em sequência no mesmo envio
                        </span>
                      )}
                    </div>
                  </div>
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

                {/* Timing (hidden while editing existing node in canvasOnly — use Horário modal) */}
                <div className={canvasOnly && editingId ? 'hidden' : 'grid grid-cols-1 gap-3 sm:grid-cols-3'}>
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
                        { value: "safe", label: "Segura (4s–6,5s)" },
                        { value: "normal", label: "Equilibrada (2s–3,5s)" },
                        { value: "fast", label: "Rápida (1s–1,8s)" },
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
                          { value: "none", label: "Uma vez" },
                          { value: "daily", label: "Todo dia" },
                          { value: "weekdays", label: "Seg–Sex" },
                          { value: "weekly", label: "Semanal" },
                        ]}
                      />
                    </div>
                  )}
                </div>

                {(sendMode === 'schedule' || editingId) && !(canvasOnly && editingId) && (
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
                            Se o envio atrasar além deste horário, marca como expirado em vez de disparar fora da hora.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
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
                {submitting
                  ? 'Enviando...'
                  : editingId
                    ? 'Salvar Alterações'
                    : sendMode === 'now'
                      ? 'Disparar Agora'
                      : 'Agendar na Linha do Tempo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk JSON Sequence Import Modal */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBulkOpen(false);
          }}
        >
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

      <ScheduleTimerModal
        open={Boolean(timerItem)}
        campaign={campaign}
        item={timerItem}
        onClose={() => setTimerItem(null)}
        onSaved={onUpdated}
        onFeedback={onFeedback}
        onDuplicate={(item) => void handleScheduleAction(item.id, 'duplicate_day')}
        onDelete={(item) => void handleScheduleAction(item.id, 'delete')}
      />

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmar'}
        variant={confirmState?.variant || 'danger'}
        loading={confirmBusy}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.action();
          } finally {
            setConfirmBusy(false);
            setConfirmState(null);
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}

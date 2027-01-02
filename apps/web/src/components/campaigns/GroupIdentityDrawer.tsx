'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Eye,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  Play,
  RotateCcw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { MediaUploadField } from './MediaUploadField';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { WhatsAppPreview } from './WhatsAppPreview';
import type { CampaignDetail, IdentityPreset, ScheduleItem } from './types';

interface GroupIdentityDrawerProps {
  open: boolean;
  canvasOnly?: boolean;
  campaign: CampaignDetail;
  initialSelectedGroupIds?: string[];
  initialPhaseTag?: string;
  editingSchedule?: ScheduleItem | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

interface QuickPhaseTemplate {
  id: string;
  label: string;
  phaseTag: string;
  title: string;
  nameTemplate: string;
  groupAccess: 'keep' | 'open' | 'close';
  description: string;
  followUpText: string;
}

function buildQuickPhases(campaignName: string): QuickPhaseTemplate[] {
  const cleanCamp = (campaignName.trim() || 'Grupo VIP').slice(0, 68);
  return [
    {
      id: 'aula1',
      label: '📅 Aula 1',
      phaseTag: 'aula_20h',
      title: 'Virada: Aula 1 às 20h',
      nameTemplate: `📅 AULA 1 ÀS 20H | ${cleanCamp}`,
      groupAccess: 'close',
      description: `Hoje às 20h teremos nossa Aula 1 oficial de ${campaignName}. Ative as notificações para receber o link em primeira mão.`,
      followUpText: '*É hoje!* Nossa Aula 1 começa pontualmente às 20h. Fique de olho aqui no grupo porque vamos soltar o link logo antes de entrar no ar.',
    },
    {
      id: 'live',
      label: '🔴 AO VIVO',
      phaseTag: 'ao_vivo',
      title: 'Virada: AO VIVO AGORA',
      nameTemplate: `🔴 AO VIVO | ${cleanCamp}`,
      groupAccess: 'close',
      description: `ESTAMOS AO VIVO! Clique no link enviado aqui no grupo para entrar agora na transmissão de ${campaignName}.`,
      followUpText: '🔴 *ESTAMOS AO VIVO AGORA!*\n\nCorra para assistir enquanto a aula está no ar.',
    },
    {
      id: 'cart_open',
      label: '🟢 Carrinho',
      phaseTag: 'carrinho_aberto',
      title: 'Virada: Carrinho Aberto',
      nameTemplate: `🟢 CARRINHO ABERTO | ${cleanCamp}`,
      groupAccess: 'open',
      description: `Inscrições ABERTAS para ${campaignName}! Garanta sua vaga com as condições especiais diretamente no link oficial deste grupo.`,
      followUpText: '🟢 *INSCRIÇÕES ABERTAS!*\n\nO grupo foi liberado para dúvidas rápidas. Nossa equipe está online para ajudar você a garantir sua vaga.',
    },
    {
      id: 'last_hours',
      label: '⏳ Últimas horas',
      phaseTag: 'ultimas_horas',
      title: 'Virada: Últimas Horas',
      nameTemplate: `⏳ ÚLTIMAS HORAS | ${cleanCamp}`,
      groupAccess: 'keep',
      description: `Últimas horas para garantir sua inscrição em ${campaignName} com a condição de lançamento. Depois disso, o link sai do ar.`,
      followUpText: '⏳ *Reta final!* Restam poucas horas antes do encerramento das inscrições.',
    },
    {
      id: 'closed',
      label: '🔒 Encerrado',
      phaseTag: 'encerrado',
      title: 'Virada: Inscrições Encerradas',
      nameTemplate: `🔒 ENCERRADO | ${cleanCamp}`,
      groupAccess: 'close',
      description: `As inscrições para esta turma de ${campaignName} foram encerradas. Obrigado por participar!`,
      followUpText: '🔒 *Inscrições encerradas.* Obrigado a todos que participaram desta edição! Em breve avisaremos sobre novidades.',
    },
  ];
}

function formatPreviewGroupName(
  template: string,
  sampleGroupName: string,
  sortOrder: number,
  campaignName: string,
): string {
  const raw = template.trim();
  const padded = String(sortOrder > 0 ? sortOrder : 1).padStart(2, '0');
  if (!raw) return `${campaignName} #${padded}`.slice(0, 100);
  const hasExplicit = /\{\{\s*(numero|nome_atual|grupo)\s*\}\}/i.test(raw);
  const baseCurrent = sampleGroupName.replace(/\s*#\d+\s*$/, '').trim() || campaignName;
  const rendered = raw
    .replace(/\{\{\s*numero\s*\}\}/gi, `#${padded}`)
    .replace(/#+#/g, '#')
    .replace(/\{\{\s*(nome_atual|grupo)\s*\}\}/gi, `${baseCurrent} #${padded}`)
    .replace(/\{\{\s*campanha\s*\}\}/gi, campaignName)
    .replace(/\s+/g, ' ')
    .trim();
  const withNum = hasExplicit || /#\d{2}\b/.test(rendered) ? rendered : `${rendered} #${padded}`;
  return withNum.slice(0, 100);
}

function toLocalDatetimeInput(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GroupIdentityDrawer({
  open,
  canvasOnly = false,
  campaign,
  initialSelectedGroupIds,
  initialPhaseTag,
  editingSchedule,
  onClose,
  onSaved,
  onFeedback,
}: GroupIdentityDrawerProps) {
  const [title, setTitle] = useState('');
  const [phaseTag, setPhaseTag] = useState('');

  // Checkable bundle fields
  const [changeName, setChangeName] = useState(true);
  const [nameTemplate, setNameTemplate] = useState('');
  const [changePhoto, setChangePhoto] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [changeDesc, setChangeDesc] = useState(false);
  const [description, setDescription] = useState('');
  const [groupAccess, setGroupAccess] = useState<'keep' | 'open' | 'close'>('keep');
  const [sendFollowUp, setSendFollowUp] = useState(false);
  const [followUpText, setFollowUpText] = useState('');

  // Targets & Timing
  const [targetAll, setTargetAll] = useState(true);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [speed, setSpeed] = useState<'safe' | 'normal' | 'fast'>('normal');
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('schedule');
  const [scheduledFor, setScheduledFor] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays'>('none');
  const [hasExpiresAt, setHasExpiresAt] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');

  // Presets CRUD
  const [presetLabel, setPresetLabel] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quickActionBusy, setQuickActionBusy] = useState<'duplicate' | 'retry' | null>(null);
  const [canvasPreview, setCanvasPreview] = useState(false);
  const [canvasAdvancedOpen, setCanvasAdvancedOpen] = useState(false);

  const savedPresets: IdentityPreset[] = Array.isArray(campaign.identityPresets)
    ? campaign.identityPresets
    : [];
  const quickPhases = buildQuickPhases(campaign.name);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setCanvasPreview(false);
    setCanvasAdvancedOpen(false);

    if (editingSchedule) {
      const p = editingSchedule.payload || {};
      const mk = p.metaKind || 'bundle';
      const hasName = Boolean(p.nameTemplate || p.namePrefix || mk === 'rename');
      const hasPhoto = Boolean(p.photoUrl || mk === 'photo');
      const hasDesc = Boolean(p.description || mk === 'description');
      setTitle(p.title || '');
      setPhaseTag(p.phaseTag || '');
      setChangeName(hasName);
      setNameTemplate(p.nameTemplate || p.namePrefix || '');
      setChangePhoto(hasPhoto);
      setPhotoUrl(p.photoUrl || '');
      setChangeDesc(hasDesc);
      setDescription(p.description || '');
      setGroupAccess(p.groupAccess || 'keep');
      setSendFollowUp(Boolean(p.followUpText));
      setFollowUpText(p.followUpText || '');
      const ids = p.targetGroupIds || [];
      setTargetAll(ids.length === 0);
      setSelectedGroupIds(ids);
      setSpeed(p.speed || 'normal');
      setSendMode('schedule');
      setScheduledFor(toLocalDatetimeInput(editingSchedule.scheduledFor));
      setRecurrenceRule(
        editingSchedule.recurrenceRule === 'daily' || editingSchedule.recurrenceRule === 'weekdays'
          ? editingSchedule.recurrenceRule
          : 'none',
      );
      if (p.expiresAt && !Number.isNaN(new Date(p.expiresAt).getTime())) {
        setHasExpiresAt(true);
        setExpiresAt(toLocalDatetimeInput(p.expiresAt));
      } else {
        setHasExpiresAt(false);
        setExpiresAt('');
      }
      return;
    }

    const preIds = initialSelectedGroupIds || [];
    setTargetAll(preIds.length === 0);
    setSelectedGroupIds(preIds);
    setSendMode(preIds.length > 0 ? 'now' : 'schedule');
    setSpeed('normal');
    setScheduledFor(toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000)));
    setRecurrenceRule('none');
    setHasExpiresAt(false);
    setExpiresAt('');

    if (initialPhaseTag) {
      const tpl = quickPhases.find((t) => t.phaseTag === initialPhaseTag);
      if (tpl) {
        applyQuickPhase(tpl);
        return;
      }
    }

    setTitle('');
    setPhaseTag('');
    if (canvasOnly) {
      setChangeName(false);
      setNameTemplate('');
    } else {
      setChangeName(true);
      setNameTemplate(`🔴 AO VIVO | ${(campaign.name.trim() || 'Grupo VIP').slice(0, 68)}`);
    }
    setChangePhoto(false);
    setPhotoUrl('');
    setChangeDesc(false);
    setDescription('');
    setGroupAccess('keep');
    setSendFollowUp(false);
    setFollowUpText('');
  }, [open, canvasOnly, editingSchedule, initialPhaseTag, initialSelectedGroupIds, campaign.name]);

  if (!open) return null;

  function applyQuickPhase(tpl: QuickPhaseTemplate) {
    setTitle(tpl.title);
    setPhaseTag(tpl.phaseTag);
    setChangeName(true);
    setNameTemplate(tpl.nameTemplate);
    setChangeDesc(true);
    setDescription(tpl.description);
    setGroupAccess(tpl.groupAccess);
    setSendFollowUp(false);
    setFollowUpText(tpl.followUpText);
  }

  function applySavedPreset(preset: IdentityPreset) {
    setTitle(`Virada: ${preset.label}`);
    setPhaseTag(preset.phaseTag || '');
    setChangeName(Boolean(preset.nameTemplate));
    setNameTemplate(preset.nameTemplate || '');
    setChangePhoto(Boolean(preset.photoUrl));
    setPhotoUrl(preset.photoUrl || '');
    setChangeDesc(Boolean(preset.description));
    setDescription(preset.description || '');
    setGroupAccess(preset.groupAccess || 'keep');
    setSendFollowUp(Boolean(preset.followUpText));
    setFollowUpText(preset.followUpText || '');
  }

  async function handleSavePreset() {
    const label = presetLabel.trim();
    if (!label) {
      onFeedback({ type: 'err', text: 'Digite um nome para salvar o modelo de fase.' });
      return;
    }
    const nextPreset: IdentityPreset = {
      id: `preset_${Date.now()}`,
      label,
      phaseTag: phaseTag || undefined,
      nameTemplate: changeName && nameTemplate.trim() ? nameTemplate.trim() : undefined,
      photoUrl: changePhoto && photoUrl.trim() ? photoUrl.trim() : undefined,
      description: changeDesc && description.trim() ? description.trim() : undefined,
      groupAccess,
      followUpText: sendFollowUp && followUpText.trim() ? followUpText.trim() : undefined,
    };

    setSavingPreset(true);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          identityPresets: [...savedPresets, nextPreset],
        }),
      });
      setPresetLabel('');
      onFeedback({ type: 'ok', text: `Modelo "${label}" salvo para reutilizar nas próximas fases.` });
      await onSaved();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar modelo.',
      });
    } finally {
      setSavingPreset(false);
    }
  }

  async function handleDeletePreset(presetId: string) {
    try {
      await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          identityPresets: savedPresets.filter((p) => p.id !== presetId),
        }),
      });
      await onSaved();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao remover modelo.',
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canvasOnly && campaign.groups.length === 0) {
      onFeedback({ type: 'err', text: 'Adicione pelo menos 1 grupo antes de programar a virada.' });
      return;
    }
    if (campaign.groups.length > 0 && !targetAll && selectedGroupIds.length === 0) {
      onFeedback({ type: 'err', text: 'Selecione pelo menos 1 grupo de destino.' });
      return;
    }

    const hasAnyField =
      (changeName && nameTemplate.trim()) ||
      (changePhoto && photoUrl.trim()) ||
      (changeDesc && description.trim()) ||
      groupAccess !== 'keep' ||
      (sendFollowUp && followUpText.trim());

    if (!hasAnyField) {
      onFeedback({
        type: 'err',
        text: 'Marque e preencha pelo menos uma alteração (título, capa, descrição, permissão ou aviso).',
      });
      return;
    }
    if (!canvasOnly && (sendMode === 'schedule' || editingSchedule)) {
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
          onFeedback({ type: 'err', text: 'A data limite deve ser posterior ao horário agendado.' });
          return;
        }
      }
    }

    const basePayload = {
      title: title.trim() || 'Virada de Fase nos Grupos',
      phaseTag: phaseTag || undefined,
      metaKind: 'bundle' as const,
      nameTemplate: changeName && nameTemplate.trim() ? nameTemplate.trim() : undefined,
      photoUrl: changePhoto && photoUrl.trim() ? photoUrl.trim() : undefined,
      description: changeDesc && description.trim() ? description.trim() : undefined,
      groupAccess,
      followUpText: sendFollowUp && followUpText.trim() ? followUpText.trim() : undefined,
      targetGroupIds: targetAll ? undefined : selectedGroupIds,
      speed,
    };
    const payload =
      canvasOnly && editingSchedule
        ? {
            ...basePayload,
            ...(editingSchedule.payload?.standaloneAction ? { standaloneAction: true } : {}),
            ...(editingSchedule.payload?.disconnected !== undefined
              ? { disconnected: editingSchedule.payload.disconnected }
              : {}),
            ...(editingSchedule.payload?.targetFilter
              ? { targetFilter: editingSchedule.payload.targetFilter }
              : {}),
          }
        : {
            ...basePayload,
            ...(canvasOnly
              ? {
                  standaloneAction: true,
                  disconnected: true,
                  targetFilter: 'paused' as const,
                }
              : {}),
            expiresAt:
              (sendMode === 'schedule' || editingSchedule) && hasExpiresAt && expiresAt
                ? new Date(expiresAt).toISOString()
                : null,
          };

    setSubmitting(true);
    try {
      if (editingSchedule) {
        await apiFetch(`/api/schedules/${editingSchedule.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            actionType: 'update_meta',
            ...(canvasOnly
              ? {}
              : {
                  scheduledFor: new Date(scheduledFor).toISOString(),
                  recurrenceRule,
                }),
            payload,
          }),
        });
        onFeedback({ type: 'ok', text: 'Virada de fase atualizada no cronograma!' });
      } else {
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            campaignId: campaign.id,
            actionType: 'update_meta',
            sendNow: canvasOnly ? false : sendMode === 'now',
            scheduledFor:
              !canvasOnly && sendMode === 'now'
                ? undefined
                : new Date(scheduledFor).toISOString(),
            recurrenceRule: !canvasOnly && sendMode === 'now' ? 'none' : recurrenceRule,
            payload,
          }),
        });
        onFeedback({
          type: 'ok',
          text:
            !canvasOnly && sendMode === 'now'
              ? 'Identidade dos grupos enviada para atualização agora! Acompanhe o relatório na Linha do Tempo.'
              : canvasOnly
                ? 'Edição de grupos salva! Arraste um ícone Horário e conecte para agendar.'
                : 'Virada de fase agendada na Linha do Tempo!',
        });
      }
      await onSaved();
      onClose();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar virada de fase.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickAction(op: 'duplicate' | 'retry') {
    if (!editingSchedule) return;
    setQuickActionBusy(op);
    try {
      if (op === 'duplicate') {
        if (canvasOnly) {
          await apiFetch(`/api/schedules/${editingSchedule.id}/duplicate`, {
            method: 'POST',
            body: JSON.stringify({ offsetDays: 0, keepPaused: true }),
          });
          onFeedback({
            type: 'ok',
            text: 'Edição de grupos duplicada ao lado! Conecte a um Horário para agendar.',
          });
        } else {
          await apiFetch(`/api/schedules/${editingSchedule.id}/duplicate`, {
            method: 'POST',
            body: JSON.stringify({ offsetDays: 1 }),
          });
          onFeedback({
            type: 'ok',
            text: 'Cópia da virada criada para +1 dia (sem disparar agora).',
          });
        }
      } else {
        await apiFetch(`/api/schedules/${editingSchedule.id}/retry`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        onFeedback({ type: 'ok', text: 'Reexecução dos grupos que falharam iniciada!' });
      }
      await onSaved();
      onClose();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao executar ação rápida.',
      });
    } finally {
      setQuickActionBusy(null);
    }
  }

  const canRetryFailed = Boolean(
    editingSchedule &&
      (editingSchedule.status === 'failed' || editingSchedule.payload?.executionReport?.partial),
  );

  const sampleGroup =
    (!targetAll && campaign.groups.find((g) => selectedGroupIds.includes(g.id))) ||
    campaign.groups[0] || {
      name: `${campaign.name} #01`,
      sortOrder: 1,
    };

  if (canvasOnly) {
    const hasAnyField = Boolean(
      (changeName && nameTemplate.trim()) ||
        (changePhoto && photoUrl.trim()) ||
        (changeDesc && description.trim()) ||
        groupAccess !== 'keep' ||
        (sendFollowUp && followUpText.trim()),
    );
    const activeAdvCount =
      (sendFollowUp && followUpText.trim() ? 1 : 0) +
      (!targetAll ? 1 : 0) +
      (title.trim() ? 1 : 0);
    const livePreviewName = formatPreviewGroupName(
      nameTemplate,
      sampleGroup.name,
      sampleGroup.sortOrder,
      campaign.name,
    );

    const toggleRow = (checked: boolean, onToggle: () => void, label: string, hint: string) => (
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p className="text-xs font-semibold text-zinc-100">{label}</p>
          <p className="text-[11px] text-zinc-500">{hint}</p>
        </div>
        <span
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
            checked
              ? 'border-emerald-500/60 bg-emerald-500'
              : 'border-zinc-700 bg-zinc-800'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
              checked ? 'translate-x-4' : 'translate-x-0.5'
            }`}
          />
        </span>
      </button>
    );

    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="flex max-h-[90vh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141417] shadow-2xl">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#111114] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-zinc-100">Editar grupos</h2>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCanvasPreview((v) => !v)}
                aria-label={canvasPreview ? 'Editar' : 'Prévia'}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  canvasPreview
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{canvasPreview ? 'Editar' : 'Prévia'}</span>
              </button>
              {editingSchedule && (
                <>
                  <button
                    type="button"
                    disabled={quickActionBusy !== null}
                    onClick={() => void handleQuickAction('duplicate')}
                    title="Duplicar este bloco ao lado"
                    aria-label="Duplicar"
                    className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  {canRetryFailed && (
                    <button
                      type="button"
                      disabled={quickActionBusy !== null}
                      onClick={() => void handleQuickAction('retry')}
                      title="Reexecutar apenas os grupos que falharam"
                      aria-label="Reexecutar falhos"
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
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
            id="group-identity-form"
            onSubmit={handleSubmit}
            className="min-h-0 flex-1 overflow-y-auto p-5"
          >
            {canvasPreview ? (
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Prévia no WhatsApp
                </p>
                <WhatsAppPreview
                  actionType="update_meta"
                  metaKind="bundle"
                  groupName={sampleGroup.name}
                  groupSortOrder={sampleGroup.sortOrder}
                  campaignName={campaign.name}
                  nameTemplate={changeName ? nameTemplate : ''}
                  photoUrl={changePhoto ? photoUrl : ''}
                  description={changeDesc ? description : ''}
                  groupAccess={groupAccess}
                  followUpText={sendFollowUp ? followUpText : ''}
                />
              </div>
            ) : (
              <div className="space-y-3">
                {/* 1-click quick-fill bar (fases rápidas + modelos salvos) */}
                <div className="rounded-xl border border-zinc-800/80 bg-[#111114] px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-0.5 text-[10.5px] font-medium text-zinc-400">
                      Preencher rápido:
                    </span>
                    {quickPhases.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyQuickPhase(tpl)}
                        className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition ${
                          phaseTag === tpl.phaseTag && changeName
                            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                  {savedPresets.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-zinc-800/60 pt-2">
                      <span className="mr-0.5 text-[10.5px] font-medium text-zinc-400">
                        Modelos salvos:
                      </span>
                      {savedPresets.map((preset) => (
                        <div
                          key={preset.id}
                          className="inline-flex items-center overflow-hidden rounded-lg border border-sky-500/30 bg-sky-500/10 text-[10.5px]"
                        >
                          <button
                            type="button"
                            onClick={() => applySavedPreset(preset)}
                            className="px-2 py-0.5 font-medium text-sky-300 hover:bg-sky-500/15"
                          >
                            {preset.label}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePreset(preset.id)}
                            title="Remover modelo"
                            className="border-l border-sky-500/20 px-1.5 py-0.5 text-sky-300/70 hover:bg-rose-500/20 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                  {toggleRow(
                    changePhoto,
                    () => setChangePhoto((v) => !v),
                    'Alterar foto de capa',
                    'Troca a imagem dos grupos selecionados.',
                  )}
                  {changePhoto && (
                    <div className="mt-3">
                      <MediaUploadField
                        kind="image"
                        label="Nova capa (1:1 recomendada)"
                        value={photoUrl}
                        onChange={(url) => setPhotoUrl(url)}
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                  {toggleRow(
                    changeName,
                    () => setChangeName((v) => !v),
                    'Alterar nome do grupo',
                    'Atualiza o título mantendo #01, #02...',
                  )}
                  {changeName && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between text-[10.5px] text-zinc-500">
                        <span>Novo nome</span>
                        <span
                          className={`font-mono tabular-nums ${
                            nameTemplate.length >= 100
                              ? 'font-semibold text-rose-400'
                              : nameTemplate.length >= 85
                                ? 'text-amber-400'
                                : 'text-zinc-500'
                          }`}
                        >
                          {nameTemplate.length}/100
                        </span>
                      </div>
                      <input
                        type="text"
                        maxLength={100}
                        value={nameTemplate}
                        onChange={(e) => setNameTemplate(e.target.value)}
                        placeholder="Ex: Aula 1 às 20h"
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { token: '{{numero}}', label: '+ Número' },
                          { token: '{{nome_atual}}', label: '+ Nome atual' },
                          { token: '{{campanha}}', label: '+ Campanha' },
                        ].map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            onClick={() =>
                              setNameTemplate((prev) =>
                                `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${v.token}`.slice(
                                  0,
                                  100,
                                ),
                              )
                            }
                            className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10.5px] text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                          >
                            {v.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-2.5 py-1.5 text-[11px]">
                        <span className="shrink-0 text-zinc-500">Como vai ficar:</span>
                        <span className="truncate font-medium text-emerald-300">
                          {livePreviewName}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-zinc-500">
                        O sufixo #01, #02... é preservado automaticamente ao renomear.
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                  {toggleRow(
                    changeDesc,
                    () => setChangeDesc((v) => !v),
                    'Alterar descrição',
                    'Atualiza o texto fixo e o link na bio.',
                  )}
                  {changeDesc && (
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Nova descrição com horário da aula, regras ou link..."
                      className="mt-3 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                  )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                  <div className="mb-2">
                    <p className="text-xs font-semibold text-zinc-100">Permissão de envio</p>
                    <p className="text-[11px] text-zinc-500">
                      Controle quem pode mandar mensagens nos grupos.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    {(
                      [
                        { id: 'keep', label: 'Manter atual' },
                        { id: 'open', label: 'Abrir grupo' },
                        { id: 'close', label: 'Só admins' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGroupAccess(opt.id)}
                        className={`rounded-lg border px-2 py-1.5 font-medium transition ${
                          groupAccess === opt.id
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-zinc-800/90 bg-[#111114]">
                  <button
                    type="button"
                    onClick={() => setCanvasAdvancedOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-900/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <span>Configurações avançadas</span>
                      {!canvasAdvancedOpen && activeAdvCount > 0 && (
                        <span className="rounded-full border border-zinc-700/80 bg-zinc-950 px-2 py-0.5 text-[10px] font-normal text-zinc-400">
                          {activeAdvCount} ativo{activeAdvCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-zinc-400 transition-transform ${
                        canvasAdvancedOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {canvasAdvancedOpen && (
                    <div className="space-y-4 border-t border-zinc-800/80 p-3.5">
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">
                          Nome interno (opcional)
                        </label>
                        <input
                          type="text"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="Ex: Virada Aula 1"
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-200">
                          <span>Enviar aviso automático após atualizar</span>
                          <input
                            type="checkbox"
                            checked={sendFollowUp}
                            onChange={(e) => setSendFollowUp(e.target.checked)}
                            className="h-4 w-4 accent-emerald-500"
                          />
                        </label>
                        {sendFollowUp && (
                          <textarea
                            rows={2}
                            value={followUpText}
                            onChange={(e) => setFollowUpText(e.target.value)}
                            placeholder="Mensagem enviada após atualizar os grupos..."
                            className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                          />
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-zinc-400">Grupos alvo</span>
                          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setTargetAll(true)}
                              className={`rounded-md px-2 py-0.5 ${targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                            >
                              Todos ({campaign.groups.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setTargetAll(false)}
                              className={`rounded-md px-2 py-0.5 ${!targetAll ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'}`}
                            >
                              Escolher ({selectedGroupIds.length})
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
                            onChange={(val) => setSpeed(val as 'safe' | 'normal' | 'fast')}
                            options={[
                              { value: 'safe', label: 'Segura (4s–6,5s)' },
                              { value: 'normal', label: 'Equilibrada (2s–3,5s)' },
                              { value: 'fast', label: 'Rápida (1s–1,8s)' },
                            ]}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 border-t border-zinc-800/70 pt-3">
                        <input
                          type="text"
                          value={presetLabel}
                          onChange={(e) => setPresetLabel(e.target.value)}
                          placeholder="Salvar como modelo..."
                          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/50 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingPreset}
                          onClick={() => void handleSavePreset()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                          Salvar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </form>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
            <span className="text-[11px] text-zinc-500">
              {!hasAnyField ? 'Ative pelo menos 1 alteração acima' : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="group-identity-form"
                disabled={submitting || !hasAnyField}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-45"
              >
                {submitting ? 'Salvando...' : editingSchedule ? 'Salvar alterações' : 'Salvar no fluxo'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden border-l border-zinc-800 bg-[#0d0d10] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#111114] px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Layers className="h-4 w-4 text-emerald-400" />
              {editingSchedule ? 'Editar Virada de Fase' : 'Identidade & Virada de Fase'}
            </h2>
            <p className="truncate text-[11px] text-zinc-400">
              Troque capa, título, descrição, permissão e envie aviso opcional tudo de uma vez nos grupos selecionados.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {editingSchedule && (
              <>
                <button
                  type="button"
                  disabled={quickActionBusy !== null}
                  onClick={() => void handleQuickAction('duplicate')}
                  title="Duplicar para +1 dia (sem disparar agora)"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {quickActionBusy === 'duplicate' ? 'Duplicando...' : 'Duplicar'}
                  </span>
                </button>
                {canRetryFailed && (
                  <button
                    type="button"
                    disabled={quickActionBusy !== null}
                    onClick={() => void handleQuickAction('retry')}
                    title="Reexecutar apenas os grupos que falharam"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {quickActionBusy === 'retry' ? 'Reexecutando...' : 'Reexecutar falhos'}
                    </span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="shrink-0 rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <form id="group-identity-form" onSubmit={handleSubmit} className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left Editor */}
          <div className="min-w-0 space-y-5 p-5 lg:col-span-7 lg:overflow-y-auto">
            {/* Quick Phase Pills */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Fases rápidas do lançamento
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickPhases.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyQuickPhase(tpl)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      phaseTag === tpl.phaseTag
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Saved Presets */}
            {savedPresets.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Seus modelos salvos
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {savedPresets.map((preset) => (
                    <div
                      key={preset.id}
                      className="inline-flex items-center overflow-hidden rounded-lg border border-sky-500/30 bg-sky-500/10 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedPreset(preset)}
                        className="px-2.5 py-1 font-medium text-sky-300 hover:bg-sky-500/15"
                      >
                        {preset.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePreset(preset.id)}
                        title="Remover modelo"
                        className="border-l border-sky-500/20 px-1.5 py-1 text-sky-300/70 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Internal Title */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Nome interno na Linha do Tempo
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Virada Aula 1 AO VIVO"
                className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            {/* Combinable Bundle Fields */}
            <div className="space-y-3">
              {/* Name */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-zinc-100">
                  <span>Alterar Título dos Grupos</span>
                  <input
                    type="checkbox"
                    checked={changeName}
                    onChange={(e) => setChangeName(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                {changeName && (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="text-zinc-500">Modelo do título</span>
                      <span
                        className={`font-mono tabular-nums ${
                          nameTemplate.length >= 100
                            ? 'font-semibold text-rose-400'
                            : nameTemplate.length >= 85
                              ? 'font-medium text-amber-400'
                              : 'text-zinc-500'
                        }`}
                      >
                        {nameTemplate.length}/100
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={100}
                      value={nameTemplate}
                      onChange={(e) => setNameTemplate(e.target.value)}
                      placeholder="Ex: 🔴 AO VIVO | {{campanha}} #{{numero}}"
                      className={`w-full rounded-lg border bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:outline-none ${
                        nameTemplate.length >= 100
                          ? 'border-rose-500/60 focus:border-rose-500'
                          : nameTemplate.length >= 85
                            ? 'border-amber-500/50 focus:border-amber-500'
                            : 'border-zinc-800 focus:border-emerald-500/60'
                      }`}
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { token: '{{numero}}', label: '#01 real do grupo' },
                        { token: '{{nome_atual}}', label: 'Nome atual' },
                        { token: '{{campanha}}', label: 'Campanha' },
                      ].map((v) => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() =>
                            setNameTemplate((prev) =>
                              `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${v.token}`.slice(0, 100),
                            )
                          }
                          className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-sky-400 hover:bg-zinc-900"
                        >
                          + {v.token} <span className="font-sans text-zinc-500">({v.label})</span>
                        </button>
                      ))}
                    </div>
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-200/90">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>
                        O sufixo <strong className="font-semibold text-amber-100">#01, #02...</strong> é preservado automaticamente ao renomear grupos (use <code className="rounded bg-zinc-950/60 px-1 font-mono text-amber-300">{'{{numero}}'}</code> se quiser posicionar em outro lugar).
                      </span>
                    </div>
                    {nameTemplate.length >= 90 && (
                      <p className="text-[10px] text-amber-400">
                        Atenção: o WhatsApp limita o nome do grupo a 100 caracteres (incluindo o sufixo #01/#02).
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Photo */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-zinc-100">
                  <span className="inline-flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
                    Alterar Foto de Capa
                  </span>
                  <input
                    type="checkbox"
                    checked={changePhoto}
                    onChange={(e) => setChangePhoto(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                {changePhoto && (
                  <div className="mt-2.5">
                    <MediaUploadField
                      kind="image"
                      label="Capa da fase (quadrada 1:1 recomendada)"
                      value={photoUrl}
                      onChange={(url) => setPhotoUrl(url)}
                    />
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-zinc-100">
                  <span>Alterar Descrição</span>
                  <input
                    type="checkbox"
                    checked={changeDesc}
                    onChange={(e) => setChangeDesc(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                {changeDesc && (
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Nova descrição com horário da aula, regras ou link oficial..."
                    className="mt-2.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                )}
              </div>

              {/* Group Access */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <p className="mb-2 text-xs font-semibold text-zinc-100">Permissão de envio no grupo</p>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  {(
                    [
                      { id: 'keep', label: 'Manter atual', icon: Check },
                      { id: 'open', label: 'Abrir grupo', icon: Unlock },
                      { id: 'close', label: 'Fechar (admins)', icon: Lock },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGroupAccess(opt.id)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 font-medium transition ${
                          groupAccess === opt.id
                            ? opt.id === 'open'
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                              : opt.id === 'close'
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                                : 'border-zinc-600 bg-zinc-800 text-zinc-100'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Follow-up message */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-zinc-100">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
                    Enviar aviso automático após atualizar
                    {followUpText.trim() && (
                      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        Texto pronto
                      </span>
                    )}
                  </span>
                  <input
                    type="checkbox"
                    checked={sendFollowUp}
                    onChange={(e) => setSendFollowUp(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
                {sendFollowUp && (
                  <textarea
                    rows={3}
                    value={followUpText}
                    onChange={(e) => setFollowUpText(e.target.value)}
                    placeholder="Ex: 🔴 Estamos ao vivo agora! Confira o link no {{grupo}}."
                    className="mt-2.5 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                )}
              </div>
            </div>

            {/* Save as Preset */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-zinc-800 bg-[#111114]/60 p-3">
              <input
                type="text"
                value={presetLabel}
                onChange={(e) => setPresetLabel(e.target.value)}
                placeholder="Nome para salvar como modelo (ex: Fase CPL 2)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/50 focus:outline-none"
              />
              <button
                type="button"
                disabled={savingPreset}
                onClick={() => void handleSavePreset()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                {savingPreset ? 'Salvando...' : 'Salvar modelo'}
              </button>
            </div>

            {/* Targets & Timing */}
            <div className="space-y-3 border-t border-zinc-800/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-zinc-200">Grupos alvo</p>
                <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTargetAll(true)}
                    className={`rounded-md px-2.5 py-1 ${targetAll ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'}`}
                  >
                    Todos ({campaign.groups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetAll(false)}
                    className={`rounded-md px-2.5 py-1 ${!targetAll ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'}`}
                  >
                    Selecionados ({selectedGroupIds.length})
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
                        <span className="truncate">
                          #{String(g.sortOrder).padStart(2, '0')} · {g.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {canvasOnly ? (
                <div className="flex flex-col gap-3 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[11px] leading-relaxed text-zinc-300">
                    <strong className="text-sky-300">Horário separado:</strong>{' '}
                    {editingSchedule
                      ? 'data, hora, repetição e limite ficam no ícone Horário ao lado.'
                      : 'salve a edição de grupos aqui; depois arraste um ícone Horário e conecte para agendar.'}
                  </p>
                  <div className="w-full shrink-0 sm:w-44">
                    <label className="mb-1 block text-[10px] text-zinc-400">Ritmo de envio</label>
                    <ObsidianSelect
                      compact
                      ariaLabel="Ritmo de envio"
                      value={speed}
                      onChange={(val) => setSpeed(val as 'safe' | 'normal' | 'fast')}
                      options={[
                        { value: 'safe', label: 'Segura (4s–6,5s)' },
                        { value: 'normal', label: 'Equilibrada (2s–3,5s)' },
                        { value: 'fast', label: 'Rápida (1s–1,8s)' },
                      ]}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Execução</label>
                      <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
                        <button
                          type="button"
                          disabled={Boolean(editingSchedule)}
                          onClick={() => setSendMode('schedule')}
                          className={`flex-1 rounded-md px-2 py-1.5 ${sendMode === 'schedule' ? 'bg-zinc-800 font-medium text-zinc-100' : 'text-zinc-400'}`}
                        >
                          Agendar
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(editingSchedule)}
                          onClick={() => setSendMode('now')}
                          className={`flex-1 rounded-md px-2 py-1.5 ${sendMode === 'now' ? 'bg-emerald-500/20 font-medium text-emerald-300' : 'text-zinc-400'}`}
                        >
                          Agora
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">Ritmo de envio</label>
                      <ObsidianSelect
                        ariaLabel="Ritmo de envio"
                        value={speed}
                        onChange={(val) => setSpeed(val as 'safe' | 'normal' | 'fast')}
                        options={[
                          { value: 'safe', label: 'Segura (4s–6,5s)' },
                          { value: 'normal', label: 'Equilibrada (2s–3,5s)' },
                          { value: 'fast', label: 'Rápida (1s–1,8s)' },
                        ]}
                      />
                    </div>

                    {sendMode === 'schedule' && (
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Repetição</label>
                        <ObsidianSelect
                          ariaLabel="Repetição"
                          value={recurrenceRule}
                          onChange={(val) => setRecurrenceRule(val as 'none' | 'daily' | 'weekdays')}
                          options={[
                            { value: 'none', label: 'Uma vez' },
                            { value: 'daily', label: 'Todo dia' },
                            { value: 'weekdays', label: 'Seg a Sex' },
                          ]}
                        />
                      </div>
                    )}
                  </div>

                  {(sendMode === 'schedule' || editingSchedule) && (
                    <div className="space-y-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-400">Data e hora da virada</label>
                        <input
                          type="datetime-local"
                          required
                          value={scheduledFor}
                          onChange={(e) => setScheduledFor(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        />
                      </div>

                      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3">
                        <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-zinc-200">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <Clock className="h-3.5 w-3.5 text-amber-400" />
                            Data e hora limite (expiração)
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
                              Se atrasar além deste horário, a virada é marcada como expirada em vez de rodar fora de hora.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Right Live Preview */}
          <div className="min-w-0 space-y-4 border-t border-zinc-800/80 bg-[#09090b] p-5 lg:col-span-5 lg:border-l lg:border-t-0">
            <div className="sticky top-5 space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Prévia real no WhatsApp
              </p>
              <WhatsAppPreview
                actionType="update_meta"
                metaKind="bundle"
                groupName={sampleGroup.name}
                groupSortOrder={sampleGroup.sortOrder}
                campaignName={campaign.name}
                nameTemplate={changeName ? nameTemplate : ''}
                photoUrl={changePhoto ? photoUrl : ''}
                description={changeDesc ? description : ''}
                groupAccess={groupAccess}
                followUpText={sendFollowUp ? followUpText : ''}
              />
              <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-3 text-[11px] leading-relaxed text-zinc-400">
                Os grupos mantêm o nome normal enquanto enchem. A troca de identidade acontece apenas nos momentos que você definir na Linha do Tempo (ex: Aula 1, Ao Vivo, Carrinho Aberto).
              </div>
            </div>
          </div>
        </form>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <span className="text-[11px] text-zinc-400">
            Alvo: <strong className="text-zinc-200">{targetAll ? `Todos (${campaign.groups.length})` : `${selectedGroupIds.length} ${selectedGroupIds.length === 1 ? 'selecionado' : 'selecionados'}`}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="group-identity-form"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {!canvasOnly && sendMode === 'now' ? <Play className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
              {submitting
                ? 'Enviando...'
                : editingSchedule
                  ? 'Salvar Alterações'
                  : canvasOnly
                    ? 'Salvar no fluxo'
                    : sendMode === 'now'
                      ? 'Aplicar Agora'
                      : 'Agendar Virada'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

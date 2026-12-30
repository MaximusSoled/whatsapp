'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Trash2,
  Phone,
  Mail,
  Tag,
  Plus,
  X,
  GitBranch,
  MousePointerClick,
  MessageSquare,
  ShoppingCart,
  CheckCircle2,
  Users,
  StickyNote,
  Globe,
  Play,
  CreditCard,
  RotateCcw,
  ArrowRightLeft,
  ExternalLink,
  ClipboardList,
  Flame,
  Snowflake,
  Thermometer,
  Send,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatExecutionStatus, formatLeadEventType } from '@/lib/labels';
import { KANBAN_COLUMNS, resolveLeadStage } from '@/lib/lead-stage';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

interface LeadEventItem {
  id: string;
  eventType: string;
  title: string;
  source?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  url?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

interface PurchaseRecord {
  id: string;
  transactionId?: string;
  provider: string;
  providerLabel?: string;
  eventType: string;
  status: string;
  productName?: string;
  offerName?: string;
  amountCents?: number;
  amountFormatted?: string;
  paymentMethod?: string;
  installments?: number;
  coupon?: string;
  isSimulation?: boolean;
  updatedAt: string;
}

interface BroadcastHistoryItem {
  id: string;
  status: string;
  sentAt?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  broadcast?: { id: string; name: string } | null;
}

interface LeadDetail {
  id: string;
  phone: string;
  name?: string | null;
  email?: string | null;
  origin?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  referrer?: string | null;
  landingUrl?: string | null;
  ipAddress?: string | null;
  ltvCents: number;
  leadScore?: number;
  tags: string[];
  customFields?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  lastEventAt?: string | null;
  events: LeadEventItem[];
  broadcastItems?: BroadcastHistoryItem[];
  funnelExecutions: {
    id: string;
    status: string;
    createdAt: string;
    funnel: { id: string; name: string };
  }[];
}

interface FunnelOption {
  id: string;
  name: string;
}

function getPurchaseBadgeClass(eventType: string): string {
  switch (eventType) {
    case 'purchase_approved':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    case 'pix_pending':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
    case 'boleto_pending':
      return 'border-orange-500/30 bg-orange-500/10 text-orange-300';
    case 'abandoned_cart':
    case 'purchase_refunded':
      return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
    default:
      return 'border-zinc-700 bg-zinc-800 text-zinc-300';
  }
}

export default function LeadProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingLead, setDeletingLead] = useState(false);
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [funnels, setFunnels] = useState<FunnelOption[]>([]);
  const [selectedFunnelId, setSelectedFunnelId] = useState('');
  const [newTag, setNewTag] = useState('');
  const [noteText, setNoteText] = useState('');
  const [editingName, setEditingName] = useState('');
  const [showAllTracking, setShowAllTracking] = useState(false);
  const [editingEmail, setEditingEmail] = useState('');
  const [editingStage, setEditingStage] = useState('new');
  const [stageDirty, setStageDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const [loadError, setLoadError] = useState('');

  async function loadLead() {
    setLoadError('');
    try {
      const res = await apiFetch<{ lead: LeadDetail; availableFunnels: FunnelOption[] }>(
        `/api/leads/${id}`,
      );
      setLead(res.lead);
      setFunnels(res.availableFunnels || []);
      setEditingName(res.lead.name || '');
      setEditingEmail(res.lead.email || '');
      setEditingStage(resolveLeadStage(res.lead));
      setStageDirty(false);
      if (!selectedFunnelId && res.availableFunnels?.length) {
        setSelectedFunnelId(res.availableFunnels[0].id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Lead não encontrado ou erro ao carregar.');
    }
  }

  useEffect(() => {
    void loadLead();
  }, [id]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/api/leads/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editingName.trim() || null,
          email: editingEmail.trim() || null,
          ...(stageDirty ? { stage: editingStage } : {}),
        }),
      });
      setStageDirty(false);
      setMsg('Dados da ficha atualizados!');
      setTimeout(() => setMsg(''), 2500);
      await loadLead();
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao atualizar ficha.');
    }
  }

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !newTag.trim()) return;
    try {
      const nextTags = Array.from(new Set([...lead.tags, newTag.trim()]));
      await apiFetch(`/api/leads/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tags: nextTags }),
      });
      setNewTag('');
      await loadLead();
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao adicionar etiqueta.');
    }
  }

  async function handleRemoveTag(tagToRemove: string) {
    if (!lead) return;
    try {
      const nextTags = lead.tags.filter((t) => t !== tagToRemove);
      await apiFetch(`/api/leads/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tags: nextTags }),
      });
      await loadLead();
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao remover etiqueta.');
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim()) return;
    try {
      await apiFetch(`/api/leads/${id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text: noteText.trim() }),
      });
      setNoteText('');
      await loadLead();
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao salvar nota.');
    }
  }

  async function handleTriggerFunnel() {
    if (!selectedFunnelId) return;
    try {
      await apiFetch(`/api/leads/${id}/trigger-funnel`, {
        method: 'POST',
        body: JSON.stringify({ funnelId: selectedFunnelId }),
      });
      setMsg('Funil disparado para este lead!');
      setTimeout(() => setMsg(''), 2500);
      await loadLead();
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao disparar funil.');
    }
  }

  async function handleDeleteLead() {
    setDeletingLead(true);
    try {
      await apiFetch(`/api/leads/${id}`, { method: 'DELETE' });
      router.push('/leads');
    } catch (err) {
      setMsg(err instanceof Error ? `Erro: ${err.message}` : 'Erro ao excluir lead.');
      setConfirmDeleteOpen(false);
    } finally {
      setDeletingLead(false);
    }
  }

  const formatBRL = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  function getEventIcon(type: string) {
    switch (type) {
      case 'link_click':
      case 'page_view':
        return <MousePointerClick className="h-3.5 w-3.5 text-sky-400" />;
      case 'group_join':
      case 'group_leave':
        return <Users className="h-3.5 w-3.5 text-teal-400" />;
      case 'message_received':
        return <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />;
      case 'funnel_started':
      case 'funnel_completed':
        return <GitBranch className="h-3.5 w-3.5 text-amber-400" />;
      case 'stage_changed':
        return <ArrowRightLeft className="h-3.5 w-3.5 text-sky-400" />;
      case 'purchase_approved':
        return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />;
      case 'purchase_refunded':
      case 'subscription_canceled':
        return <RotateCcw className="h-3.5 w-3.5 text-rose-400" />;
      case 'survey_completed':
        return <ClipboardList className="h-3.5 w-3.5 text-emerald-400" />;
      case 'pix_pending':
      case 'abandoned_cart':
      case 'boleto_pending':
        return <ShoppingCart className="h-3.5 w-3.5 text-amber-400" />;
      default:
        return <StickyNote className="h-3.5 w-3.5 text-zinc-400" />;
    }
  }

  if (loadError) {
    return (
      <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-200">
        <p className="font-semibold">Não foi possível carregar a ficha do lead.</p>
        <p className="text-rose-300/90">{loadError}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void loadLead()}
            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-medium text-rose-200 hover:bg-rose-500/25"
          >
            Tentar novamente
          </button>
          <Link
            href="/leads"
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Voltar para Leads
          </Link>
        </div>
      </div>
    );
  }

  if (!lead) return <p className="text-sm text-zinc-500">Carregando ficha do lead...</p>;

  const purchases = Array.isArray(lead.metadata?.purchases)
    ? (lead.metadata.purchases as PurchaseRecord[])
    : [];

  return (
    <div className="min-w-0 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/leads"
            className="shrink-0 rounded-lg border border-zinc-800 bg-[#111113] p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-[#111113] text-sm font-semibold text-zinc-100">
            {(lead.name || lead.phone).slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-100">
              {lead.name || 'Lead sem nome'}
            </h1>
            <p className="font-mono text-xs text-zinc-500">
              {lead.phone} • LTV: <span className="text-emerald-400">{formatBRL(lead.ltvCents)}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
            Abrir no WhatsApp
          </a>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            title="Excluir lead"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-rose-400 transition hover:border-rose-500/40 hover:bg-rose-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
          {funnels.length > 0 && (
            <>
              <ObsidianSelect
                ariaLabel="Selecionar fluxo para disparar"
                value={selectedFunnelId}
                onChange={setSelectedFunnelId}
                options={funnels.map((f) => ({ value: f.id, label: f.name }))}
                className="w-full min-w-0 sm:w-52"
              />
              <button
                onClick={handleTriggerFunnel}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <Play className="h-3.5 w-3.5" /> Disparar Funil
              </button>
            </>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-xl border px-4 py-2 text-xs ${
            msg.toLowerCase().startsWith('erro')
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'
          }`}
        >
          {msg}
        </div>
      )}

      {/* 2-Column 360 Profile Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column */}
        <div className="min-w-0 space-y-5 lg:col-span-4">
          <form
            onSubmit={handleSaveProfile}
            className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5"
          >
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Dados da Ficha
            </h2>
            <div>
              <label className="text-[11px] text-zinc-500">Nome</label>
              <input
                type="text"
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                placeholder="Nome do lead"
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-500">E-mail</label>
              <div className="relative mt-1">
                <Mail className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="email"
                  value={editingEmail}
                  onChange={(e) => setEditingEmail(e.target.value)}
                  placeholder="email@exemplo.com"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Etapa do lead</label>
              <ObsidianSelect
                compact
                ariaLabel="Etapa do lead"
                value={editingStage}
                onChange={(val) => {
                  setEditingStage(val);
                  setStageDirty(true);
                }}
                options={KANBAN_COLUMNS.map((st) => ({ value: st.id, label: st.label }))}
              />
            </div>
            <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-500">
              <span className="flex items-center gap-1">
                <Phone className="h-3 w-3" /> {lead.phone}
              </span>
              <button
                type="submit"
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
              >
                Salvar
              </button>
            </div>
          </form>

          {/* Tags */}
          <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Tag className="h-3.5 w-3.5" /> Tags
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {lead.tags.length === 0 ? (
                <span className="text-xs text-zinc-600">Sem etiquetas</span>
              ) : (
                lead.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300"
                  >
                    {tag}
                    <button
                      onClick={() => handleRemoveTag(tag)}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
            <form onSubmit={handleAddTag} className="flex gap-2">
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="Nova etiqueta (ex: vip, quente)"
                className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Atribuição & UTMs */}
          {(() => {
            const trackingEntries: Array<[string, string | null | undefined]> = [
              ['Origem', lead.origin],
              ['utm_source', lead.utmSource],
              ['utm_medium', lead.utmMedium],
              ['utm_campaign', lead.utmCampaign],
              ['utm_content', lead.utmContent],
              ['utm_term', lead.utmTerm],
              ['fbclid / Meta', lead.fbclid],
              ['gclid / Google', lead.gclid],
              ['Referência', lead.referrer],
              ['Página de entrada', lead.landingUrl],
            ];
            const filledEntries = trackingEntries.filter(([, val]) => Boolean(val && String(val).trim()));
            const visibleEntries = showAllTracking ? trackingEntries : filledEntries;
            const hasEmpty = filledEntries.length < trackingEntries.length;

            return (
              <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <Globe className="h-3.5 w-3.5 text-sky-400" /> Rastreamento &amp; UTMs
                  </h2>
                  {hasEmpty && (
                    <button
                      type="button"
                      onClick={() => setShowAllTracking((v) => !v)}
                      className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
                    >
                      {showAllTracking ? 'Ocultar campos vazios' : 'Ver todos os campos'}
                    </button>
                  )}
                </div>
                {visibleEntries.length === 0 ? (
                  <p className="text-xs leading-relaxed text-zinc-500">
                    Entrada orgânica / direta — sem link de anúncio registrado.
                  </p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {visibleEntries.map(([label, val]) => (
                      <div
                        key={label}
                        className="flex items-center justify-between gap-2 border-b border-zinc-800/50 py-1 last:border-0"
                      >
                        <span className="text-zinc-500">{label}</span>
                        <span className="max-w-[180px] truncate font-mono text-[11px] text-zinc-200">
                          {val || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Disparos 1x1 recebidos */}
          {lead.broadcastItems && lead.broadcastItems.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <Send className="h-3.5 w-3.5 text-emerald-400" /> Disparos 1x1 ({lead.broadcastItems.length})
              </h2>
              <div className="space-y-2">
                {lead.broadcastItems.map((bi) => (
                  <div
                    key={bi.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-200">
                        {bi.broadcast?.name || 'Disparo 1x1'}
                      </p>
                      <p className="text-[10px] text-zinc-500">
                        {new Date(bi.sentAt || bi.createdAt).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        bi.status === 'sent'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : bi.status === 'failed'
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {bi.status === 'sent' ? 'Enviado' : bi.status === 'failed' ? 'Falhou' : 'Na fila'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Funis Executados */}
          <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <GitBranch className="h-3.5 w-3.5 text-amber-400" /> Funis ({lead.funnelExecutions.length})
            </h2>
            {lead.funnelExecutions.length === 0 ? (
              <p className="text-xs text-zinc-600">Nenhum funil executado.</p>
            ) : (
              <div className="space-y-2">
                {lead.funnelExecutions.map((exec) => (
                  <div
                    key={exec.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <Link
                      href={`/funnels/${exec.funnel.id}`}
                      className="truncate font-medium text-zinc-200 hover:text-emerald-400"
                    >
                      {exec.funnel.name}
                    </Link>
                    <span className="shrink-0 rounded border border-zinc-800 bg-[#111113] px-2 py-0.5 text-[10px] text-zinc-400">
                      {formatExecutionStatus(exec.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column */}
        <div className="min-w-0 space-y-5 lg:col-span-8">
          {/* Dedicated Launch Survey & Lead Score Card */}
          {(() => {
            const cf = (lead.customFields && typeof lead.customFields === 'object' ? lead.customFields : {}) as Record<string, unknown>;
            const totalScore =
              typeof lead.leadScore === 'number' && lead.leadScore > 0
                ? lead.leadScore
                : typeof cf.leadScore === 'number'
                  ? cf.leadScore
                  : 0;
            const surveyScore = typeof cf.surveyScore === 'number' ? cf.surveyScore : null;
            const temp =
              cf.leadTemperature === 'hot' || cf.leadTemperature === 'warm' || cf.leadTemperature === 'cold'
                ? cf.leadTemperature
                : null;
            const completedAt = typeof cf.surveyCompletedAt === 'string' ? cf.surveyCompletedAt : null;
            const responses = Array.isArray(cf.surveyResponses)
              ? (cf.surveyResponses as Array<{ questionId?: string; label?: string; answer?: string; points?: number }>)
              : [];

            if (totalScore === 0 && surveyScore === null && responses.length === 0) return null;

            return (
              <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-zinc-100">
                      Pesquisa de Lançamento &amp; Lead Score
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-300">
                      Score: {totalScore} pts
                    </span>
                    {surveyScore !== null && (
                      <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-300">
                        Pesquisa: {surveyScore} pts
                      </span>
                    )}
                    {temp === 'hot' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                        <Flame className="h-3 w-3" /> Quente
                      </span>
                    )}
                    {temp === 'warm' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                        <Thermometer className="h-3 w-3" /> Morno
                      </span>
                    )}
                    {temp === 'cold' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10.5px] font-medium text-zinc-400">
                        <Snowflake className="h-3 w-3" /> Frio
                      </span>
                    )}
                  </div>
                </div>

                {completedAt && (
                  <p className="mb-3 text-[11px] text-zinc-500">
                    Respondido em {new Date(completedAt).toLocaleString('pt-BR')}
                  </p>
                )}

                {responses.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {responses.map((r, idx) => (
                      <div key={r.questionId || idx} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[11px] text-zinc-400">{r.label || 'Pergunta'}</p>
                          {typeof r.points === 'number' && r.points > 0 && (
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-400">
                              +{r.points}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-medium text-zinc-100">{r.answer || '—'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Dedicated Purchase History Card */}
          <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Histórico de Compras &amp; Pagamentos ({purchases.length})
                </h2>
              </div>
              <Link
                href="/integrations"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:underline"
              >
                Integrações <ExternalLink className="h-3 w-3" />
              </Link>
            </div>

            {purchases.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-5 text-center text-xs text-zinc-500">
                Nenhuma compra, PIX ou carrinho registrado para este lead ainda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {purchases.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950 px-3.5 py-3 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-100">
                          {p.productName || 'Produto não informado'}
                        </span>
                        <span className="rounded border border-zinc-800 bg-[#111113] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                          {p.providerLabel || p.provider}
                        </span>
                        {p.isSimulation && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] text-sky-300">
                            Simulação
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[10.5px] text-zinc-500">
                        {[
                          p.paymentMethod,
                          p.installments && p.installments > 1 ? `${p.installments}x` : null,
                          p.transactionId ? `Pedido: ${p.transactionId}` : null,
                          new Date(p.updatedAt).toLocaleString('pt-BR'),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {p.amountFormatted && (
                        <span className="font-mono text-sm font-semibold text-emerald-400">
                          {p.amountFormatted}
                        </span>
                      )}
                      <span
                        className={`rounded border px-2 py-0.5 text-[10.5px] font-medium ${getPurchaseBadgeClass(p.eventType)}`}
                      >
                        {p.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add Note */}
          <form
            onSubmit={handleAddNote}
            className="flex flex-wrap gap-2 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 sm:flex-nowrap"
          >
            <input
              type="text"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Adicionar observação manual na ficha do lead..."
              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
            >
              Registrar Nota
            </button>
          </form>

          {/* Timeline */}
          <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Caminho &amp; Linha do Tempo ({lead.events.length} {lead.events.length === 1 ? 'evento' : 'eventos'})
              </h2>
              <span className="text-[11px] text-zinc-500">
                Criado em {new Date(lead.createdAt).toLocaleString('pt-BR')}
              </span>
            </div>

            {lead.events.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-500">
                Nenhum evento registrado na linha do tempo deste lead ainda.
              </p>
            ) : (
              <div className="relative space-y-4 pl-6 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-zinc-800">
                {lead.events.map((ev) => {
                  const evMeta = ev.metadata || {};
                  const productLabel =
                    typeof evMeta.productName === 'string' ? evMeta.productName : undefined;
                  const valueLabel =
                    typeof evMeta.amountFormatted === 'string' ? evMeta.amountFormatted : undefined;
                  const platformLabel =
                    typeof evMeta.plataforma === 'string' ? evMeta.plataforma : undefined;

                  return (
                    <div key={ev.id} className="relative">
                      <div className="absolute -left-6 top-1 flex h-6 w-6 items-center justify-center rounded-full border border-zinc-800 bg-zinc-950">
                        {getEventIcon(ev.eventType)}
                      </div>

                      <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-100">{ev.title}</span>
                          <span className="text-[11px] text-zinc-500">
                            {new Date(ev.createdAt).toLocaleString('pt-BR')}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="rounded border border-zinc-800 bg-[#111113] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                            {formatLeadEventType(ev.eventType)}
                          </span>
                          {platformLabel && (
                            <span className="rounded bg-teal-500/10 px-1.5 py-0.5 text-[10px] text-teal-300">
                              {platformLabel}
                            </span>
                          )}
                          {productLabel && (
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200">
                              {productLabel}
                            </span>
                          )}
                          {valueLabel && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                              {valueLabel}
                            </span>
                          )}
                          {ev.utmSource && (
                            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-400">
                              utm_source: {ev.utmSource}
                            </span>
                          )}
                          {ev.utmCampaign && (
                            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-400">
                              utm_campaign: {ev.utmCampaign}
                            </span>
                          )}
                          {ev.fbclid && (
                            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300">
                              fbclid
                            </span>
                          )}
                          {ev.gclid && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-400">
                              gclid
                            </span>
                          )}
                        </div>

                        {ev.url && (
                          <p className="mt-1.5 truncate font-mono text-[10px] text-zinc-500">
                            {ev.url}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmDeleteOpen}
        title="Excluir lead?"
        description={`"${lead.name || lead.phone}" e todo o histórico de eventos deste lead serão removidos permanentemente.`}
        confirmLabel="Excluir lead"
        variant="danger"
        loading={deletingLead}
        onConfirm={() => void handleDeleteLead()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Flame,
  Link2,
  Plus,
  Send,
  Settings2,
  ShoppingBag,
  Snowflake,
  Thermometer,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiFetch, getApiBaseUrl } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { CampaignRetargetCard } from './CampaignRetargetCard';
import type {
  CampaignAnalytics,
  CampaignDetail,
  CampaignTrackedLinksResponse,
  LeadTemperature,
  SurveyRespondentRow,
} from './types';

interface CampaignAnalyticsTabProps {
  campaign: CampaignDetail;
  analytics: CampaignAnalytics | null;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onOpenSurveyDrawer: () => void;
}

type LeadFilter = 'all' | 'hot' | 'warm' | 'cold' | 'surveyed' | 'not_surveyed' | 'left';

function getTempBadge(temp: LeadTemperature | null) {
  if (temp === 'hot') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
        <Flame className="h-2.5 w-2.5" /> Quente
      </span>
    );
  }
  if (temp === 'warm') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
        <Thermometer className="h-2.5 w-2.5" /> Morno
      </span>
    );
  }
  if (temp === 'cold') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
        <Snowflake className="h-2.5 w-2.5" /> Frio
      </span>
    );
  }
  return <span className="text-[10.5px] text-zinc-600">Sem pesquisa</span>;
}

export function CampaignAnalyticsTab({
  campaign,
  analytics,
  onFeedback,
  onOpenSurveyDrawer,
}: CampaignAnalyticsTabProps) {
  const router = useRouter();
  const [rows, setRows] = useState<SurveyRespondentRow[]>([]);
  const [stats, setStats] = useState<{
    totalLeads: number;
    surveyCompletedCount: number;
    hotCount: number;
    warmCount: number;
    coldCount: number;
    leftCount: number;
  } | null>(null);
  const [loadingRows, setLoadingRows] = useState(true);
  const [filter, setFilter] = useState<LeadFilter>('all');
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [selectedLead, setSelectedLead] = useState<SurveyRespondentRow | null>(null);

  // Tracked checkout links state
  const [tracked, setTracked] = useState<CampaignTrackedLinksResponse | null>(null);
  const [showNewLink, setShowNewLink] = useState(false);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkConfirm, setNewLinkConfirm] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [creatingRecovery, setCreatingRecovery] = useState(false);
  const [copiedLinkCode, setCopiedLinkCode] = useState<string | null>(null);
  const [checkoutStatus, setCheckoutStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [connectedCheckoutNames, setConnectedCheckoutNames] = useState<string[]>([]);

  const loadTrackedLinks = () => {
    apiFetch<CampaignTrackedLinksResponse>(`/api/campaigns/${campaign.id}/tracked-links`)
      .then((res) => setTracked(res))
      .catch(() => setTracked(null));
  };

  useEffect(() => {
    setLoadingRows(true);
    loadTrackedLinks();
    setCheckoutStatus('loading');
    apiFetch<{ platforms: Array<{ name: string; connected: boolean }> }>('/api/integrations')
      .then((res) => {
        const names = (res.platforms || []).filter((p) => p.connected).map((p) => p.name);
        setConnectedCheckoutNames(names);
        setCheckoutStatus('loaded');
      })
      .catch(() => {
        setCheckoutStatus('error');
      });
    apiFetch<{
      leads: SurveyRespondentRow[];
      stats: {
        totalLeads: number;
        surveyCompletedCount: number;
        hotCount: number;
        warmCount: number;
        coldCount: number;
        leftCount: number;
      };
    }>(`/api/campaigns/${campaign.id}/survey/responses`)
      .then((res) => {
        setRows(res.leads || []);
        setStats(res.stats);
      })
      .catch(() => {
        setRows([]);
      })
      .finally(() => setLoadingRows(false));
  }, [campaign.id, campaign.surveySlug]);

  async function handleCreateTrackedLink(e: React.FormEvent) {
    e.preventDefault();
    if (!newLinkLabel.trim() || !newLinkUrl.trim()) return;
    setCreatingLink(true);
    try {
      const res = await apiFetch<{ shortUrl: string }>(`/api/campaigns/${campaign.id}/tracked-links`, {
        method: 'POST',
        body: JSON.stringify({
          label: newLinkLabel.trim(),
          url: newLinkUrl.trim(),
          requirePhoneConfirm: newLinkConfirm,
        }),
      });
      await copyToClipboard(res.shortUrl);
      onFeedback({ type: 'ok', text: 'Link de checkout criado e copiado!' });
      setNewLinkLabel('');
      setNewLinkUrl('');
      setNewLinkConfirm(false);
      setShowNewLink(false);
      loadTrackedLinks();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar link de checkout.',
      });
    } finally {
      setCreatingLink(false);
    }
  }

  async function handleCreateCheckoutRecovery() {
    setCreatingRecovery(true);
    try {
      const res = await apiFetch<{ funnel: { id: string; name: string } }>(
        '/api/funnels/templates/checkout-recovery',
        {
          method: 'POST',
          body: JSON.stringify({
            campaignId: campaign.id,
            productName: campaign.name,
            checkoutUrl: tracked?.links[0]?.url || '',
            waitMinutes: 30,
            triggerType: 'link_clicked',
          }),
        },
      );
      onFeedback({ type: 'ok', text: `Fluxo "${res.funnel.name}" criado! Abrindo editor...` });
      router.push(`/funnels/${res.funnel.id}`);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar acompanhamento.',
      });
    } finally {
      setCreatingRecovery(false);
    }
  }

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (filter === 'hot') return r.temperature === 'hot';
      if (filter === 'warm') return r.temperature === 'warm';
      if (filter === 'cold') return r.temperature === 'cold';
      if (filter === 'surveyed') return r.surveyCompleted;
      if (filter === 'not_surveyed') return !r.surveyCompleted;
      if (filter === 'left') return r.groupStatus === 'left';
      return true;
    });
  }, [rows, filter]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
  const surveyUrl = campaign.surveySlug ? `${origin}/p/${campaign.surveySlug}` : '';

  function sendToBroadcast(phones: string[], label: string) {
    if (phones.length === 0) return;
    sessionStorage.setItem(
      'broadcast_prefill',
      JSON.stringify({ name: `${campaign.name} — ${label}`, phones }),
    );
    router.push('/broadcasts');
  }

  async function handleExport(kind: 'contacts' | 'survey') {
    const endpoint =
      kind === 'survey'
        ? `/api/campaigns/${campaign.id}/survey/export`
        : `/api/campaigns/${campaign.id}/export-contacts`;
    const filePrefix = kind === 'survey' ? 'pesquisa-score' : 'contatos';
    try {
      const res = await fetch(`${getApiBaseUrl()}${endpoint}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Falha ao exportar CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filePrefix}-${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao exportar CSV.' });
    }
  }

  const funnel = analytics?.funnel || {
    clicks: 0,
    joins: 0,
    leaves: 0,
    activeMembers: 0,
    retentionRate: 0,
  };
  const maxBar = Math.max(1, funnel.clicks, funnel.joins, funnel.activeMembers);

  return (
    <div className="space-y-5">
      {/* Survey Command Card */}
      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <ClipboardList className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Pesquisa do Lançamento &amp; Auto-Vínculo</h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                campaign.surveySlug
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {campaign.surveySlug ? 'Link ativo' : 'Não configurada'}
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            Quem responde pelo WhatsApp é cruzado automaticamente com o membro do grupo, recebe Lead Score e tags de temperatura.
          </p>
          {surveyUrl && (
            <div className="flex max-w-xl items-center gap-2 pt-1">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-[11px] text-emerald-400">
                {surveyUrl}
              </code>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(surveyUrl);
                  if (ok) {
                    setCopiedSlug(true);
                    setTimeout(() => setCopiedSlug(false), 1800);
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
              >
                {copiedSlug ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedSlug ? 'Copiado' : 'Copiar'}
              </button>
              <a
                href={surveyUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-300 hover:bg-zinc-800"
                title="Abrir pesquisa pública"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSurveyDrawer}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Configurar Pesquisa
          </button>
          <button
            type="button"
            onClick={() => void handleExport('survey')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5 text-sky-400" />
            Exportar Score CSV
          </button>
        </div>
      </section>

      {/* Links de Checkout & Acompanhamento X1 */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Links de Checkout</h2>
              {tracked && (
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium tabular-nums text-zinc-300">
                  {tracked.totalClicks} cliques · {tracked.identifiedLeads} identificados
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Acompanhe cliques por grupo e crie um fluxo no privado para quem clicou e não comprou.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewLink((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5 text-emerald-400" />
              Criar link
            </button>
            <div className="flex flex-col items-end gap-1.5">
              <button
                type="button"
                disabled={creatingRecovery}
                onClick={() => void handleCreateCheckoutRecovery()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {creatingRecovery ? 'Criando...' : 'Criar acompanhamento de checkout'}
              </button>
              {(!tracked?.links || tracked.links.length === 0) && (
                <p className="max-w-xs text-right text-[10px] text-amber-300/90">
                  Dica: crie primeiro um link de checkout rastreado acima para já preencher o link automaticamente no fluxo.
                </p>
              )}
            </div>
          </div>
        </div>

        {checkoutStatus === 'loaded' && connectedCheckoutNames.length === 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between">
            <p className="leading-snug text-amber-200/90">
              Para marcar a etiqueta <strong>comprador</strong> automaticamente e bloquear quem já pagou, conecte sua plataforma de pagamento.
            </p>
            <Link
              href="/integrations"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-zinc-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-zinc-900"
            >
              Conectar pagamento <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        )}

        {showNewLink && (
          <form
            onSubmit={handleCreateTrackedLink}
            className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 sm:grid-cols-12"
          >
            <input
              type="text"
              required
              value={newLinkLabel}
              onChange={(e) => setNewLinkLabel(e.target.value)}
              placeholder="Nome (ex.: Checkout Turma 1)"
              className="rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none sm:col-span-4"
            />
            <input
              type="url"
              required
              value={newLinkUrl}
              onChange={(e) => setNewLinkUrl(e.target.value)}
              placeholder="https://pay.hotmart.com/..."
              className="rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none sm:col-span-6"
            />
            <button
              type="submit"
              disabled={creatingLink}
              className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60 sm:col-span-2"
            >
              {creatingLink ? 'Salvando...' : 'Salvar e copiar'}
            </button>
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300 sm:col-span-12">
              <input
                type="checkbox"
                checked={newLinkConfirm}
                onChange={(e) => setNewLinkConfirm(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              Pedir confirmação do WhatsApp antes de abrir o checkout (identifica quem clicou no grupo)
            </label>
          </form>
        )}

        {tracked && tracked.byGroup.some((g) => g.clicks > 0 || g.links > 0) && (
          <div className="flex flex-wrap gap-2">
            {tracked.byGroup.map((g) => (
              <div
                key={g.groupId}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-[11px] text-zinc-300"
              >
                <span className="font-medium text-zinc-100">{g.groupName}</span>
                <span className="ml-2 font-mono tabular-nums text-sky-400">{g.clicks} cliques</span>
              </div>
            ))}
          </div>
        )}

        {tracked && tracked.links.length > 0 ? (
          <div className="space-y-2">
            {tracked.links.slice(0, 8).map((lnk) => (
              <div
                key={lnk.code}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-semibold text-zinc-100">{lnk.label}</span>
                    {lnk.groupName && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {lnk.groupName}
                      </span>
                    )}
                    {lnk.requirePhoneConfirm && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        Confirma WhatsApp
                      </span>
                    )}
                  </div>
                  <p className="truncate font-mono text-[10.5px] text-zinc-500">{lnk.shortUrl}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-mono text-[11px] tabular-nums text-sky-400">
                    {lnk.clickCount} cliques
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-emerald-400">
                    {lnk.identifiedClicks} pessoas
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(lnk.shortUrl);
                      if (ok) {
                        setCopiedLinkCode(lnk.code);
                        setTimeout(() => setCopiedLinkCode(null), 1600);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                  >
                    {copiedLinkCode === lnk.code ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedLinkCode === lnk.code ? 'Copiado' : 'Copiar link'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-5 text-center text-xs text-zinc-500">
            Nenhum link de checkout registrado ainda. Ao enviar links nas mensagens dos grupos, eles são rastreados automaticamente aqui.
          </p>
        )}
      </section>

      {/* Full Conversion Funnel Report */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            Conversão Completa da Campanha
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            {(funnel.revenueCents ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-semibold tabular-nums text-emerald-300">
                <ShoppingBag className="h-3 w-3" />
                {((funnel.revenueCents ?? 0) / 100).toLocaleString('pt-BR', {
                  style: 'currency',
                  currency: 'BRL',
                })}
              </span>
            )}
            <span className="text-zinc-400">
              Retenção:{' '}
              <strong className="tabular-nums text-emerald-400">{funnel.retentionRate}%</strong>
            </span>
            <button
              type="button"
              onClick={() => void handleExport('contacts')}
              className="font-medium text-zinc-400 hover:text-zinc-200"
            >
              Exportar contatos CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            {
              label: 'Entrada na campanha',
              value: funnel.clicks,
              sub: 'Cliques no convite',
              color: 'bg-sky-500',
            },
            {
              label: 'Entraram nos grupos',
              value: funnel.joins,
              sub:
                funnel.clickToJoinRate !== undefined
                  ? `${funnel.clickToJoinRate}% dos cliques · ${funnel.leaves} saídas`
                  : `${funnel.leaves} saídas`,
              color: 'bg-emerald-500',
            },
            {
              label: 'Cliques no checkout',
              value: funnel.checkoutClicks ?? tracked?.totalClicks ?? 0,
              sub:
                (funnel.checkoutLeads ?? 0) > 0
                  ? `${funnel.checkoutLeads} identificados · ${funnel.joinToCheckoutRate ?? 0}%`
                  : `${stats?.surveyCompletedCount ?? 0} responderam pesquisa`,
              color: 'bg-teal-400',
            },
            {
              label: 'Compras',
              value: funnel.purchases ?? 0,
              sub:
                (funnel.checkoutToPurchaseRate ?? 0) > 0
                  ? `${funnel.checkoutToPurchaseRate}% dos cliques no checkout`
                  : 'Conecte o pagamento p/ rastrear',
              color: 'bg-amber-400',
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-zinc-800/80 bg-zinc-950 p-3.5">
              <p className="text-[10.5px] font-medium text-zinc-400">{item.label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-100">{item.value}</p>
              <p className="mt-0.5 truncate text-[10px] text-zinc-500">{item.sub}</p>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
                <div
                  className={`h-full rounded-full ${item.color}`}
                  style={{ width: `${Math.min(100, Math.round((item.value / maxBar) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 lg:col-span-5">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Mensagens com mais cliques
            </p>
            {analytics?.bestMessages && analytics.bestMessages.length > 0 ? (
              <div className="space-y-2">
                {analytics.bestMessages.map((m, idx) => (
                  <div
                    key={`${m.label}-${m.variant || idx}`}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-zinc-200">{m.label}</span>
                      {m.variant && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                            m.variant === 'A'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          {m.variant}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-emerald-400">
                      {m.clicks} {m.clicks === 1 ? 'clique' : 'cliques'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                Assim que os links rastreados receberem cliques, o ranking aparece aqui.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 lg:col-span-4">
            <p className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              Melhores horários (Brasília)
            </p>
            {analytics?.bestHours && analytics.bestHours.length > 0 ? (
              <div className="space-y-2">
                {analytics.bestHours.map((h) => (
                  <div key={h.hour} className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-zinc-200">{h.label}</span>
                    <span className="tabular-nums text-[11px] text-zinc-400">
                      <strong className="text-sky-300">{h.clicks}</strong> {h.clicks === 1 ? 'clique' : 'cliques'} ·{' '}
                      <strong className="text-emerald-300">{h.joins}</strong> {h.joins === 1 ? 'entrada' : 'entradas'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                Sem atividade suficiente para ranquear horários ainda.
              </p>
            )}
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4 lg:col-span-3">
            {analytics?.abComparison ? (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Teste A × B
                </p>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div
                    className={`rounded-lg border p-2 ${
                      analytics.abComparison.winner === 'A'
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-zinc-800 bg-[#111114]'
                    }`}
                  >
                    <p className="text-[10px] font-semibold text-zinc-400">Variante A</p>
                    <p className="text-base font-semibold tabular-nums text-zinc-100">
                      {analytics.abComparison.variantA.clicks}
                    </p>
                    <p className="text-[9.5px] text-zinc-500">
                      {analytics.abComparison.variantA.groups} {analytics.abComparison.variantA.groups === 1 ? 'grupo' : 'grupos'}
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border p-2 ${
                      analytics.abComparison.winner === 'B'
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-zinc-800 bg-[#111114]'
                    }`}
                  >
                    <p className="text-[10px] font-semibold text-zinc-400">Variante B</p>
                    <p className="text-base font-semibold tabular-nums text-zinc-100">
                      {analytics.abComparison.variantB.clicks}
                    </p>
                    <p className="text-[9.5px] text-zinc-500">
                      {analytics.abComparison.variantB.groups} {analytics.abComparison.variantB.groups === 1 ? 'grupo' : 'grupos'}
                    </p>
                  </div>
                </div>
                <p className="text-center text-[10.5px] text-emerald-400">
                  {analytics.abComparison.winner === 'tie'
                    ? 'Empate técnico até agora'
                    : `Vencendo: Variante ${analytics.abComparison.winner}`}
                </p>
              </div>
            ) : (
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Temperatura (Pesquisa)
                </p>
                <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 py-2">
                    <p className="font-semibold tabular-nums text-emerald-300">
                      {stats?.hotCount ?? 0}
                    </p>
                    <p className="text-[9.5px] text-zinc-400">Quentes</p>
                  </div>
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 py-2">
                    <p className="font-semibold tabular-nums text-amber-300">
                      {stats?.warmCount ?? 0}
                    </p>
                    <p className="text-[9.5px] text-zinc-400">Mornos</p>
                  </div>
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900 py-2">
                    <p className="font-semibold tabular-nums text-zinc-300">
                      {stats?.coldCount ?? 0}
                    </p>
                    <p className="text-[9.5px] text-zinc-400">Frios</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <CampaignRetargetCard campaignId={campaign.id} onFeedback={onFeedback} />

      {/* Filterable Leads & Score Table */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                { id: 'all', label: `Todos (${rows.length})` },
                { id: 'hot', label: `Quentes (${stats?.hotCount ?? 0})` },
                { id: 'warm', label: `Mornos (${stats?.warmCount ?? 0})` },
                { id: 'cold', label: `Frios (${stats?.coldCount ?? 0})` },
                { id: 'surveyed', label: `Responderam (${stats?.surveyCompletedCount ?? 0})` },
                { id: 'not_surveyed', label: 'Sem pesquisa' },
                { id: 'left', label: `Saíram (${stats?.leftCount ?? 0})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={`rounded-lg border px-2.5 py-1.5 font-medium transition ${
                  filter === pill.id
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={() => {
              const FILTER_LABELS: Record<LeadFilter, string> = {
                all: 'Todos',
                hot: 'Quentes',
                warm: 'Mornos',
                cold: 'Frios',
                surveyed: 'Responderam Pesquisa',
                not_surveyed: 'Sem Pesquisa',
                left: 'Saíram do Grupo',
              };
              sendToBroadcast(
                filteredRows.map((r) => r.phone),
                `Filtro: ${FILTER_LABELS[filter]}`,
              );
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5 text-emerald-400" />
            Chamar filtro no 1x1 ({filteredRows.length})
          </button>
        </div>

        {loadingRows ? (
          <p className="py-10 text-center text-xs text-zinc-500">Carregando leads e respostas...</p>
        ) : filteredRows.length === 0 ? (
          <p className="py-10 text-center text-xs text-zinc-500">
            Nenhum lead encontrado para este filtro. Compartilhe o link da pesquisa nos grupos para qualificar automaticamente.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800/80 text-[10.5px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="py-2.5 pr-4">Lead</th>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Temperatura</th>
                  <th className="px-3 py-2.5">Resumo da Pesquisa</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="py-2.5 pl-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {filteredRows.map((lead) => (
                  <tr key={lead.contactId} className="hover:bg-zinc-900/40">
                    <td className="py-3 pr-4">
                      <Link
                        href={`/leads/${lead.contactId}`}
                        className="font-semibold text-zinc-100 hover:text-emerald-400"
                      >
                        {lead.name || 'Sem nome'}
                      </Link>
                      <p className="font-mono text-[10.5px] text-zinc-500">{lead.phone}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
                        {lead.leadScore} pts
                      </span>
                    </td>
                    <td className="px-3 py-3">{getTempBadge(lead.temperature)}</td>
                    <td className="max-w-[260px] truncate px-3 py-3 text-[11px] text-zinc-400">
                      {lead.surveySummary || lead.lastAction}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          lead.groupStatus === 'left'
                            ? 'bg-rose-500/15 text-rose-400'
                            : lead.groupStatus === 'joined'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {lead.groupStatus === 'left'
                          ? 'Saiu do grupo'
                          : lead.groupStatus === 'joined'
                            ? 'No grupo'
                            : 'Só pesquisa'}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {lead.surveyCompleted && (
                          <button
                            type="button"
                            onClick={() => setSelectedLead(lead)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10.5px] text-zinc-200 hover:bg-zinc-800"
                          >
                            <Eye className="h-3 w-3 text-sky-400" />
                            Respostas
                          </button>
                        )}
                        <Link
                          href={`/leads/${lead.contactId}`}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10.5px] text-zinc-300 hover:bg-zinc-800"
                        >
                          Ficha
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ver Respostas Modal */}
      {selectedLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-zinc-100">
                  {selectedLead.name || selectedLead.phone}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-mono text-zinc-400">{selectedLead.phone}</span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono font-semibold text-emerald-300">
                    {selectedLead.leadScore} pts
                  </span>
                  {getTempBadge(selectedLead.temperature)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {selectedLead.surveyResponses.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhuma resposta detalhada gravada.</p>
              ) : (
                selectedLead.surveyResponses.map((ans) => (
                  <div key={ans.questionId} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-zinc-400">{ans.label}</p>
                      {ans.points > 0 && (
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-400">
                          +{ans.points} pts
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 font-medium text-zinc-100">{ans.answer}</p>
                  </div>
                ))
              )}
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 px-5 py-3">
              <Link
                href={`/leads/${selectedLead.contactId}`}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Abrir Ficha 360°
              </Link>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

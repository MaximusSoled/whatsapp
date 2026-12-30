'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Flame,
  GitBranch,
  QrCode,
  Settings,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { CampaignAnalyticsTab } from '@/components/campaigns/CampaignAnalyticsTab';
import { CampaignGroupsTab } from '@/components/campaigns/CampaignGroupsTab';
import { CampaignSchedulerTab } from '@/components/campaigns/CampaignSchedulerTab';
import { CampaignSettingsDrawer } from '@/components/campaigns/CampaignSettingsDrawer';
import { GroupIdentityDrawer } from '@/components/campaigns/GroupIdentityDrawer';
import { SurveyBuilderDrawer } from '@/components/campaigns/SurveyBuilderDrawer';
import type {
  CampaignAnalytics,
  CampaignDetail,
  FunnelOption,
  InstanceOption,
  ScheduleItem,
} from '@/components/campaigns/types';

type ViewKey = 'timeline' | 'groups' | 'leads';

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [activeView, setActiveView] = useState<ViewKey>('timeline');
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [instances, setInstances] = useState<InstanceOption[]>([]);
  const [linkedFunnels, setLinkedFunnels] = useState<FunnelOption[]>([]);
  const [availableFunnels, setAvailableFunnels] = useState<FunnelOption[]>([]);
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [allCampaigns, setAllCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Command bar copy / QR popover
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const qrPopoverRef = useRef<HTMLDivElement>(null);

  // Slide-over drawers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [identityOpts, setIdentityOpts] = useState<{
    phaseTag?: string;
    groupIds?: string[];
    editing?: ScheduleItem | null;
  }>({});

  const loadCampaign = useCallback(async () => {
    try {
      const [res, aRes, iRes, cRes] = await Promise.all([
        apiFetch<{
          campaign: CampaignDetail;
          linkedFunnels: FunnelOption[];
          availableFunnels: FunnelOption[];
        }>(`/api/campaigns/${id}`),
        apiFetch<CampaignAnalytics>(`/api/campaigns/${id}/analytics`).catch(() => null),
        apiFetch<{ instances: InstanceOption[] }>('/api/instances').catch(() => ({ instances: [] })),
        apiFetch<{ campaigns: Array<{ id: string; name: string }> }>('/api/campaigns').catch(() => ({
          campaigns: [],
        })),
      ]);
      setCampaign(res.campaign);
      setLinkedFunnels(res.linkedFunnels || []);
      setAvailableFunnels(res.availableFunnels || []);
      setInstances(iRes.instances || []);
      setAllCampaigns((cRes.campaigns || []).map((c) => ({ id: c.id, name: c.name })));
      if (aRes) setAnalytics(aRes);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar lançamento.',
      });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  const primaryLink = campaign?.redirectLinks[0];
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
  const smartUrl = primaryLink ? `${origin}/g/${primaryLink.slug}` : '';

  useEffect(() => {
    if (!qrOpen || !smartUrl) return;
    QRCode.toDataURL(smartUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [qrOpen, smartUrl]);

  useEffect(() => {
    if (!qrOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (qrPopoverRef.current && !qrPopoverRef.current.contains(e.target as Node)) {
        setQrOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [qrOpen]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-10 text-center text-xs text-zinc-500">
        Carregando painel do lançamento...
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-10 text-center">
        <p className="text-sm font-medium text-zinc-200">Lançamento não encontrado</p>
        <Link
          href="/campaigns"
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3.5 py-2 text-xs text-zinc-200 hover:bg-zinc-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para Lançamentos
        </Link>
      </div>
    );
  }

  const totalMembers = campaign.groups.reduce((acc, g) => acc + g.memberCount, 0);
  const totalClicks = Math.max(
    campaign.redirectLinks.reduce((acc, l) => acc + l.totalClicks, 0),
    campaign.groups.reduce((acc, g) => acc + g.clickCount, 0),
  );
  const pendingSchedules = campaign.scheduledActions.filter((s) => s.status === 'pending').length;
  const surveyResponses = analytics?.surveyStats?.totalResponses ?? 0;
  const hotLeads = analytics?.surveyStats?.hotCount ?? 0;

  return (
    <div className="min-w-0 space-y-5">
      {/* Sticky Mission Control Command Bar (desktop) */}
      <header className="z-20 -mx-1 rounded-2xl border border-zinc-800/80 bg-[#0d0d10]/95 px-4 py-3 backdrop-blur-md md:sticky md:top-0">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/campaigns"
              aria-label="Voltar para lançamentos"
              className="shrink-0 rounded-xl border border-zinc-800 bg-[#111114] p-2 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-lg font-semibold tracking-tight text-zinc-100">
                  {campaign.name}
                </h1>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    campaign.status === 'active'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : campaign.status === 'finished'
                        ? 'bg-zinc-800 text-zinc-400'
                        : 'bg-amber-500/15 text-amber-400'
                  }`}
                >
                  {campaign.status === 'active'
                    ? 'Ativo'
                    : campaign.status === 'finished'
                      ? 'Encerrado'
                      : 'Rascunho'}
                </span>
              </div>
              <p className="truncate text-[11px] text-zinc-400">
                {campaign.instance ? (
                  <>
                    {campaign.instance.name} ·{' '}
                    <span className={campaign.instance.status === 'connected' ? 'text-emerald-400' : 'text-amber-400'}>
                      {campaign.instance.status === 'connected' ? 'WhatsApp online' : 'WhatsApp offline'}
                    </span>
                  </>
                ) : (
                  <span className="text-amber-400">Sem WhatsApp conectado (rascunho)</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {smartUrl && (
              <div ref={qrPopoverRef} className="relative flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(smartUrl);
                    if (ok) {
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1800);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-sky-400 transition hover:bg-zinc-900"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? 'Link copiado' : 'Copiar Link'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrOpen((v) => !v)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  title="QR Code"
                >
                  <QrCode className="h-3.5 w-3.5" />
                </button>
                <a
                  href={smartUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  title="Testar link"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>

                {qrOpen && (
                  <div className="absolute right-0 top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-700 bg-[#111114] p-4 shadow-2xl">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-100">QR Code do Link</span>
                      <button type="button" onClick={() => setQrOpen(false)} className="text-zinc-500 hover:text-zinc-200">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {qrDataUrl && (
                      <img src={qrDataUrl} alt="QR" className="mx-auto h-44 w-44 rounded-lg bg-white p-1.5" />
                    )}
                    <p className="mt-2 truncate text-center font-mono text-[10px] text-zinc-400">{smartUrl}</p>
                    {qrDataUrl && (
                      <a
                        href={qrDataUrl}
                        download={`qrcode-${primaryLink?.slug || 'link'}.png`}
                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950"
                      >
                        <Download className="h-3 w-3" /> Baixar PNG
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            <Link
              href={`/campaigns/${campaign.id}/canvas`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Abrir Canvas
            </Link>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800"
            >
              <Settings className="h-3.5 w-3.5 text-emerald-400" />
              Regras &amp; Guardiã
            </button>
          </div>
        </div>
      </header>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`fixed right-4 top-4 z-[60] flex max-w-md items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs shadow-xl backdrop-blur-md ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-zinc-950/95 text-emerald-300'
              : 'border-red-500/40 bg-zinc-950/95 text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 4-KPI Pulse Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] px-4 py-3.5">
          <p className="text-[11px] text-zinc-500">Leads nos Grupos</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums text-zinc-100">
            {totalMembers.toLocaleString('pt-BR')}
          </p>
          <p className="mt-0.5 text-[10.5px] tabular-nums text-zinc-500">
            {campaign.groups.length} {campaign.groups.length === 1 ? 'grupo ativo' : 'grupos ativos'}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] px-4 py-3.5">
          <p className="text-[11px] text-zinc-500">Cliques no Link</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums text-sky-400">
            {totalClicks.toLocaleString('pt-BR')}
          </p>
          <p className="mt-0.5 text-[10.5px] text-zinc-500">
            {primaryLink?.active ? 'Link em operação' : 'Link pausado'}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] px-4 py-3.5">
          <p className="text-[11px] text-zinc-500">Ações na Fila</p>
          <p className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums text-amber-400">
            {pendingSchedules}
          </p>
          <p className="mt-0.5 text-[10.5px] text-zinc-500">
            {campaign.scheduledActions.length} total no cronograma
          </p>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] px-4 py-3.5">
          <p className="text-[11px] text-zinc-500">Pesquisa &amp; Quentes</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="whitespace-nowrap text-xl font-semibold tabular-nums text-zinc-100">
              {surveyResponses}
            </span>
            <span className="inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums text-emerald-400">
              <Flame className="h-3 w-3" /> {hotLeads}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-zinc-500">respostas vinculadas</p>
        </div>
      </div>

      {/* ONLY 3 Clean Views */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-zinc-800/80 bg-[#111114] p-1">
        {(
          [
            { id: 'timeline', label: 'Linha do Tempo', icon: CalendarClock, badge: pendingSchedules || undefined },
            { id: 'groups', label: 'Grupos', icon: Users, badge: campaign.groups.length },
            { id: 'leads', label: 'Leads & Pesquisa', icon: ClipboardList, badge: surveyResponses || undefined },
          ] as const
        ).map((view) => {
          const Icon = view.icon;
          const active = activeView === view.id;
          return (
            <button
              key={view.id}
              type="button"
              onClick={() => setActiveView(view.id)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-medium transition ${
                active ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-emerald-400' : 'text-zinc-500'}`} />
              {view.label}
              {view.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {view.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active View */}
      {activeView === 'timeline' && (
        <CampaignSchedulerTab
          campaign={campaign}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
          onOpenFullScreen={() => router.push(`/campaigns/${campaign.id}/canvas`)}
          onOpenIdentityDrawer={(opts) => {
            setIdentityOpts({
              phaseTag: opts?.phaseTag,
              editing: opts?.editing || null,
            });
            setIdentityOpen(true);
          }}
          onOpenSurveyDrawer={() => setSurveyOpen(true)}
        />
      )}

      {activeView === 'groups' && (
        <CampaignGroupsTab
          campaign={campaign}
          instances={instances}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
          onOpenIdentityDrawer={(opts) => {
            setIdentityOpts({ groupIds: opts?.groupIds });
            setIdentityOpen(true);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {activeView === 'leads' && (
        <CampaignAnalyticsTab
          campaign={campaign}
          analytics={analytics}
          onFeedback={setFeedback}
          onOpenSurveyDrawer={() => setSurveyOpen(true)}
        />
      )}

      {/* Slide-Over Drawers */}
      <GroupIdentityDrawer
        open={identityOpen}
        campaign={campaign}
        initialPhaseTag={identityOpts.phaseTag}
        initialSelectedGroupIds={identityOpts.groupIds}
        editingSchedule={identityOpts.editing}
        onClose={() => setIdentityOpen(false)}
        onSaved={loadCampaign}
        onFeedback={setFeedback}
      />

      <CampaignSettingsDrawer
        open={settingsOpen}
        campaign={campaign}
        instances={instances}
        availableCampaigns={allCampaigns}
        linkedFunnels={linkedFunnels}
        availableFunnels={availableFunnels}
        onClose={() => setSettingsOpen(false)}
        onUpdated={loadCampaign}
        onFeedback={setFeedback}
      />

      <SurveyBuilderDrawer
        open={surveyOpen}
        campaign={campaign}
        onClose={() => setSurveyOpen(false)}
        onSaved={loadCampaign}
        onFeedback={setFeedback}
      />
    </div>
  );
}

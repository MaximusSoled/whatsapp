'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CalendarClock,
  Link2,
  Shield,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { CampaignAnalyticsTab } from '@/components/campaigns/CampaignAnalyticsTab';
import { CampaignGroupsTab } from '@/components/campaigns/CampaignGroupsTab';
import { CampaignGuardianTab } from '@/components/campaigns/CampaignGuardianTab';
import { CampaignSchedulerTab } from '@/components/campaigns/CampaignSchedulerTab';
import { CampaignSmartLinkTab } from '@/components/campaigns/CampaignSmartLinkTab';
import type {
  CampaignAnalytics,
  CampaignDetail,
  FunnelOption,
} from '@/components/campaigns/types';

type TabKey = 'overview' | 'groups' | 'scheduler' | 'guardian' | 'analytics';

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [linkedFunnels, setLinkedFunnels] = useState<FunnelOption[]>([]);
  const [availableFunnels, setAvailableFunnels] = useState<FunnelOption[]>([]);
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadCampaign = useCallback(async () => {
    try {
      const [res, aRes] = await Promise.all([
        apiFetch<{
          campaign: CampaignDetail;
          linkedFunnels: FunnelOption[];
          availableFunnels: FunnelOption[];
        }>(`/api/campaigns/${id}`),
        apiFetch<CampaignAnalytics>(`/api/campaigns/${id}/analytics`).catch(() => null),
      ]);
      setCampaign(res.campaign);
      setLinkedFunnels(res.linkedFunnels || []);
      setAvailableFunnels(res.availableFunnels || []);
      if (aRes) setAnalytics(aRes);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar campanha.',
      });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-10 text-center text-xs text-zinc-500">
        Carregando cockpit do lançamento...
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

  const pendingSchedules = campaign.scheduledActions.filter((s) => s.status === 'pending').length;

  const tabs: Array<{ id: TabKey; label: string; icon: typeof Link2; badge?: number }> = [
    { id: 'overview', label: 'Visão Geral & Link', icon: Link2 },
    { id: 'groups', label: 'Grupos', icon: Users, badge: campaign.groups.length },
    { id: 'scheduler', label: 'Disparos & Cronograma', icon: CalendarClock, badge: pendingSchedules || undefined },
    { id: 'guardian', label: 'Guardiã & 1x1', icon: Shield },
    { id: 'analytics', label: 'SuperLeads & Relatórios', icon: TrendingUp },
  ];

  return (
    <div className="space-y-6">
      {/* Header / Breadcrumb */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
              <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-100">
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
            <p className="mt-0.5 truncate text-xs text-zinc-400">
              Chip: {campaign.instance.name} ·{' '}
              {campaign.instance.status === 'connected' ? 'Conectado' : 'Desconectado'} · Virada em{' '}
              {campaign.maxMembersPerGroup} membros ou {campaign.maxClicksPerGroup} cliques
            </p>
          </div>
        </div>
      </div>

      {/* Feedback Toast */}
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
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Clean 5-Tab Bar (horizontally scrollable on narrow screens) */}
      <div className="border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111114] p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-emerald-400' : 'text-zinc-500'}`} />
                {tab.label}
                {tab.badge !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Tab View */}
      {activeTab === 'overview' && (
        <CampaignSmartLinkTab
          campaign={campaign}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
          onSwitchTab={setActiveTab}
        />
      )}
      {activeTab === 'groups' && (
        <CampaignGroupsTab
          campaign={campaign}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'scheduler' && (
        <CampaignSchedulerTab
          campaign={campaign}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'guardian' && (
        <CampaignGuardianTab
          campaign={campaign}
          linkedFunnels={linkedFunnels}
          availableFunnels={availableFunnels}
          onUpdated={loadCampaign}
          onFeedback={setFeedback}
        />
      )}
      {activeTab === 'analytics' && (
        <CampaignAnalyticsTab
          campaign={campaign}
          analytics={analytics}
          onFeedback={setFeedback}
        />
      )}
    </div>
  );
}

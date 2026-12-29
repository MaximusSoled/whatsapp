'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Layers,
  LayoutGrid,
  Lock,
  Search,
  Send,
  Settings,
  Unlock,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ProjectProvider } from '@/components/projects/ProjectContext';
import { CampaignGroupsTab } from '@/components/campaigns/CampaignGroupsTab';
import { CampaignSchedulerTab } from '@/components/campaigns/CampaignSchedulerTab';
import { CampaignSettingsDrawer } from '@/components/campaigns/CampaignSettingsDrawer';
import { GroupIdentityDrawer } from '@/components/campaigns/GroupIdentityDrawer';
import { SurveyBuilderDrawer } from '@/components/campaigns/SurveyBuilderDrawer';
import type {
  CampaignDetail,
  FunnelOption,
  InstanceOption,
  ScheduleItem,
} from '@/components/campaigns/types';

const PHASE_FILTERS = [
  { key: 'all', label: 'Todos' },
  { key: 'captacao', label: 'Captação' },
  { key: 'aquecimento', label: 'Aquecimento' },
  { key: 'engajamento', label: 'Engajamento' },
  { key: 'aula_20h', label: 'Aula' },
  { key: 'ao_vivo', label: 'AO VIVO' },
  { key: 'carrinho_aberto', label: 'Oferta' },
  { key: 'ultimas_horas', label: 'Últimas horas' },
  { key: 'encerrado', label: 'Fechamento' },
  { key: 'pos_venda', label: 'Pós-fechamento' },
] as const;

function getSearchableTitle(item: ScheduleItem): string {
  if (item.payload?.title?.trim()) return item.payload.title.trim();
  if (item.actionType === 'open_group') return 'Abrir grupos';
  if (item.actionType === 'close_group') return 'Fechar grupos';
  if (item.actionType === 'update_meta') return 'Trocar capa e nome';
  const mt = item.payload?.blocks?.[0]?.type || item.payload?.messageType || 'text';
  if (mt === 'poll') return 'Enquete nos grupos';
  if (mt === 'ptt' || mt === 'audio') return 'Áudio nos grupos';
  if (mt === 'image') return 'Imagem nos grupos';
  if (mt === 'video') return 'Vídeo nos grupos';
  if (mt === 'document') return 'PDF nos grupos';
  return 'Mensagem nos grupos';
}

function getSearchableSnippet(item: ScheduleItem): string {
  return (
    item.payload?.text ||
    item.payload?.blocks?.find((b) => b.text?.trim())?.text ||
    item.payload?.nameTemplate ||
    item.payload?.followUpText ||
    ''
  ).trim();
}

function CampaignCanvasInner() {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [instances, setInstances] = useState<InstanceOption[]>([]);
  const [linkedFunnels, setLinkedFunnels] = useState<FunnelOption[]>([]);
  const [availableFunnels, setAvailableFunnels] = useState<FunnelOption[]>([]);
  const [allCampaigns, setAllCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [resetSignal, setResetSignal] = useState(0);
  const [shifting, setShifting] = useState(false);

  // Overlays / Drawers (ALL closed by default — NO-06)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [groupsModalOpen, setGroupsModalOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [identityOpts, setIdentityOpts] = useState<{
    phaseTag?: string;
    groupIds?: string[];
    editing?: ScheduleItem | null;
  }>({});

  // Quick search (Ctrl+K)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [focusScheduleId, setFocusScheduleId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Footer chip health popover
  const [healthOpen, setHealthOpen] = useState(false);

  const showFeedback = useCallback((fb: { type: 'ok' | 'err'; text: string }) => {
    setFeedback(fb);
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4200);
    return () => clearTimeout(t);
  }, [feedback]);

  const loadCampaign = useCallback(async () => {
    try {
      const [res, iRes, cRes] = await Promise.all([
        apiFetch<{
          campaign: CampaignDetail;
          linkedFunnels: FunnelOption[];
          availableFunnels: FunnelOption[];
        }>(`/api/campaigns/${id}`),
        apiFetch<{ instances: InstanceOption[] }>('/api/instances').catch(() => ({
          instances: [],
        })),
        apiFetch<{ campaigns: Array<{ id: string; name: string }> }>('/api/campaigns').catch(
          () => ({ campaigns: [] }),
        ),
      ]);
      setCampaign(res.campaign);
      setLinkedFunnels(res.linkedFunnels || []);
      setAvailableFunnels(res.availableFunnels || []);
      setInstances(iRes.instances || []);
      setAllCampaigns((cRes.campaigns || []).map((c) => ({ id: c.id, name: c.name })));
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

  // Global keyboard shortcuts: Ctrl+K (search), Escape (close overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setGroupsModalOpen(false);
        setHealthOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    } else {
      setSearchQuery('');
    }
  }, [searchOpen]);

  async function handleShiftPending(offsetDays: number) {
    if (!campaign) return;
    const label = offsetDays > 0 ? `+${offsetDays} dia(s)` : `${offsetDays} dia(s)`;
    if (
      !window.confirm(
        `Deslocar TODOS os agendamentos pendentes de "${campaign.name}" em ${label}?`,
      )
    ) {
      return;
    }
    setShifting(true);
    try {
      const res = await apiFetch<{ shifted: number }>(
        `/api/campaigns/${campaign.id}/schedules/shift`,
        {
          method: 'POST',
          body: JSON.stringify({ offsetMinutes: offsetDays * 24 * 60 }),
        },
      );
      setFeedback({
        type: 'ok',
        text: `${res.shifted} agendamento(s) deslocado(s) em ${label}.`,
      });
      await loadCampaign();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao deslocar datas.',
      });
    } finally {
      setShifting(false);
    }
  }

  const stats = useMemo(() => {
    const actions = campaign?.scheduledActions || [];
    const daySet = new Set<string>();
    let pending = 0;
    let done = 0;
    let failed = 0;
    const byPhase: Record<string, number> = {};
    for (const s of actions) {
      const d = new Date(s.scheduledFor);
      daySet.add(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      );
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'done') done += 1;
      else if (s.status === 'failed') failed += 1;
      const ph = s.payload?.phaseTag || '';
      if (ph) byPhase[ph] = (byPhase[ph] || 0) + 1;
    }
    return {
      total: actions.length,
      days: daySet.size,
      pending,
      done,
      failed,
      byPhase,
    };
  }, [campaign]);

  const searchResults = useMemo(() => {
    if (!campaign) return [];
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...campaign.scheduledActions].sort(
      (a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime(),
    );
    if (!q) return sorted.slice(0, 30);
    return sorted
      .filter((item) => {
        const hay = `${getSearchableTitle(item)} ${getSearchableSnippet(item)} ${item.payload?.phaseTag || ''} ${item.actionType}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 30);
  }, [campaign, searchQuery]);

  // Active project chips relevant to this campaign (principal + explicit reservas — NO-04)
  const campaignChips = useMemo(() => {
    if (!campaign) return [];
    const ids = new Set<string>([
      campaign.instance.id,
      ...(campaign.autoProvisionConfig?.backupInstanceIds || []),
    ]);
    const matched = instances.filter((i) => ids.has(i.id));
    if (matched.length === 0) {
      return [
        {
          id: campaign.instance.id,
          name: campaign.instance.name,
          status: campaign.instance.status,
          role: 'Principal',
        },
      ];
    }
    const backupIds = campaign.autoProvisionConfig?.backupInstanceIds || [];
    return matched.map((inst) => {
      const backupIdx = backupIds.indexOf(inst.id);
      return {
        id: inst.id,
        name: inst.name,
        status: inst.status,
        role:
          inst.id === campaign.instance.id
            ? 'Principal'
            : `${backupIdx + 1}º reserva`,
      };
    });
  }, [campaign, instances]);

  const onlineChipsCount = campaignChips.filter(
    (c) => c.status === 'connected' || c.status === 'open',
  ).length;

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#09090b] text-xs text-zinc-400">
        Carregando canvas do lançamento...
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[#09090b] px-6 text-center">
        <p className="text-sm font-medium text-zinc-200">Lançamento não encontrado</p>
        <Link
          href="/campaigns"
          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para Lançamentos
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Compact Topbar (mirroring /funnels/[id]) */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-[#0c0c0e] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href="/campaigns"
            title="Voltar para Lançamentos"
            aria-label="Voltar para Lançamentos"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Configurações do lançamento"
            aria-label="Configurações do lançamento"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <h1 className="truncate text-[13px] font-semibold text-zinc-100">
            {campaign.name}
          </h1>
          <span
            className={`hidden shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline-flex ${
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

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            title="Buscar etapa (Ctrl+K)"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-900"
          >
            <Search className="h-3 w-3 text-zinc-400" />
            <span className="hidden sm:inline">Buscar</span>
          </button>

          {stats.pending > 0 && (
            <div className="hidden items-center rounded-md border border-zinc-800 bg-zinc-950 text-[11px] sm:inline-flex">
              <button
                type="button"
                disabled={shifting}
                onClick={() => void handleShiftPending(-1)}
                title="Recuar todos os pendentes em 1 dia"
                className="rounded-l-md px-2 py-1 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-40"
              >
                -1d
              </button>
              <button
                type="button"
                disabled={shifting}
                onClick={() => void handleShiftPending(1)}
                title="Avançar todos os pendentes em 1 dia"
                className="rounded-r-md border-l border-zinc-800 px-2 py-1 text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-40"
              >
                +1d
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setResetSignal((n) => n + 1)}
            className="hidden items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-900 md:inline-flex"
          >
            <LayoutGrid className="h-3 w-3 text-zinc-400" />
            Auto-organizar
          </button>

          <Link
            href={`/campaigns/${campaign.id}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-800"
          >
            Painel
          </Link>
        </div>
      </header>

      {/* Phase Navigation Bar */}
      <nav className="z-20 flex h-10 shrink-0 items-center justify-between gap-3 overflow-x-auto border-b border-zinc-800/80 bg-[#0b0b0e] px-3">
        <div className="inline-flex shrink-0 items-center gap-1">
          {PHASE_FILTERS.map((phase) => {
            const count =
              phase.key === 'all' ? stats.total : stats.byPhase[phase.key] || 0;
            const active = phaseFilter === phase.key;
            if (phase.key !== 'all' && count === 0 && !active) return null;
            return (
              <button
                key={phase.key}
                type="button"
                onClick={() => setPhaseFilter(phase.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'border border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                {phase.label}
                <span className="font-mono text-[10px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <p className="hidden shrink-0 whitespace-nowrap font-mono text-[11px] text-zinc-500 md:block">
          {stats.days} {stats.days === 1 ? 'dia' : 'dias'} · {stats.total}{' '}
          {stats.total === 1 ? 'ação' : 'ações'} · {campaign.groups.length}{' '}
          {campaign.groups.length === 1 ? 'grupo' : 'grupos'}
        </p>
      </nav>

      {/* Main Full-Viewport Canvas + Reused Real Composer Drawer */}
      <main className="relative flex min-h-0 flex-1 flex-col">
        <CampaignSchedulerTab
          canvasOnly
          campaign={campaign}
          externalPhaseFilter={phaseFilter}
          canvasResetSignal={resetSignal}
          focusScheduleId={focusScheduleId}
          onFocusHandled={() => setFocusScheduleId(null)}
          onOpenGroups={() => setGroupsModalOpen(true)}
          onUpdated={loadCampaign}
          onFeedback={showFeedback}
          onOpenIdentityDrawer={(opts) => {
            setIdentityOpts({
              phaseTag: opts?.phaseTag,
              editing: opts?.editing || null,
            });
            setIdentityOpen(true);
          }}
          onOpenSurveyDrawer={() => setSurveyOpen(true)}
        />
      </main>

      {/* Compact Telemetry Footer */}
      <footer className="relative z-20 flex h-9 shrink-0 items-center justify-between gap-3 border-t border-zinc-800/80 bg-[#0c0c0e] px-3 text-[11px] text-zinc-400">
        <div className="flex items-center gap-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setHealthOpen((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            {onlineChipsCount === 0 ? (
              <WifiOff className="h-3.5 w-3.5 text-rose-400" />
            ) : (
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            )}
            <span className="font-mono tabular-nums">
              {onlineChipsCount}/{campaignChips.length}
            </span>
            <span className="hidden sm:inline">números online</span>
            {healthOpen ? (
              <ChevronDown className="h-3 w-3 text-zinc-500" />
            ) : (
              <ChevronUp className="h-3 w-3 text-zinc-500" />
            )}
          </button>

          <span className="hidden text-zinc-700 sm:inline">•</span>
          <span className="hidden shrink-0 items-center gap-1 font-mono tabular-nums text-amber-400 sm:inline-flex">
            {stats.pending} na fila
          </span>
          <span className="hidden shrink-0 items-center gap-1 font-mono tabular-nums text-emerald-400 sm:inline-flex">
            {stats.done} enviados
          </span>
          {stats.failed > 0 && (
            <span className="hidden shrink-0 items-center gap-1 font-mono tabular-nums text-rose-400 sm:inline-flex">
              {stats.failed} falhas
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setGroupsModalOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 text-zinc-400 transition hover:text-emerald-300"
        >
          <Users className="h-3.5 w-3.5" />
          Gerenciar grupos ({campaign.groups.length})
        </button>

        {healthOpen && (
          <div className="fixed bottom-11 left-3 z-40 w-72 space-y-2.5 rounded-2xl border border-zinc-800 bg-[#141417]/95 p-3.5 text-xs shadow-2xl backdrop-blur-md">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100">Saúde dos números</span>
              <button
                type="button"
                onClick={() => setHealthOpen(false)}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {campaignChips.map((chip) => {
                const online = chip.status === 'connected' || chip.status === 'open';
                return (
                  <div
                    key={chip.id}
                    className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-100">{chip.name}</p>
                      <p className="text-[10px] text-zinc-500">{chip.role}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        online
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {online ? 'Online' : 'Offline'}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-[10.5px] leading-snug text-zinc-500">
              Apenas o número principal e reservas selecionados explicitamente para este lançamento.
            </p>
          </div>
        )}
      </footer>

      {/* Toast Feedback */}
      {feedback && (
        <div
          className={`fixed right-4 top-14 z-[70] flex max-w-sm items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-md ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-zinc-950/95 text-emerald-300'
              : 'border-rose-500/40 bg-zinc-950/95 text-rose-300'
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

      {/* Quick Search Modal (Ctrl+K) */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-4 pt-20 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex items-center gap-2.5 border-b border-zinc-800 px-3.5 py-3">
              <Search className="h-4 w-4 text-zinc-500" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar mensagem, enquete, áudio, fase..."
                className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-1.5">
              {searchResults.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  Nenhuma etapa encontrada para essa busca.
                </p>
              ) : (
                searchResults.map((item) => {
                  const d = new Date(item.scheduledFor);
                  const when = `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPhaseFilter('all');
                        setFocusScheduleId(item.id);
                        setSearchOpen(false);
                      }}
                      className="flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-zinc-800/80"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        {item.actionType === 'open_group' ? (
                          <Unlock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : item.actionType === 'close_group' ? (
                          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        ) : item.actionType === 'update_meta' ? (
                          <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                        ) : (
                          <Send className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-zinc-100">
                            {getSearchableTitle(item)}
                          </p>
                          {getSearchableSnippet(item) && (
                            <p className="line-clamp-1 text-[11px] text-zinc-500">
                              {getSearchableSnippet(item)}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] tabular-nums text-zinc-400">
                        <Clock className="h-3 w-3 text-zinc-600" />
                        {when}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Groups Management Modal with Backdrop Blur */}
      {groupsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGroupsModalOpen(false);
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d0d10] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 bg-[#111114] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Gerenciar Grupos</h2>
                <p className="text-[11px] text-zinc-500">
                  Acompanhe ocupação, ordem e números reservas deste lançamento.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupsModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Fechar grupos"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <CampaignGroupsTab
                campaign={campaign}
                onUpdated={loadCampaign}
                onFeedback={showFeedback}
                onOpenIdentityDrawer={(opts) => {
                  setGroupsModalOpen(false);
                  setIdentityOpts({ groupIds: opts?.groupIds });
                  setIdentityOpen(true);
                }}
                onOpenSettings={() => {
                  setGroupsModalOpen(false);
                  setSettingsOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Reused Slide-Over Drawers */}
      <GroupIdentityDrawer
        open={identityOpen}
        campaign={campaign}
        initialPhaseTag={identityOpts.phaseTag}
        initialSelectedGroupIds={identityOpts.groupIds}
        editingSchedule={identityOpts.editing}
        onClose={() => setIdentityOpen(false)}
        onSaved={loadCampaign}
        onFeedback={showFeedback}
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
        onFeedback={showFeedback}
      />

      <SurveyBuilderDrawer
        open={surveyOpen}
        campaign={campaign}
        onClose={() => setSurveyOpen(false)}
        onSaved={loadCampaign}
        onFeedback={showFeedback}
      />
    </div>
  );
}

export default function CampaignCanvasPage() {
  return (
    <ProjectProvider>
      <CampaignCanvasInner />
    </ProjectProvider>
  );
}

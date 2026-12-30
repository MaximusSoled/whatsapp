'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertCircle,
  Plus,
  Send,
  Smartphone,
  CheckCheck,
  Bot,
  User,
  Circle,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatExecutionStatus } from '@/lib/labels';

interface DayMetric {
  label: string;
  dateKey: string;
  executed: number;
  failed: number;
  followUps: number;
  replies: number;
  successRate: number;
}

interface InboxItem {
  id: string;
  name: string;
  phone: string;
  tags: string[];
  utmSource?: string | null;
  lastMessage: string;
  lastAt: string;
}

interface DashboardData {
  summary: {
    connectedChips: number;
    totalChips: number;
    activeFunnels: number;
    totalExecutions: number;
    completed: number;
    failed: number;
    followUpsPending: number;
    waitingReply: number;
    running: number;
    broadcastItemsCount: number;
    replyRate: number;
  };
  automationSplit?: {
    automated: number;
    manual: number;
  };
  hourlyHeatmap?: number[][];
  recentInbox?: InboxItem[];
  latestRun: {
    id: string;
    funnelName: string;
    folder: string;
    contactPhone: string;
    contactName: string | null;
    status: string;
    updatedAt: string;
  } | null;
  last14Days: DayMetric[];
  recentExecutions: Array<{
    id: string;
    funnelId: string;
    funnelName: string;
    folder: string;
    contact: string;
    status: string;
    updatedAt: string;
  }>;
}

function MiniBarChart({
  title,
  subtitle,
  values,
  colorFn,
  legend,
}: {
  title: string;
  subtitle: string;
  values: number[];
  colorFn: (v: number, idx: number) => string;
  legend?: string;
}) {
  const max = Math.max(...values, 1);
  return (
    <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
      <div className="text-[13px] font-medium text-zinc-200">{title}</div>
      <div className="text-[11px] text-zinc-500">{subtitle}</div>
      <div className="mt-5 flex h-24 items-end gap-1.5">
        {values.map((v, idx) => {
          const heightPct = v > 0 ? Math.max(14, Math.round((v / max) * 100)) : 4;
          return (
            <div
              key={idx}
              title={`${v}`}
              className={`flex-1 rounded-t-[2px] transition-all ${
                v > 0 ? colorFn(v, idx) : 'bg-zinc-800/60'
              }`}
              style={{ height: `${heightPct}%` }}
            />
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-600">
        <span>14 dias atrás</span>
        <span>Hoje</span>
      </div>
      {legend && <div className="mt-2 text-[10px] text-zinc-500">{legend}</div>}
    </div>
  );
}

const STATUS_BADGE: Record<string, string> = {
  completed: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20',
  running: 'bg-sky-500/15 text-sky-400 border-sky-500/20',
  waiting_reply: 'bg-amber-500/15 text-amber-400 border-amber-500/20',
  waiting_delay: 'bg-teal-500/15 text-teal-300 border-teal-500/20',
  paused: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  canceled: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  failed: 'bg-rose-500/15 text-rose-400 border-rose-500/20',
};

interface CampaignSummary {
  id: string;
  name: string;
  status: string;
  groups?: Array<{ memberCount: number }>;
  _count?: { groups: number };
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [connectedIntegrations, setConnectedIntegrations] = useState(0);
  const [onboardingDismissed, setOnboardingDismissed] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  function loadDashboard() {
    setLoadError(null);
    Promise.all([
      apiFetch<DashboardData>('/api/analytics/dashboard'),
      apiFetch<{ campaigns?: CampaignSummary[] }>('/api/campaigns').catch(() => ({ campaigns: [] })),
      apiFetch<{ summary?: { connectedCount?: number } }>('/api/integrations').catch(() => ({
        summary: { connectedCount: 0 },
      })),
    ])
      .then(([dash, camp, intg]) => {
        setData(dash);
        setCampaigns(camp.campaigns || []);
        setConnectedIntegrations(intg.summary?.connectedCount || 0);
      })
      .catch((err) => {
        setLoadError(
          err instanceof Error ? err.message : 'Não foi possível carregar os dados do painel.',
        );
      });
  }

  useEffect(() => {
    try {
      setOnboardingDismissed(localStorage.getItem('zl_onboarding_dismissed') === '1');
    } catch {
      setOnboardingDismissed(false);
    }
    loadDashboard();
  }, []);

  function dismissOnboarding() {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem('zl_onboarding_dismissed', '1');
    } catch {
      // ignore storage errors
    }
  }

  const summary = data?.summary;
  const days = data?.last14Days || [];
  const campaignsCount = campaigns.length;

  const step1Done = (summary?.connectedChips ?? 0) > 0;
  const step2Done = campaignsCount > 0 || (summary?.activeFunnels ?? 0) > 0;
  const step3Done = connectedIntegrations > 0;
  const completedSteps = [step1Done, step2Done, step3Done].filter(Boolean).length;
  const showOnboarding = Boolean(data) && !onboardingDismissed && (!step1Done || !step2Done);

  return (
    <div className="min-w-0 space-y-6">
      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1 font-medium text-rose-200 hover:bg-rose-500/25"
          >
            Tentar novamente
          </button>
        </div>
      )}
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
            Visão Geral
          </h1>
          <p className="text-xs text-zinc-500">
            {summary
              ? `${summary.activeFunnels} ${summary.activeFunnels === 1 ? 'funil ativo' : 'funis ativos'} · ${summary.totalExecutions} ${summary.totalExecutions === 1 ? 'execução' : 'execuções'} · ${summary.replyRate}% taxa de resposta`
              : 'Carregando seu painel...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/campaigns"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" /> Novo Lançamento
          </Link>
          <Link
            href="/funnels"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> Novo Funil
          </Link>
          <Link
            href="/broadcasts"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Send className="h-3.5 w-3.5" /> Disparar 1x1
          </Link>
          <Link
            href="/instances"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Smartphone className={`h-3.5 w-3.5 ${(summary?.connectedChips ?? 0) > 0 ? 'text-emerald-400' : 'text-amber-400'}`} />
            {summary?.connectedChips ?? 0}/{summary?.totalChips ?? 0} WhatsApp
          </Link>
        </div>
      </div>

      {/* Onboarding Checklist (Progressive Disclosure) */}
      {showOnboarding && (
        <section className="rounded-2xl border border-emerald-500/25 bg-[#111113] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Primeiros Passos para colocar tudo no ar
                </h2>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {completedSteps} de 3
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Siga esta ordem simples para ativar seus grupos ou automações 1x1 em poucos minutos.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissOnboarding}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
            >
              Ocultar <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.round((completedSteps / 3) * 100)}%` }}
            />
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${step1Done ? 'border-emerald-500/30 bg-emerald-500/[0.04]' : 'border-zinc-800 bg-zinc-950'}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                  {step1Done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  1. Conectar seu WhatsApp
                </div>
                <p className="text-[11px] text-zinc-400">
                  Escaneie o QR Code com o celular para enviar mensagens e gerenciar grupos.
                </p>
              </div>
              <Link
                href="/instances"
                className="inline-flex w-fit items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                {step1Done ? 'Gerenciar WhatsApp' : 'Conectar agora'} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <div className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${step2Done ? 'border-emerald-500/30 bg-emerald-500/[0.04]' : 'border-zinc-800 bg-zinc-950'}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                  {step2Done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-zinc-500" />
                  )}
                  2. Criar sua 1ª automação
                </div>
                <p className="text-[11px] text-zinc-400">
                  Monte um lançamento em grupos ou um funil automático no privado.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Link
                  href="/campaigns"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  Grupos
                </Link>
                <Link
                  href="/funnels"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  Funil 1x1
                </Link>
              </div>
            </div>

            <div className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${step3Done ? 'border-emerald-500/30 bg-emerald-500/[0.04]' : 'border-zinc-800 bg-zinc-950'}`}>
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                  {step3Done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-zinc-500" />
                  )}
                  3. Conectar checkout (opcional)
                </div>
                <p className="text-[11px] text-zinc-400">
                  Integre Hotmart, Kiwify ou Ticto para recuperar PIX e carrinhos sozinho.
                </p>
              </div>
              <Link
                href="/integrations"
                className="inline-flex w-fit items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
              >
                {step3Done ? 'Ver integrações' : 'Configurar checkout'} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Active Launches Pulse Strip */}
      {campaigns.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">Lançamentos Ativos</span>
            <Link href="/campaigns" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
              Ver todos <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.slice(0, 3).map((camp) => {
              const groupsCount = camp._count?.groups ?? camp.groups?.length ?? 0;
              const membersCount = (camp.groups || []).reduce((acc, g) => acc + (g.memberCount || 0), 0);
              return (
                <Link
                  key={camp.id}
                  href={`/campaigns/${camp.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 transition hover:border-emerald-500/40"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-zinc-100">{camp.name}</div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {groupsCount} {groupsCount === 1 ? 'grupo' : 'grupos'} · {membersCount} {membersCount === 1 ? 'membro' : 'membros'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      camp.status === 'active'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {camp.status === 'active' ? 'Ativo' : camp.status === 'finished' ? 'Finalizado' : 'Rascunho'}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Latest Run */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-400">Última Execução</span>
          <Link href="/funnels" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
            Ver funis <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          {data?.latestRun ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                {data.latestRun.status === 'failed' ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                ) : data.latestRun.status === 'completed' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 text-amber-400" />
                )}
                <span
                  className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${
                    STATUS_BADGE[data.latestRun.status] || 'border-zinc-700 bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {formatExecutionStatus(data.latestRun.status)}
                </span>
                <span className="truncate text-xs font-medium text-zinc-200">
                  {data.latestRun.funnelName} ({data.latestRun.folder})
                </span>
              </div>
              <span className="text-xs text-zinc-500">
                {data.latestRun.contactName || data.latestRun.contactPhone} ·{' '}
                {new Date(data.latestRun.updatedAt).toLocaleString('pt-BR')}
              </span>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Nenhuma execução registrada ainda. Ative um funil ou faça um teste no Simulador.
            </p>
          )}
        </div>
      </div>

      {/* 4 Mini Bar Charts (Last 14 days) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MiniBarChart
          title="Funis Executados"
          subtitle={`Total: ${summary?.totalExecutions ?? 0} (últimos 14 dias)`}
          values={days.map((d) => d.executed)}
          colorFn={(_v, i) => (days[i]?.failed > 0 ? 'bg-rose-500' : 'bg-emerald-500')}
          legend="● Concluídos  ● Falhas"
        />
        <MiniBarChart
          title="Envios Agendados"
          subtitle={`Na fila futura: ${summary?.followUpsPending ?? 0}`}
          values={days.map((d) => d.followUps)}
          colorFn={() => 'bg-amber-400'}
          legend={
            (summary?.followUpsPending ?? 0) > 0 && days.every((d) => d.followUps === 0)
              ? '● Histórico 14d vazio (fila programada)'
              : '● Aguardando horário ou pausa'
          }
        />
        <MiniBarChart
          title="Leads que Responderam"
          subtitle={`Aguardando resposta: ${summary?.waitingReply ?? 0}`}
          values={days.map((d) => d.replies)}
          colorFn={() => 'bg-emerald-400'}
          legend={`● Taxa de resposta: ${summary?.replyRate ?? 0}%`}
        />
        <MiniBarChart
          title="Taxa de Sucesso (%)"
          subtitle={`Concluídos: ${summary?.completed ?? 0} · Falhas: ${summary?.failed ?? 0}`}
          values={days.map((d) => d.successRate)}
          colorFn={(v) => (v >= 80 ? 'bg-emerald-500' : v >= 50 ? 'bg-amber-400' : 'bg-rose-500')}
          legend="● ≥80%  ● 50–79%  ● <50%"
        />
      </div>

      {/* Analytics Row */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          {/* Donut Card */}
          {(() => {
            const auto = data?.automationSplit?.automated ?? 0;
            const manual = data?.automationSplit?.manual ?? 0;
            const total = auto + manual;
            const autoPct = total > 0 ? Math.round((auto / total) * 100) : 0;
            const radius = 38;
            const circumference = 2 * Math.PI * radius;
            const autoStroke = total > 0 ? (autoPct / 100) * circumference : 0;

            return (
              <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-zinc-100">Automático vs Manual</h3>
                    <p className="text-[11px] text-zinc-500">
                      Proporção de envios feitos por funis vs disparos manuais
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      total > 0
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                        : 'border-zinc-700 bg-zinc-800/80 text-zinc-400'
                    }`}
                  >
                    {total > 0 ? `${autoPct}% automático` : 'Sem envios ainda'}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-8">
                  <div className="relative flex h-28 w-28 items-center justify-center">
                    <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                      <circle cx="50" cy="50" r={radius} fill="none" stroke="#27272a" strokeWidth="12" />
                      {total > 0 && (
                        <circle
                          cx="50"
                          cy="50"
                          r={radius}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth="12"
                          strokeDasharray={`${autoStroke} ${circumference}`}
                          strokeLinecap="round"
                        />
                      )}
                    </svg>
                    <div className="absolute text-center">
                      <div className="text-base font-bold text-zinc-100">{total}</div>
                      <div className="text-[9px] uppercase tracking-wider text-zinc-500">Total</div>
                    </div>
                  </div>

                  <div className="min-w-[180px] flex-1 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2">
                      <span className="flex items-center gap-2 text-zinc-300">
                        <Bot className="h-3.5 w-3.5 text-emerald-400" /> Funis Automáticos
                      </span>
                      <span className="font-semibold text-zinc-100">{auto}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2">
                      <span className="flex items-center gap-2 text-zinc-300">
                        <User className="h-3.5 w-3.5 text-zinc-400" /> Disparos &amp; Notas
                      </span>
                      <span className="font-semibold text-zinc-100">{manual}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Hourly Heatmap Card (7 days x 24h) */}
          {(() => {
            const matrix = data?.hourlyHeatmap || Array.from({ length: 7 }, () => Array(24).fill(0));
            const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
            const maxVal = Math.max(1, ...matrix.flat());

            return (
              <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
                <div className="mb-3">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Horários com mais movimentação
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Interações e entradas de leads ao longo da semana (00h às 23h)
                  </p>
                </div>
                <div className="overflow-x-auto pb-1">
                  <div className="min-w-[420px] space-y-1">
                    {matrix.map((hours, dIdx) => (
                      <div key={dIdx} className="flex items-center gap-1.5">
                        <span className="w-7 shrink-0 text-[10px] text-zinc-500">
                          {dayLabels[dIdx]}
                        </span>
                        <div className="grid flex-1 grid-cols-24 gap-1">
                          {hours.map((val, hIdx) => {
                            const ratio = val / maxVal;
                            const cellClass =
                              val === 0
                                ? 'bg-zinc-900'
                                : ratio > 0.7
                                  ? 'bg-emerald-500'
                                  : ratio > 0.4
                                    ? 'bg-emerald-500/65'
                                    : 'bg-emerald-500/30';
                            return (
                              <div
                                key={hIdx}
                                title={`${dayLabels[dIdx]} ${String(hIdx).padStart(2, '0')}h: ${val}`}
                                className={`h-3.5 rounded-[3px] ${cellClass}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pl-8 pt-1 text-[9px] text-zinc-600">
                      <span>00h</span>
                      <span>06h</span>
                      <span>12h</span>
                      <span>18h</span>
                      <span>23h</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Recent Inbox */}
        <div className="flex min-w-0 flex-col rounded-xl border border-zinc-800/80 bg-[#111113] p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Conversas &amp; Leads Recentes</h3>
              <p className="text-[11px] text-zinc-500">Clique para abrir a ficha completa do lead</p>
            </div>
            <Link href="/leads" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200">
              Ver todos <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="flex-1 divide-y divide-zinc-800/70">
            {(data?.recentInbox || []).length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                Nenhuma conversa recente registrada ainda.
              </div>
            ) : (
              data!.recentInbox!.map((item) => (
                <Link
                  key={item.id}
                  href={`/leads/${item.id}`}
                  className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-3 transition hover:bg-zinc-900/40"
                >
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-xs font-semibold text-zinc-200">
                    {item.name.slice(0, 2).toUpperCase()}
                    <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#111113] bg-emerald-500" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-zinc-100">{item.name}</p>
                      <span className="shrink-0 text-[10px] text-zinc-500">
                        {new Date(item.lastAt).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-zinc-400">
                      <CheckCheck className="h-3 w-3 shrink-0 text-sky-400" />
                      <span className="truncate">{item.lastMessage}</span>
                    </p>
                    {(item.tags.length > 0 || item.utmSource) && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {item.utmSource && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase text-sky-400">
                            {item.utmSource}
                          </span>
                        )}
                        {item.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase text-emerald-400"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Executions List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-400">Atividades Recentes dos Funis</span>
          <Link href="/funnels" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
            Ver funis <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-[#111113]">
          {(data?.recentExecutions || []).length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Sem execuções recentes.
            </div>
          ) : (
            data!.recentExecutions.map((exec) => (
              <div
                key={exec.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-zinc-900/50"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Link
                    href={`/funnels/${exec.funnelId}`}
                    className="truncate font-medium text-zinc-200 hover:text-emerald-400"
                  >
                    {exec.funnelName}
                  </Link>
                  <span className="hidden truncate text-zinc-500 sm:inline">
                    · {exec.contact}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    STATUS_BADGE[exec.status] || 'border-zinc-700 bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {formatExecutionStatus(exec.status)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

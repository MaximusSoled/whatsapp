'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Clock, AlertCircle, Plus, Send, Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface DayMetric {
  label: string;
  dateKey: string;
  executed: number;
  failed: number;
  followUps: number;
  replies: number;
  successRate: number;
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
    <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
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
        <span>14d atrás</span>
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
  waiting_delay: 'bg-purple-500/15 text-purple-400 border-purple-500/20',
  failed: 'bg-rose-500/15 text-rose-400 border-rose-500/20',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'done',
  running: 'running',
  waiting_reply: 'aguardando resposta',
  waiting_delay: 'follow-up agendado',
  failed: 'failed',
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    apiFetch<DashboardData>('/api/analytics/dashboard')
      .then(setData)
      .catch(() => {});
  }, []);

  const summary = data?.summary;
  const days = data?.last14Days || [];

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
            Dashboard de Automação
          </h1>
          <p className="text-xs text-zinc-500">
            {summary
              ? `${summary.activeFunnels} fluxos ativos · ${summary.totalExecutions} execuções · ${summary.replyRate}% taxa de resposta`
              : 'Carregando métricas...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/funnels"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> Novo Fluxo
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
            <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
            {summary?.connectedChips ?? 0}/{summary?.totalChips ?? 0} Chips
          </Link>
        </div>
      </div>

      {/* Latest Run */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-400">Última Execução</span>
          <Link href="/funnels" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
            Ver fluxos <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          {data?.latestRun ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {data.latestRun.status === 'failed' ? (
                  <AlertCircle className="h-4 w-4 text-rose-400" />
                ) : data.latestRun.status === 'completed' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Clock className="h-4 w-4 text-amber-400" />
                )}
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                  {STATUS_LABEL[data.latestRun.status] || data.latestRun.status}
                </span>
                <span className="font-mono text-xs text-zinc-500">{data.latestRun.id}</span>
                <span className="text-xs font-medium text-zinc-200">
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
              Nenhuma execução registrada ainda. Dispare um fluxo ou teste no Simulador.
            </p>
          )}
        </div>
      </div>

      {/* 4 Mini Bar Charts (Last 14 days) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MiniBarChart
          title="Fluxos Executados"
          subtitle={`Total: ${summary?.totalExecutions ?? 0} (últimos 14 dias)`}
          values={days.map((d) => d.executed)}
          colorFn={(_v, i) => (days[i]?.failed > 0 ? 'bg-rose-500' : 'bg-emerald-500')}
          legend="● Concluídos  ● Falhas"
        />
        <MiniBarChart
          title="Follow-ups Agendados"
          subtitle={`Em espera agora: ${summary?.followUpsPending ?? 0}`}
          values={days.map((d) => d.followUps)}
          colorFn={() => 'bg-amber-400'}
          legend="● Aguardando delay / horário"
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
          legend="● >=80%  ● 50–79%  ● <50%"
        />
      </div>

      {/* Recent Executions List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-400">Execuções Recentes &amp; Follow-ups</span>
          <Link href="/funnels" className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300">
            Ver todos <ArrowRight className="h-3 w-3" />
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
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                    FUN-{exec.id.slice(0, 4)}
                  </span>
                  <Link
                    href={`/funnels/${exec.funnelId}`}
                    className="truncate font-medium text-zinc-200 hover:text-emerald-400"
                  >
                    {exec.funnelName}
                  </Link>
                  <span className="hidden sm:inline text-zinc-500 truncate">
                    · {exec.contact}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    STATUS_BADGE[exec.status] || 'bg-zinc-800 text-zinc-400 border-zinc-700'
                  }`}
                >
                  {STATUS_LABEL[exec.status] || exec.status}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

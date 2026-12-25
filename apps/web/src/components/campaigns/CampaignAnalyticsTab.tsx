'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Award,
  Download,
  Send,
  TrendingUp,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import type { CampaignAnalytics, CampaignDetail } from './types';

interface CampaignAnalyticsTabProps {
  campaign: CampaignDetail;
  analytics: CampaignAnalytics | null;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

export function CampaignAnalyticsTab({
  campaign,
  analytics,
  onFeedback,
}: CampaignAnalyticsTabProps) {
  const router = useRouter();

  function sendToBroadcast(phones: string[], label: string) {
    if (phones.length === 0) return;
    sessionStorage.setItem(
      'broadcast_prefill',
      JSON.stringify({ name: `${campaign.name} — ${label}`, phones }),
    );
    router.push('/broadcasts');
  }

  async function handleExportCsv() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/campaigns/${campaign.id}/export-contacts`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Falha ao exportar contatos.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `contatos-${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao exportar CSV.' });
    }
  }

  if (!analytics) {
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-10 text-center text-xs text-zinc-500">
        Carregando métricas da campanha...
      </div>
    );
  }

  const { clicks, joins, leaves, activeMembers, retentionRate } = analytics.funnel;
  const maxBar = Math.max(1, clicks, joins, activeMembers);

  return (
    <div className="space-y-6">
      {/* Funnel + Quick 1x1 Actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="min-w-0 space-y-5 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              Funil de Captação &amp; Retenção
            </h2>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Exportar CSV
            </button>
          </div>

          <div className="space-y-3.5">
            {[
              { label: 'Cliques no Link Inteligente', value: clicks, color: 'bg-sky-500' },
              { label: 'Entradas registradas', value: joins, color: 'bg-emerald-500' },
              { label: 'Membros ativos nos grupos', value: activeMembers, color: 'bg-emerald-400' },
              { label: 'Saídas registradas', value: leaves, color: 'bg-rose-500' },
            ].map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">{row.label}</span>
                  <span className="font-semibold tabular-nums text-zinc-100">{row.value}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className={`h-full rounded-full transition-all ${row.color}`}
                    style={{ width: `${Math.min(100, Math.round((row.value / maxBar) * 100))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-xs">
            <span className="text-zinc-400">Taxa de retenção (entradas vs. saídas)</span>
            <span className="text-base font-semibold tabular-nums text-emerald-400">
              {retentionRate}%
            </span>
          </div>
        </section>

        <section className="min-w-0 space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-zinc-100">Ações Rápidas no 1x1</h2>
          <p className="text-xs text-zinc-400">
            Envie uma lista pronta direto para o Disparador 1x1 com proteção anti-banimento.
          </p>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={analytics.joinPhones.length === 0}
              onClick={() => sendToBroadcast(analytics.joinPhones, 'Entradas nos Grupos')}
              className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-left text-xs transition hover:border-emerald-500/40 hover:bg-emerald-500/5 disabled:opacity-40"
            >
              <div>
                <p className="font-semibold text-zinc-100">Chamar quem entrou</p>
                <p className="text-[11px] text-zinc-500">
                  {analytics.joinPhones.length} contato(s) registrados
                </p>
              </div>
              <Send className="h-4 w-4 shrink-0 text-emerald-400" />
            </button>

            <button
              type="button"
              disabled={analytics.leavePhones.length === 0}
              onClick={() => sendToBroadcast(analytics.leavePhones, 'Recuperação de Saídas')}
              className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-left text-xs transition hover:border-rose-500/40 hover:bg-rose-500/5 disabled:opacity-40"
            >
              <div>
                <p className="font-semibold text-zinc-100">Recuperar quem saiu</p>
                <p className="text-[11px] text-zinc-500">
                  {analytics.leavePhones.length} contato(s) saíram
                </p>
              </div>
              <Send className="h-4 w-4 shrink-0 text-rose-400" />
            </button>

            <button
              type="button"
              disabled={analytics.topLeads.length === 0}
              onClick={() =>
                sendToBroadcast(
                  analytics.topLeads.map((l) => l.phone),
                  'Top SuperLeads',
                )
              }
              className="flex w-full items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-left text-xs transition hover:border-amber-500/40 hover:bg-amber-500/5 disabled:opacity-40"
            >
              <div>
                <p className="font-semibold text-zinc-100">Falar com os SuperLeads</p>
                <p className="text-[11px] text-zinc-500">
                  {analytics.topLeads.length} leads mais engajados
                </p>
              </div>
              <Award className="h-4 w-4 shrink-0 text-amber-400" />
            </button>
          </div>
        </section>
      </div>

      {/* SuperLeads + Recent Join/Leave Log */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="min-w-0 space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Award className="h-4 w-4 text-amber-400" />
            SuperLeads (Ranking de Engajamento)
          </h2>
          {analytics.topLeads.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              Sem interações registradas nesta campanha ainda.
            </p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {analytics.topLeads.map((lead, idx) => (
                <Link
                  key={lead.contactId}
                  href={`/leads/${lead.contactId}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs transition hover:border-zinc-700"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-900 font-mono text-[10px] font-semibold text-zinc-400">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-zinc-100">
                        {lead.name || lead.phone}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">{lead.lastAction}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                    {lead.score} pts
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="min-w-0 space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-6">
          <h2 className="text-sm font-semibold text-zinc-100">Entradas &amp; Saídas Recentes</h2>
          {analytics.recentActivities.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              Nenhuma atividade registrada nesta campanha ainda.
            </p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {analytics.recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-zinc-200">{act.title}</p>
                    <p className="truncate text-[11px] text-zinc-500">
                      {act.name ? `${act.name} · ${act.phone}` : act.phone}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      act.eventType === 'group_leave'
                        ? 'bg-rose-500/15 text-rose-400'
                        : 'bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    {act.eventType === 'group_leave' ? 'Saiu' : 'Entrou'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

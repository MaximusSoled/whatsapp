'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Send, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

type RetargetSegment =
  | 'not_surveyed'
  | 'no_checkout_click'
  | 'clicked_not_bought'
  | 'hot_not_bought'
  | 'left_group';

interface FunnelSummary {
  id: string;
  name: string;
  active: boolean;
}

interface RetargetPreview {
  segment: RetargetSegment;
  eligibleCount: number;
  skippedBuyers: number;
  skippedAlreadyActive: number;
  cappedCount: number;
  maxBatch: number;
  funnel: FunnelSummary | null;
}

const SEGMENT_OPTIONS: Array<{ value: RetargetSegment; label: string; hint: string }> = [
  {
    value: 'no_checkout_click',
    label: 'Entrou no grupo e não clicou no checkout',
    hint: 'Ideal para lembrar da oferta nos últimos dias',
  },
  {
    value: 'clicked_not_bought',
    label: 'Clicou no checkout e não comprou',
    hint: 'Recuperação direta (exclui compradores automaticamente)',
  },
  {
    value: 'hot_not_bought',
    label: 'Quentes que ainda não compraram',
    hint: 'Leads com temperatura Quente sem compra',
  },
  {
    value: 'not_surveyed',
    label: 'Entrou no grupo e não respondeu pesquisa',
    hint: 'Puxar respostas para qualificar a turma',
  },
  {
    value: 'left_group',
    label: 'Saíram do grupo',
    hint: 'Recuperação de saída ou pesquisa de motivo',
  },
];

interface CampaignRetargetCardProps {
  campaignId: string;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

export function CampaignRetargetCard({ campaignId, onFeedback }: CampaignRetargetCardProps) {
  const [segment, setSegment] = useState<RetargetSegment>('no_checkout_click');
  const [excludeBuyers, setExcludeBuyers] = useState(true);
  const [funnels, setFunnels] = useState<FunnelSummary[]>([]);
  const [selectedFunnelId, setSelectedFunnelId] = useState('');
  const [preview, setPreview] = useState<RetargetPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    apiFetch<{ funnels: FunnelSummary[] }>('/api/funnels')
      .then((res) => {
        const list = res.funnels || [];
        setFunnels(list);
        if (list.length > 0) {
          const firstActive = list.find((f) => f.active) || list[0];
          setSelectedFunnelId((prev) => prev || firstActive.id);
        }
      })
      .catch(() => setFunnels([]));
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingPreview(true);
    const params = new URLSearchParams({
      segment,
      excludeBuyers: String(excludeBuyers),
    });
    if (selectedFunnelId) params.set('funnelId', selectedFunnelId);
    apiFetch<RetargetPreview>(`/api/campaigns/${campaignId}/retarget-preview?${params.toString()}`)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [campaignId, segment, excludeBuyers, selectedFunnelId]);

  const selectedFunnel = funnels.find((f) => f.id === selectedFunnelId) || null;
  const effectiveExcludeBuyers =
    segment === 'clicked_not_bought' || segment === 'hot_not_bought' ? true : excludeBuyers;

  async function handleConfirmDispatch() {
    if (!selectedFunnelId) return;
    setDispatching(true);
    try {
      const res = await apiFetch<{
        started: number;
        skipped: number;
        skippedBuyers: number;
        cappedCount: number;
        funnelName: string;
      }>(`/api/campaigns/${campaignId}/retarget-funnel`, {
        method: 'POST',
        body: JSON.stringify({
          funnelId: selectedFunnelId,
          segment,
          excludeBuyers: effectiveExcludeBuyers,
        }),
      });
      setConfirmOpen(false);
      onFeedback({
        type: 'ok',
        text: `Fluxo "${res.funnelName}" iniciado para ${res.started} lead(s)${res.skippedBuyers > 0 ? ` (${res.skippedBuyers} comprador(es) bloqueado(s))` : ''}.`,
      });
      // Refresh preview counts immediately
      const params = new URLSearchParams({
        segment,
        excludeBuyers: String(effectiveExcludeBuyers),
        funnelId: selectedFunnelId,
      });
      apiFetch<RetargetPreview>(`/api/campaigns/${campaignId}/retarget-preview?${params.toString()}`)
        .then(setPreview)
        .catch(() => {});
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao acionar fluxo X1.',
      });
    } finally {
      setDispatching(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Users className="h-4 w-4 text-emerald-400" />
            Trazer do grupo para o X1 (1 clique)
          </h3>
          <p className="text-xs text-zinc-400">
            Inicia um fluxo no privado apenas para contatos já identificados desta campanha, respeitando a exclusão de compradores.
          </p>
        </div>
        {preview && (
          <span className="inline-flex w-fit shrink-0 items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold tabular-nums text-emerald-300">
            {loadingPreview ? 'Calculando...' : `${preview.eligibleCount} elegível(is)`}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <div className="space-y-1 md:col-span-5">
          <label className="text-[11px] font-medium text-zinc-400">Público da campanha</label>
          <ObsidianSelect
            ariaLabel="Público para trazer ao X1"
            value={segment}
            onChange={(val) => setSegment(val as RetargetSegment)}
            options={SEGMENT_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
              hint: o.hint,
            }))}
          />
        </div>

        <div className="space-y-1 md:col-span-4">
          <label className="text-[11px] font-medium text-zinc-400">Fluxo X1 de destino</label>
          <ObsidianSelect
            ariaLabel="Fluxo X1 de destino"
            value={selectedFunnelId}
            placeholder="Crie um fluxo em Fluxos X1..."
            emptyText="Nenhum fluxo encontrado neste projeto"
            onChange={setSelectedFunnelId}
            options={funnels.map((f) => ({
              value: f.id,
              label: `${f.name}${!f.active ? ' (pausado)' : ''}`,
            }))}
          />
        </div>

        <div className="flex items-end md:col-span-3">
          <button
            type="button"
            disabled={
              dispatching ||
              loadingPreview ||
              !selectedFunnelId ||
              !selectedFunnel?.active ||
              !preview ||
              preview.eligibleCount === 0
            }
            onClick={() => setConfirmOpen(true)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Send className="h-3.5 w-3.5" />
            Disparar para X1
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={effectiveExcludeBuyers}
            disabled={segment === 'clicked_not_bought' || segment === 'hot_not_bought'}
            onChange={(e) => setExcludeBuyers(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-500 disabled:opacity-60"
          />
          <span>Não disparar para quem já comprou</span>
        </label>

        {preview && (
          <div className="flex flex-wrap items-center gap-3 tabular-nums text-[10.5px] text-zinc-500">
            {preview.skippedBuyers > 0 && <span>{preview.skippedBuyers} comprador(es) bloqueado(s)</span>}
            {preview.skippedAlreadyActive > 0 && (
              <span>{preview.skippedAlreadyActive} já estão neste fluxo</span>
            )}
            {preview.cappedCount > 0 && (
              <span className="text-amber-300">
                Limite de {preview.maxBatch} por lote (+{preview.cappedCount} ficam para o próximo)
              </span>
            )}
          </div>
        )}
      </div>

      {selectedFunnel && !selectedFunnel.active && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            O fluxo &ldquo;{selectedFunnel.name}&rdquo; está pausado. Ative-o antes de iniciar o disparo.
          </span>
          <Link
            href={`/funnels/${selectedFunnel.id}`}
            className="rounded-lg border border-amber-500/40 bg-zinc-950/60 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-zinc-900"
          >
            Abrir fluxo
          </Link>
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        title="Iniciar fluxo X1 para o público do grupo?"
        description={
          preview && selectedFunnel
            ? `Isso vai colocar ${preview.eligibleCount} lead(s) no fluxo "${selectedFunnel.name}". Compradores permanecem protegidos${
                preview.skippedBuyers > 0 ? ` (${preview.skippedBuyers} ignorado(s))` : ''
              } e se o fluxo usar número da API Oficial, o envio fica estritamente nele.`
            : ''
        }
        confirmLabel="Iniciar agora"
        variant="warning"
        loading={dispatching}
        onConfirm={() => void handleConfirmDispatch()}
        onCancel={() => {
          if (!dispatching) setConfirmOpen(false);
        }}
      />
    </section>
  );
}

'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { MediaUploadField } from './MediaUploadField';
import type { CampaignDetail, GroupItem, InstanceOption, RemoteGroup } from './types';
import { getActiveRedirectGroup } from './types';

interface CampaignGroupsTabProps {
  campaign: CampaignDetail;
  instances?: InstanceOption[];
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onOpenIdentityDrawer: (opts?: { groupIds?: string[] }) => void;
  onOpenSettings?: () => void;
}

export function CampaignGroupsTab({
  campaign,
  instances = [],
  onUpdated,
  onFeedback,
  onOpenIdentityDrawer,
  onOpenSettings,
}: CampaignGroupsTabProps) {
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [savingReserves, setSavingReserves] = useState(false);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'warning';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Batch Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [prefix, setPrefix] = useState(campaign.name);
  const [count, setCount] = useState(5);
  const [description, setDescription] = useState(campaign.description || '');
  const [photoUrl, setPhotoUrl] = useState('');
  const [initialAdminPhone, setInitialAdminPhone] = useState(campaign.instance?.phoneNumber || '');
  const [onlyAdmins, setOnlyAdmins] = useState(true);
  const [creatingBatch, setCreatingBatch] = useState(false);

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [remoteSearch, setRemoteSearch] = useState('');
  const [selectedJids, setSelectedJids] = useState<string[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [importing, setImporting] = useState(false);

  const activeRedirectGroup = useMemo(() => getActiveRedirectGroup(campaign), [campaign]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return campaign.groups;
    return campaign.groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [campaign.groups, search]);

  const filteredRemote = useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    if (!q) return remoteGroups;
    return remoteGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [remoteGroups, remoteSearch]);

  const totalMembers = campaign.groups.reduce((acc, g) => acc + g.memberCount, 0);
  const totalCapacity = campaign.groups.length * campaign.maxMembersPerGroup;
  const occupancyPct =
    totalCapacity > 0 ? Math.min(100, Math.round((totalMembers / totalCapacity) * 100)) : 0;

  async function handleSyncAll() {
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced: number; total: number }>(
        `/api/campaigns/${campaign.id}/groups/sync`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      onFeedback({
        type: 'ok',
        text: `Sincronizado com o WhatsApp: ${res.synced} de ${res.total} grupos atualizados.`,
      });
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao sincronizar.' });
    } finally {
      setSyncing(false);
    }
  }

  function handleBatchAccess(action: 'open' | 'close', onlySelected = false) {
    const targetCount = onlySelected ? selectedIds.length : campaign.groups.length;
    setConfirmState({
      title: action === 'open' ? `Abrir ${targetCount} grupo(s)?` : `Fechar ${targetCount} grupo(s)?`,
      description:
        action === 'open'
          ? 'Todos os participantes poderão enviar mensagens nos grupos alvo.'
          : 'Apenas administradores poderão enviar mensagens nos grupos alvo.',
      confirmLabel: action === 'open' ? 'Abrir grupos' : 'Fechar grupos',
      variant: 'warning',
      action: async () => {
        try {
      if (onlySelected && selectedIds.length > 0) {
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            campaignId: campaign.id,
            actionType: action === 'open' ? 'open_group' : 'close_group',
            sendNow: true,
            payload: {
              title: `${action === 'open' ? 'Abrir' : 'Fechar'} ${selectedIds.length} grupo(s) selecionado(s)`,
              targetGroupIds: selectedIds,
              speed: 'normal',
            },
          }),
        });
      } else {
        await apiFetch(`/api/campaigns/${campaign.id}/groups/batch-action`, {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
      }
      onFeedback({
        type: 'ok',
        text: `Comando para ${action === 'open' ? 'abrir' : 'fechar'} ${targetCount} grupo(s) enviado para a fila.`,
      });
      setTimeout(() => void onUpdated(), 3000);
        } catch (err) {
          onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro na ação em lote.' });
        }
      },
    });
  }

  async function handleBatchCreate(e: React.FormEvent) {
    e.preventDefault();
    const cleanedPhones = initialAdminPhone
      .split(/[\n,;]+/)
      .map((s) => s.replace(/\D/g, ''))
      .filter((s) => s.length >= 10);

    setCreatingBatch(true);
    try {
      const res = await apiFetch<{ message: string }>(`/api/campaigns/${campaign.id}/groups/batch`, {
        method: 'POST',
        body: JSON.stringify({
          prefix: prefix.trim(),
          count: Math.max(1, Math.min(50, Number(count) || 1)),
          description: description.trim() || undefined,
          photoUrl: photoUrl.trim() || undefined,
          announceOnlyAdmins: onlyAdmins,
          participants: cleanedPhones,
        }),
      });
      setCreateOpen(false);
      setPhotoUrl('');
      onFeedback({ type: 'ok', text: res.message });
      setTimeout(() => void onUpdated(), 4500);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao criar grupos.' });
    } finally {
      setCreatingBatch(false);
    }
  }

  async function handleOpenImport() {
    setImportOpen(true);
    setLoadingRemote(true);
    setRemoteSearch('');
    try {
      const res = await apiFetch<{ groups: RemoteGroup[] }>(
        `/api/instances/${campaign.instance?.id || ''}/groups`,
      );
      const existing = new Set(campaign.groups.map((g) => g.groupJid));
      setRemoteGroups(res.groups.filter((g) => !existing.has(g.groupJid)));
      setSelectedJids([]);
    } catch (err) {
      setImportOpen(false);
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao buscar grupos do WhatsApp.',
      });
    } finally {
      setLoadingRemote(false);
    }
  }

  async function handleConfirmImport() {
    if (selectedJids.length === 0) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ imported: number }>(
        `/api/campaigns/${campaign.id}/groups/import`,
        {
          method: 'POST',
          body: JSON.stringify({ groupJids: selectedJids }),
        },
      );
      setImportOpen(false);
      onFeedback({ type: 'ok', text: `${res.imported} grupo(s) importado(s) com sucesso.` });
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao importar grupos.' });
    } finally {
      setImporting(false);
    }
  }

  async function handleToggleGroup(
    group: GroupItem,
    patch: { isClosed?: boolean; isFull?: boolean; refreshInvite?: boolean },
  ) {
    setBusyGroupId(group.id);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/groups/${group.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onUpdated();
      if (patch.refreshInvite) {
        onFeedback({ type: 'ok', text: `Link de convite de "${group.name}" atualizado.` });
      }
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao atualizar grupo.' });
    } finally {
      setBusyGroupId(null);
    }
  }

  async function handleReorder(groupId: string, direction: -1 | 1) {
    const ids = campaign.groups.map((g) => g.id);
    const idx = ids.indexOf(groupId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
    [ids[idx], ids[targetIdx]] = [ids[targetIdx], ids[idx]];

    try {
      await apiFetch(`/api/campaigns/${campaign.id}/groups/reorder`, {
        method: 'POST',
        body: JSON.stringify({ groupIds: ids }),
      });
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao reordenar fila.' });
    }
  }

  function handleUnlinkGroup(group: GroupItem) {
    setConfirmState({
      title: `Desvincular "${group.name}"?`,
      description: 'O grupo será removido apenas desta campanha e continuará existindo normalmente no WhatsApp.',
      confirmLabel: 'Desvincular',
      variant: 'danger',
      action: async () => {
        setBusyGroupId(group.id);
        try {
          await apiFetch(`/api/campaigns/${campaign.id}/groups/${group.id}`, { method: 'DELETE' });
          setSelectedIds((prev) => prev.filter((id) => id !== group.id));
          onFeedback({ type: 'ok', text: `Grupo "${group.name}" desvinculado.` });
          await onUpdated();
        } catch (err) {
          onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao desvincular grupo.' });
        } finally {
          setBusyGroupId(null);
        }
      },
    });
  }

  const allFilteredSelected =
    filteredGroups.length > 0 && filteredGroups.every((g) => selectedIds.includes(g.id));

  async function saveBackupOrder(nextBackupIds: string[]) {
    setSavingReserves(true);
    try {
      const prevCfg = campaign.autoProvisionConfig || {
        enabled: true,
        bufferThresholdPct: 80,
        maxAutoGroups: 50,
        announceOnlyAdmins: true,
        backupInstanceIds: [],
        adminPhones: [],
      };
      await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          autoProvisionConfig: {
            ...prevCfg,
            backupInstanceIds: nextBackupIds.filter((id) => id !== campaign.instance?.id),
          },
        }),
      });
      await onUpdated();
      onFeedback({ type: 'ok', text: 'Ordem dos números reservas atualizada.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao atualizar números reservas.',
      });
    } finally {
      setSavingReserves(false);
    }
  }

  return (
    <div className="space-y-5 pb-20">
      {/* Números da Automação & Auto-Escala */}
      {(() => {
        const autoCfg = campaign.autoProvisionConfig;
        const autoEnabled = autoCfg ? autoCfg.enabled !== false : true;
        const thresholdPct = autoCfg?.bufferThresholdPct ?? 80;
        const backupIds = (autoCfg?.backupInstanceIds || []).filter(
          (id) => id !== campaign.instance?.id,
        );
        const byId = new Map(instances.map((i) => [i.id, i]));
        const isOnline = (st?: string) => st === 'connected' || st === 'open';
        const chain = [
          {
            id: campaign.instance?.id || '',
            name: campaign.instance?.name || 'Sem WhatsApp',
            online: campaign.instance ? isOnline(campaign.instance.status) : false,
            isPrimary: true,
          },
          ...backupIds.map((bid) => {
            const inst = byId.get(bid);
            return {
              id: bid,
              name: inst?.name || 'Número reserva',
              online: isOnline(inst?.status),
              isPrimary: false,
            };
          }),
        ];
        const activeIdx = chain.findIndex((c) => c.online);
        const remainingOnlineReserves = chain
          .slice(activeIdx >= 0 ? activeIdx + 1 : 0)
          .filter((c) => c.online).length;
        const usedIds = new Set(chain.map((c) => c.id));
        const availableReserves = instances.filter((i) => !usedIds.has(i.id));

        const summaryCls =
          activeIdx === -1
            ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
            : activeIdx === 0 && backupIds.length > 0
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-200';
        const summaryDot =
          activeIdx === -1
            ? 'bg-rose-500 animate-pulse'
            : activeIdx === 0 && backupIds.length > 0
              ? 'bg-emerald-400'
              : 'bg-amber-400';
        const summaryText =
          activeIdx === -1
            ? 'Nenhum número online agora — envios aguardam reconexão.'
            : activeIdx === 0 && backupIds.length === 0
              ? 'Usando o Principal, sem números reservas escolhidos ainda.'
              : activeIdx === 0
                ? `Protegida · Principal enviando e ${remainingOnlineReserves} ${remainingOnlineReserves === 1 ? 'reserva pronto' : 'reservas prontos'} para assumir.`
                : `Usando ${activeIdx}º reserva agora · ${remainingOnlineReserves} ${remainingOnlineReserves === 1 ? 'reserva restante' : 'reservas restantes'}.`;

        return (
          <section className="space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-100">Números da automação</h3>
                <p className="text-[11px] text-zinc-500">
                  {autoEnabled
                    ? `Novos grupos abrem automaticamente em ${thresholdPct}% · ordem caso algum número caia.`
                    : 'Abertura automática pausada · ordem de reserva caso algum número caia.'}
                </p>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800"
                >
                  <Settings className="h-3.5 w-3.5 text-emerald-400" />
                  Configurações
                </button>
              )}
            </div>

            <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-medium ${summaryCls}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${summaryDot}`} />
              <span>{summaryText}</span>
            </div>

            <div className="space-y-1.5">
              {chain.map((num, idx) => {
                const isSendingNow = idx === activeIdx;
                const rIdx = idx - 1;
                return (
                  <div
                    key={num.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                      isSendingNow
                        ? 'border-emerald-500/35 bg-[#101815]'
                        : !num.online
                          ? 'border-rose-500/25 bg-[#161012]'
                          : 'border-zinc-800/80 bg-zinc-950'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`w-16 shrink-0 text-[10px] font-semibold uppercase tracking-wide ${
                          num.isPrimary ? 'text-zinc-200' : 'text-sky-300'
                        }`}
                      >
                        {num.isPrimary ? 'Principal' : `${idx}º reserva`}
                      </span>
                      <span
                        className={`truncate text-xs font-medium ${
                          num.online ? 'text-zinc-100' : 'text-zinc-500 line-through'
                        }`}
                      >
                        {num.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          !num.online
                            ? 'border-rose-500/30 bg-rose-500/15 text-rose-300'
                            : isSendingNow
                              ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                        }`}
                      >
                        {!num.online ? 'Offline' : isSendingNow ? 'Enviando agora' : 'Pronto'}
                      </span>
                      {!num.isPrimary && instances.length > 0 && (
                        <>
                          <button
                            type="button"
                            disabled={savingReserves || rIdx === 0}
                            onClick={() => {
                              const next = [...backupIds];
                              [next[rIdx - 1], next[rIdx]] = [next[rIdx], next[rIdx - 1]];
                              void saveBackupOrder(next);
                            }}
                            title="Subir na ordem"
                            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 disabled:opacity-25"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={savingReserves || rIdx === backupIds.length - 1}
                            onClick={() => {
                              const next = [...backupIds];
                              [next[rIdx], next[rIdx + 1]] = [next[rIdx + 1], next[rIdx]];
                              void saveBackupOrder(next);
                            }}
                            title="Descer na ordem"
                            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 disabled:opacity-25"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={savingReserves}
                            onClick={() =>
                              void saveBackupOrder(backupIds.filter((_, i) => i !== rIdx))
                            }
                            title="Remover reserva"
                            className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-25"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {instances.length > 0 && (
              <div className="pt-1">
                {availableReserves.length > 0 ? (
                  <ObsidianSelect
                    compact
                    className="max-w-xs"
                    ariaLabel="Adicionar número reserva"
                    value=""
                    placeholder="+ Adicionar número reserva"
                    onChange={(instId) => {
                      if (!instId) return;
                      void saveBackupOrder([...backupIds, instId]);
                    }}
                    options={availableReserves.map((inst) => ({
                      value: inst.id,
                      label: `${inst.name} (${isOnline(inst.status) ? 'Online' : 'Offline'})`,
                    }))}
                  />
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    Todos os números deste projeto já estão na fila.
                  </p>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {/* Meta do Lançamento Bar */}
      <section className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Capacidade total do lançamento
            </p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-100">
              {totalMembers.toLocaleString('pt-BR')} / {totalCapacity.toLocaleString('pt-BR')} vagas ocupadas ({occupancyPct}%)
            </p>
          </div>
          <div className="text-right text-[11px] text-zinc-400">
            <span className="tabular-nums">
              {campaign.groups.length} {campaign.groups.length === 1 ? 'grupo' : 'grupos'} · virada em {campaign.maxMembersPerGroup} membros
            </span>
          </div>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${occupancyPct}%` }}
          />
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {filteredGroups.length > 0 && (
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={() =>
                  setSelectedIds(
                    allFilteredSelected ? [] : filteredGroups.map((g) => g.id),
                  )
                }
                className="h-4 w-4 accent-emerald-500"
              />
              Todos
            </label>
          )}
          <div className="relative min-w-0 flex-1 lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar grupo..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPrefix(campaign.name);
              setCount(5);
              setDescription(campaign.description || '');
              setPhotoUrl('');
              setInitialAdminPhone(campaign.instance?.phoneNumber || '');
              setOnlyAdmins(true);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Criar em Lote
          </button>
          <button
            type="button"
            onClick={() => void handleOpenImport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Puxar do WhatsApp
          </button>
          <button
            type="button"
            onClick={() => onOpenIdentityDrawer()}
            disabled={campaign.groups.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-40"
          >
            <Layers className="h-3.5 w-3.5" />
            Identidade / Fase
          </button>
          <button
            type="button"
            onClick={() => void handleSyncAll()}
            disabled={syncing || campaign.groups.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sincronizar
          </button>
        </div>
      </div>

      {/* Groups List */}
      {filteredGroups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-14 text-center">
          <Users className="h-8 w-8 text-zinc-600" />
          <h3 className="mt-3 text-sm font-semibold text-zinc-200">
            {campaign.groups.length === 0
              ? 'Nenhum grupo neste lançamento ainda'
              : 'Nenhum grupo corresponde à busca'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-zinc-500">
            Crie vários grupos já numerados ou importe seus grupos existentes do WhatsApp.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredGroups.map((group) => {
            const globalIndex = campaign.groups.findIndex((g) => g.id === group.id);
            const isReceivingNow = activeRedirectGroup?.id === group.id;
            const checked = selectedIds.includes(group.id);
            const memberPct = Math.min(
              100,
              Math.round((group.memberCount / Math.max(1, campaign.maxMembersPerGroup)) * 100),
            );
            const clickPct = Math.min(
              100,
              Math.round((group.clickCount / Math.max(1, campaign.maxClicksPerGroup)) * 100),
            );
            const isBusy = busyGroupId === group.id;

            return (
              <div
                key={group.id}
                className={`flex flex-col gap-4 rounded-xl border bg-[#111114] p-4 transition lg:flex-row lg:items-center ${
                  checked
                    ? 'border-sky-500/50 bg-sky-500/[0.03]'
                    : isReceivingNow
                      ? 'border-emerald-500/40'
                      : 'border-zinc-800/80 hover:border-zinc-700'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedIds((prev) =>
                        checked ? prev.filter((id) => id !== group.id) : [...prev, group.id],
                      )
                    }
                    className="mt-2 h-4 w-4 shrink-0 accent-sky-500"
                    aria-label={`Selecionar ${group.name}`}
                  />

                  <div className="flex shrink-0 flex-col items-center gap-0.5 pt-0.5">
                    <button
                      type="button"
                      disabled={globalIndex === 0 || Boolean(search)}
                      onClick={() => void handleReorder(group.id, -1)}
                      className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono text-[10px] font-semibold text-zinc-400">
                      #{String(group.sortOrder || globalIndex + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      disabled={globalIndex === campaign.groups.length - 1 || Boolean(search)}
                      onClick={() => void handleReorder(group.id, 1)}
                      className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-zinc-100">{group.name}</h3>
                      {isReceivingNow && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                          Recebendo leads
                        </span>
                      )}
                      {group.isFull && (
                        <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-400">
                          Lotado
                        </span>
                      )}
                      {!group.isFull && memberPct >= 80 && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                          quase cheio
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          group.isClosed ? 'bg-amber-500/15 text-amber-400' : 'bg-sky-500/15 text-sky-400'
                        }`}
                      >
                        {group.isClosed ? 'Fechado' : 'Aberto'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                          <span>Membros</span>
                          <span className="text-zinc-300">
                            {group.memberCount} / {campaign.maxMembersPerGroup}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full rounded-full ${memberPct >= 95 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                            style={{ width: `${memberPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                          <span>Cliques</span>
                          <span className="text-zinc-300">
                            {group.clickCount} / {campaign.maxClicksPerGroup}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className="h-full rounded-full bg-sky-500"
                            style={{ width: `${clickPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Per-Group Actions including Link Ativo Switch */}
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300">
                    <span>Link ativo</span>
                    <input
                      type="checkbox"
                      disabled={isBusy}
                      checked={!group.isFull}
                      onChange={() => void handleToggleGroup(group, { isFull: !group.isFull })}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                  </label>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleGroup(group, { isClosed: !group.isClosed })}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {group.isClosed ? (
                      <>
                        <Unlock className="h-3 w-3 text-emerald-400" /> Abrir
                      </>
                    ) : (
                      <>
                        <Lock className="h-3 w-3 text-amber-400" /> Fechar
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      if (group.inviteUrl) {
                        const ok = await copyToClipboard(group.inviteUrl);
                        if (ok) {
                          setCopiedId(group.id);
                          setTimeout(() => setCopiedId(null), 1800);
                        }
                      } else {
                        await handleToggleGroup(group, { refreshInvite: true });
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {copiedId === group.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> {group.inviteUrl ? 'Convite' : 'Link'}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleUnlinkGroup(group)}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-500 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                    title="Desvincular"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Bottom Bulk Selection Dock */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-[#141418]/95 px-4 py-2.5 shadow-2xl backdrop-blur-md md:left-[calc(50%+7.5rem)]">
          <span className="pr-2 text-xs font-semibold tabular-nums text-zinc-100">
            {selectedIds.length} {selectedIds.length === 1 ? 'selecionado' : 'selecionados'}
          </span>
          <button
            type="button"
            onClick={() => onOpenIdentityDrawer({ groupIds: selectedIds })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Layers className="h-3.5 w-3.5" />
            Alterar Identidade / Fase
          </button>
          <button
            type="button"
            onClick={() => void handleBatchAccess('open', true)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-emerald-300 hover:bg-zinc-800"
          >
            <Unlock className="h-3.5 w-3.5" />
            Abrir
          </button>
          <button
            type="button"
            onClick={() => void handleBatchAccess('close', true)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-amber-300 hover:bg-zinc-800"
          >
            <Lock className="h-3.5 w-3.5" />
            Fechar
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Limpar seleção"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Batch Create Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Criar Grupos em Lote</h3>
                <p className="text-[11px] text-zinc-400">
                  Continua a numeração automaticamente a partir de #
                  {String(campaign.groups.reduce((m, g) => Math.max(m, g.sortOrder), 0) + 1).padStart(2, '0')}
                </p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleBatchCreate} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Nome base</label>
                  <input
                    type="text"
                    required
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Qtd.</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Número inicial / admin (obrigatório no WhatsApp)
                </label>
                <input
                  type="text"
                  required={!campaign.instance?.phoneNumber}
                  value={initialAdminPhone}
                  onChange={(e) => setInitialAdminPhone(e.target.value)}
                  placeholder="5511999999999"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Descrição padrão</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <MediaUploadField kind="image" label="Foto de capa padrão (opcional)" value={photoUrl} onChange={setPhotoUrl} />
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs">
                <span className="text-zinc-200">Criar grupos já fechados (somente admins)</span>
                <input type="checkbox" checked={onlyAdmins} onChange={(e) => setOnlyAdmins(e.target.checked)} className="h-4 w-4 accent-emerald-500" />
              </label>
              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300">Cancelar</button>
                <button type="submit" disabled={creatingBatch} className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">
                  {creatingBatch ? 'Criando...' : `Criar ${count} grupo(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Remote Groups Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <h3 className="text-sm font-semibold text-zinc-100">Puxar Grupos do WhatsApp</h3>
              <button type="button" onClick={() => setImportOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800/60 px-5 py-3">
              <input
                type="text"
                value={remoteSearch}
                onChange={(e) => setRemoteSearch(e.target.value)}
                placeholder="Filtrar por nome..."
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
              />
              <button
                type="button"
                onClick={() =>
                  setSelectedJids(
                    selectedJids.length === filteredRemote.length
                      ? []
                      : filteredRemote.map((g) => g.groupJid),
                  )
                }
                className="text-xs font-medium text-emerald-400 hover:underline"
              >
                {selectedJids.length === filteredRemote.length && filteredRemote.length > 0 ? 'Desmarcar' : 'Marcar todos'}
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {loadingRemote ? (
                <p className="py-8 text-center text-xs text-zinc-400">Buscando grupos...</p>
              ) : filteredRemote.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">Nenhum grupo novo disponível.</p>
              ) : (
                filteredRemote.map((g) => {
                  const checked = selectedJids.includes(g.groupJid);
                  return (
                    <label
                      key={g.groupJid}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedJids((prev) =>
                              checked ? prev.filter((x) => x !== g.groupJid) : [...prev, g.groupJid],
                            )
                          }
                          className="h-4 w-4 accent-emerald-500"
                        />
                        <span className="truncate font-medium text-zinc-100">{g.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">{g.memberCount}</span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 px-5 py-3">
              <button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300">Cancelar</button>
              <button
                type="button"
                disabled={importing || selectedJids.length === 0}
                onClick={() => void handleConfirmImport()}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50"
              >
                {importing ? 'Importando...' : `Importar (${selectedJids.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmar'}
        variant={confirmState?.variant || 'danger'}
        loading={confirmBusy}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.action();
          } finally {
            setConfirmBusy(false);
            setConfirmState(null);
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}

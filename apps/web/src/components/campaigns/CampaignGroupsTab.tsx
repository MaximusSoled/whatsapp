'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { MediaUploadField } from './MediaUploadField';
import type { CampaignDetail, GroupItem, RemoteGroup } from './types';
import { getActiveRedirectGroup } from './types';

interface CampaignGroupsTabProps {
  campaign: CampaignDetail;
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

export function CampaignGroupsTab({ campaign, onUpdated, onFeedback }: CampaignGroupsTabProps) {
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Batch Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [prefix, setPrefix] = useState(campaign.name);
  const [count, setCount] = useState(5);
  const [description, setDescription] = useState(campaign.description || '');
  const [photoUrl, setPhotoUrl] = useState('');
  const [initialAdminPhone, setInitialAdminPhone] = useState(campaign.instance.phoneNumber || '');
  const [onlyAdmins, setOnlyAdmins] = useState(true);
  const [creatingBatch, setCreatingBatch] = useState(false);

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [remoteSearch, setRemoteSearch] = useState('');
  const [selectedJids, setSelectedJids] = useState<string[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [importing, setImporting] = useState(false);

  // Batch Edit modal
  const [editOpen, setEditOpen] = useState(false);
  const [editAction, setEditAction] = useState<'rename' | 'description' | 'photo'>('rename');
  const [editValue, setEditValue] = useState('');
  const [editingBatch, setEditingBatch] = useState(false);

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

  async function handleBatchAction(action: 'open' | 'close') {
    if (
      !window.confirm(
        action === 'open'
          ? `Abrir todos os ${campaign.groups.length} grupos para mensagens?`
          : `Fechar todos os ${campaign.groups.length} grupos (apenas admins)?`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/groups/batch-action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      onFeedback({
        type: 'ok',
        text: `Comando para ${action === 'open' ? 'abrir' : 'fechar'} todos os grupos enviado para a fila.`,
      });
      setTimeout(() => void onUpdated(), 3000);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro na ação em lote.' });
    }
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
          count: Number(count),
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
        `/api/instances/${campaign.instance.id}/groups`,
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

  async function handleConfirmBatchEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editValue.trim()) return;
    setEditingBatch(true);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/groups/batch-action`, {
        method: 'POST',
        body: JSON.stringify({ action: editAction, value: editValue.trim() }),
      });
      setEditOpen(false);
      setEditValue('');
      onFeedback({ type: 'ok', text: 'Atualização em lote enfileirada! Aguarde alguns segundos.' });
      setTimeout(() => void onUpdated(), 3500);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao editar em lote.' });
    } finally {
      setEditingBatch(false);
    }
  }

  async function handleToggleGroup(group: GroupItem, patch: { isClosed?: boolean; isFull?: boolean; refreshInvite?: boolean }) {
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

  async function handleUnlinkGroup(group: GroupItem) {
    if (!window.confirm(`Desvincular "${group.name}" desta campanha? (O grupo continua existindo no WhatsApp.)`)) {
      return;
    }
    setBusyGroupId(group.id);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/groups/${group.id}`, { method: 'DELETE' });
      onFeedback({ type: 'ok', text: `Grupo "${group.name}" desvinculado.` });
      await onUpdated();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao desvincular grupo.' });
    } finally {
      setBusyGroupId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 lg:flex-row lg:items-center lg:justify-between">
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPrefix(campaign.name);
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
            onClick={() => {
              setEditAction('rename');
              setEditValue('');
              setEditOpen(true);
            }}
            disabled={campaign.groups.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <Pencil className="h-3.5 w-3.5 text-sky-400" />
            Editar Todos
          </button>
          <button
            type="button"
            onClick={() => void handleBatchAction('open')}
            disabled={campaign.groups.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-emerald-400 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <Unlock className="h-3.5 w-3.5" />
            Abrir
          </button>
          <button
            type="button"
            onClick={() => void handleBatchAction('close')}
            disabled={campaign.groups.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium text-amber-400 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <Lock className="h-3.5 w-3.5" />
            Fechar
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
              ? 'Nenhum grupo nesta campanha ainda'
              : 'Nenhum grupo corresponde à busca'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-zinc-500">
            Crie vários grupos de uma vez já com foto e descrição ou importe grupos existentes do seu WhatsApp.
          </p>
          {campaign.groups.length === 0 && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Criar grupos em lote
              </button>
              <button
                type="button"
                onClick={() => void handleOpenImport()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Puxar do WhatsApp
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredGroups.map((group) => {
            const globalIndex = campaign.groups.findIndex((g) => g.id === group.id);
            const isReceivingNow = activeRedirectGroup?.id === group.id;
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
                  isReceivingNow ? 'border-emerald-500/40' : 'border-zinc-800/80 hover:border-zinc-700'
                }`}
              >
                {/* Queue position + Name */}
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="flex shrink-0 flex-col items-center gap-0.5 pt-0.5">
                    <button
                      type="button"
                      disabled={globalIndex === 0 || Boolean(search)}
                      onClick={() => void handleReorder(group.id, -1)}
                      title="Subir na fila"
                      className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono text-[10px] font-semibold text-zinc-400">
                      #{String(globalIndex + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      disabled={globalIndex === campaign.groups.length - 1 || Boolean(search)}
                      onClick={() => void handleReorder(group.id, 1)}
                      title="Descer na fila"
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
                          Pausado / Lotado
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          group.isClosed
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-sky-500/15 text-sky-400'
                        }`}
                      >
                        {group.isClosed ? 'Fechado' : 'Aberto'}
                      </span>
                    </div>

                    {/* Capacity Bars */}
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
                            className={`h-full rounded-full transition-all ${
                              memberPct >= 95 ? 'bg-rose-500' : 'bg-emerald-500'
                            }`}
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
                            className="h-full rounded-full bg-sky-500 transition-all"
                            style={{ width: `${clickPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Per-Group Actions */}
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleGroup(group, { isClosed: !group.isClosed })}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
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
                    onClick={() => void handleToggleGroup(group, { isFull: !group.isFull })}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {group.isFull ? 'Reativar na fila' : 'Marcar lotado'}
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
                    title={group.inviteUrl ? 'Copiar link direto do grupo' : 'Buscar link de convite'}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {copiedId === group.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> {group.inviteUrl ? 'Convite' : 'Gerar link'}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleUnlinkGroup(group)}
                    title="Desvincular da campanha"
                    className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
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
                  Continua automaticamente a numeração a partir de #
                  {String(
                    campaign.groups.reduce((m, g) => Math.max(m, g.sortOrder), 0) + 1,
                  ).padStart(2, '0')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleBatchCreate} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Nome base dos grupos
                  </label>
                  <input
                    type="text"
                    required
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="Ex: VIP Abril"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Quantidade</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Número inicial / admin da equipe (obrigatório no WhatsApp)
                </label>
                <input
                  type="text"
                  required={!campaign.instance.phoneNumber}
                  value={initialAdminPhone}
                  onChange={(e) => setInitialAdminPhone(e.target.value)}
                  placeholder="5511999999999 (separe vários por vírgula)"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
                <p className="mt-1 text-[10px] text-zinc-500">
                  O WhatsApp exige pelo menos 1 participante inicial para criar um grupo novo.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Descrição padrão (opcional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Regras, horário das aulas e link oficial..."
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <MediaUploadField
                kind="image"
                label="Foto de capa padrão (opcional)"
                value={photoUrl}
                onChange={(url) => setPhotoUrl(url)}
              />

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs">
                <span className="text-zinc-200">Criar grupos já fechados (apenas admins falam)</span>
                <input
                  type="checkbox"
                  checked={onlyAdmins}
                  onChange={(e) => setOnlyAdmins(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingBatch}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {creatingBatch ? 'Enfileirando...' : `Criar ${count} grupo(s)`}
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
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Puxar Grupos do WhatsApp</h3>
                <p className="text-[11px] text-zinc-400">
                  Instância: {campaign.instance.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800/60 px-5 py-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={remoteSearch}
                  onChange={(e) => setRemoteSearch(e.target.value)}
                  placeholder="Filtrar por nome..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  setSelectedJids(
                    selectedJids.length === filteredRemote.length
                      ? []
                      : filteredRemote.map((g) => g.groupJid),
                  )
                }
                className="shrink-0 text-xs font-medium text-emerald-400 hover:underline"
              >
                {selectedJids.length === filteredRemote.length && filteredRemote.length > 0
                  ? 'Desmarcar'
                  : 'Marcar todos'}
              </button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {loadingRemote ? (
                <p className="py-8 text-center text-xs text-zinc-400">Buscando grupos no WhatsApp...</p>
              ) : filteredRemote.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  Nenhum grupo novo disponível para importar.
                </p>
              ) : (
                filteredRemote.map((g) => {
                  const checked = selectedJids.includes(g.groupJid);
                  return (
                    <label
                      key={g.groupJid}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs transition hover:border-zinc-700"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedJids((prev) =>
                              checked ? prev.filter((x) => x !== g.groupJid) : [...prev, g.groupJid],
                            )
                          }
                          className="h-4 w-4 shrink-0 accent-emerald-500"
                        />
                        <span className="truncate font-medium text-zinc-100">{g.name}</span>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
                        {g.memberCount} membros
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 px-5 py-3">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || selectedJids.length === 0}
                onClick={() => void handleConfirmImport()}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {importing ? 'Importando...' : `Importar (${selectedJids.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Edit Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <h3 className="text-sm font-semibold text-zinc-100">
                Editar Todos os Grupos ({campaign.groups.length})
              </h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmBatchEdit} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">O que alterar?</label>
                <select
                  value={editAction}
                  onChange={(e) => {
                    setEditAction(e.target.value as 'rename' | 'description' | 'photo');
                    setEditValue('');
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="rename">Renomear todos (Nome #01, #02...)</option>
                  <option value="description">Trocar descrição de todos</option>
                  <option value="photo">Trocar foto de capa de todos</option>
                </select>
              </div>

              {editAction === 'photo' ? (
                <MediaUploadField
                  kind="image"
                  label="Nova foto de capa para todos os grupos"
                  value={editValue}
                  onChange={(url) => setEditValue(url)}
                />
              ) : editAction === 'description' ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Nova descrição</label>
                  <textarea
                    rows={4}
                    required
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    placeholder="Regras e link oficial..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Novo nome base</label>
                  <input
                    type="text"
                    required
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    placeholder="Ex: [ABERTO] VIP Abril"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editingBatch || !editValue.trim()}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {editingBatch ? 'Aplicando...' : 'Aplicar em todos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Copy,
  GitBranch,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { MediaUploadField } from '@/components/campaigns/MediaUploadField';
import type { CampaignSummary, InstanceOption, RemoteGroup } from '@/components/campaigns/types';

type HubTab = 'launches' | 'whatsapp_groups';
type StatusFilter = 'all' | 'active' | 'draft' | 'finished';

export default function CampaignsPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<HubTab>('launches');
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [instances, setInstances] = useState<InstanceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Filters for launches
  const [launchSearch, setLaunchSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Remote groups browser
  const [selectedInstanceId, setSelectedInstanceId] = useState('');
  const [targetCampaignId, setTargetCampaignId] = useState('');
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');

  // New Launch modal (explicit opt-in backup admins — NEVER pre-checked)
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [groupNamePrefix, setGroupNamePrefix] = useState('');
  const [groupNameTouched, setGroupNameTouched] = useState(false);
  const [wizardInstanceId, setWizardInstanceId] = useState('');
  const [backupInstanceIds, setBackupInstanceIds] = useState<string[]>([]);
  const [adminPhonesInput, setAdminPhonesInput] = useState('');
  const [autoProvisionEnabled, setAutoProvisionEnabled] = useState(true);
  const [createInitialGroup, setCreateInitialGroup] = useState(true);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [maxMembers, setMaxMembers] = useState(1000);
  const [maxClicks, setMaxClicks] = useState(1800);
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function loadRemoteGroups(instId: string) {
    if (!instId) return;
    setLoadingGroups(true);
    try {
      const res = await apiFetch<{ groups: RemoteGroup[] }>(`/api/instances/${instId}/groups`);
      setRemoteGroups(res.groups || []);
    } catch {
      setRemoteGroups([]);
    } finally {
      setLoadingGroups(false);
    }
  }

  async function loadData() {
    try {
      const [cRes, iRes] = await Promise.all([
        apiFetch<{ campaigns: CampaignSummary[] }>('/api/campaigns'),
        apiFetch<{ instances: InstanceOption[] }>('/api/instances'),
      ]);
      const loadedCampaigns = cRes.campaigns || [];
      const loadedInstances = iRes.instances || [];
      setCampaigns(loadedCampaigns);
      setInstances(loadedInstances);

      setTargetCampaignId((prev) =>
        prev && loadedCampaigns.some((c) => c.id === prev) ? prev : loadedCampaigns[0]?.id || '',
      );

      const defaultInst =
        loadedInstances.find((i) => i.status === 'connected') || loadedInstances[0];
      if (defaultInst) {
        if (!selectedInstanceId) {
          setSelectedInstanceId(defaultInst.id);
          void loadRemoteGroups(defaultInst.id);
        }
        if (!wizardInstanceId) {
          setWizardInstanceId(defaultInst.id);
        }
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar lançamentos.',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!wizardInstanceId) {
      const msg = 'Conecte e selecione um WhatsApp primeiro.';
      setCreateError(msg);
      setFeedback({ type: 'err', text: msg });
      return;
    }

    const effectiveGroupName = (groupNamePrefix || name).trim();
    if (effectiveGroupName.length < 2) {
      const msg = 'Informe o nome do grupo (mínimo 2 caracteres).';
      setCreateError(msg);
      return;
    }
    if (!description.trim()) {
      const msg = 'Informe a descrição dos grupos (ela aparece no grupo e na tela de carregamento).';
      setCreateError(msg);
      return;
    }
    if (!photoUrl.trim()) {
      const msg = 'Envie a foto dos grupos (ela aparece no grupo e na tela de carregamento).';
      setCreateError(msg);
      return;
    }

    setCreating(true);
    setCreateError(null);
    setFeedback(null);
    try {
      const adminPhones = adminPhonesInput
        .split(/[\n,;]+/)
        .map((p) => p.replace(/\D/g, ''))
        .filter((p) => p.length >= 10);
      const safeBackupIds = backupInstanceIds.filter((id) => id !== wizardInstanceId);
      const safeMaxMembers = Math.max(10, Math.min(1024, Number(maxMembers) || 1000));
      const safeMaxClicks = Math.max(10, Math.min(10000, Number(maxClicks) || 1800));

      const res = await apiFetch<{ campaign: { id: string } }>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          instanceId: wizardInstanceId,
          maxMembersPerGroup: safeMaxMembers,
          maxClicksPerGroup: safeMaxClicks,
          slug: slug.trim() || undefined,
          fallbackUrl: fallbackUrl.trim() || undefined,
          description: description.trim(),
          photoUrl: photoUrl.trim(),
          createInitialGroup,
          autoProvisionConfig: {
            enabled: autoProvisionEnabled,
            bufferThresholdPct: 80,
            maxAutoGroups: 50,
            groupNamePrefix: effectiveGroupName,
            announceOnlyAdmins: true,
            backupInstanceIds: safeBackupIds,
            adminPhones,
          },
        }),
      });
      setCreateOpen(false);
      setName('');
      setGroupNamePrefix('');
      setGroupNameTouched(false);
      setSlug('');
      setSlugTouched(false);
      setFallbackUrl('');
      setDescription('');
      setPhotoUrl('');
      setBackupInstanceIds([]);
      setAdminPhonesInput('');
      setAutoProvisionEnabled(true);
      setCreateInitialGroup(true);
      setCreateError(null);
      router.push(`/campaigns/${res.campaign.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar lançamento.';
      setCreateError(msg);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(c: CampaignSummary) {
    if (
      !window.confirm(
        `Excluir o lançamento "${c.name}" e todos os seus agendamentos? (Os grupos no WhatsApp não serão apagados.)`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/campaigns/${c.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Lançamento "${c.name}" removido.` });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao excluir lançamento.',
      });
    }
  }

  const filteredCampaigns = useMemo(() => {
    const q = launchSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.instance.name.toLowerCase().includes(q) ||
        (c.redirectLinks[0]?.slug || '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, launchSearch, statusFilter]);

  const filteredRemoteGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return remoteGroups;
    return remoteGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [remoteGroups, groupSearch]);

  const targetCampaign = campaigns.find((c) => c.id === targetCampaignId);

  return (
    <div className="min-w-0 space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Lançamentos</h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Central de operação: cronograma por fases, identidade em massa dos grupos e pesquisa com Lead Score.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!wizardInstanceId && instances[0]) setWizardInstanceId(instances[0].id);
            setCreateOpen(true);
          }}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" />
          Novo Lançamento
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Clean 2-Tab Hub Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div className="inline-flex rounded-xl border border-zinc-800/80 bg-[#111114] p-1">
          <button
            type="button"
            onClick={() => setActiveTab('launches')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              activeTab === 'launches'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
            }`}
          >
            <Rocket className={`h-3.5 w-3.5 ${activeTab === 'launches' ? 'text-emerald-400' : 'text-zinc-500'}`} />
            Meus Lançamentos
            <span className="rounded-full bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-300">
              {campaigns.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('whatsapp_groups')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              activeTab === 'whatsapp_groups'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
            }`}
          >
            <Users className={`h-3.5 w-3.5 ${activeTab === 'whatsapp_groups' ? 'text-emerald-400' : 'text-zinc-500'}`} />
            Grupos do WhatsApp
            <span className="rounded-full bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-300">
              {remoteGroups.length}
            </span>
          </button>
        </div>
      </div>

      {/* Tab 1: Launches */}
      {activeTab === 'launches' && (
        <div className="space-y-4">
          {/* Search + Status Filter */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={launchSearch}
                onChange={(e) => setLaunchSearch(e.target.value)}
                placeholder="Buscar lançamento, chip ou final do link..."
                className="w-full rounded-xl border border-zinc-800 bg-[#111114] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="inline-flex flex-wrap gap-1 rounded-xl border border-zinc-800/80 bg-[#111114] p-1 text-[11px]">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'active', label: 'Ativos' },
                  { id: 'draft', label: 'Rascunho' },
                  { id: 'finished', label: 'Encerrados' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                    statusFilter === opt.id
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-10 text-center text-xs text-zinc-500">
              Carregando lançamentos...
            </div>
          ) : filteredCampaigns.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-14 text-center">
              <Rocket className="h-9 w-9 text-zinc-600" />
              <h2 className="mt-3 text-sm font-semibold text-zinc-200">
                {campaigns.length === 0
                  ? 'Nenhum lançamento criado ainda'
                  : 'Nenhum lançamento encontrado para esse filtro'}
              </h2>
              <p className="mt-1 max-w-md text-xs text-zinc-500">
                {campaigns.length === 0
                  ? 'Crie seu primeiro lançamento para controlar a linha do tempo de fases, identidade dos grupos e pesquisa de leads em um único painel.'
                  : 'Limpe a busca ou troque o filtro de status para ver seus outros lançamentos.'}
              </p>
              {campaigns.length === 0 && (
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  <Plus className="h-4 w-4" />
                  Criar primeiro lançamento
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredCampaigns.map((c) => {
                const link = c.redirectLinks[0];
                const fullUrl =
                  link && typeof window !== 'undefined' ? `${window.location.origin}/g/${link.slug}` : '';
                const totalMembers = (c.groups || []).reduce((acc, g) => acc + g.memberCount, 0);
                const totalCap = Math.max(1, (c.groups?.length || 0) * c.maxMembersPerGroup);
                const totalClicks = Math.max(
                  c.redirectLinks.reduce((acc, l) => acc + l.totalClicks, 0),
                  (c.groups || []).reduce((acc, g) => acc + g.clickCount, 0),
                );
                const occupancyPct =
                  c.groups && c.groups.length > 0
                    ? Math.min(100, Math.round((totalMembers / totalCap) * 100))
                    : 0;
                const pendingCount = c.scheduledActions?.length || 0;

                return (
                  <div
                    key={c.id}
                    className="flex min-w-0 flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 transition hover:border-zinc-700"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="truncate text-sm font-semibold text-zinc-100">{c.name}</h2>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                c.status === 'active'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : c.status === 'finished'
                                    ? 'bg-zinc-800 text-zinc-400'
                                    : 'bg-amber-500/15 text-amber-400'
                              }`}
                            >
                              {c.status === 'active'
                                ? 'Ativo'
                                : c.status === 'finished'
                                  ? 'Encerrado'
                                  : 'Rascunho'}
                            </span>
                            {c.surveySlug && (
                              <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                                Pesquisa ativa
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-zinc-500">
                            {c.instance.name} · Virada em {c.maxMembersPerGroup} membros /{' '}
                            {c.maxClicksPerGroup} cliques
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDelete(c)}
                          title="Excluir lançamento"
                          className="shrink-0 rounded-lg border border-zinc-800 p-1.5 text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5 text-xs">
                        <div className="rounded-xl border border-zinc-800/70 bg-zinc-950 p-2.5">
                          <p className="text-[10px] text-zinc-500">Grupos</p>
                          <p className="mt-0.5 whitespace-nowrap font-semibold tabular-nums text-zinc-100">
                            {c._count.groups}
                          </p>
                        </div>
                        <div className="rounded-xl border border-zinc-800/70 bg-zinc-950 p-2.5">
                          <p className="text-[10px] text-zinc-500">Membros</p>
                          <p className="mt-0.5 whitespace-nowrap font-semibold tabular-nums text-zinc-100">
                            {totalMembers}
                          </p>
                        </div>
                        <div className="rounded-xl border border-zinc-800/70 bg-zinc-950 p-2.5">
                          <p className="text-[10px] text-zinc-500">Cliques</p>
                          <p className="mt-0.5 whitespace-nowrap font-semibold tabular-nums text-sky-400">
                            {totalClicks}
                          </p>
                        </div>
                      </div>

                      {c._count.groups > 0 && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] tabular-nums text-zinc-500">
                            <span>Ocupação dos grupos</span>
                            <span className="text-zinc-300">{occupancyPct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all"
                              style={{ width: `${occupancyPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {link && (
                        <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-sky-400">
                            {fullUrl}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyToClipboard(fullUrl);
                              if (ok) {
                                setCopiedId(c.id);
                                setTimeout(() => setCopiedId(null), 1800);
                              }
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-900 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-800"
                          >
                            {copiedId === c.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" /> Copiado
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copiar
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-zinc-800/60 pt-3.5">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                        <CalendarClock className="h-3.5 w-3.5 text-amber-400" />
                        {pendingCount > 0
                          ? `${pendingCount} ação(ões) na fila`
                          : 'Cronograma livre'}
                      </span>

                      <div className="flex shrink-0 items-center gap-2">
                        <Link
                          href={`/campaigns/${c.id}`}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                        >
                          Painel
                        </Link>
                        <Link
                          href={`/campaigns/${c.id}/canvas`}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                        >
                          <GitBranch className="h-3.5 w-3.5" />
                          Abrir Canvas
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: WhatsApp Groups Explorer */}
      {activeTab === 'whatsapp_groups' && (
        <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-100">
                Grupos Conectados no WhatsApp ({remoteGroups.length})
              </h2>
              <p className="text-xs text-zinc-400">
                Vincule grupos existentes direto a um lançamento ou puxe participantes para disparo 1x1.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedInstanceId}
                onChange={(e) => {
                  setSelectedInstanceId(e.target.value);
                  void loadRemoteGroups(e.target.value);
                }}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
              >
                <option value="">WhatsApp...</option>
                {instances.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>

              {campaigns.length > 0 && (
                <select
                  value={targetCampaignId}
                  onChange={(e) => setTargetCampaignId(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none"
                  aria-label="Lançamento de destino para vincular"
                >
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      Vincular em: {c.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={groupSearch}
                  onChange={(e) => setGroupSearch(e.target.value)}
                  placeholder="Filtrar grupo..."
                  className="w-44 rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void loadRemoteGroups(selectedInstanceId)}
                disabled={loadingGroups || !selectedInstanceId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingGroups ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
            </div>
          </div>

          {filteredRemoteGroups.length === 0 ? (
            <p className="py-10 text-center text-xs text-zinc-500">
              {loadingGroups
                ? 'Buscando grupos do WhatsApp...'
                : 'Nenhum grupo encontrado para o filtro atual.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredRemoteGroups.map((g) => (
                <div
                  key={g.groupJid}
                  className="flex min-w-0 flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 min-w-0 text-xs font-semibold text-zinc-100">
                        {g.name}
                      </h3>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          g.isClosed
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                        }`}
                      >
                        {g.isClosed ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                        {g.isClosed ? 'Fechado' : 'Aberto'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
                      {g.memberCount} participantes
                    </p>
                  </div>

                  <div className="mt-3 flex gap-1.5">
                    {targetCampaign && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/campaigns/${targetCampaign.id}/groups/import`, {
                              method: 'POST',
                              body: JSON.stringify({ groupJids: [g.groupJid] }),
                            });
                            setFeedback({
                              type: 'ok',
                              text: `"${g.name}" vinculado ao lançamento "${targetCampaign.name}"!`,
                            });
                            await loadData();
                          } catch (err) {
                            setFeedback({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Erro ao vincular grupo.',
                            });
                          }
                        }}
                        className="flex-1 truncate rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                      >
                        + Vincular
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!selectedInstanceId) return;
                        try {
                          const res = await apiFetch<{ phones: string[] }>(
                            `/api/instances/${selectedInstanceId}/groups/${encodeURIComponent(g.groupJid)}/participants`,
                          );
                          sessionStorage.setItem(
                            'broadcast_prefill',
                            JSON.stringify({ name: `1x1 — ${g.name}`, phones: res.phones }),
                          );
                          router.push('/broadcasts');
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Erro ao buscar participantes.',
                          });
                        }
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800"
                    >
                      <Send className="h-3 w-3" />
                      1x1
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* New Launch Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Novo Lançamento</h2>
                <p className="text-[11px] text-zinc-400">
                  Link inteligente, cronograma por fases e pesquisa de leads integrados.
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

            <form onSubmit={handleCreateCampaign} className="flex-1 space-y-4 overflow-y-auto p-5">
              {createError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                  {createError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Nome do lançamento *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!groupNameTouched) {
                      setGroupNamePrefix(e.target.value);
                    }
                    if (!slugTouched) {
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '')
                          .slice(0, 40),
                      );
                    }
                  }}
                  placeholder="Ex: Imersão Capilar Janeiro"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              {/* Mandatory Group Identity (used on WhatsApp groups AND /g/:slug loading screen) */}
              <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-zinc-950/70 p-3.5">
                <div>
                  <p className="text-xs font-semibold text-zinc-100">
                    Identidade dos Grupos &amp; Tela de Carregamento *
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                    Obrigatório: nome, foto e descrição serão aplicados nos grupos criados e exibidos na tela de redirecionamento (sem mostrar #20).
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Nome do grupo *
                  </label>
                  <input
                    type="text"
                    required
                    value={groupNamePrefix}
                    onChange={(e) => {
                      setGroupNameTouched(true);
                      setGroupNamePrefix(e.target.value);
                    }}
                    placeholder="Ex: VIP Imersão Capilar"
                    className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Descrição dos grupos *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Regras, boas-vindas e informações da aula ao vivo..."
                    className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>

                <MediaUploadField
                  kind="image"
                  label="Foto do grupo *"
                  value={photoUrl}
                  onChange={(url) => setPhotoUrl(url)}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Chip Principal (criador dos grupos)
                </label>
                <select
                  required
                  value={wizardInstanceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setWizardInstanceId(nextId);
                    setBackupInstanceIds((prev) => prev.filter((id) => id !== nextId));
                  }}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="">Selecione um WhatsApp...</option>
                  {instances
                    .filter((i) => i.provider !== 'meta_cloud')
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.status === 'connected' ? 'Conectado' : 'Desconectado'})
                      </option>
                    ))}
                </select>
              </div>

              {/* Explicit opt-in Backup Admin Chips — ALL unchecked by default */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-zinc-200">
                      Chips Administradores Reserva (opcional)
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                      Apenas os chips marcados entram automaticamente como administradores nos novos grupos deste lançamento. Chips de outros projetos ficam de fora.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-medium tabular-nums text-zinc-400">
                    {backupInstanceIds.length} marcado(s)
                  </span>
                </div>

                {instances.filter((i) => i.id !== wizardInstanceId).length === 0 ? (
                  <p className="text-[11px] text-zinc-600">
                    Conecte outros chips em &ldquo;WhatsApp&rdquo; para poder selecioná-los como administradores reserva.
                  </p>
                ) : (
                  <div className="space-y-1.5 pt-1">
                    {instances
                      .filter((i) => i.id !== wizardInstanceId)
                      .map((inst) => {
                        const checked = backupInstanceIds.includes(inst.id);
                        return (
                          <label
                            key={inst.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                              checked
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-zinc-100'
                                : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setBackupInstanceIds((prev) =>
                                    prev.includes(inst.id)
                                      ? prev.filter((id) => id !== inst.id)
                                      : [...prev, inst.id],
                                  )
                                }
                                className="h-3.5 w-3.5 accent-emerald-500"
                              />
                              <span className="truncate font-medium">{inst.name}</span>
                              {inst.phoneNumber && (
                                <span className="truncate font-mono text-[10px] text-zinc-500">
                                  {inst.phoneNumber}
                                </span>
                              )}
                            </span>
                            <span
                              className={`shrink-0 text-[10px] ${
                                inst.status === 'connected' ? 'text-emerald-400' : 'text-zinc-500'
                              }`}
                            >
                              {inst.status === 'connected' ? 'Online' : 'Offline'}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                )}

                <div className="pt-1">
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Números extras de admin (opcional, separados por vírgula)
                  </label>
                  <input
                    type="text"
                    value={adminPhonesInput}
                    onChange={(e) => setAdminPhonesInput(e.target.value)}
                    placeholder="Ex: 5511999999999, 5521988887777"
                    className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              </div>

              {/* Core Automation Toggles */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <input
                    type="checkbox"
                    checked={autoProvisionEnabled}
                    onChange={(e) => setAutoProvisionEnabled(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                  />
                  <div>
                    <p className="text-xs font-medium text-zinc-100">Auto-Escala em 80%</p>
                    <p className="text-[10px] text-zinc-500">
                      Cria o próximo grupo (#02, #03...) sozinho ao atingir 80% de membros ou cliques.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                  <input
                    type="checkbox"
                    checked={createInitialGroup}
                    onChange={(e) => setCreateInitialGroup(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                  />
                  <div>
                    <p className="text-xs font-medium text-zinc-100">Criar Grupo #01 agora</p>
                    <p className="text-[10px] text-zinc-500">
                      Já cria e configura o primeiro grupo com os admins selecionados.
                    </p>
                  </div>
                </label>
              </div>

              {/* Collapsible Advanced Options */}
              <details className="group rounded-xl border border-zinc-800/80 bg-zinc-950/60">
                <summary className="cursor-pointer list-none px-3.5 py-2.5 text-xs font-medium text-zinc-300 hover:text-zinc-100">
                  Opções avançadas (link e limites)
                </summary>
                <div className="space-y-3 border-t border-zinc-800/80 p-3.5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Final do link único
                    </label>
                    <div className="flex items-center overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
                      <span className="shrink-0 border-r border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] text-zinc-400">
                        /g/
                      </span>
                      <input
                        type="text"
                        value={slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                        }}
                        placeholder="imersao-janeiro"
                        className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-xs text-zinc-100 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-300">
                        Virar grupo ao atingir (membros)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={1024}
                        value={maxMembers}
                        onChange={(e) => setMaxMembers(Number(e.target.value))}
                        className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-300">
                        Virar grupo ao atingir (cliques)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={10000}
                        value={maxClicks}
                        onChange={(e) => setMaxClicks(Number(e.target.value))}
                        className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-300">
                      Link reserva se todos lotarem (opcional)
                    </label>
                    <input
                      type="url"
                      value={fallbackUrl}
                      onChange={(e) => setFallbackUrl(e.target.value)}
                      placeholder="https://seusite.com/lista-espera"
                      className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                </div>
              </details>

              <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {creating ? 'Criando...' : 'Criar e Abrir Painel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

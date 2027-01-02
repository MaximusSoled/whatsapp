'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Folder,
  FolderPlus,
  GitBranch,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { useProject } from '@/components/projects/ProjectContext';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { MediaUploadField } from '@/components/campaigns/MediaUploadField';
import { DuplicateCampaignModal } from '@/components/campaigns/DuplicateCampaignModal';
import type { CampaignSummary, InstanceOption, RemoteGroup } from '@/components/campaigns/types';

const DEFAULT_FOLDERS = ['Geral', 'Lançamento', 'Captação Contínua', 'Grupos VIP'];

type HubTab = 'launches' | 'whatsapp_groups';
type StatusFilter = 'all' | 'active' | 'draft' | 'finished';

export default function CampaignsPage() {
  const router = useRouter();
  const { activeProjectId } = useProject();
  const [activeTab, setActiveTab] = useState<HubTab>('launches');
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [customFolders, setCustomFolders] = useState<string[]>(DEFAULT_FOLDERS);
  const [newFolderName, setNewFolderName] = useState('');
  const [newLaunchFolder, setNewLaunchFolder] = useState('Geral');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [duplicateTarget, setDuplicateTarget] = useState<CampaignSummary | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'danger' | 'warning';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [movingFolderId, setMovingFolderId] = useState<string | null>(null);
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
  const [groupsError, setGroupsError] = useState<string | null>(null);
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

  useEffect(() => {
    if (!createOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !creating && !confirmState) {
        setCreateOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, creating, confirmState]);

  async function loadRemoteGroups(instId: string) {
    if (!instId) return;
    setLoadingGroups(true);
    setGroupsError(null);
    try {
      const res = await apiFetch<{ groups: RemoteGroup[] }>(`/api/instances/${instId}/groups`);
      setRemoteGroups(res.groups || []);
    } catch (err) {
      setRemoteGroups([]);
      setGroupsError(
        err instanceof Error
          ? err.message
          : 'Não foi possível buscar os grupos no WhatsApp agora.',
      );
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

  const foldersStorageKey = `zl_camp_folders_${activeProjectId || 'default'}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(foldersStorageKey);
      const localList = raw ? (JSON.parse(raw) as string[]) : [];
      const safeLocal = Array.isArray(localList)
        ? localList.map((f) => String(f || '').trim()).filter(Boolean)
        : [];
      setCustomFolders(Array.from(new Set([...DEFAULT_FOLDERS, ...safeLocal])));
      setSelectedFolder('ALL');
    } catch {
      setCustomFolders(DEFAULT_FOLDERS);
    }
  }, [foldersStorageKey]);

  useEffect(() => {
    if (campaigns.length === 0) return;
    const dbFolders = campaigns
      .map((c) => (c.autoProvisionConfig?.folder || '').trim())
      .filter(Boolean);
    if (dbFolders.length === 0) return;
    setCustomFolders((prev) => Array.from(new Set([...prev, ...dbFolders])));
  }, [campaigns]);

  useEffect(() => {
    void loadData();
  }, [activeProjectId]);

  function handleAddFolder(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFolderName.trim().slice(0, 60);
    if (!clean) return;
    setCustomFolders((prev) => {
      const next = Array.from(new Set([...prev, clean]));
      try {
        localStorage.setItem(foldersStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setSelectedFolder(clean);
    setNewFolderName('');
  }

  async function executeToggleStatus(c: CampaignSummary) {
    const nextStatus = c.status === 'active' ? 'draft' : 'active';
    setTogglingId(c.id);
    try {
      await apiFetch(`/api/campaigns/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'active'
            ? `"${c.name}" ativado.`
            : `"${c.name}" movido para rascunho.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao atualizar status.',
      });
    } finally {
      setTogglingId(null);
    }
  }

  function handleToggleStatus(c: CampaignSummary) {
    if (c.status === 'finished') {
      setConfirmState({
        title: `Reativar "${c.name}"?`,
        description: 'Este lançamento está encerrado e voltará para o status ativo.',
        confirmLabel: 'Reativar',
        variant: 'warning',
        action: async () => {
          await executeToggleStatus(c);
        },
      });
      return;
    }
    void executeToggleStatus(c);
  }

  async function handleMoveFolder(c: CampaignSummary, nextFolder: string) {
    const cleanFolder = nextFolder.trim() || 'Geral';
    if ((c.autoProvisionConfig?.folder || 'Geral') === cleanFolder) return;
    setMovingFolderId(c.id);
    try {
      const prevCfg = c.autoProvisionConfig || {
        enabled: true,
        bufferThresholdPct: 80,
        maxAutoGroups: 50,
        announceOnlyAdmins: true,
        backupInstanceIds: [],
        adminPhones: [],
      };
      await apiFetch(`/api/campaigns/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          autoProvisionConfig: {
            ...prevCfg,
            folder: cleanFolder,
          },
        }),
      });
      setCustomFolders((prev) => Array.from(new Set([...prev, cleanFolder])));
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao mover pasta.',
      });
    } finally {
      setMovingFolderId(null);
    }
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!wizardInstanceId && createInitialGroup) {
      const msg = 'Conecte um WhatsApp para criar o Grupo #01 agora, ou desmarque essa opção para salvar como rascunho.';
      setCreateError(msg);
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
          instanceId: wizardInstanceId || undefined,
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
            folder: newLaunchFolder.trim() || 'Geral',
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

  function handleDelete(c: CampaignSummary) {
    setConfirmState({
      title: `Excluir "${c.name}"?`,
      description: 'Todos os agendamentos desta campanha serão removidos. Os grupos no WhatsApp não serão apagados.',
      confirmLabel: 'Excluir lançamento',
      variant: 'danger',
      action: async () => {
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
      },
    });
  }

  const filteredCampaigns = useMemo(() => {
    const q = launchSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      const folderName = (c.autoProvisionConfig?.folder || '').trim() || 'Geral';
      if (selectedFolder !== 'ALL' && folderName !== selectedFolder) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.instance?.name || '').toLowerCase().includes(q) ||
        (c.redirectLinks[0]?.slug || '').toLowerCase().includes(q)
      );
    });
  }, [campaigns, launchSearch, statusFilter, selectedFolder]);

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
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Grupos &amp; Lançamentos
          </h1>
          <p className="mt-0.5 text-xs text-zinc-400">
            Organize seus links dinâmicos de grupos, lançamentos e chips em pastas.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!wizardInstanceId && instances[0]) setWizardInstanceId(instances[0].id);
            setNewLaunchFolder(selectedFolder === 'ALL' ? 'Geral' : selectedFolder);
            setCreateInitialGroup(instances.some((i) => i.provider !== 'meta_cloud'));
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

      {/* /funnels-style 12-Column Hub Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Folders Sidebar */}
        <aside className="h-fit space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 lg:col-span-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Pastas / Campanhas
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('launches');
                setSelectedFolder('ALL');
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                activeTab === 'launches' && selectedFolder === 'ALL'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Todos os Lançamentos</span>
              </span>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-400">
                {campaigns.length}
              </span>
            </button>

            {customFolders.map((folder) => {
              const count = campaigns.filter(
                (c) => ((c.autoProvisionConfig?.folder || '').trim() || 'Geral') === folder,
              ).length;
              const isSelected = activeTab === 'launches' && selectedFolder === folder;
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => {
                    setActiveTab('launches');
                    setSelectedFolder(folder);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{folder}</span>
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-400">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleAddFolder} className="flex gap-1.5 border-t border-zinc-800/80 pt-2">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nova pasta..."
              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-zinc-800 p-1.5 text-zinc-200 hover:bg-zinc-700"
              title="Criar pasta"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </form>
        </aside>

        {/* Right Panel: Filter Pills + Search + Clean Table / Remote Groups */}
        <div className="min-w-0 space-y-4 lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-[#111113] p-1 text-xs">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'active', label: 'Ativos' },
                  { id: 'draft', label: 'Rascunho' },
                  { id: 'finished', label: 'Encerrados' },
                ] as const
              ).map((tab) => {
                const isActive = activeTab === 'launches' && statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab('launches');
                      setStatusFilter(tab.id);
                    }}
                    className={`rounded-md px-3 py-1.5 font-medium transition ${
                      isActive
                        ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setActiveTab('whatsapp_groups')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                  activeTab === 'whatsapp_groups'
                    ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Grupos do WhatsApp
                <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] tabular-nums text-zinc-400">
                  {remoteGroups.length}
                </span>
              </button>
            </div>

            {activeTab === 'launches' && (
              <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-zinc-800/80 bg-[#111113] px-3.5 py-2">
                <Search className="h-4 w-4 shrink-0 text-zinc-500" />
                <input
                  type="text"
                  value={launchSearch}
                  onChange={(e) => setLaunchSearch(e.target.value)}
                  placeholder="Buscar lançamento ou número..."
                  className="w-full bg-transparent text-xs text-zinc-200 outline-none placeholder:text-zinc-600"
                />
              </div>
            )}
          </div>

          {activeTab === 'launches' && (
            loading ? (
              <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-10 text-center text-xs text-zinc-500">
                Carregando lançamentos...
              </div>
            ) : filteredCampaigns.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#111113] px-6 py-14 text-center">
                <Rocket className="h-8 w-8 text-zinc-600" />
                <h2 className="mt-3 text-sm font-medium text-zinc-200">
                  {campaigns.length === 0
                    ? 'Nenhum lançamento criado ainda'
                    : 'Nenhum lançamento encontrado neste filtro'}
                </h2>
                <p className="mt-1 max-w-md text-xs text-zinc-500">
                  {campaigns.length === 0
                    ? 'Crie seu primeiro link dinâmico de grupos para configurar auto-escala, fases e automações no canvas.'
                    : 'Limpe a busca, troque a pasta ou mude o filtro de status.'}
                </p>
                {campaigns.length === 0 && (
                  <button
                    type="button"
                    onClick={() => { setCreateInitialGroup(instances.some((i) => i.provider !== 'meta_cloud')); setCreateOpen(true); }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    <Plus className="h-4 w-4" />
                    Criar primeiro lançamento
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113] xl:overflow-visible">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-[11px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Lançamento</th>
                      <th className="px-4 py-2.5">Pasta</th>
                      <th className="px-4 py-2.5">Grupos &amp; Escala</th>
                      <th className="px-4 py-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {filteredCampaigns.map((c) => {
                      const link = c.redirectLinks[0];
                      const fullUrl =
                        link && typeof window !== 'undefined'
                          ? `${window.location.origin}/g/${link.slug}`
                          : '';
                      const totalMembers = (c.groups || []).reduce(
                        (acc, g) => acc + g.memberCount,
                        0,
                      );
                      const totalCap = Math.max(
                        1,
                        (c.groups?.length || 0) * c.maxMembersPerGroup,
                      );
                      const totalClicks = Math.max(
                        c.redirectLinks.reduce((acc, l) => acc + l.totalClicks, 0),
                        (c.groups || []).reduce((acc, g) => acc + g.clickCount, 0),
                      );
                      const occupancyPct =
                        c.groups && c.groups.length > 0
                          ? Math.min(100, Math.round((totalMembers / totalCap) * 100))
                          : 0;
                      const pendingCount = c.scheduledActions?.length || 0;
                      const folderName = (c.autoProvisionConfig?.folder || '').trim() || 'Geral';
                      const autoEnabled = c.autoProvisionConfig
                        ? c.autoProvisionConfig.enabled !== false
                        : true;
                      const thresholdPct = c.autoProvisionConfig?.bufferThresholdPct ?? 80;

                      return (
                        <tr key={c.id} className="hover:bg-zinc-900/40">
                          <td className="px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <button
                                type="button"
                                disabled={togglingId === c.id}
                                onClick={() => void handleToggleStatus(c)}
                                title={
                                  c.status === 'active'
                                    ? 'Clique para pausar (rascunho)'
                                    : c.status === 'finished'
                                      ? 'Clique para reativar'
                                      : 'Clique para ativar'
                                }
                                className={`relative inline-flex h-4 w-8 items-center rounded-full transition disabled:opacity-50 ${
                                  c.status === 'active'
                                    ? 'bg-emerald-500'
                                    : c.status === 'finished'
                                      ? 'bg-zinc-800'
                                      : 'bg-zinc-700'
                                }`}
                              >
                                <span
                                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                                    c.status === 'active' ? 'translate-x-4' : 'translate-x-0.5'
                                  }`}
                                />
                              </button>
                              {c.status === 'finished' && (
                                <span className="text-[9.5px] text-zinc-500">Encerrado</span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href={`/campaigns/${c.id}/canvas`}
                                className="font-medium text-zinc-100 hover:text-emerald-400"
                              >
                                {c.name}
                              </Link>
                              {c.surveySlug && (
                                <span className="rounded border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                  Pesquisa
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500">
                              <span className="tabular-nums">
                                {c._count.groups}{' '}
                                {c._count.groups === 1 ? 'grupo' : 'grupos'} · {totalMembers}{' '}
                                membros · {totalClicks} cliques
                              </span>
                              {pendingCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-amber-400/90">
                                  <CalendarClock className="h-3 w-3" />
                                  {pendingCount} na fila
                                </span>
                              )}
                            </div>
                            {link && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await copyToClipboard(fullUrl);
                                  if (ok) {
                                    setCopiedId(c.id);
                                    setTimeout(() => setCopiedId(null), 1800);
                                  }
                                }}
                                className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-sky-400 transition hover:text-sky-300"
                              >
                                {copiedId === c.id ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    Link copiado
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copiar link de entrada
                                  </>
                                )}
                              </button>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            <ObsidianSelect
                              compact
                              ariaLabel={`Pasta de ${c.name}`}
                              className="min-w-[130px] max-w-[165px]"
                              value={folderName}
                              disabled={movingFolderId === c.id}
                              onChange={(val) => void handleMoveFolder(c, val)}
                              options={Array.from(
                                new Set([...customFolders, folderName]),
                              ).map((f) => ({ value: f, label: f }))}
                            />
                          </td>

                          <td className="px-4 py-3">
                            <div className="min-w-[140px] space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                                <span
                                  className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                    autoEnabled
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                      : 'border-zinc-700 bg-zinc-800 text-zinc-400'
                                  }`}
                                >
                                  {autoEnabled ? `Auto ${thresholdPct}%` : 'Manual'}
                                </span>
                                <span className="tabular-nums text-zinc-400">{occupancyPct}%</span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${occupancyPct}%` }}
                                />
                              </div>
                              <p className="truncate text-[10.5px] text-zinc-500">
                                {c.instance?.name || 'Sem WhatsApp'}
                              </p>
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Link
                                href={`/campaigns/${c.id}/canvas`}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                              >
                                Canvas <ExternalLink className="h-3 w-3" />
                              </Link>
                              <Link
                                href={`/campaigns/${c.id}`}
                                title="Abrir painel (leads, links e regras)"
                                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-700"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                <span className="hidden xl:inline">Painel</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => setDuplicateTarget(c)}
                                title="Duplicar fluxo para nova campanha"
                                aria-label={`Duplicar fluxo de ${c.name}`}
                                className="rounded-md border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-emerald-500/35 hover:bg-emerald-500/10 hover:text-emerald-300"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(c)}
                                title="Excluir lançamento"
                                className="rounded-md border border-zinc-800 p-1.5 text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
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
              <ObsidianSelect
                compact
                className="min-w-[160px]"
                ariaLabel="Selecionar WhatsApp"
                value={selectedInstanceId}
                onChange={(val) => {
                  setSelectedInstanceId(val);
                  void loadRemoteGroups(val);
                }}
                placeholder="WhatsApp..."
                options={instances.map((i) => ({ value: i.id, label: i.name }))}
              />

              {campaigns.length > 0 && (
                <ObsidianSelect
                  compact
                  className="min-w-[200px]"
                  ariaLabel="Lançamento de destino para vincular"
                  value={targetCampaignId}
                  onChange={setTargetCampaignId}
                  options={campaigns.map((c) => ({
                    value: c.id,
                    label: `Vincular em: ${c.name}`,
                  }))}
                />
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

          {groupsError ? (
            <div
              role="alert"
              className="flex flex-col items-center justify-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-8 text-center"
            >
              <p className="text-xs text-rose-200">{groupsError}</p>
              <button
                type="button"
                onClick={() => void loadRemoteGroups(selectedInstanceId)}
                disabled={loadingGroups || !selectedInstanceId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingGroups ? 'animate-spin' : ''}`} />
                Tentar novamente
              </button>
            </div>
          ) : filteredRemoteGroups.length === 0 ? (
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
        </div>
      </div>

      {/* New Launch Modal */}
      {createOpen && (
        <div role="dialog" aria-modal="true" aria-label="Novo Lançamento" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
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

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Pasta
                </label>
                <ObsidianSelect
                  ariaLabel="Pasta do lançamento"
                  value={newLaunchFolder}
                  onChange={setNewLaunchFolder}
                  options={Array.from(
                    new Set([...customFolders, newLaunchFolder]),
                  ).map((f) => ({ value: f, label: f }))}
                />
              </div>

              {/* Mandatory Group Identity (used on WhatsApp groups AND /g/:slug loading screen) */}
              <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-zinc-950/70 p-3.5">
                <div>
                  <p className="text-xs font-semibold text-zinc-100">
                    Identidade dos Grupos &amp; Tela de Carregamento *
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                    Obrigatório: nome, foto e descrição serão aplicados nos grupos criados e exibidos na tela de carregamento (nome limpo, sem numeração).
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
                <ObsidianSelect
                  ariaLabel="Chip principal"
                  value={wizardInstanceId}
                  onChange={(nextId) => {
                    setWizardInstanceId(nextId);
                    setBackupInstanceIds((prev) => prev.filter((id) => id !== nextId));
                  }}
                  placeholder="Selecione um WhatsApp..."
                  emptyText="Nenhum WhatsApp compatível conectado"
                  options={instances
                    .filter((i) => i.provider !== 'meta_cloud')
                    .map((i) => ({
                      value: i.id,
                      label: `${i.name} (${i.status === 'connected' ? 'Conectado' : 'Desconectado'})`,
                    }))}
                />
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
                    {backupInstanceIds.length} {backupInstanceIds.length === 1 ? 'marcado' : 'marcados'}
                  </span>
                </div>

                {instances.filter((i) => i.id !== wizardInstanceId && i.provider !== 'meta_cloud').length === 0 ? (
                  <p className="text-[11px] text-zinc-600">
                    Conecte outros chips em &ldquo;WhatsApp&rdquo; para poder selecioná-los como administradores reserva.
                  </p>
                ) : (
                  <div className="space-y-1.5 pt-1">
                    {instances
                      .filter((i) => i.id !== wizardInstanceId && i.provider !== 'meta_cloud')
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
                      Já cria e configura o primeiro grupo. Sem chip? Deixe desmarcado para salvar como rascunho.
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

              {createError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {createError}
                </div>
              )}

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

      <DuplicateCampaignModal
        open={Boolean(duplicateTarget)}
        source={
          duplicateTarget
            ? {
                ...duplicateTarget,
                schedulesCount: duplicateTarget._count.scheduledActions,
              }
            : null
        }
        instances={instances}
        folders={customFolders}
        onClose={() => setDuplicateTarget(null)}
        onDuplicated={(newCampaignId) => {
          setDuplicateTarget(null);
          router.push(`/campaigns/${newCampaignId}/canvas`);
        }}
      />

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

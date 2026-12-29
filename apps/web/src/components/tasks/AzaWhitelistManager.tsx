'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';

export interface WhatsAppGroupOption {
  groupJid: string;
  name: string;
  memberCount: number;
}

export interface AzaClientConfig {
  groupJid: string;
  name: string;
  groupName: string;
  adAccountId?: string;
  crm?: 'Kinbox' | 'Rise Ops';
  crmEnvVar?: string;
  active: boolean;
  addedAt: string;
  updatedAt: string;
}

export interface AzaMonitorSettings {
  alertGroupName: string;
  alertGroupJid: string | null;
  nonUrgentWaitMinutes: number;
  businessIntervalMinutes: number;
  offHoursIntervalMinutes: number;
}

interface AzaWhitelistManagerProps {
  connectedGroups: WhatsAppGroupOption[];
  onFeedback: (msg: { type: 'ok' | 'err'; text: string }) => void;
  onChanged?: () => void;
}

export function AzaWhitelistManager({
  connectedGroups,
  onFeedback,
  onChanged,
}: AzaWhitelistManagerProps) {
  const [clients, setClients] = useState<AzaClientConfig[]>([]);
  const [settings, setSettings] = useState<AzaMonitorSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyJid, setBusyJid] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [onlyAzaCatalog, setOnlyAzaCatalog] = useState(true);
  const [showAddCatalog, setShowAddCatalog] = useState(false);

  // Manual / advanced add form
  const [manualName, setManualName] = useState('');
  const [manualJid, setManualJid] = useState('');
  const [manualAdAccount, setManualAdAccount] = useState('');
  const [manualCrm, setManualCrm] = useState<'' | 'Kinbox' | 'Rise Ops'>('');
  const [pendingRemove, setPendingRemove] = useState<AzaClientConfig | null>(null);

  const loadWhitelist = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ clients: AzaClientConfig[]; settings: AzaMonitorSettings }>(
        '/api/aza-whitelist',
      );
      setClients(data.clients || []);
      setSettings(data.settings || null);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar Lista Monitorada.',
      });
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadWhitelist();
  }, [loadWhitelist]);

  const whitelistedJids = useMemo(() => new Set(clients.map((c) => c.groupJid)), [clients]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.groupName.toLowerCase().includes(q) ||
        c.groupJid.toLowerCase().includes(q) ||
        (c.adAccountId || '').toLowerCase().includes(q),
    );
  }, [clients, search]);

  const availableGroups = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return connectedGroups.filter((g) => {
      if (whitelistedJids.has(g.groupJid)) return false;
      const upper = g.name.toUpperCase();
      if (upper.includes('DESATIVADO') || upper.includes('DESTIVADO')) return false;
      if (onlyAzaCatalog && !upper.includes('AZA')) return false;
      if (q && !g.name.toLowerCase().includes(q) && !g.groupJid.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [connectedGroups, whitelistedJids, onlyAzaCatalog, catalogSearch]);

  async function handleAddConnectedGroup(g: WhatsAppGroupOption) {
    setBusyJid(g.groupJid);
    try {
      const cleanName = g.name.replace(/^AZA\s*\|\s*/i, '').trim() || g.name;
      await apiFetch('/api/aza-whitelist', {
        method: 'POST',
        body: JSON.stringify({
          groupJid: g.groupJid,
          name: cleanName,
          groupName: g.name,
          active: true,
        }),
      });
      await loadWhitelist();
      onChanged?.();
      onFeedback({ type: 'ok', text: `Grupo "${g.name}" adicionado ao monitoramento de grupos.` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao adicionar grupo.',
      });
    } finally {
      setBusyJid(null);
    }
  }

  async function handleManualAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!manualName.trim() || !manualJid.trim()) return;
    setBusyJid('manual');
    try {
      await apiFetch('/api/aza-whitelist', {
        method: 'POST',
        body: JSON.stringify({
          groupJid: manualJid.trim(),
          name: manualName.trim(),
          groupName: manualName.trim(),
          adAccountId: manualAdAccount.trim() || undefined,
          crm: manualCrm || undefined,
          active: true,
        }),
      });
      setManualName('');
      setManualJid('');
      setManualAdAccount('');
      setManualCrm('');
      await loadWhitelist();
      onChanged?.();
      onFeedback({ type: 'ok', text: 'Cliente adicionado à Lista Monitorada.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar cliente.',
      });
    } finally {
      setBusyJid(null);
    }
  }

  async function handleToggleActive(client: AzaClientConfig) {
    setBusyJid(client.groupJid);
    try {
      await apiFetch(`/api/aza-whitelist/${encodeURIComponent(client.groupJid)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !client.active }),
      });
      setClients((prev) =>
        prev.map((c) => (c.groupJid === client.groupJid ? { ...c, active: !c.active } : c)),
      );
      onChanged?.();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao atualizar status do grupo.',
      });
    } finally {
      setBusyJid(null);
    }
  }

  function handleRemove(client: AzaClientConfig) {
    setPendingRemove(client);
  }

  async function confirmRemove() {
    if (!pendingRemove) return;
    const client = pendingRemove;
    setBusyJid(client.groupJid);
    try {
      await apiFetch(`/api/aza-whitelist/${encodeURIComponent(client.groupJid)}`, {
        method: 'DELETE',
      });
      setClients((prev) => prev.filter((c) => c.groupJid !== client.groupJid));
      setPendingRemove(null);
      onChanged?.();
      onFeedback({ type: 'ok', text: `"${client.groupName}" removido da Lista Monitorada.` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao remover grupo.',
      });
    } finally {
      setBusyJid(null);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await apiFetch<{ settings: AzaMonitorSettings }>('/api/aza-settings', {
        method: 'PATCH',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      onChanged?.();
      onFeedback({ type: 'ok', text: 'Configurações do monitor de grupos atualizadas.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  const activeCount = clients.filter((c) => c.active).length;

  return (
    <div className="space-y-5">
      {/* Monitor Settings Card */}
      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/60 pb-3.5">
            <div className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                Configurações do Monitor &amp; Grupo de Alertas
              </h3>
            </div>
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {savingSettings ? 'Salvando...' : 'Salvar ajustes'}
            </button>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="aza-alert-group" className="text-[11px] font-medium text-zinc-400">
                Grupo de destino dos alertas
              </label>
              <input
                id="aza-alert-group"
                type="text"
                value={settings.alertGroupName}
                onChange={(e) =>
                  setSettings({ ...settings, alertGroupName: e.target.value, alertGroupJid: null })
                }
                placeholder="Nome do grupo de alertas"
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="aza-wait-min" className="text-[11px] font-medium text-zinc-400">
                Carência não-urgente (min)
              </label>
              <input
                id="aza-wait-min"
                type="number"
                min={1}
                max={240}
                value={settings.nonUrgentWaitMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, nonUrgentWaitMinutes: Number(e.target.value) || 15 })
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="aza-biz-int" className="text-[11px] font-medium text-zinc-400">
                Ciclo comercial (min)
              </label>
              <input
                id="aza-biz-int"
                type="number"
                min={5}
                max={360}
                value={settings.businessIntervalMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    businessIntervalMinutes: Number(e.target.value) || 40,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="aza-off-int" className="text-[11px] font-medium text-zinc-400">
                Ciclo fora do horário (min)
              </label>
              <input
                id="aza-off-int"
                type="number"
                min={15}
                max={720}
                value={settings.offHoursIntervalMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    offHoursIntervalMinutes: Number(e.target.value) || 180,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
          </div>
        </form>
      )}

      {/* Toolbar: Search + Add New Group */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar grupos monitorados..."
              className="w-64 rounded-lg border border-zinc-800 bg-[#111114] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
            />
          </div>
          <span className="text-xs text-zinc-400">
            <strong className="text-emerald-400">{activeCount}</strong> ativo(s) de {clients.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadWhitelist}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setShowAddCatalog((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            {showAddCatalog ? 'Fechar catálogo' : 'Adicionar grupo'}
          </button>
        </div>
      </div>

      {/* Add Group Drawer */}
      {showAddCatalog && (
        <div className="space-y-4 rounded-2xl border border-emerald-500/25 bg-[#111114] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-zinc-100">
                Adicionar novos grupos conectados do WhatsApp
              </h4>
              <p className="text-[11px] text-zinc-400">
                Escolha qualquer grupo da sua instância conectada ou cadastre manualmente pelo JID.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar grupo no WhatsApp..."
                className="w-52 rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOnlyAzaCatalog((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  onlyAzaCatalog
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                }`}
              >
                Filtrar prefixo &quot;AZA&quot;
              </button>
            </div>
          </div>

          {availableGroups.length === 0 ? (
            <p className="rounded-xl border border-zinc-800/70 bg-[#09090b] p-3 text-xs text-zinc-500">
              Nenhum novo grupo encontrado com esse filtro. Desative o filtro de prefixo &quot;AZA&quot; ou adicione manualmente abaixo.
            </p>
          ) : (
            <div className="grid max-h-56 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {availableGroups.slice(0, 30).map((g) => (
                <div
                  key={g.groupJid}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-[#09090b] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-zinc-200">{g.name}</p>
                    <p className="truncate text-[10px] text-zinc-500">
                      <Users className="mr-1 inline h-2.5 w-2.5" />
                      {g.memberCount} participantes
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyJid === g.groupJid}
                    onClick={() => handleAddConnectedGroup(g)}
                    className="shrink-0 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    + Monitorar
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Manual add form */}
          <form
            onSubmit={handleManualAdd}
            className="grid gap-2.5 border-t border-zinc-800/70 pt-4 sm:grid-cols-5"
          >
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Nome do cliente"
              className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            <input
              type="text"
              value={manualJid}
              onChange={(e) => setManualJid(e.target.value)}
              placeholder="JID (ex: 120363...@g.us)"
              className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            <input
              type="text"
              value={manualAdAccount}
              onChange={(e) => setManualAdAccount(e.target.value)}
              placeholder="Meta Ads (act_... opcional)"
              className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            <ObsidianSelect
              compact
              ariaLabel="CRM do grupo"
              value={manualCrm}
              onChange={(val) => setManualCrm(val as '' | 'Kinbox' | 'Rise Ops')}
              options={[
                { value: '', label: 'Sem CRM' },
                { value: 'Kinbox', label: 'Kinbox' },
                { value: 'Rise Ops', label: 'Rise Ops' },
              ]}
            />
            <button
              type="submit"
              disabled={busyJid === 'manual' || !manualName.trim() || !manualJid.trim()}
              className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40"
            >
              Adicionar manual
            </button>
          </form>
        </div>
      )}

      {/* Monitored List Grid */}
      {loading ? (
        <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-8 text-center text-xs text-zinc-500">
          Carregando Lista Monitorada...
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredClients.map((client) => (
            <div
              key={client.groupJid}
              className={`flex items-center justify-between gap-3 rounded-2xl border p-4 transition ${
                client.active
                  ? 'border-zinc-800/80 bg-[#111114]'
                  : 'border-zinc-800/50 bg-[#0c0c0e] opacity-65'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 shrink-0 ${
                      client.active ? 'text-emerald-400' : 'text-zinc-600'
                    }`}
                  />
                  <h4 className="truncate text-sm font-medium text-zinc-100">{client.name}</h4>
                </div>
                <p className="truncate text-[11px] text-zinc-400">{client.groupName}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {client.adAccountId && (
                    <span className="rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      {client.adAccountId}
                    </span>
                  )}
                  {client.crm && (
                    <span className="rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                      {client.crm}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={client.active}
                  aria-label={client.active ? `Pausar monitoramento de ${client.name}` : `Ativar monitoramento de ${client.name}`}
                  disabled={busyJid === client.groupJid}
                  onClick={() => handleToggleActive(client)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                    client.active ? 'bg-emerald-500' : 'bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-zinc-950 transition ${
                      client.active ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  aria-label={`Remover ${client.name} da Lista Monitorada`}
                  disabled={busyJid === client.groupJid}
                  onClick={() => handleRemove(client)}
                  className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-rose-500/10 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmModal
        open={Boolean(pendingRemove)}
        title="Remover da Lista Monitorada?"
        description={pendingRemove ? `Remover "${pendingRemove.groupName}" da Lista Monitorada?` : ''}
        confirmLabel="Remover"
        variant="danger"
        loading={Boolean(pendingRemove && busyJid === pendingRemove.groupJid)}
        onConfirm={() => void confirmRemove()}
        onCancel={() => {
          if (!busyJid) setPendingRemove(null);
        }}
      />
    </div>
  );
}

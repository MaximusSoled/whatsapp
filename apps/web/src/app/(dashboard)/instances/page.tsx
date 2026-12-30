'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  Smartphone,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatInstanceStatus } from '@/lib/labels';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

interface MetaSdk {
  init: (params: Record<string, unknown>) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: Record<string, unknown>,
  ) => void;
}

declare global {
  interface Window {
    FB?: MetaSdk;
    fbAsyncInit?: () => void;
  }
}

interface Instance {
  id: string;
  name: string;
  provider: 'evolution' | 'uazapi' | 'meta_cloud';
  phoneNumber: string | null;
  status: 'connected' | 'disconnected' | 'qr_pending';
  dailyLimit: number;
}

interface InstanceHealthItem {
  id: string;
  dailyUsed: number;
  dailyLimit: number;
  dailyPct: number;
  sent24h: number;
  failed24h: number;
  errorRate24h: number;
  healthStatus: 'healthy' | 'warning' | 'critical';
  dependentCampaigns: Array<{
    id: string;
    name: string;
    status: string;
    role: 'primary' | 'backup';
  }>;
  dependentFunnels: number;
}

interface InstanceHealthSummary {
  total: number;
  healthy: number;
  warning: number;
  critical: number;
  totalSentToday: number;
  totalFailed24h: number;
}

export default function InstancesPage() {
  const [instances, setInstances] = useState<Instance[]>([]);
  const [healthMap, setHealthMap] = useState<Record<string, InstanceHealthItem>>({});
  const [healthSummary, setHealthSummary] = useState<InstanceHealthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<'evolution' | 'uazapi' | 'meta_cloud'>('evolution');
  const [apiToken, setApiToken] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [creating, setCreating] = useState(false);
  const [connectingMeta, setConnectingMeta] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const metaSessionRef = useRef<{ wabaId?: string; phoneNumberId?: string }>({});

  const [refreshingQr, setRefreshingQr] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Instance | null>(null);
  const [deletingInstance, setDeletingInstance] = useState(false);
  const [qrModal, setQrModal] = useState<{
    instanceId: string;
    name: string;
    qrcode?: string;
    paircode?: string;
  } | null>(null);

  useEffect(() => {
    if (!qrModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [qrModal]);

  async function loadInstances() {
    setLoading(true);
    try {
      const [data, healthData] = await Promise.all([
        apiFetch<{ instances: Instance[] }>('/api/instances'),
        apiFetch<{ summary: InstanceHealthSummary; instances: InstanceHealthItem[] }>(
          '/api/instances/health',
        ).catch(() => null),
      ]);
      setInstances(data.instances);
      if (healthData) {
        setHealthSummary(healthData.summary);
        const map: Record<string, InstanceHealthItem> = {};
        for (const h of healthData.instances) map[h.id] = h;
        setHealthMap(map);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar números do WhatsApp.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInstances();
  }, []);

  // Poll QR modal automatically every 3 seconds until connected
  useEffect(() => {
    if (!qrModal) return;
    const currentId = qrModal.instanceId;
    const currentName = qrModal.name;
    let active = true;

    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{ status: string }>(`/api/instances/${currentId}/status`);
        if (!active) return;
        if (res.status === 'connected') {
          setQrModal(null);
          setSuccessMsg(`WhatsApp "${currentName}" conectado com sucesso!`);
          setTimeout(() => setSuccessMsg(''), 4500);
          await loadInstances();
        }
      } catch {
        // Ignore transient poll errors while waiting for scan
      }
    }, 3000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [qrModal]);

  async function handleConnect(instance: Pick<Instance, 'id' | 'name'>) {
    setError('');
    try {
      const res = await apiFetch<{ status: string; qrcode?: string; paircode?: string }>(
        `/api/instances/${instance.id}/connect`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (res.status === 'connected') {
        setSuccessMsg(`WhatsApp "${instance.name}" já está conectado!`);
        setTimeout(() => setSuccessMsg(''), 3500);
        await loadInstances();
        return;
      }
      setQrModal({
        instanceId: instance.id,
        name: instance.name,
        qrcode: res.qrcode,
        paircode: res.paircode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar QR Code.');
    }
  }

  useEffect(() => {
    function onMetaMessage(event: MessageEvent) {
      if (!event.origin.endsWith('facebook.com')) return;
      try {
        const payload =
          typeof event.data === 'string' ? JSON.parse(event.data) : (event.data as Record<string, unknown>);
        if (payload?.type === 'WA_EMBEDDED_SIGNUP' && payload?.event === 'FINISH') {
          const data = (payload.data || {}) as { waba_id?: string; phone_number_id?: string };
          metaSessionRef.current = {
            wabaId: data.waba_id,
            phoneNumberId: data.phone_number_id,
          };
        }
      } catch {
        // Ignore unrelated postMessage events
      }
    }
    window.addEventListener('message', onMetaMessage);
    return () => window.removeEventListener('message', onMetaMessage);
  }, []);

  async function loadMetaSdk(appId: string): Promise<MetaSdk> {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version: 'v21.0' });
      return window.FB;
    }

    await new Promise<void>((resolve, reject) => {
      window.fbAsyncInit = () => {
        if (!window.FB) {
          reject(new Error('Não foi possível inicializar a conexão com a Meta.'));
          return;
        }
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version: 'v21.0' });
        resolve();
      };
      const existingScript = document.getElementById('meta-jssdk');
      if (existingScript) return;
      const script = document.createElement('script');
      script.id = 'meta-jssdk';
      script.src = 'https://connect.facebook.net/pt_BR/sdk.js';
      script.async = true;
      script.defer = true;
      script.onerror = () => reject(new Error('Falha ao carregar o conector da Meta.'));
      document.body.appendChild(script);
    });

    if (!window.FB) {
      throw new Error('Conector da Meta indisponível no momento.');
    }
    return window.FB;
  }

  async function handleMetaEmbeddedSignup() {
    setError('');
    setSuccessMsg('');
    setConnectingMeta(true);
    metaSessionRef.current = {};

    try {
      const cfg = await apiFetch<{ appId: string; configId: string; configured: boolean }>(
        '/api/instances/meta/config',
      );
      if (!cfg.configured) {
        throw new Error(
          'A conexão automática com a Meta ainda precisa da chave secreta configurada no servidor.',
        );
      }

      const fb = await loadMetaSdk(cfg.appId);

      const code = await new Promise<string>((resolve, reject) => {
        fb.login(
          (response) => {
            const authCode = response?.authResponse?.code;
            if (!authCode) {
              reject(new Error('Conexão com a Meta cancelada ou não autorizada.'));
              return;
            }
            resolve(authCode);
          },
          {
            config_id: cfg.configId,
            response_type: 'code',
            override_default_response_type: true,
            extras: { setup: {}, sessionInfoVersion: '3' },
          },
        );
      });

      const res = await apiFetch<{ instance: Instance }>('/api/instances/meta/embedded-signup', {
        method: 'POST',
        body: JSON.stringify({
          code,
          wabaId: metaSessionRef.current.wabaId,
          phoneNumberId: metaSessionRef.current.phoneNumberId,
          name: name.trim() || undefined,
        }),
      });

      setName('');
      await loadInstances();
      setSuccessMsg(`WhatsApp Oficial "${res.instance.name}" conectado com sucesso!`);
      setTimeout(() => setSuccessMsg(''), 4500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conectar WhatsApp Oficial.');
    } finally {
      setConnectingMeta(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setCreating(true);
    try {
      const res = await apiFetch<{ instance?: Instance }>('/api/instances', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          provider,
          apiToken: provider === 'evolution' ? undefined : apiToken.trim() || undefined,
        }),
      });
      setName('');
      setApiToken('');
      await loadInstances();
      if (provider === 'evolution' && res.instance?.id) {
        await handleConnect({ id: res.instance.id, name: res.instance.name });
      } else {
        setSuccessMsg('WhatsApp adicionado! Agora conecte ou verifique o status abaixo.');
        setTimeout(() => setSuccessMsg(''), 3500);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar WhatsApp.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCheckStatus(id: string) {
    try {
      const res = await apiFetch<{ status: string }>(`/api/instances/${id}/status`);
      if (res.status === 'connected') {
        setQrModal(null);
        setSuccessMsg('WhatsApp conectado com sucesso!');
        setTimeout(() => setSuccessMsg(''), 4000);
      }
      await loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao verificar status.');
    }
  }

  function handleDelete(inst: Instance) {
    setDeleteTarget(inst);
  }

  async function confirmDeleteInstance() {
    if (!deleteTarget) return;
    setDeletingInstance(true);
    setError('');
    try {
      await apiFetch(`/api/instances/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover WhatsApp.');
    } finally {
      setDeletingInstance(false);
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
          WhatsApp Conectado
        </h1>
        <p className="mt-0.5 text-xs text-zinc-500">
          Conecte seu celular escaneando o QR Code — leva menos de 30 segundos.
        </p>
      </div>

      {/* Simplified 1-Field Connect Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111113] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Nome para identificar este WhatsApp
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: WhatsApp Comercial"
              className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {creating
              ? 'Gerando QR Code...'
              : provider === 'evolution'
                ? 'Conectar WhatsApp'
                : 'Adicionar WhatsApp'}
          </button>
          <button
            type="button"
            onClick={handleMetaEmbeddedSignup}
            disabled={connectingMeta}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {connectingMeta ? 'Conectando...' : 'Conectar WhatsApp Oficial'}
          </button>
        </div>

        {/* Progressive Disclosure for Advanced Providers */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-300"
          >
            {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Opções avançadas de conexão (Uazapi / API Oficial Meta)
          </button>

          {showAdvanced && (
            <div className="mt-3 grid gap-3 rounded-xl border border-zinc-800/80 bg-[#09090b] p-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Tipo de conexão</label>
                <ObsidianSelect
                  ariaLabel="Tipo de conexão"
                  value={provider}
                  onChange={(v) => setProvider(v as typeof provider)}
                  options={[
                    { value: 'evolution', label: 'Padrão — QR Code Direto (Recomendado)' },
                    { value: 'uazapi', label: 'Uazapi.dev (com token)' },
                    { value: 'meta_cloud', label: 'API Oficial da Meta (apenas 1x1)' },
                  ]}
                />
              </div>
              {provider !== 'evolution' && (
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">Token da conta</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder="Cole o token fornecido pelo provedor"
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </form>

      {successMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-400">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-zinc-500">Carregando seus números...</p>
      ) : instances.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111113] p-12 text-center">
          <Smartphone className="mx-auto h-8 w-8 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">
            Nenhum WhatsApp conectado ainda
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Digite um nome acima e clique em &ldquo;Conectar WhatsApp&rdquo; para gerar o QR Code.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {healthSummary && (
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-4">
                <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <Activity className="h-3.5 w-3.5 text-emerald-400" />
                  Saudáveis
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-400">
                  {healthSummary.healthy}
                  <span className="ml-1 text-xs font-normal text-zinc-500">/ {healthSummary.total}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-4">
                <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  Atenção / Offline
                </p>
                <p
                  className={`mt-1 text-xl font-semibold tabular-nums ${
                    healthSummary.critical > 0
                      ? 'text-rose-400'
                      : healthSummary.warning > 0
                        ? 'text-amber-300'
                        : 'text-zinc-100'
                  }`}
                >
                  {healthSummary.warning + healthSummary.critical}
                </p>
                <p className="mt-0.5 text-[10px] text-zinc-500">
                  {healthSummary.warning} atenção · {healthSummary.critical} offline
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-4">
                <p className="text-[11px] text-zinc-400">Envios hoje</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-100">
                  {healthSummary.totalSentToday}
                </p>
              </div>
              <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-4">
                <p className="text-[11px] text-zinc-400">Falhas nas últimas 24h</p>
                <p
                  className={`mt-1 text-xl font-semibold tabular-nums ${
                    healthSummary.totalFailed24h > 0 ? 'text-rose-400' : 'text-zinc-100'
                  }`}
                >
                  {healthSummary.totalFailed24h}
                </p>
              </div>
            </section>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {instances.map((inst) => {
              const h = healthMap[inst.id];
              const barColor =
                h?.healthStatus === 'critical'
                  ? 'bg-rose-500'
                  : h?.healthStatus === 'warning'
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
              return (
                <div
                  key={inst.id}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#111113] p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Smartphone
                          className={`h-4 w-4 shrink-0 ${
                            inst.status === 'connected' ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        />
                        <h2 className="truncate text-sm font-semibold text-zinc-100">{inst.name}</h2>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                          inst.status === 'connected'
                            ? h?.healthStatus === 'warning'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-400'
                            : inst.status === 'qr_pending'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {inst.status === 'connected' && h?.healthStatus === 'warning'
                          ? 'Atenção'
                          : formatInstanceStatus(inst.status)}
                      </span>
                    </div>
                    <p className="mt-2 font-mono text-xs text-zinc-500">
                      {inst.phoneNumber || 'Aguardando leitura do QR Code'}
                    </p>

                    {h && (
                      <div className="mt-4 space-y-3 rounded-xl border border-zinc-800/70 bg-zinc-950/80 p-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="text-zinc-400">Uso diário (hoje)</span>
                            <span className="font-medium tabular-nums text-zinc-200">
                              {h.dailyUsed} / {h.dailyLimit} ({h.dailyPct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${h.dailyPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10.5px] text-zinc-400">
                          <span>
                            24h: <strong className="text-zinc-200">{h.sent24h}</strong> ok ·{' '}
                            <strong className={h.failed24h > 0 ? 'text-rose-400' : 'text-zinc-300'}>
                              {h.failed24h}
                            </strong>{' '}
                            {h.failed24h === 1 ? 'falha' : 'falhas'}
                          </span>
                          <span className="tabular-nums">
                            {h.errorRate24h}% erro
                          </span>
                        </div>

                        {(h.dependentCampaigns.length > 0 || h.dependentFunnels > 0) && (
                          <div className="space-y-1 border-t border-zinc-800/70 pt-2">
                            <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                              Em uso em
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {h.dependentCampaigns.map((c) => (
                                <Link
                                  key={`${c.id}-${c.role}`}
                                  href={`/campaigns/${c.id}`}
                                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-zinc-800 bg-[#111114] px-2 py-0.5 text-[10px] text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
                                >
                                  <span className="truncate">{c.name}</span>
                                  <span className="shrink-0 text-[9px] text-zinc-500">
                                    {c.role === 'primary' ? 'principal' : 'reserva'}
                                  </span>
                                </Link>
                              ))}
                              {h.dependentFunnels > 0 && (
                                <Link
                                  href="/funnels"
                                  className="inline-flex items-center rounded-md border border-zinc-800 bg-[#111114] px-2 py-0.5 text-[10px] text-sky-300 hover:border-sky-500/40"
                                >
                                  {h.dependentFunnels} {h.dependentFunnels === 1 ? 'fluxo' : 'fluxos'} X1
                                </Link>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center gap-2">
                    {inst.status !== 'connected' && inst.provider !== 'meta_cloud' && (
                      <button
                        type="button"
                        onClick={() => void handleConnect(inst)}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/25"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Escanear QR Code
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCheckStatus(inst.id)}
                      title="Atualizar status da conexão"
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(inst)}
                      title="Remover WhatsApp"
                      className="flex items-center justify-center rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {qrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrModal(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-6 text-center shadow-2xl">
            <h3 className="text-base font-semibold text-zinc-100">Conectar {qrModal.name}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              No celular, abra o <strong>WhatsApp</strong> → <strong>Aparelhos conectados</strong> →{' '}
              <strong>Conectar aparelho</strong> e aponte a câmera:
            </p>

            {qrModal.qrcode ? (
              <div className="my-5 flex justify-center rounded-xl border border-zinc-800 bg-white p-3">
                <img src={qrModal.qrcode} alt="QR Code WhatsApp" className="h-56 w-56" />
              </div>
            ) : (
              <p className="my-6 text-sm text-amber-400">
                QR Code ainda não disponível. Tente clicar em &ldquo;Verificar agora&rdquo;.
              </p>
            )}

            <p className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-3 py-1 text-[11px] text-zinc-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              Detectando conexão automaticamente...
            </p>

            {qrModal.paircode && (
              <p className="mb-4 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 font-mono text-sm text-emerald-400">
                Código: {qrModal.paircode}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={refreshingQr}
                onClick={async () => {
                  setRefreshingQr(true);
                  try {
                    await handleConnect({ id: qrModal.instanceId, name: qrModal.name });
                  } finally {
                    setRefreshingQr(false);
                  }
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingQr ? 'animate-spin' : ''}`} />
                {refreshingQr ? 'Gerando...' : 'Gerar novo QR'}
              </button>
              <button
                type="button"
                onClick={() => void handleCheckStatus(qrModal.instanceId)}
                className="flex-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Verificar agora
              </button>
              <button
                type="button"
                onClick={() => setQrModal(null)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Remover "${deleteTarget?.name || ''}"?`}
        description="As campanhas vinculadas perderão a conexão até você escolher outro número."
        confirmLabel="Remover WhatsApp"
        loading={deletingInstance}
        onConfirm={() => void confirmDeleteInstance()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

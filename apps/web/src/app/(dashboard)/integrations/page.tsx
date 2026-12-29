'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Plug,
  CheckCircle2,
  Clock,
  Copy,
  Check,
  RefreshCw,
  Settings2,
  FlaskConical,
  X,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Activity,
  Sparkles,
  Trash2,
  Search,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

const POPULAR_PLATFORM_IDS = new Set(['hotmart', 'kiwify', 'ticto', 'eduzz']);

interface IntegrationView {
  id: string;
  name: string;
  shortDesc: string;
  category: 'Infoprodutos' | 'Checkout & Assinaturas' | 'Personalizado';
  secretFieldLabel: string;
  secretHeaderHint: string;
  supportedEvents: string[];
  setupSteps: string[];
  enabled: boolean;
  hasSecret: boolean;
  secretHint?: string;
  webhookUrl: string;
  eventsCount: number;
  lastEventAt?: string;
  lastEventType?: string;
  connected: boolean;
}

interface IntegrationsResponse {
  platforms: IntegrationView[];
  summary: {
    connectedCount: number;
    totalEvents: number;
    lastEventAt: string | null;
  };
  apiBaseUrl: string;
}

interface WebhookLogEntry {
  id: string;
  provider: string;
  providerLabel: string;
  eventType: string;
  status: 'processed' | 'duplicate' | 'ignored' | 'unauthorized';
  phone?: string;
  contactId?: string;
  contactName?: string;
  productName?: string;
  amountCents?: number;
  amountFormatted?: string;
  transactionId?: string;
  funnelsTriggered: number;
  isSimulation?: boolean;
  reason?: string;
  createdAt: string;
}

interface SimulationResult {
  received: boolean;
  duplicate?: boolean;
  provider: string;
  providerLabel?: string;
  eventType: string;
  contactId?: string;
  contactName?: string;
  funnelsTriggered: number;
  normalized?: {
    phone?: string;
    productName?: string;
    amountFormatted?: string;
    paymentMethod?: string;
    transactionId?: string;
  };
}

const EVENT_LABELS: Record<string, { label: string; className: string }> = {
  purchase_approved: {
    label: 'Compra Aprovada',
    className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  pix_pending: {
    label: 'PIX Pendente',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  boleto_pending: {
    label: 'Boleto Gerado',
    className: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  },
  abandoned_cart: {
    label: 'Carrinho Abandonado',
    className: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  purchase_refunded: {
    label: 'Reembolso',
    className: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  subscription_canceled: {
    label: 'Assinatura Cancelada',
    className: 'border-zinc-700 bg-zinc-800/80 text-zinc-300',
  },
  unknown: {
    label: 'Outro Evento',
    className: 'border-zinc-700 bg-zinc-800/80 text-zinc-400',
  },
};

const PURCHASE_VARIABLES = [
  { key: '{{produto}}', desc: 'Nome do produto comprado' },
  { key: '{{valor}}', desc: 'Valor formatado (R$ 497,00)' },
  { key: '{{plataforma}}', desc: 'Hotmart, Kiwify, Ticto...' },
  { key: '{{metodo_pagamento}}', desc: 'PIX, Cartão ou Boleto' },
  { key: '{{parcelas}}', desc: 'Número de parcelas' },
  { key: '{{codigo_pedido}}', desc: 'ID da transação' },
  { key: '{{pix_copia_cola}}', desc: 'Código PIX copia e cola' },
  { key: '{{link_boleto}}', desc: 'URL do boleto bancário' },
  { key: '{{checkout_url}}', desc: 'Link de retorno ao checkout' },
  { key: '{{oferta}}', desc: 'Nome/código da oferta' },
  { key: '{{cupom}}', desc: 'Cupom aplicado' },
  { key: '{{primeiro_nome}}', desc: 'Primeiro nome do lead' },
];

export default function IntegrationsPage() {
  const [data, setData] = useState<IntegrationsResponse | null>(null);
  const [logs, setLogs] = useState<WebhookLogEntry[]>([]);
  const [logFilter, setLogFilter] = useState('');
  const [platformFilterMode, setPlatformFilterMode] = useState<'popular' | 'all'>('popular');
  const [platformSearch, setPlatformSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Config modal
  const [configPlatform, setConfigPlatform] = useState<IntegrationView | null>(null);
  const [secretDraft, setSecretDraft] = useState('');
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);

  // Simulator modal
  const [simOpen, setSimOpen] = useState(false);
  const [simProvider, setSimProvider] = useState('hotmart');
  const [simEvent, setSimEvent] = useState('pix_pending');
  const [simPhone, setSimPhone] = useState('5511999998888');
  const [simName, setSimName] = useState('Maria Teste');
  const [simEmail, setSimEmail] = useState('maria.teste@exemplo.com');
  const [simProduct, setSimProduct] = useState('Mentoria Escala Pro');
  const [simAmount, setSimAmount] = useState('497');
  const [simTriggerFunnels, setSimTriggerFunnels] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3500);
  }

  async function loadAll(providerFilter = logFilter) {
    setLoading(true);
    try {
      const [intRes, logRes] = await Promise.all([
        apiFetch<IntegrationsResponse>('/api/integrations'),
        apiFetch<{ logs: WebhookLogEntry[] }>(
          `/api/integrations/logs${providerFilter ? `?provider=${encodeURIComponent(providerFilter)}` : ''}`,
        ),
      ]);
      setData(intRes);
      setLogs(logRes.logs || []);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Erro ao carregar integrações.');
    } finally {
      setLoading(false);
    }
  }

  const [confirmClearSecretOpen, setConfirmClearSecretOpen] = useState(false);

  useEffect(() => {
    void loadAll('');
  }, []);

  useEffect(() => {
    if (!configPlatform && !simOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmClearSecretOpen) {
        if (simOpen) setSimOpen(false);
        else if (configPlatform) setConfigPlatform(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [configPlatform, simOpen, confirmClearSecretOpen]);

  function copyValue(text: string, id: string) {
    if (!navigator.clipboard?.writeText) {
      showToast('err', 'Seu navegador não permitiu copiar automaticamente. Selecione e copie o link.');
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1800);
      })
      .catch(() => {
        showToast('err', 'Não foi possível copiar para a área de transferência.');
      });
  }

  function openConfigModal(platform: IntegrationView) {
    setConfigPlatform(platform);
    setEnabledDraft(platform.enabled);
    setSecretDraft('');
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configPlatform) return;
    setSavingConfig(true);
    try {
      const payload: { enabled: boolean; secret?: string } = { enabled: enabledDraft };
      if (secretDraft.trim()) {
        payload.secret = secretDraft.trim();
      }
      await apiFetch(`/api/integrations/${configPlatform.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToast('ok', `${configPlatform.name} atualizada com sucesso.`);
      setConfigPlatform(null);
      await loadAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Falha ao salvar configuração.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleClearSecret() {
    if (!configPlatform) return;
    setSavingConfig(true);
    try {
      await apiFetch(`/api/integrations/${configPlatform.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ secret: '' }),
      });
      showToast('ok', `Token de segurança da ${configPlatform.name} removido.`);
      setConfigPlatform(null);
      await loadAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Erro ao remover token.');
    } finally {
      setSavingConfig(false);
    }
  }

  function openSimulator(providerId?: string) {
    setSimProvider(providerId || 'hotmart');
    setSimResult(null);
    setSimOpen(true);
  }

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    const rawAmount = simAmount.trim();
    const parsedAmount = rawAmount ? Number(rawAmount.replace(',', '.')) : undefined;
    if (
      parsedAmount !== undefined &&
      (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 1_000_000)
    ) {
      showToast('err', 'Informe um valor válido maior que zero para simular.');
      return;
    }
    setSimRunning(true);
    setSimResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; result: SimulationResult }>(
        `/api/integrations/${simProvider}/test`,
        {
          method: 'POST',
          body: JSON.stringify({
            eventType: simEvent,
            phone: simPhone.trim(),
            name: simName.trim() || undefined,
            email: simEmail.trim() || undefined,
            productName: simProduct.trim() || undefined,
            ...(parsedAmount !== undefined ? { amountReais: parsedAmount } : {}),
            triggerFunnels: simTriggerFunnels,
          }),
        },
      );
      setSimResult(res.result);
      showToast('ok', 'Evento simulado e gravado no CRM e no log abaixo.');
      await loadAll();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Falha na simulação.');
    } finally {
      setSimRunning(false);
    }
  }

  const platforms = data?.platforms || [];
  const summary = data?.summary;
  const searchQuery = platformSearch.trim().toLowerCase();
  const filteredPlatforms = platforms.filter((p) => {
    if (searchQuery) {
      return (
        p.name.toLowerCase().includes(searchQuery) ||
        p.shortDesc.toLowerCase().includes(searchQuery) ||
        p.category.toLowerCase().includes(searchQuery)
      );
    }
    if (platformFilterMode === 'popular') {
      return POPULAR_PLATFORM_IDS.has(p.id);
    }
    return true;
  });

  return (
    <div className="min-w-0 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Integrações &amp; Plataformas de Pagamento
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Conecte Hotmart, Kiwify, Ticto, Eduzz e mais para destravar gatilhos de PIX/abandono, variáveis de compra e histórico no CRM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-900 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => openSimulator('hotmart')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Simular Compra / PIX
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            toast.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === 'ok' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            {toast.text}
          </span>
          <button type="button" onClick={() => setToast(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Plataformas Conectadas</span>
            <Plug className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">
            {summary?.connectedCount ?? 0}
            <span className="ml-1 text-xs font-normal text-zinc-500">/ {platforms.length || 10}</span>
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Webhooks Recebidos</span>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">
            {summary?.totalEvents ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Último Evento</span>
            <Clock className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 truncate text-sm font-medium text-zinc-200">
            {summary?.lastEventAt
              ? new Date(summary.lastEventAt).toLocaleString('pt-BR')
              : 'Aguardando 1º envio'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Variáveis nos Funis</span>
            <Sparkles className="h-4 w-4 text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-teal-400">
            {PURCHASE_VARIABLES.length}
          </p>
        </div>
      </div>

      {/* Platforms Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-100">Catálogo de Plataformas</h2>
            <div className="inline-flex rounded-lg border border-zinc-800 bg-[#09090b] p-0.5">
              <button
                type="button"
                onClick={() => setPlatformFilterMode('popular')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  platformFilterMode === 'popular' && !searchQuery
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Mais usadas ({POPULAR_PLATFORM_IDS.size})
              </button>
              <button
                type="button"
                onClick={() => setPlatformFilterMode('all')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  platformFilterMode === 'all' && !searchQuery
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Todas ({platforms.length || 10})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={platformSearch}
                onChange={(e) => setPlatformSearch(e.target.value)}
                placeholder="Buscar plataforma..."
                className="w-48 rounded-lg border border-zinc-800 bg-[#09090b] py-1.5 pl-8 pr-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
              />
            </div>
            <Link
              href="/funnels"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Ir para Funis 1x1 <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {filteredPlatforms.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-6 text-center text-xs text-zinc-500">
            Nenhuma plataforma encontrada para &ldquo;{platformSearch}&rdquo;.
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredPlatforms.map((platform) => {
            const isCopied = copiedId === `card-${platform.id}`;
            const isPopular = POPULAR_PLATFORM_IDS.has(platform.id);
            return (
              <div
                key={platform.id}
                className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 transition hover:border-zinc-700"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-bold uppercase text-zinc-200">
                        {platform.name.slice(0, 2)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="truncate text-sm font-semibold text-zinc-100">
                            {platform.name}
                          </h3>
                          {isPopular && (
                            <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300">
                              Popular
                            </span>
                          )}
                        </div>
                        <p className="text-[10.5px] text-zinc-500">{platform.category}</p>
                      </div>
                    </div>

                    {!platform.enabled ? (
                      <span className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                        Pausada
                      </span>
                    ) : platform.eventsCount > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {platform.eventsCount} ev.
                      </span>
                    ) : platform.hasSecret ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                        <ShieldCheck className="h-3 w-3" />
                        Token ativo
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                        Aguardando
                      </span>
                    )}
                  </div>

                  <p className="text-xs leading-relaxed text-zinc-400">{platform.shortDesc}</p>

                  {/* Copyable Webhook URL */}
                  <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800/90 bg-zinc-950 px-2.5 py-1.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-zinc-400">
                      {platform.webhookUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyValue(platform.webhookUrl, `card-${platform.id}`)}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700"
                    >
                      {isCopied ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {isCopied ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-zinc-800/60 pt-3">
                  <span className="truncate text-[10.5px] text-zinc-500">
                    {platform.lastEventAt
                      ? `Último: ${new Date(platform.lastEventAt).toLocaleDateString('pt-BR')}`
                      : 'Nenhum evento ainda'}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openSimulator(platform.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                    >
                      <FlaskConical className="h-3 w-3 text-emerald-400" />
                      Testar
                    </button>
                    <button
                      type="button"
                      onClick={() => openConfigModal(platform)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                    >
                      <Settings2 className="h-3 w-3" />
                      Configurar
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Variables Reference Strip */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
        <h2 className="text-sm font-semibold text-zinc-100">
          Variáveis Automáticas de Compra &amp; Checkout nos Funis 1x1
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Assim que qualquer webhook chega, estes dados são gravados na ficha do lead e ficam disponíveis para uso nas mensagens e condições:
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PURCHASE_VARIABLES.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => copyValue(v.key, `var-${v.key}`)}
              className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2 text-left transition hover:border-emerald-500/40"
            >
              <div className="min-w-0">
                <code className="block truncate font-mono text-[11px] font-semibold text-emerald-400">
                  {v.key}
                </code>
                <span className="block truncate text-[10px] text-zinc-500">{v.desc}</span>
              </div>
              {copiedId === `var-${v.key}` ? (
                <Check className="h-3 w-3 shrink-0 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3 shrink-0 text-zinc-600" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Live Webhook Logs */}
      <div className="overflow-hidden rounded-xl border border-zinc-800/80 bg-[#111113]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Log de Webhooks Ao Vivo ({logs.length})
            </h2>
            <p className="text-[11px] text-zinc-500">
              Confirme se os eventos estão chegando corretamente e quantos funis foram acionados.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={logFilter}
              onChange={(e) => {
                setLogFilter(e.target.value);
                void loadAll(e.target.value);
              }}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 focus:border-zinc-700 focus:outline-none"
            >
              <option value="">Todas as plataformas</option>
              {platforms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-950/60 text-[10.5px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Hora</th>
                <th className="px-4 py-2.5">Plataforma</th>
                <th className="px-4 py-2.5">Evento</th>
                <th className="px-4 py-2.5">Lead</th>
                <th className="px-4 py-2.5">Produto &amp; Valor</th>
                <th className="px-4 py-2.5">Funis</th>
                <th className="px-4 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-zinc-500">
                    Nenhum webhook recebido ainda. Clique em &ldquo;Simular Compra / PIX&rdquo; para testar o fluxo ponta a ponta.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => {
                  const evMeta = EVENT_LABELS[entry.eventType] || EVENT_LABELS.unknown;
                  return (
                    <tr key={entry.id} className="hover:bg-zinc-900/40">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-zinc-400">
                        {new Date(entry.createdAt).toLocaleString('pt-BR')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-zinc-200">
                        {entry.providerLabel}
                        {entry.isSimulation && (
                          <span className="ml-1.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] text-sky-300">
                            Teste
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`rounded border px-2 py-0.5 text-[10.5px] font-medium ${evMeta.className}`}>
                          {evMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {entry.contactId ? (
                          <Link
                            href={`/leads/${entry.contactId}`}
                            className="font-medium text-emerald-400 hover:underline"
                          >
                            {entry.contactName || entry.phone}
                          </Link>
                        ) : (
                          <span className="text-zinc-500">{entry.phone || '—'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-zinc-200">{entry.productName || '—'}</span>
                        {entry.amountFormatted && (
                          <span className="ml-1.5 font-mono text-[11px] text-emerald-400">
                            {entry.amountFormatted}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-300">
                        {entry.funnelsTriggered}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {entry.status === 'processed' ? (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            Processado
                          </span>
                        ) : entry.status === 'duplicate' ? (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            Duplicado (LTV protegido)
                          </span>
                        ) : entry.status === 'unauthorized' ? (
                          <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                            Token inválido
                          </span>
                        ) : (
                          <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                            Ignorado{entry.reason ? ` (${entry.reason})` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Platform Config Modal */}
      {configPlatform && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfigPlatform(null);
          }}
        >
          <form
            onSubmit={handleSaveConfig}
            className="max-h-[90vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-zinc-100">
                  Configurar {configPlatform.name}
                </h2>
                <p className="text-xs text-zinc-500">{configPlatform.shortDesc}</p>
              </div>
              <button
                type="button"
                aria-label="Fechar configuração"
                onClick={() => setConfigPlatform(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Active Toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-zinc-100">Receber webhooks desta plataforma</p>
                <p className="text-[11px] text-zinc-500">
                  Se pausada, os eventos recebidos são ignorados com segurança.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enabledDraft}
                onChange={(e) => setEnabledDraft(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            {/* Webhook URL */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">URL do Webhook</label>
              <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-emerald-400">
                  {configPlatform.webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue(configPlatform.webhookUrl, 'modal-url')}
                  className="inline-flex shrink-0 items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  {copiedId === 'modal-url' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === 'modal-url' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>

            {/* Secret Token */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-300">
                  {configPlatform.secretFieldLabel}{' '}
                  <span className="font-normal text-zinc-500">(opcional, recomendado)</span>
                </label>
                {configPlatform.hasSecret && (
                  <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                    <ShieldCheck className="h-3 w-3" />
                    Salvo ({configPlatform.secretHint})
                  </span>
                )}
              </div>
              <input
                type="password"
                value={secretDraft}
                onChange={(e) => setSecretDraft(e.target.value)}
                placeholder={
                  configPlatform.hasSecret
                    ? 'Digite um novo valor para substituir...'
                    : 'Cole o token/hottok da plataforma...'
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
              <p className="text-[11px] text-zinc-500">{configPlatform.secretHeaderHint}</p>
              {configPlatform.hasSecret && (
                <button
                  type="button"
                  onClick={() => void handleClearSecret()}
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:underline"
                >
                  <Trash2 className="h-3 w-3" /> Remover token salvo
                </button>
              )}
            </div>

            {/* Setup Guide */}
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Passo a passo na {configPlatform.name}
              </h3>
              <ol className="space-y-1.5 text-xs text-zinc-300">
                {configPlatform.setupSteps.map((step, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[10px] font-semibold text-emerald-400">
                      {idx + 1}
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setConfigPlatform(null)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingConfig ? 'Salvando...' : 'Salvar Configuração'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Simulator Modal */}
      {simOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSimulate}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-zinc-100">
                  Simular Webhook de Pagamento
                </h2>
                <p className="text-xs text-zinc-500">
                  Testa o pipeline real (normalização, variáveis, tags, Kanban e histórico de compras).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSimOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-400">Plataforma</label>
                <select
                  value={simProvider}
                  onChange={(e) => setSimProvider(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                >
                  {platforms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-400">Evento</label>
                <select
                  value={simEvent}
                  onChange={(e) => setSimEvent(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="pix_pending">PIX Pendente</option>
                  <option value="abandoned_cart">Carrinho Abandonado</option>
                  <option value="boleto_pending">Boleto Gerado</option>
                  <option value="purchase_approved">Compra Aprovada</option>
                  <option value="purchase_refunded">Reembolso / Chargeback</option>
                  <option value="subscription_canceled">Assinatura Cancelada</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-400">WhatsApp do Lead</label>
                <input
                  type="text"
                  required
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  placeholder="5511999998888"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-400">Valor (R$)</label>
                <input
                  type="text"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  placeholder="497"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-zinc-400">Nome</label>
                <input
                  type="text"
                  value={simName}
                  onChange={(e) => setSimName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-400">E-mail</label>
                <input
                  type="email"
                  value={simEmail}
                  onChange={(e) => setSimEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400">Produto</label>
              <input
                type="text"
                value={simProduct}
                onChange={(e) => setSimProduct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={simTriggerFunnels}
                onChange={(e) => setSimTriggerFunnels(e.target.checked)}
                className="mt-0.5 accent-emerald-500"
              />
              <span>
                Disparar funis 1x1 ativos deste gatilho{' '}
                <span className="block text-[10.5px] text-zinc-500">
                  Mantenha desmarcado se quiser apenas validar o CRM sem enviar WhatsApp real.
                </span>
              </span>
            </label>

            {simResult && (
              <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                <p className="font-semibold">
                  Evento simulado ({simResult.providerLabel}) — {simResult.funnelsTriggered} funil(is) disparado(s)
                </p>
                {simResult.normalized && (
                  <p className="font-mono text-[11px] text-emerald-300/90">
                    {simResult.normalized.productName} · {simResult.normalized.amountFormatted} · {simResult.normalized.paymentMethod} · {simResult.normalized.transactionId}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  {simResult.contactId && (
                    <Link
                      href={`/leads/${simResult.contactId}`}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:underline"
                    >
                      Ver Ficha 360° do Lead <ExternalLink className="h-3 w-3" />
                    </Link>
                  )}
                  <Link
                    href="/funnels"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:underline"
                  >
                    Criar Funil para este Evento →
                  </Link>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setSimOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={simRunning}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {simRunning ? 'Simulando...' : 'Disparar Simulação'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={confirmClearSecretOpen}
        title={`Remover token de segurança da ${configPlatform?.name || ''}?`}
        description="Sem um token configurado, a rota de webhook deixará de validar a assinatura dos envios desta plataforma (a menos que o modo estrito esteja ativo)."
        confirmLabel="Remover token"
        variant="warning"
        loading={savingConfig}
        onConfirm={async () => {
          await handleClearSecret();
          setConfirmClearSecretOpen(false);
        }}
        onCancel={() => setConfirmClearSecretOpen(false)}
      />
    </div>
  );
}

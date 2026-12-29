'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  AlertTriangle,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Braces,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import {
  CRM_STAGES,
  TRIGGER_CATALOG,
  TRIGGER_CATEGORIES,
  TRIGGER_MAP,
  type IntegrationSummaryItem,
  type TriggerCategory,
} from './funnel-catalog';

interface FunnelStartInspectorProps {
  triggerType: string;
  triggerKey: string;
  priority: number;
  productFilter: string;
  campaignId: string | null;
  webhookToken: string;
  campaigns: Array<{ id: string; name: string }>;
  remoteGroups: Array<{ groupJid: string; name: string; memberCount: number }>;
  integrations: IntegrationSummaryItem[];
  integrationsStatus?: 'loading' | 'loaded' | 'error';
  quietHoursEnabled?: boolean;
  quietStartHour?: number;
  quietEndHour?: number;
  excludeBuyers?: boolean;
  excludeTags?: string[];
  onChangeTriggerType: (nextType: string) => void;
  onChangeTriggerKey: (nextKey: string, targetLabel?: string) => void;
  onChangePriority: (nextPriority: number) => void;
  onChangeProductFilter: (nextFilter: string) => void;
  onChangeCampaignId: (nextCampaignId: string | null) => void;
  onChangeQuietHours?: (patch: {
    quietHoursEnabled?: boolean;
    quietStartHour?: number;
    quietEndHour?: number;
  }) => void;
  onChangeExclusions?: (patch: {
    excludeBuyers?: boolean;
    excludeTags?: string[];
  }) => void;
}

export function FunnelStartInspector({
  triggerType,
  triggerKey,
  priority,
  productFilter,
  campaignId,
  webhookToken,
  campaigns,
  remoteGroups,
  integrations,
  integrationsStatus = 'loaded',
  quietHoursEnabled = false,
  quietStartHour = 8,
  quietEndHour = 21,
  excludeBuyers = false,
  excludeTags = [],
  onChangeTriggerType,
  onChangeTriggerKey,
  onChangePriority,
  onChangeProductFilter,
  onChangeCampaignId,
  onChangeQuietHours,
  onChangeExclusions,
}: FunnelStartInspectorProps) {
  const activeMeta = TRIGGER_MAP.get(triggerType) || TRIGGER_CATALOG[0];
  const [activeCategory, setActiveCategory] = useState<TriggerCategory>(activeMeta.category);
  const [selectedQuickPlatform, setSelectedQuickPlatform] = useState('hotmart');
  const [copied, setCopied] = useState<'platform' | 'funnel' | null>(null);
  const [showWebhookBox, setShowWebhookBox] = useState(false);

  useEffect(() => {
    setActiveCategory(activeMeta.category);
  }, [activeMeta.category]);

  const connectedPlatforms = integrations.filter((p) => p.connected);
  const totalPaymentEvents = integrations.reduce((acc, p) => acc + (p.eventsCount || 0), 0);
  const quickPlatformObj =
    integrations.find((p) => p.id === selectedQuickPlatform) || integrations[0];

  const apiOrigin =
    getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  const funnelWebhookUrl = webhookToken
    ? `${apiOrigin}/api/webhooks/funnel/${webhookToken}`
    : '';

  async function copyText(text: string, which: 'platform' | 'funnel') {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(which);
      setTimeout(() => setCopied(null), 1800);
    }
  }

  return (
    <div className="space-y-4">
      {/* Category Tabs */}
      <div className="space-y-2">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Quando este fluxo dispara?
        </label>
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-[#09090b] p-1">
          {TRIGGER_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                activeCategory === cat.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Trigger Cards in Active Category */}
      <div className="space-y-1.5">
        {TRIGGER_CATALOG.filter((t) => t.category === activeCategory).map((item) => {
          const isSelected = triggerType === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onChangeTriggerType(item.id);
                if (item.id === 'stage_changed' && !triggerKey) {
                  onChangeTriggerKey('buyer');
                }
              }}
              className={`w-full rounded-xl border p-2.5 text-left transition ${
                isSelected
                  ? 'border-emerald-500/60 bg-emerald-500/10'
                  : 'border-zinc-800/80 bg-[#09090b] hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-100">{item.label}</span>
                {isSelected && (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-300">
                    ATIVO
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10.5px] leading-snug text-zinc-400">{item.shortDesc}</p>
            </button>
          );
        })}
      </div>

      {/* Active Trigger Explanation & Contextual Fields */}
      <div className="space-y-3 rounded-xl border border-zinc-800/90 bg-[#09090b] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold ${activeMeta.badgeClass}`}>
            {activeMeta.label}
          </span>
        </div>

        <details className="text-[10.5px] text-zinc-500">
          <summary className="cursor-pointer select-none hover:text-zinc-300">
            Ordem de prioridade ({priority})
          </summary>
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2">
            <span className="text-[10px] leading-snug text-zinc-400">
              Se dois funis tiverem o mesmo gatilho, o menor número roda primeiro.
            </span>
            <input
              type="number"
              min={1}
              max={9999}
              value={priority}
              onChange={(e) => onChangePriority(Math.max(1, Number(e.target.value) || 100))}
              className="w-16 shrink-0 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-center font-mono text-[10.5px] text-zinc-200"
            />
          </div>
        </details>

        {/* Keyword Config */}
        {triggerType === 'keyword' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">
              Palavras-chave (separadas por vírgula)
            </label>
            <input
              type="text"
              value={triggerKey}
              onChange={(e) => onChangeTriggerKey(e.target.value)}
              placeholder="quero, preço, vip, saber mais"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
            <p className="text-[10px] text-zinc-500">
              Deixe vazio para disparar em qualquer mensagem recebida.
            </p>
          </div>
        )}

        {/* Group Join / Leave Config */}
        {(triggerType === 'group_join' || triggerType === 'group_leave') && (
          <div className="space-y-2">
            <div>
              <label className="text-[11px] font-medium text-zinc-400">Campanha (opcional)</label>
              <select
                value={campaignId || ''}
                onChange={(e) => onChangeCampaignId(e.target.value || null)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
              >
                <option value="">Qualquer campanha</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-zinc-400">
                Grupo específico (opcional)
              </label>
              <select
                value={triggerKey}
                onChange={(e) => {
                  const g = remoteGroups.find((rg) => rg.groupJid === e.target.value);
                  onChangeTriggerKey(e.target.value, g?.name || 'Grupo específico');
                }}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
              >
                <option value="">Qualquer grupo da instância</option>
                {remoteGroups.map((g) => (
                  <option key={g.groupJid} value={g.groupJid}>
                    {g.name} ({g.memberCount})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Tag Added Config */}
        {triggerType === 'tag_added' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">Nome exato da Tag</label>
            <input
              type="text"
              value={triggerKey}
              onChange={(e) => onChangeTriggerKey(e.target.value)}
              placeholder="Ex: quente, vip, interessado"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
            />
            <p className="text-[10px] text-zinc-500">
              Separe múltiplas tags por vírgula ou deixe vazio para qualquer tag nova.
            </p>
          </div>
        )}

        {/* Stage Changed Config */}
        {triggerType === 'stage_changed' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">
              Quando o lead entrar na coluna:
            </label>
            <select
              value={triggerKey}
              onChange={(e) => {
                const st = CRM_STAGES.find((s) => s.id === e.target.value);
                onChangeTriggerKey(e.target.value, st?.label);
              }}
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
            >
              <option value="">Qualquer etapa do Kanban</option>
              {CRM_STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Survey Completed Config */}
        {triggerType === 'survey_completed' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">
              Temperatura do lead (opcional)
            </label>
            <select
              value={triggerKey}
              onChange={(e) => onChangeTriggerKey(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
            >
              <option value="">Qualquer resultado da pesquisa</option>
              <option value="hot">Quente (hot)</option>
              <option value="warm">Morno (warm)</option>
              <option value="cold">Frio (cold)</option>
            </select>
            <p className="text-[10px] text-zinc-500">
              Libera {'{{lead_score}}'}, {'{{temperatura}}'} e {'{{resumo_pesquisa}}'}.
            </p>
          </div>
        )}

        {/* Link Clicked Config */}
        {triggerType === 'link_clicked' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">
              Rótulo do link (opcional)
            </label>
            <input
              type="text"
              value={triggerKey}
              onChange={(e) => onChangeTriggerKey(e.target.value)}
              placeholder="Ex: form-diagnostico, pagina-oferta"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
            />
            <p className="text-[10px] text-zinc-500">
              Deixe vazio para disparar em qualquer link rastreado (separe múltiplos por vírgula).
            </p>
          </div>
        )}

        {/* Lead Score Threshold Config */}
        {triggerType === 'lead_score_threshold' && (
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-zinc-400">
              Pontuação mínima (Lead Score)
            </label>
            <input
              type="number"
              min={1}
              value={triggerKey}
              onChange={(e) => onChangeTriggerKey(e.target.value)}
              placeholder="Ex: 70"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs tabular-nums text-zinc-100 placeholder:text-zinc-600"
            />
            <p className="text-[10px] text-zinc-500">
              Dispara uma única vez a cada 7 dias quando o lead atingir ou ultrapassar essa nota.
            </p>
          </div>
        )}

        {/* Payment Integration Clarity Panel */}
        {activeMeta.requiresIntegration && (
          <div className="space-y-3 pt-1">
            {totalPaymentEvents > 0 ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  Checkout conectado ({connectedPlatforms.length} plataforma
                  {connectedPlatforms.length === 1 ? '' : 's'} · {totalPaymentEvents} eventos)
                </div>
                <p className="mt-1 text-[10.5px] text-emerald-200/80">
                  Este fluxo será acionado automaticamente quando o evento chegar.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
                <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Aguardando conexão do Checkout
                </div>
                <p className="mt-1 text-[10.5px] text-amber-200/80">
                  Para este gatilho funcionar, cole a URL abaixo na Hotmart, Kiwify, Ticto ou Eduzz (ou simule um envio em Integrações).
                </p>
              </div>
            )}

            {/* Quick Platform Webhook URL */}
            {quickPlatformObj && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10.5px] font-medium text-zinc-400">
                    URL rápida para colar em:
                  </label>
                  <select
                    value={selectedQuickPlatform}
                    onChange={(e) => setSelectedQuickPlatform(e.target.value)}
                    className="rounded border border-zinc-800 bg-[#111113] px-2 py-0.5 text-[10.5px] text-zinc-200"
                  >
                    {integrations.slice(0, 6).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5">
                  <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-emerald-400">
                    {quickPlatformObj.webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(quickPlatformObj.webhookUrl, 'platform')}
                    className="shrink-0 rounded bg-zinc-800 px-1.5 py-1 text-[10px] text-zinc-200 hover:bg-zinc-700"
                  >
                    {copied === 'platform' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>
              </div>
            )}

            {/* Product Filter */}
            <div>
              <label className="text-[11px] font-medium text-zinc-400">
                Filtrar por Produto (opcional)
              </label>
              <input
                type="text"
                value={productFilter}
                onChange={(e) => onChangeProductFilter(e.target.value)}
                placeholder="Ex: Mentoria Pro (vazio = qualquer produto)"
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600"
              />
            </div>

            {/* Unlocked Variables */}
            {activeMeta.unlockedVariables && activeMeta.unlockedVariables.length > 0 && (
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  <Braces className="h-3 w-3 text-emerald-400" /> Variáveis liberadas neste gatilho
                </span>
                <div className="flex flex-wrap gap-1">
                  {activeMeta.unlockedVariables.map((v) => (
                    <span
                      key={v}
                      className="rounded border border-zinc-800 bg-[#111113] px-1.5 py-0.5 font-mono text-[10px] text-emerald-300"
                    >
                      {v}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <Link
              href="/integrations"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              Configurar / Testar Plataformas <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        )}
      </div>

      {/* Who MUST NOT enter this flow (buyer / blocked labels — NO-13) */}
      {onChangeExclusions && (
        <div className="space-y-2.5 rounded-xl border border-amber-500/25 bg-[#09090b] p-3">
          <div>
            <p className="text-[11px] font-semibold text-amber-300">
              Quem NÃO entra neste fluxo
            </p>
            <p className="text-[10px] leading-snug text-zinc-500">
              Bloqueia na entrada e também interrompe se a pessoa comprar durante o fluxo.
            </p>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-[11px] font-medium text-zinc-200">
            <span>Bloquear quem já comprou</span>
            <input
              type="checkbox"
              checked={excludeBuyers}
              onChange={(e) =>
                onChangeExclusions({
                  excludeBuyers: e.target.checked,
                  excludeTags,
                })
              }
              className="h-4 w-4 accent-amber-500"
            />
          </label>

          {excludeBuyers && integrationsStatus === 'loaded' && connectedPlatforms.length === 0 && (
            <div className="space-y-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[10.5px] leading-snug text-amber-100">
              <div className="flex items-start gap-1.5 font-semibold text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Nenhuma plataforma de pagamento conectada</span>
              </div>
              <p className="text-amber-200/85">
                Para a etiqueta <strong>comprador</strong> ser marcada automaticamente, conecte seu pagamento (Hotmart, Kiwify, Ticto, Eduzz, Hubla etc.). Enquanto isso, você pode aplicar a etiqueta manualmente no contato ou dentro de um fluxo.
              </p>
              <Link
                href="/integrations"
                className="inline-flex items-center gap-1 pt-0.5 font-semibold text-amber-300 underline-offset-2 hover:underline"
              >
                Conectar plataforma de pagamento <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          )}

          {excludeBuyers && integrationsStatus === 'loaded' && connectedPlatforms.length > 0 && (
            <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-[10.5px] leading-snug text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                Etiqueta <strong>comprador</strong> alimentada automaticamente por:{' '}
                <strong>{connectedPlatforms.map((p) => p.name).join(', ')}</strong>.
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10.5px] font-medium text-zinc-400">
              Bloquear etiquetas (separadas por vírgula)
            </label>
            <input
              type="text"
              value={excludeTags.join(', ')}
              onChange={(e) => {
                const next = e.target.value
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean);
                onChangeExclusions({
                  excludeBuyers,
                  excludeTags: Array.from(new Set(next)),
                });
              }}
              placeholder="comprador, reembolso, vip"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1">
              {['comprador', 'reembolso', 'assinatura-cancelada', 'vip'].map((preset) => {
                const active = excludeTags.some(
                  (t) => t.trim().toLowerCase() === preset,
                );
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? excludeTags.filter((t) => t.trim().toLowerCase() !== preset)
                        : [...excludeTags, preset];
                      onChangeExclusions({
                        excludeBuyers: preset === 'comprador' && !active ? true : excludeBuyers,
                        excludeTags: Array.from(new Set(next)),
                      });
                    }}
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] transition ${
                      active
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {active ? `✓ ${preset}` : `+ ${preset}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Optional Allowed Sending Hours (quietHours) */}
      {onChangeQuietHours && (
        <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#09090b] p-3">
          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] font-medium text-zinc-200">
            <span>Horário permitido para envio</span>
            <input
              type="checkbox"
              checked={quietHoursEnabled}
              onChange={(e) =>
                onChangeQuietHours({
                  quietHoursEnabled: e.target.checked,
                  quietStartHour,
                  quietEndHour,
                })
              }
              className="h-4 w-4 accent-emerald-500"
            />
          </label>
          <p className="text-[10px] leading-snug text-zinc-500">
            Evita enviar mensagens de recuperação de madrugada (horário de Brasília).
          </p>
          {quietHoursEnabled && (
            <div className="flex items-center gap-2 pt-0.5 text-[11px] text-zinc-300">
              <span>De</span>
              <input
                type="number"
                min={0}
                max={23}
                value={quietStartHour}
                onChange={(e) =>
                  onChangeQuietHours({
                    quietStartHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                  })
                }
                className="w-14 rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-center font-mono text-xs text-zinc-100"
              />
              <span>h até</span>
              <input
                type="number"
                min={0}
                max={23}
                value={quietEndHour}
                onChange={(e) =>
                  onChangeQuietHours({
                    quietEndHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                  })
                }
                className="w-14 rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-center font-mono text-xs text-zinc-100"
              />
              <span>h</span>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Direct Per-Funnel Webhook */}
      {funnelWebhookUrl && (
        <div className="rounded-xl border border-zinc-800/80 bg-[#09090b]">
          <button
            type="button"
            onClick={() => setShowWebhookBox((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
          >
            <span>Webhook direto exclusivo deste funil</span>
            {showWebhookBox ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showWebhookBox && (
            <div className="space-y-2 border-t border-zinc-800/80 px-3 py-2.5">
              <p className="text-[10px] text-zinc-500">
                Ideal para n8n, Make ou formulários externos dispararem este funil direto (POST JSON com <code className="text-zinc-300">telefone</code>, <code className="text-zinc-300">nome</code>, <code className="text-zinc-300">produto</code>, <code className="text-zinc-300">valor</code>).
              </p>
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-300">
                  {funnelWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(funnelWebhookUrl, 'funnel')}
                  className="shrink-0 rounded bg-zinc-800 px-1.5 py-1 text-[10px] text-zinc-200 hover:bg-zinc-700"
                >
                  {copied === 'funnel' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  MousePointerClick,
  Radio,
  Save,
  Users,
  CalendarClock,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import type { CampaignDetail } from './types';
import { getActiveRedirectGroup } from './types';

interface CampaignSmartLinkTabProps {
  campaign: CampaignDetail;
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onSwitchTab: (tab: 'overview' | 'groups' | 'scheduler' | 'guardian' | 'analytics') => void;
}

export function CampaignSmartLinkTab({
  campaign,
  onUpdated,
  onFeedback,
  onSwitchTab,
}: CampaignSmartLinkTabProps) {
  const primaryLink = campaign.redirectLinks[0];
  const [name, setName] = useState(campaign.name);
  const [status, setStatus] = useState<CampaignDetail['status']>(campaign.status);
  const [slug, setSlug] = useState(primaryLink?.slug || '');
  const [fallbackUrl, setFallbackUrl] = useState(primaryLink?.fallbackUrl || '');
  const [redirectActive, setRedirectActive] = useState(primaryLink?.active ?? true);
  const [maxMembers, setMaxMembers] = useState(campaign.maxMembersPerGroup);
  const [maxClicks, setMaxClicks] = useState(campaign.maxClicksPerGroup);
  const [saving, setSaving] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [utmSource, setUtmSource] = useState('meta_ads');
  const [utmCampaign, setUtmCampaign] = useState(primaryLink?.slug || 'lancamento');
  const [utmContent, setUtmContent] = useState('criativo_01');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const link = campaign.redirectLinks[0];
    setName(campaign.name);
    setStatus(campaign.status);
    setSlug(link?.slug || '');
    setFallbackUrl(link?.fallbackUrl || '');
    setRedirectActive(link?.active ?? true);
    setMaxMembers(campaign.maxMembersPerGroup);
    setMaxClicks(campaign.maxClicksPerGroup);
  }, [campaign]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
  const baseSmartUrl = primaryLink ? `${origin}/g/${primaryLink.slug}` : '';
  const utmUrl = useMemo(() => {
    if (!baseSmartUrl) return '';
    const params = new URLSearchParams();
    if (utmSource.trim()) params.set('utm_source', utmSource.trim());
    if (utmCampaign.trim()) params.set('utm_campaign', utmCampaign.trim());
    if (utmContent.trim()) params.set('utm_content', utmContent.trim());
    const qs = params.toString();
    return qs ? `${baseSmartUrl}?${qs}` : baseSmartUrl;
  }, [baseSmartUrl, utmSource, utmCampaign, utmContent]);

  useEffect(() => {
    if (!baseSmartUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(baseSmartUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((url) => {
        if (mountedRef.current) setQrDataUrl(url);
      })
      .catch(() => {});
  }, [baseSmartUrl]);

  const activeGroup = useMemo(() => getActiveRedirectGroup(campaign), [campaign]);
  const totalMembers = campaign.groups.reduce((acc, g) => acc + g.memberCount, 0);
  const totalCapacity = campaign.groups.length * campaign.maxMembersPerGroup;
  const totalClicks = Math.max(
    campaign.redirectLinks.reduce((acc, l) => acc + l.totalClicks, 0),
    campaign.groups.reduce((acc, g) => acc + g.clickCount, 0),
  );
  const pendingSchedules = campaign.scheduledActions.filter((s) => s.status === 'pending').length;
  const occupancyPct = totalCapacity > 0 ? Math.min(100, Math.round((totalMembers / totalCapacity) * 100)) : 0;

  async function handleCopy(text: string, key: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          status,
          maxMembersPerGroup: Number(maxMembers),
          maxClicksPerGroup: Number(maxClicks),
          slug: slug.trim() || undefined,
          fallbackUrl: fallbackUrl.trim(),
          redirectActive,
        }),
      });
      onFeedback({ type: 'ok', text: 'Configurações da campanha e do Link Inteligente salvas.' });
      await onUpdated();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Cliques no Link</span>
            <MousePointerClick className="h-4 w-4 shrink-0 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{totalClicks}</p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-500">
            {redirectActive ? 'Redirecionamento ativo' : 'Link pausado'}
          </p>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Membros nos Grupos</span>
            <Users className="h-4 w-4 shrink-0 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{totalMembers}</p>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
            <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">{occupancyPct}%</span>
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Grupos Conectados</span>
            <Radio className="h-4 w-4 shrink-0 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">
            {campaign.groups.length}
          </p>
          <button
            type="button"
            onClick={() => onSwitchTab('groups')}
            className="mt-0.5 text-[11px] font-medium text-emerald-400 hover:underline"
          >
            Gerenciar fila →
          </button>
        </div>

        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Ações Agendadas</span>
            <CalendarClock className="h-4 w-4 shrink-0 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">
            {pendingSchedules}
          </p>
          <button
            type="button"
            onClick={() => onSwitchTab('scheduler')}
            className="mt-0.5 text-[11px] font-medium text-sky-400 hover:underline"
          >
            Ver cronograma →
          </button>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Smart Link + Queue Indicator + UTM */}
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Link2 className="h-4 w-4 text-emerald-400" />
                  Link Inteligente que Nunca Lota
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Divulgue apenas este link nos anúncios e redes sociais. Quando um grupo enche, o próximo abre sozinho.
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  activeGroup
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                {activeGroup ? 'Fila ativa' : 'Sem vagas na fila'}
              </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5">
                <span className="truncate font-mono text-xs text-sky-400">
                  {baseSmartUrl || 'Configure um slug ao lado e salve'}
                </span>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={!baseSmartUrl}
                  onClick={() => void handleCopy(baseSmartUrl, 'main')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
                >
                  {copiedKey === 'main' ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copiar Link
                    </>
                  )}
                </button>
                {baseSmartUrl && (
                  <a
                    href={baseSmartUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Testar link em nova aba"
                    className="inline-flex items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>

            {/* Active Queue Slot */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-4 py-3 text-xs">
              <div className="min-w-0">
                <p className="text-[11px] text-zinc-500">Recebendo novos leads agora</p>
                <p className="mt-0.5 truncate font-semibold text-zinc-100">
                  {activeGroup
                    ? activeGroup.name
                    : 'Todos os grupos estão lotados ou sem link de convite'}
                </p>
              </div>
              {activeGroup && (
                <div className="flex shrink-0 items-center gap-3 text-[11px] tabular-nums text-zinc-400">
                  <span>
                    {activeGroup.memberCount}/{campaign.maxMembersPerGroup} membros
                  </span>
                  <span>
                    {activeGroup.clickCount}/{campaign.maxClicksPerGroup} cliques
                  </span>
                </div>
              )}
            </div>

            {/* Quick UTM Builder */}
            {baseSmartUrl && (
              <div className="space-y-3 border-t border-zinc-800/70 pt-4">
                <p className="text-xs font-medium text-zinc-300">Gerador rápido com rastreamento UTM</p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-500">Origem</label>
                    <input
                      type="text"
                      value={utmSource}
                      onChange={(e) => setUtmSource(e.target.value)}
                      placeholder="meta_ads"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-500">Campanha</label>
                    <input
                      type="text"
                      value={utmCampaign}
                      onChange={(e) => setUtmCampaign(e.target.value)}
                      placeholder="lancamento_vip"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-500">Anúncio / Criativo</label>
                    <input
                      type="text"
                      value={utmContent}
                      onChange={(e) => setUtmContent(e.target.value)}
                      placeholder="video_01"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate text-[11px] text-emerald-400">
                    {utmUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(utmUrl, 'utm')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    {copiedKey === 'utm' ? (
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
              </div>
            )}
          </section>

          {/* QR Code Card */}
          {qrDataUrl && (
            <section className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 sm:flex-row">
              <img
                src={qrDataUrl}
                alt={`QR Code para ${baseSmartUrl}`}
                className="h-32 w-32 shrink-0 rounded-xl border border-zinc-800 bg-white p-1.5"
              />
              <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                <h3 className="text-sm font-semibold text-zinc-100">QR Code do Link Inteligente</h3>
                <p className="text-xs text-zinc-400">
                  Ideal para slides de live, eventos presenciais, vídeos no YouTube ou materiais impressos.
                </p>
                <a
                  href={qrDataUrl}
                  download={`qrcode-${primaryLink?.slug || 'campanha'}.png`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" />
                  Baixar QR Code (PNG)
                </a>
              </div>
            </section>
          )}
        </div>

        {/* Settings Form */}
        <form
          onSubmit={handleSaveSettings}
          className="min-w-0 space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-5"
        >
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Regras de Virada e Link</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Ajuste quando o sistema deve trocar automaticamente para o próximo grupo da fila.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Nome do Lançamento</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CampaignDetail['status'])}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                >
                  <option value="draft">Rascunho</option>
                  <option value="active">Ativo</option>
                  <option value="finished">Encerrado</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Final do Link (slug)
                </label>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  placeholder="vip-abril"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Máx. membros / grupo
                </label>
                <input
                  type="number"
                  min={10}
                  max={1024}
                  value={maxMembers}
                  onChange={(e) => setMaxMembers(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Máx. cliques / grupo
                </label>
                <input
                  type="number"
                  min={10}
                  max={10000}
                  value={maxClicks}
                  onChange={(e) => setMaxClicks(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Link reserva quando todos lotarem (opcional)
              </label>
              <input
                type="url"
                value={fallbackUrl}
                onChange={(e) => setFallbackUrl(e.target.value)}
                placeholder="https://seusite.com/lista-espera"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 text-xs">
              <span className="text-zinc-200">Link de redirecionamento ativo</span>
              <input
                type="checkbox"
                checked={redirectActive}
                onChange={(e) => setRedirectActive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </form>
      </div>
    </div>
  );
}

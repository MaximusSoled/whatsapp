'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  UserCheck,
  Tag,
  Link2,
  ExternalLink,
  DollarSign,
  Radar,
  Code2,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface LeadRow {
  id: string;
  phone: string;
  name?: string | null;
  email?: string | null;
  origin?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  ltvCents: number;
  tags: string[];
  lastEventAt?: string | null;
  createdAt: string;
  _count: { events: number; funnelExecutions: number };
}

interface LeadsResponse {
  leads: LeadRow[];
  summary: {
    totalLeads: number;
    trackedUtmCount: number;
    buyersCount: number;
    totalLtvCents: number;
  };
  utmSources: string[];
}

export default function LeadsPage() {
  const [data, setData] = useState<LeadsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [utmFilter, setUtmFilter] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('kanban');
  const [showTrackingModal, setShowTrackingModal] = useState(false);

  // UTM Builder state
  const [utmSlug, setUtmSlug] = useState('vip-abril');
  const [utmSource, setUtmSource] = useState('meta_ads');
  const [utmMedium, setUtmMedium] = useState('cpc');
  const [utmCampaign, setUtmCampaign] = useState('lancamento_abril');
  const [utmContent, setUtmContent] = useState('criativo_01');
  const [copied, setCopied] = useState<'link' | 'pixel' | null>(null);

  async function loadLeads(q = search, source = utmFilter) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (source) params.set('utmSource', source);
    const res = await apiFetch<LeadsResponse>(`/api/leads?${params.toString()}`);
    setData(res);
  }

  useEffect(() => {
    loadLeads('', '').catch(() => {});
  }, []);

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    loadLeads(search, utmFilter).catch(() => {});
  }

  const formatBRL = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://seudominio.com';
  const generatedUtmLink = `${originUrl.replace(':3000', ':3333')}/g/${encodeURIComponent(utmSlug)}?utm_source=${encodeURIComponent(utmSource)}&utm_medium=${encodeURIComponent(utmMedium)}&utm_campaign=${encodeURIComponent(utmCampaign)}&utm_content=${encodeURIComponent(utmContent)}`;

  const pixelSnippet = `<script>
(function(){
  const p = new URLSearchParams(location.search);
  const sid = localStorage.getItem('zl_sid') || (crypto.randomUUID ? crypto.randomUUID() : Date.now()+'');
  localStorage.setItem('zl_sid', sid);
  fetch('${originUrl.replace(':3000', ':3333')}/api/track/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: sid,
      eventType: 'page_view',
      title: 'Visitou ' + document.title,
      landingUrl: location.href,
      referrer: document.referrer,
      utm_source: p.get('utm_source'),
      utm_medium: p.get('utm_medium'),
      utm_campaign: p.get('utm_campaign'),
      utm_content: p.get('utm_content'),
      utm_term: p.get('utm_term'),
      fbclid: p.get('fbclid'),
      gclid: p.get('gclid')
    })
  });
})();
</script>`;

  function copyText(text: string, type: 'link' | 'pixel') {
    navigator.clipboard.writeText(text);
    setCopied(type);
    setTimeout(() => setCopied(null), 2000);
  }

  const leads = data?.leads || [];
  const summary = data?.summary;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Leads &amp; CRM 360°</h1>
          <p className="text-xs text-zinc-500">
            Rastreamento completo de origem, UTMs, cliques, grupos, funis e histórico de compras por lead.
          </p>
        </div>

        <button
          onClick={() => setShowTrackingModal(true)}
          className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
        >
          <Radar className="h-3.5 w-3.5 text-emerald-400" />
          Gerador UTM &amp; Pixel
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Total de Leads</span>
            <UserCheck className="h-4 w-4 text-zinc-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">
            {summary?.totalLeads ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Rastreados (UTM / Ad)</span>
            <Link2 className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">
            {summary?.trackedUtmCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Compradores</span>
            <Tag className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">
            {summary?.buyersCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>LTV Rastreado</span>
            <DollarSign className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-400">
            {formatBRL(summary?.totalLtvCents ?? 0)}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <form
        onSubmit={handleFilterSubmit}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-3"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, WhatsApp, e-mail ou campanha UTM..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
        </div>

        <select
          value={utmFilter}
          onChange={(e) => {
            setUtmFilter(e.target.value);
            loadLeads(search, e.target.value).catch(() => {});
          }}
          className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-zinc-700 focus:outline-none"
        >
          <option value="">Todas as origens UTM</option>
          {(data?.utmSources || []).map((s) => (
            <option key={s} value={s}>
              utm_source: {s}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Filtrar
        </button>

        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              viewMode === 'kanban'
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Kanban CRM
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              viewMode === 'table'
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Tabela
          </button>
        </div>
      </form>

      {viewMode === 'kanban' ? (
        <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
          {(
            [
              { id: 'new', title: 'Novo Lead', accent: 'border-t-sky-500', badge: 'text-sky-400 bg-sky-500/10' },
              { id: 'in_funnel', title: 'Em Funil 1x1', accent: 'border-t-violet-500', badge: 'text-violet-400 bg-violet-500/10' },
              { id: 'pending_pay', title: 'PIX / Boleto', accent: 'border-t-amber-500', badge: 'text-amber-400 bg-amber-500/10' },
              { id: 'abandoned', title: 'Carrinho Abandonado', accent: 'border-t-rose-500', badge: 'text-rose-400 bg-rose-500/10' },
              { id: 'buyer', title: 'Comprador', accent: 'border-t-emerald-500', badge: 'text-emerald-400 bg-emerald-500/10' },
            ] as const
          ).map((col) => {
            const colLeads = leads.filter((l) => {
              const orig = (l.origin || '').toLowerCase();
              const tagsStr = l.tags.join(' ').toLowerCase();
              if (l.ltvCents > 0 || tagsStr.includes('comprador') || orig.includes('approved')) {
                return col.id === 'buyer';
              }
              if (orig.includes('abandoned') || tagsStr.includes('carrinho')) {
                return col.id === 'abandoned';
              }
              if (orig.includes('pix') || orig.includes('boleto') || tagsStr.includes('pix')) {
                return col.id === 'pending_pay';
              }
              if (l._count.funnelExecutions > 0) {
                return col.id === 'in_funnel';
              }
              return col.id === 'new';
            });

            return (
              <div
                key={col.id}
                className={`flex flex-col rounded-xl border border-zinc-800/80 border-t-2 ${col.accent} bg-[#111113] p-3`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200">{col.title}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${col.badge}`}>
                    {colLeads.length}
                  </span>
                </div>
                <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
                  {colLeads.length === 0 ? (
                    <p className="py-6 text-center text-[11px] text-zinc-600">Vazio</p>
                  ) : (
                    colLeads.map((lead) => (
                      <Link
                        key={lead.id}
                        href={`/leads/${lead.id}`}
                        className="block rounded-lg border border-zinc-800 bg-zinc-950 p-3 transition hover:border-zinc-700"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-zinc-100">
                            {lead.name || lead.phone}
                          </span>
                          {lead.ltvCents > 0 && (
                            <span className="shrink-0 text-[10px] font-semibold text-emerald-400">
                              {formatBRL(lead.ltvCents)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-zinc-500">{lead.phone}</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {lead.utmSource && (
                            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[9px] text-sky-400">
                              {lead.utmSource}
                            </span>
                          )}
                          {lead.tags.slice(0, 2).map((t) => (
                            <span
                              key={t}
                              className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-400"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Leads Table */
        <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800/80 bg-zinc-950/60 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium">Origem / UTM</th>
                <th className="px-4 py-3 font-medium">Tags</th>
                <th className="px-4 py-3 font-medium">Eventos</th>
                <th className="px-4 py-3 font-medium">LTV</th>
                <th className="px-4 py-3 font-medium text-right">Ficha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {leads.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-zinc-500">
                    Nenhum lead encontrado ainda. Cliques em links com UTM, entradas em grupos, mensagens 1x1 e webhooks de checkout criam leads automaticamente.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300">
                          {(lead.name || lead.phone).slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-medium text-zinc-100">
                            {lead.name || 'Lead sem nome'}
                          </p>
                          <p className="font-mono text-[11px] text-zinc-500">{lead.phone}</p>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lead.utmSource ? (
                          <span className="rounded border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-400">
                            {lead.utmSource}
                            {lead.utmCampaign ? ` / ${lead.utmCampaign}` : ''}
                          </span>
                        ) : (
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400">
                            {lead.origin || 'direto'}
                          </span>
                        )}
                        {lead.fbclid && (
                          <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] text-indigo-400">
                            fbclid
                          </span>
                        )}
                        {lead.gclid && (
                          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-400">
                            gclid
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {lead.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300"
                          >
                            {tag}
                          </span>
                        ))}
                        {lead.tags.length > 3 && (
                          <span className="text-[10px] text-zinc-500">+{lead.tags.length - 3}</span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-xs text-zinc-400">
                      {lead._count.events} passos
                    </td>

                    <td className="px-4 py-3 text-xs font-medium text-emerald-400">
                      {lead.ltvCents > 0 ? formatBRL(lead.ltvCents) : '—'}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/leads/${lead.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
                      >
                        Ver Ficha <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* UTM & Pixel Modal */}
      {showTrackingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl space-y-5 rounded-xl border border-zinc-800 bg-[#111113] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Radar className="h-4 w-4 text-emerald-400" />
                <h2 className="text-base font-semibold text-zinc-100">
                  Rastreamento UTM &amp; Pixel de Captura
                </h2>
              </div>
              <button
                onClick={() => setShowTrackingModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Link Builder */}
            <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                1. Gerador de Link de Grupo com UTM
              </h3>
              <div className="grid gap-2 sm:grid-cols-3">
                <input
                  value={utmSlug}
                  onChange={(e) => setUtmSlug(e.target.value)}
                  placeholder="Slug do grupo"
                  className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
                <input
                  value={utmSource}
                  onChange={(e) => setUtmSource(e.target.value)}
                  placeholder="utm_source"
                  className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
                <input
                  value={utmMedium}
                  onChange={(e) => setUtmMedium(e.target.value)}
                  placeholder="utm_medium"
                  className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
                <input
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                  placeholder="utm_campaign"
                  className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100 sm:col-span-2"
                />
                <input
                  value={utmContent}
                  onChange={(e) => setUtmContent(e.target.value)}
                  placeholder="utm_content"
                  className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2">
                <code className="flex-1 truncate text-[11px] text-emerald-400">
                  {generatedUtmLink}
                </code>
                <button
                  onClick={() => copyText(generatedUtmLink, 'link')}
                  className="flex items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                >
                  {copied === 'link' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied === 'link' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>

            {/* Pixel Snippet */}
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <Code2 className="h-3.5 w-3.5" /> 2. Pixel para Landing Pages (Captura UTM, fbclid, gclid)
                </h3>
                <button
                  onClick={() => copyText(pixelSnippet, 'pixel')}
                  className="flex items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                >
                  {copied === 'pixel' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  {copied === 'pixel' ? 'Copiado' : 'Copiar Script'}
                </button>
              </div>
              <pre className="max-h-40 overflow-auto rounded-lg border border-zinc-800 bg-[#111113] p-3 text-[11px] text-zinc-400">
                {pixelSnippet}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

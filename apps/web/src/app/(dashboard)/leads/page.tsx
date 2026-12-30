'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
  GripVertical,
  Sparkles,
  Activity,
  Flame,
  Snowflake,
  Thermometer,
  ClipboardList,
  Send,
  Plus,
} from 'lucide-react';
import { apiFetch, getApiBaseUrl } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { KANBAN_COLUMNS, resolveLeadStage, type CrmStage } from '@/lib/lead-stage';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';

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
  leadScore?: number;
  tags: string[];
  customFields?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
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
    surveyCompletedCount?: number;
    hotLeadsCount?: number;
  };
  utmSources: string[];
}

const COLUMN_STYLES: Record<
  CrmStage,
  {
    barClass: string;
    badgeClass: string;
    dropRingClass: string;
    dropBgClass: string;
  }
> = {
  new: {
    barClass: 'bg-zinc-500',
    badgeClass: 'text-zinc-300 bg-zinc-500/15 border-zinc-500/25',
    dropRingClass: 'border-zinc-500/70 ring-1 ring-zinc-500/40',
    dropBgClass: 'bg-zinc-500/[0.04]',
  },
  qualified: {
    barClass: 'bg-sky-500',
    badgeClass: 'text-sky-300 bg-sky-500/15 border-sky-500/25',
    dropRingClass: 'border-sky-500/70 ring-1 ring-sky-500/40',
    dropBgClass: 'bg-sky-500/[0.04]',
  },
  pending_pay: {
    barClass: 'bg-amber-500',
    badgeClass: 'text-amber-300 bg-amber-500/15 border-amber-500/25',
    dropRingClass: 'border-amber-500/70 ring-1 ring-amber-500/40',
    dropBgClass: 'bg-amber-500/[0.04]',
  },
  abandoned: {
    barClass: 'bg-orange-500',
    badgeClass: 'text-orange-300 bg-orange-500/15 border-orange-500/25',
    dropRingClass: 'border-orange-500/70 ring-1 ring-orange-500/40',
    dropBgClass: 'bg-orange-500/[0.04]',
  },
  buyer: {
    barClass: 'bg-emerald-500',
    badgeClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25',
    dropRingClass: 'border-emerald-500/70 ring-1 ring-emerald-500/40',
    dropBgClass: 'bg-emerald-500/[0.04]',
  },
  lost: {
    barClass: 'bg-rose-500',
    badgeClass: 'text-rose-300 bg-rose-500/15 border-rose-500/25',
    dropRingClass: 'border-rose-500/70 ring-1 ring-rose-500/40',
    dropBgClass: 'bg-rose-500/[0.04]',
  },
};

function getInitials(name?: string | null, phone?: string): string {
  const clean = (name || '').trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }
  return (phone || 'LD').slice(-2).toUpperCase();
}

export default function LeadsPage() {
  const router = useRouter();
  const [data, setData] = useState<LeadsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [utmFilter, setUtmFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [tempFilter, setTempFilter] = useState<'' | 'hot' | 'warm' | 'cold'>('');
  const [surveyOnly, setSurveyOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'score'>('recent');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('kanban');
  const [showTrackingModal, setShowTrackingModal] = useState(false);
  const [showNewLeadModal, setShowNewLeadModal] = useState(false);
  const [newLeadName, setNewLeadName] = useState('');
  const [newLeadPhone, setNewLeadPhone] = useState('');
  const [newLeadEmail, setNewLeadEmail] = useState('');
  const [newLeadStage, setNewLeadStage] = useState<CrmStage>('new');
  const [newLeadError, setNewLeadError] = useState<string | null>(null);
  const [creatingLead, setCreatingLead] = useState(false);

  useEffect(() => {
    if (!showTrackingModal && !showNewLeadModal) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !creatingLead) {
        setShowTrackingModal(false);
        setShowNewLeadModal(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTrackingModal, showNewLeadModal, creatingLead]);

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setNewLeadError(null);
    setCreatingLead(true);
    try {
      await apiFetch('/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: newLeadName.trim(),
          phone: newLeadPhone.trim(),
          email: newLeadEmail.trim() || undefined,
          stage: newLeadStage,
        }),
      });
      setShowNewLeadModal(false);
      setNewLeadName('');
      setNewLeadPhone('');
      setNewLeadEmail('');
      setNewLeadStage('new');
      setToast({ type: 'ok', text: 'Lead cadastrado com sucesso.' });
      await loadLeads();
    } catch (err) {
      setNewLeadError(err instanceof Error ? err.message : 'Não foi possível cadastrar o lead.');
    } finally {
      setCreatingLead(false);
    }
  }

  // Drag & Drop state
  const [draggingLeadId, setDraggingLeadId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<CrmStage | null>(null);
  const [savingLeadId, setSavingLeadId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const dragEndedAtRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // UTM Builder state
  const [utmSlug, setUtmSlug] = useState('vip-abril');
  const [utmSource, setUtmSource] = useState('meta_ads');
  const [utmMedium, setUtmMedium] = useState('cpc');
  const [utmCampaign, setUtmCampaign] = useState('lancamento_abril');
  const [utmContent, setUtmContent] = useState('criativo_01');
  const [copied, setCopied] = useState<'link' | 'pixel' | null>(null);

  function showToast(type: 'ok' | 'err', text: string) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ type, text });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }

  async function loadLeads(
    q = search,
    source = utmFilter,
    temp = tempFilter,
    survey = surveyOnly,
    sort = sortBy,
    tag = tagFilter,
  ) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (source) params.set('utmSource', source);
    if (temp) params.set('temperature', temp);
    if (survey) params.set('survey', 'completed');
    if (sort === 'score') params.set('sort', 'score');
    if (tag.trim()) params.set('tag', tag.trim());
    const res = await apiFetch<LeadsResponse>(`/api/leads?${params.toString()}`);
    setData(res);
  }

  useEffect(() => {
    const urlTag =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('tag')?.trim() || ''
        : '';
    if (urlTag) setTagFilter(urlTag);
    loadLeads('', '', '', false, 'recent', urlTag).catch(() => {});
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    loadLeads(search, utmFilter, tempFilter, surveyOnly, sortBy, tagFilter).catch(() => {});
  }

  async function moveLeadToStage(leadId: string, targetStage: CrmStage) {
    if (!data) return;
    const targetLead = data.leads.find((l) => l.id === leadId);
    if (!targetLead) return;

    const currentStage = resolveLeadStage(targetLead);
    if (currentStage === targetStage) return;

    const previousLeads = data.leads;
    const stageMeta = KANBAN_COLUMNS.find((c) => c.id === targetStage);

    // Optimistic UI update
    setData({
      ...data,
      leads: data.leads.map((l) =>
        l.id === leadId
          ? {
              ...l,
              customFields: {
                ...(l.customFields && typeof l.customFields === 'object' ? l.customFields : {}),
                crmStage: targetStage,
              },
            }
          : l,
      ),
    });

    setSavingLeadId(leadId);
    try {
      const res = await apiFetch<{ lead: LeadRow }>(`/api/leads/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ stage: targetStage }),
      });

      setData((prev) =>
        prev
          ? {
              ...prev,
              leads: prev.leads.map((l) => (l.id === leadId ? { ...l, ...res.lead } : l)),
            }
          : prev,
      );
      showToast(
        'ok',
        `${targetLead.name || targetLead.phone} movido para "${stageMeta?.label || targetStage}".`,
      );
    } catch (err) {
      // Rollback on failure
      setData((prev) => (prev ? { ...prev, leads: previousLeads } : prev));
      showToast(
        'err',
        err instanceof Error ? err.message : 'Não foi possível atualizar a etapa do lead.',
      );
    } finally {
      setSavingLeadId(null);
    }
  }

  const formatBRL = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const originUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const apiBase = getApiBaseUrl() || originUrl;
  const generatedUtmLink = `${originUrl}/g/${encodeURIComponent(utmSlug)}?utm_source=${encodeURIComponent(utmSource)}&utm_medium=${encodeURIComponent(utmMedium)}&utm_campaign=${encodeURIComponent(utmCampaign)}&utm_content=${encodeURIComponent(utmContent)}`;

  const pixelSnippet = `<script>
(function(){
  const p = new URLSearchParams(location.search);
  const sid = localStorage.getItem('zl_sid') || (crypto.randomUUID ? crypto.randomUUID() : Date.now()+'');
  localStorage.setItem('zl_sid', sid);
  fetch('${apiBase}/api/track/event', {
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

  async function copyText(text: string, type: 'link' | 'pixel') {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(type);
      setTimeout(() => setCopied(null), 2000);
    }
  }

  const leads = data?.leads || [];
  const summary = data?.summary;

  const leadsByStage = useMemo(() => {
    const grouped: Record<CrmStage, LeadRow[]> = {
      new: [],
      qualified: [],
      pending_pay: [],
      abandoned: [],
      buyer: [],
      lost: [],
    };
    for (const lead of leads) {
      grouped[resolveLeadStage(lead)].push(lead);
    }
    return grouped;
  }, [leads]);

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTrackingModal(true)}
            className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
          >
            <Radar className="h-3.5 w-3.5 text-emerald-400" />
            Gerador UTM &amp; Pixel
          </button>
          <button
            type="button"
            onClick={() => {
              setNewLeadError(null);
              setShowNewLeadModal(true);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo Lead
          </button>
        </div>
      </div>

      {/* Feedback Toast */}
      {toast && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            toast.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-current/70 hover:text-current"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Total de Leads</span>
            <UserCheck className="h-4 w-4 text-zinc-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-zinc-100">
            {summary?.totalLeads ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Rastreados (UTM / Ad)</span>
            <Link2 className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-zinc-100">
            {summary?.trackedUtmCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Compradores</span>
            <Tag className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-zinc-100">
            {summary?.buyersCount ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111113] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>LTV Rastreado</span>
            <DollarSign className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-emerald-400">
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

        <ObsidianSelect
          className="min-w-[175px]"
          ariaLabel="Filtrar por origem"
          value={utmFilter}
          onChange={(val) => {
            setUtmFilter(val);
            loadLeads(search, val, tempFilter, surveyOnly, sortBy, tagFilter).catch(() => {});
          }}
          options={[
            { value: "", label: "Todas as origens" },
            ...(data?.utmSources || []).map((s) => ({ value: s, label: `Origem: ${s}` })),
          ]}
        />

        <ObsidianSelect
          className="min-w-[150px]"
          ariaLabel="Ordenar leads"
          value={sortBy}
          onChange={(val) => {
            const next = val as 'recent' | 'score';
            setSortBy(next);
            loadLeads(search, utmFilter, tempFilter, surveyOnly, next, tagFilter).catch(() => {});
          }}
          options={[
            { value: "recent", label: "Mais recentes" },
            { value: "score", label: "Maior pontuação" },
          ]}
        />

        <button
          type="submit"
          className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          Filtrar
        </button>

        {tagFilter && (
          <button
            type="button"
            onClick={() => {
              setTagFilter('');
              void loadLeads(search, utmFilter, tempFilter, surveyOnly, sortBy, '');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/40 bg-teal-500/15 px-2.5 py-1.5 text-xs font-medium text-teal-300 transition hover:bg-teal-500/25"
            title="Remover filtro de etiqueta"
          >
            <Tag className="h-3 w-3" />
            {tagFilter}
            <X className="h-3 w-3" />
          </button>
        )}

        <button
          type="button"
          disabled={leads.length === 0}
          onClick={() => {
            sessionStorage.setItem(
              'broadcast_prefill',
              JSON.stringify({
                name: `Leads filtrados (${leads.length})`,
                phones: leads.map((l) => l.phone),
              }),
            );
            router.push('/broadcasts');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5 text-emerald-400" />
          Chamar filtro no 1x1 ({leads.length})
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

        <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-zinc-800/70 pt-2.5 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setTempFilter('');
              setSurveyOnly(false);
              loadLeads(search, utmFilter, '', false, sortBy, tagFilter).catch(() => {});
            }}
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
              !tempFilter && !surveyOnly
                ? 'border-zinc-600 bg-zinc-800 text-zinc-100'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Todos
          </button>
          {(
            [
              { id: 'hot', label: 'Quentes', icon: Flame, activeCls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' },
              { id: 'warm', label: 'Mornos', icon: Thermometer, activeCls: 'border-amber-500/40 bg-amber-500/15 text-amber-300' },
              { id: 'cold', label: 'Frios', icon: Snowflake, activeCls: 'border-zinc-600 bg-zinc-800 text-zinc-200' },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tempFilter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  const next = active ? '' : t.id;
                  setTempFilter(next);
                  loadLeads(search, utmFilter, next, surveyOnly, sortBy, tagFilter).catch(() => {});
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition ${
                  active ? t.activeCls : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3 w-3" />
                {t.label}
                {t.id === 'hot' && typeof summary?.hotLeadsCount === 'number' && (
                  <span className="tabular-nums opacity-80">({summary.hotLeadsCount})</span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const next = !surveyOnly;
              setSurveyOnly(next);
              loadLeads(search, utmFilter, tempFilter, next, sortBy, tagFilter).catch(() => {});
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition ${
              surveyOnly
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ClipboardList className="h-3 w-3" />
            Responderam Pesquisa
            {typeof summary?.surveyCompletedCount === 'number' && (
              <span className="tabular-nums opacity-80">({summary.surveyCompletedCount})</span>
            )}
          </button>
        </div>
      </form>

      {viewMode === 'kanban' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <GripVertical className="h-3.5 w-3.5 text-zinc-600" />
              Arraste os cards entre as colunas para mover leads no pipeline.
            </span>
            <span className="hidden sm:inline text-zinc-600">
              Clique em qualquer card para abrir a ficha 360°
            </span>
          </div>

          <div className="flex gap-4 overflow-x-auto pb-4">
            {KANBAN_COLUMNS.map((col) => {
              const colStyle = COLUMN_STYLES[col.id];
              const colLeads = leadsByStage[col.id];
              const colLtvCents = colLeads.reduce((acc, l) => acc + (l.ltvCents || 0), 0);
              const isDropTarget = dragOverColumn === col.id && draggingLeadId !== null;

              return (
                <section
                  key={col.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverColumn !== col.id) setDragOverColumn(col.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      if (dragOverColumn === col.id) setDragOverColumn(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const droppedId = e.dataTransfer.getData('text/plain') || draggingLeadId;
                    setDragOverColumn(null);
                    setDraggingLeadId(null);
                    if (droppedId) {
                      void moveLeadToStage(droppedId, col.id);
                    }
                  }}
                  className={`flex h-[calc(100vh-340px)] min-h-[480px] max-h-[680px] w-[280px] min-w-[280px] shrink-0 flex-col overflow-hidden rounded-2xl border transition-all 2xl:flex-1 2xl:min-w-[256px] ${
                    isDropTarget
                      ? `${colStyle.dropRingClass} ${colStyle.dropBgClass}`
                      : 'border-zinc-800/80 bg-[#111114]'
                  }`}
                >
                  {/* Clean flat top accent bar (clipped cleanly by overflow-hidden) */}
                  <div className={`h-[2px] w-full shrink-0 ${colStyle.barClass}`} />

                  {/* Column Header */}
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/70 px-3.5 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${col.dot}`} />
                      <h2 className="truncate text-xs font-semibold text-zinc-100">{col.label}</h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {colLtvCents > 0 && (
                        <span className="text-[10px] font-medium tabular-nums text-emerald-400">
                          {formatBRL(colLtvCents)}
                        </span>
                      )}
                      <span
                        className={`inline-flex min-w-[22px] items-center justify-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${colStyle.badgeClass}`}
                      >
                        {colLeads.length}
                      </span>
                    </div>
                  </div>

                  {/* Scrollable Column Body */}
                  <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                    {isDropTarget && (
                      <div className="rounded-xl border border-dashed border-zinc-600 bg-zinc-900/70 px-3 py-2.5 text-center text-[11px] font-medium text-zinc-300">
                        Soltar em {col.label}
                      </div>
                    )}

                    {colLeads.length === 0 && !isDropTarget ? (
                      <div className="flex h-32 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800/80 bg-zinc-950/30 px-4 text-center">
                        <p className="text-[11px] font-medium text-zinc-600">Sem leads nesta etapa</p>
                        <p className="mt-0.5 text-[10px] text-zinc-700">{col.emptyHint}</p>
                      </div>
                    ) : (
                      colLeads.map((lead) => {
                        const isDragging = draggingLeadId === lead.id;
                        const isSaving = savingLeadId === lead.id;

                        return (
                          <div
                            key={lead.id}
                            draggable
                            onDragStart={(e) => {
                              setDraggingLeadId(lead.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', lead.id);
                            }}
                            onDragEnd={() => {
                              dragEndedAtRef.current = Date.now();
                              setDraggingLeadId(null);
                              setDragOverColumn(null);
                            }}
                            className={`group relative rounded-xl border bg-[#0b0b0d] p-3.5 transition-all select-none cursor-grab active:cursor-grabbing ${
                              isDragging
                                ? 'scale-[0.98] border-emerald-500/40 opacity-40'
                                : 'border-zinc-800/90 hover:border-zinc-700 hover:bg-[#0f0f12] hover:shadow-lg hover:shadow-black/30'
                            } ${isSaving ? 'opacity-70' : ''}`}
                          >
                            <div className="flex items-start gap-2.5">
                              {/* Avatar */}
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-[11px] font-semibold text-zinc-300">
                                {getInitials(lead.name, lead.phone)}
                              </div>

                              {/* Title + Phone */}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-1.5">
                                  <Link
                                    href={`/leads/${lead.id}`}
                                    draggable={false}
                                    onClick={(e) => {
                                      if (Date.now() - dragEndedAtRef.current < 250) {
                                        e.preventDefault();
                                      }
                                    }}
                                    className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-100 transition hover:text-emerald-400"
                                  >
                                    {lead.name || lead.phone}
                                  </Link>
                                  <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-700 transition group-hover:text-zinc-400" />
                                </div>
                                <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                                  {lead.phone}
                                </p>
                              </div>
                            </div>

                            {/* Metadata Row: Score + LTV + Events + Quick Link */}
                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-800/60 pt-2.5">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                {(() => {
                                  const cf = (lead.customFields && typeof lead.customFields === 'object' ? lead.customFields : {}) as Record<string, unknown>;
                                  const score = lead.leadScore || (typeof cf.leadScore === 'number' ? cf.leadScore : 0);
                                  const temp = cf.leadTemperature;
                                  if (score <= 0 && !temp) return null;
                                  const badgeCls =
                                    temp === 'hot'
                                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                                      : temp === 'warm'
                                        ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                                        : 'border-zinc-700 bg-zinc-900 text-zinc-300';
                                  return (
                                    <span className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${badgeCls}`}>
                                      {temp === 'hot' && <Flame className="h-2.5 w-2.5" />}
                                      {score} pts
                                    </span>
                                  );
                                })()}
                                {lead.ltvCents > 0 && (
                                  <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-emerald-400">
                                    {formatBRL(lead.ltvCents)}
                                  </span>
                                )}
                                {lead.utmSource && (
                                  <span className="max-w-[110px] truncate rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-400">
                                    {lead.utmSource}
                                  </span>
                                )}
                                {lead._count.events > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                    <Activity className="h-2.5 w-2.5 text-zinc-500" />
                                    {lead._count.events}
                                  </span>
                                )}
                              </div>

                              <Link
                                href={`/leads/${lead.id}`}
                                draggable={false}
                                title="Abrir ficha 360°"
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 transition hover:border-zinc-800 hover:bg-zinc-900 hover:text-zinc-200"
                              >
                                Ficha
                                <ExternalLink className="h-2.5 w-2.5" />
                              </Link>
                            </div>

                            {/* Tags */}
                            {lead.tags.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {lead.tags.slice(0, 3).map((t) => (
                                  <span
                                    key={t}
                                    className="rounded-md border border-zinc-800/80 bg-zinc-900/70 px-1.5 py-0.5 text-[9px] text-zinc-400"
                                  >
                                    {t}
                                  </span>
                                ))}
                                {lead.tags.length > 3 && (
                                  <span className="px-1 py-0.5 text-[9px] text-zinc-500">
                                    +{lead.tags.length - 3}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Mobile / Touch stage switcher */}
                            <div className="mt-2 md:hidden">
                              <ObsidianSelect
                                compact
                                ariaLabel="Mover etapa"
                                value={col.id}
                                onChange={(val) => void moveLeadToStage(lead.id, val as CrmStage)}
                                options={KANBAN_COLUMNS.map((c) => ({
                                  value: c.id,
                                  label: `Etapa: ${c.label}`,
                                }))}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        /* Leads Table */
        <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800/80 bg-zinc-950/60 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium">Etapa</th>
                <th className="px-4 py-3 font-medium">Pontuação</th>
                <th className="px-4 py-3 font-medium">Origem</th>
                <th className="px-4 py-3 font-medium">Etiquetas</th>
                <th className="px-4 py-3 font-medium">Eventos</th>
                <th className="px-4 py-3 font-medium">LTV</th>
                <th className="px-4 py-3 font-medium text-right">Ficha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {leads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-zinc-500">
                    Nenhum lead encontrado ainda. Cliques em links com UTM, entradas em grupos, mensagens 1x1 e webhooks de checkout criam leads automaticamente.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => {
                  const stageId = resolveLeadStage(lead);
                  const stageStyle = COLUMN_STYLES[stageId];
                  const cf = (lead.customFields && typeof lead.customFields === 'object' ? lead.customFields : {}) as Record<string, unknown>;
                  const score = lead.leadScore || (typeof cf.leadScore === 'number' ? cf.leadScore : 0);
                  const temp = cf.leadTemperature;
                  return (
                    <tr key={lead.id} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-300">
                            {getInitials(lead.name, lead.phone)}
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
                        <ObsidianSelect
                          compact
                          className="min-w-[140px]"
                          ariaLabel="Etapa do lead"
                          disabled={savingLeadId === lead.id}
                          value={stageId}
                          onChange={(val) => void moveLeadToStage(lead.id, val as CrmStage)}
                          options={KANBAN_COLUMNS.map((c) => ({
                            value: c.id,
                            label: c.label,
                          }))}
                        />
                      </td>

                      <td className="px-4 py-3">
                        {score > 0 || temp ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-300">
                              {score} pts
                            </span>
                            {temp === 'hot' && <Flame className="h-3.5 w-3.5 text-emerald-400" />}
                            {temp === 'warm' && <Thermometer className="h-3.5 w-3.5 text-amber-400" />}
                            {temp === 'cold' && <Snowflake className="h-3.5 w-3.5 text-zinc-400" />}
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-600">—</span>
                        )}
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
                            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300">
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
                        <div>{lead.ltvCents > 0 ? formatBRL(lead.ltvCents) : '—'}</div>
                        {(typeof lead.metadata?.produto === 'string' || typeof lead.metadata?.plataforma === 'string') && (
                          <div className="max-w-[160px] truncate text-[10px] font-normal text-zinc-400">
                            {[lead.metadata?.produto, lead.metadata?.plataforma]
                              .filter((v): v is string => typeof v === 'string' && Boolean(v))
                              .join(' · ')}
                          </div>
                        )}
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* UTM & Pixel Modal */}
      {showTrackingModal && (
        <div role="dialog" aria-modal="true" aria-label="Rastreamento UTM e Pixel" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-xl border border-zinc-800 bg-[#111113] p-6 shadow-2xl">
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

      {/* New Manual Lead Modal */}
      {showNewLeadModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Novo Lead"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateLead}
            className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-[#111114] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Novo Lead</h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Cadastre manualmente um contato direto neste cliente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewLeadModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Nome *</label>
                <input
                  type="text"
                  required
                  value={newLeadName}
                  onChange={(e) => setNewLeadName(e.target.value)}
                  placeholder="Ex: Maria Silva"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">WhatsApp *</label>
                <input
                  type="tel"
                  required
                  value={newLeadPhone}
                  onChange={(e) => setNewLeadPhone(e.target.value)}
                  placeholder="Ex: 5511999999999"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">E-mail (opcional)</label>
                <input
                  type="email"
                  value={newLeadEmail}
                  onChange={(e) => setNewLeadEmail(e.target.value)}
                  placeholder="Ex: maria@email.com"
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Etapa inicial</label>
                <ObsidianSelect
                  ariaLabel="Etapa inicial do lead"
                  value={newLeadStage}
                  onChange={(v) => setNewLeadStage(v as CrmStage)}
                  options={KANBAN_COLUMNS.map((c) => ({ value: c.id, label: c.label }))}
                />
              </div>
            </div>

            {newLeadError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {newLeadError}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
              <button
                type="button"
                onClick={() => setShowNewLeadModal(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingLead}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {creatingLead ? 'Salvando...' : 'Salvar Lead'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

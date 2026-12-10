'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Users, ExternalLink, Copy, Trash2, RefreshCw, Send, Lock, Unlock, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Instance {
  id: string;
  name: string;
  status: string;
}

interface RemoteGroup {
  groupJid: string;
  name: string;
  memberCount: number;
  isClosed: boolean;
}

interface Campaign {
  id: string;
  name: string;
  status: string;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  instance: { id: string; name: string; status: string };
  redirectLinks: Array<{ id: string; slug: string; totalClicks: number }>;
  _count: { groups: number; scheduledActions: number };
}

export default function CampaignsPage() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [name, setName] = useState('');
  const [instanceId, setInstanceId] = useState('');
  const [slug, setSlug] = useState('');
  const [maxClicks, setMaxClicks] = useState(1800);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  async function loadRemoteGroups(instId: string) {
    if (!instId) return;
    setLoadingGroups(true);
    try {
      const res = await apiFetch<{ groups: RemoteGroup[] }>(`/api/instances/${instId}/groups`);
      setRemoteGroups(res.groups);
    } catch {
      // ignore if instance disconnected
    } finally {
      setLoadingGroups(false);
    }
  }

  async function loadData() {
    try {
      const [cRes, iRes] = await Promise.all([
        apiFetch<{ campaigns: Campaign[] }>('/api/campaigns'),
        apiFetch<{ instances: Instance[] }>('/api/instances'),
      ]);
      setCampaigns(cRes.campaigns);
      setInstances(iRes.instances);
      const activeInst =
        iRes.instances.find((i) => i.status === 'connected') || iRes.instances[0];
      if (!instanceId && activeInst) {
        setInstanceId(activeInst.id);
        loadRemoteGroups(activeInst.id);
      } else if (instanceId) {
        loadRemoteGroups(instanceId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar campanhas');
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!instanceId) {
      setError('Cadastre e selecione uma instância primeiro.');
      return;
    }
    setError('');
    setCreating(true);
    try {
      await apiFetch('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name,
          instanceId,
          maxMembersPerGroup: 1000,
          maxClicksPerGroup: Number(maxClicks),
          slug: slug.trim() || undefined,
        }),
      });
      setName('');
      setSlug('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar campanha');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/campaigns/${id}`, { method: 'DELETE' });
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
          Grupos &amp; Lançamentos Meteóricos
        </h1>
        <p className="text-xs text-zinc-500">
          Campanhas com link único mobile-first (/g/slug), limite de cliques + membros, Guardiã e agendamentos.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid gap-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 md:grid-cols-6"
      >
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome (ex: VIP Abril)"
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 md:col-span-2 outline-none focus:border-emerald-500"
        />
        <select
          value={instanceId}
          onChange={(e) => setInstanceId(e.target.value)}
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
        >
          <option value="">Selecione o chip...</option>
          {instances.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.status})
            </option>
          ))}
        </select>
        <input
          type="text"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          placeholder="Slug (vip-abril)"
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
        />
        <input
          type="number"
          min={10}
          max={10000}
          value={maxClicks}
          onChange={(e) => setMaxClicks(Number(e.target.value))}
          placeholder="Máx. cliques"
          className="rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={creating}
          className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {creating ? 'Criando...' : 'Criar'}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-400">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {campaigns.map((c) => {
          const link = c.redirectLinks[0];
          const fullUrl = link ? `${typeof window !== 'undefined' ? window.location.origin : ''}/g/${link.slug}` : '';
          return (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#111113] p-5"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-sm font-semibold text-zinc-100">{c.name}</h2>
                  </div>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                    {c._count.groups} grupos
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  Chip: {c.instance.name} · Virada: {c.maxMembersPerGroup} membros ou {c.maxClicksPerGroup} cliques
                </p>

                {link && (
                  <div className="mt-4 flex items-center justify-between rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2">
                    <span className="truncate font-mono text-xs text-sky-400">{fullUrl}</span>
                    <button
                      onClick={() => navigator.clipboard.writeText(fullUrl)}
                      className="ml-2 text-zinc-500 hover:text-zinc-200"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 flex items-center gap-2">
                <Link
                  href={`/campaigns/${c.id}`}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  Gerenciar Grupos, Guardiã &amp; Agendamentos
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
                <button
                  onClick={() => handleDelete(c.id)}
                  className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live WhatsApp Groups from Connected Number */}
      <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111113] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Grupos Encontrados no Seu WhatsApp ({remoteGroups.length})
            </h2>
            <p className="text-xs text-zinc-500">
              Grupos puxados direto do número conectado. Vincule a uma campanha ou dispare no 1x1 para os membros.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Filtrar grupo..."
                className="rounded-lg border border-zinc-800 bg-[#09090b] py-1.5 pl-8 pr-3 text-xs text-zinc-100 outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="button"
              onClick={() => loadRemoteGroups(instanceId)}
              disabled={loadingGroups || !instanceId}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingGroups ? 'animate-spin' : ''}`} />
              {loadingGroups ? 'Puxando...' : 'Atualizar Grupos'}
            </button>
          </div>
        </div>

        {actionMsg && (
          <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
            {actionMsg}
          </p>
        )}

        {remoteGroups.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">
            {loadingGroups
              ? 'Buscando grupos do seu WhatsApp...'
              : 'Nenhum grupo carregado ainda. Clique em "Atualizar Grupos" acima.'}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {remoteGroups
              .filter((g) => !groupSearch || g.name.toLowerCase().includes(groupSearch.toLowerCase()))
              .map((g) => (
                <div
                  key={g.groupJid}
                  className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#09090b] p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-zinc-100 line-clamp-2">{g.name}</h3>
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
                    <p className="mt-1.5 text-[11px] text-zinc-500">{g.memberCount} participantes</p>
                  </div>

                  <div className="mt-3 flex gap-1.5">
                    {campaigns[0] && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/campaigns/${campaigns[0].id}/groups/import`, {
                            method: 'POST',
                            body: JSON.stringify({ groupJids: [g.groupJid] }),
                          });
                          setActionMsg(`Grupo "${g.name}" vinculado à campanha "${campaigns[0].name}"!`);
                          loadData();
                        }}
                        className="flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                      >
                        + Vincular
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!instanceId) return;
                        const res = await apiFetch<{ phones: string[] }>(
                          `/api/instances/${instanceId}/groups/${encodeURIComponent(g.groupJid)}/participants`,
                        );
                        sessionStorage.setItem(
                          'broadcast_prefill',
                          JSON.stringify({ name: `1x1 — ${g.name}`, phones: res.phones }),
                        );
                        router.push('/broadcasts');
                      }}
                      className="flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800"
                    >
                      <Send className="h-3 w-3" /> 1x1
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

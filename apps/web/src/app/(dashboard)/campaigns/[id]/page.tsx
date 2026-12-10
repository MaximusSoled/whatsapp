'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Lock,
  Unlock,
  RefreshCw,
  Plus,
  Calendar,
  Users,
  Download,
  Shield,
  TrendingUp,
  Send,
  Pencil,
  UserX,
  Repeat,
} from 'lucide-react';
import { apiFetch, getApiBaseUrl } from '@/lib/api';

interface GroupItem {
  id: string;
  name: string;
  groupJid: string;
  inviteUrl: string;
  memberCount: number;
  clickCount: number;
  isFull: boolean;
  isClosed: boolean;
}

interface ScheduleItem {
  id: string;
  actionType: string;
  scheduledFor: string;
  recurrenceRule?: string | null;
  status: string;
  payload: { text?: string; messageType?: string; mentionAll?: boolean };
}

interface RemoteGroup {
  groupJid: string;
  name: string;
  memberCount: number;
  isClosed: boolean;
}

interface CampaignDetail {
  id: string;
  name: string;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  welcomeMessage?: string | null;
  whitelistPhones?: string[];
  blacklistPhones?: string[];
  instance: { id: string; name: string; status: string };
  groups: GroupItem[];
  scheduledActions: ScheduleItem[];
}

interface DuplicateLead {
  phone: string;
  groups: Array<{ groupId: string; groupJid: string; name: string }>;
}

interface CampaignAnalytics {
  funnel: { clicks: number; joins: number; leaves: number; activeMembers: number };
  joinPhones: string[];
  leavePhones: string[];
  recentActivities: Array<{
    id: string;
    eventType: string;
    title: string;
    phone: string;
    name: string | null;
    createdAt: string;
  }>;
  topLeads: Array<{
    contactId: string;
    phone: string;
    name: string | null;
    score: number;
    events: number;
    lastAction: string;
  }>;
}

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [prefix, setPrefix] = useState('');
  const [count, setCount] = useState(5);
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [msg, setMsg] = useState('');

  // Import existing WhatsApp groups modal
  const [importOpen, setImportOpen] = useState(false);
  const [remoteGroups, setRemoteGroups] = useState<RemoteGroup[]>([]);
  const [selectedJids, setSelectedJids] = useState<string[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [importing, setImporting] = useState(false);

  // Batch edit modal (rename, description, photo)
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [batchEditAction, setBatchEditAction] = useState<'rename' | 'description' | 'photo'>('rename');
  const [batchEditValue, setBatchEditValue] = useState('');

  // Guardiã, Blacklist/Whitelist & Duplicates
  const [antiSpam, setAntiSpam] = useState(false);
  const [welcomeMsg, setWelcomeMsg] = useState('');
  const [whitelistText, setWhitelistText] = useState('');
  const [blacklistText, setBlacklistText] = useState('');
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [loadingDuplicates, setLoadingDuplicates] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateLead[]>([]);

  // Scheduler state
  const [actionType, setActionType] = useState<'send_message' | 'open_group' | 'close_group'>('send_message');
  const [messageType, setMessageType] = useState<'text' | 'poll' | 'ptt' | 'image'>('text');
  const [schedText, setSchedText] = useState('');
  const [schedFileUrl, setSchedFileUrl] = useState('');
  const [schedChoices, setSchedChoices] = useState('');
  const [mentionAll, setMentionAll] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays'>('none');

  async function loadCampaign() {
    const [res, aRes] = await Promise.all([
      apiFetch<{ campaign: CampaignDetail }>(`/api/campaigns/${id}`),
      apiFetch<CampaignAnalytics>(`/api/campaigns/${id}/analytics`).catch(() => null),
    ]);
    setCampaign(res.campaign);
    if (aRes) setAnalytics(aRes);
    setAntiSpam(res.campaign.antiSpamEnabled);
    setWelcomeMsg(res.campaign.welcomeMessage || '');
    setWhitelistText((res.campaign.whitelistPhones || []).join('\n'));
    setBlacklistText((res.campaign.blacklistPhones || []).join('\n'));
    if (!prefix) setPrefix(res.campaign.name);
  }

  function handleSendToBroadcast(phones: string[], label: string) {
    if (phones.length === 0) return;
    sessionStorage.setItem(
      'broadcast_prefill',
      JSON.stringify({ name: `${campaign?.name || 'Campanha'} — ${label}`, phones }),
    );
    router.push('/broadcasts');
  }

  useEffect(() => {
    loadCampaign().catch(() => {});
  }, [id]);

  async function handleBatchCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch<{ message: string }>(`/api/campaigns/${id}/groups/batch`, {
      method: 'POST',
      body: JSON.stringify({
        prefix,
        count: Number(count),
        description: description || undefined,
        photoUrl: photoUrl || undefined,
        announceOnlyAdmins: true,
      }),
    });
    setMsg(res.message);
  }

  async function handleBatchAction(action: 'open' | 'close') {
    await apiFetch(`/api/campaigns/${id}/groups/batch-action`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setMsg(`Ação "${action}" enfileirada para todos os grupos.`);
  }

  async function handleSync() {
    const res = await apiFetch<{ synced: number; total: number }>(`/api/campaigns/${id}/groups/sync`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setMsg(`Sincronizado: ${res.synced}/${res.total} grupos.`);
    await loadCampaign();
  }

  async function handleOpenImport() {
    if (!campaign) return;
    setImportOpen(true);
    setLoadingRemote(true);
    setMsg('');
    try {
      const res = await apiFetch<{ groups: RemoteGroup[] }>(
        `/api/instances/${campaign.instance.id}/groups`,
      );
      const existing = new Set(campaign.groups.map((g) => g.groupJid));
      const available = res.groups.filter((g) => !existing.has(g.groupJid));
      setRemoteGroups(available);
      setSelectedJids([]);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Erro ao buscar grupos do WhatsApp');
      setImportOpen(false);
    } finally {
      setLoadingRemote(false);
    }
  }

  async function handleConfirmImport() {
    if (selectedJids.length === 0) return;
    setImporting(true);
    try {
      const res = await apiFetch<{ imported: number }>(
        `/api/campaigns/${id}/groups/import`,
        {
          method: 'POST',
          body: JSON.stringify({ groupJids: selectedJids }),
        },
      );
      setMsg(`${res.imported} grupo(s) importado(s) do WhatsApp com sucesso!`);
      setImportOpen(false);
      await loadCampaign();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Erro ao importar grupos');
    } finally {
      setImporting(false);
    }
  }

  async function handleSaveGuardia(e: React.FormEvent) {
    e.preventDefault();
    const parsePhones = (txt: string) =>
      txt
        .split(/[\n,;]+/)
        .map((s) => s.replace(/\D/g, ''))
        .filter(Boolean);

    await Promise.all([
      apiFetch(`/api/campaigns/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          antiSpamEnabled: antiSpam,
          welcomeMessage: welcomeMsg.trim() || null,
        }),
      }),
      apiFetch(`/api/campaigns/${id}/lists`, {
        method: 'PATCH',
        body: JSON.stringify({
          whitelistPhones: parsePhones(whitelistText),
          blacklistPhones: parsePhones(blacklistText),
          antiSpamEnabled: antiSpam,
        }),
      }),
    ]);
    setMsg('Configurações da Guardiã, Blacklist/Whitelist e Boas-vindas salvas!');
  }

  async function handleExportCsv() {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/campaigns/${id}/export-contacts`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Falha ao exportar contatos');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `contatos-${campaign?.name || id.slice(0, 8)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Erro ao exportar CSV');
    }
  }

  async function handleConfirmBatchEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!batchEditValue.trim()) return;
    await apiFetch(`/api/campaigns/${id}/groups/batch-action`, {
      method: 'POST',
      body: JSON.stringify({ action: batchEditAction, value: batchEditValue.trim() }),
    });
    setBatchEditOpen(false);
    setBatchEditValue('');
    setMsg('Atualização em lote enviada para a fila! Aguarde alguns segundos.');
    setTimeout(() => loadCampaign().catch(() => {}), 3000);
  }

  async function handleScanDuplicates() {
    setDuplicatesOpen(true);
    setLoadingDuplicates(true);
    try {
      const res = await apiFetch<{ duplicates: DuplicateLead[] }>(`/api/campaigns/${id}/duplicates`);
      setDuplicates(res.duplicates || []);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Erro ao verificar duplicados');
    } finally {
      setLoadingDuplicates(false);
    }
  }

  async function handleRemoveDuplicate(phone: string, groupJid: string) {
    await apiFetch(`/api/campaigns/${id}/duplicates/remove`, {
      method: 'POST',
      body: JSON.stringify({ phone, groupJid }),
    });
    setDuplicates((prev) =>
      prev
        .map((d) =>
          d.phone === phone ? { ...d, groups: d.groups.filter((g) => g.groupJid !== groupJid) } : d,
        )
        .filter((d) => d.groups.length > 1),
    );
    setMsg(`Contato ${phone} removido do grupo extra!`);
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduledFor) return;
    await apiFetch('/api/schedules', {
      method: 'POST',
      body: JSON.stringify({
        campaignId: id,
        actionType,
        scheduledFor: new Date(scheduledFor).toISOString(),
        recurrenceRule,
        payload: {
          messageType,
          text: schedText,
          fileUrl: schedFileUrl || undefined,
          choices: schedChoices ? schedChoices.split('\n').map((s) => s.trim()).filter(Boolean) : undefined,
          mentionAll,
        },
      }),
    });
    setSchedText('');
    setMsg('Agendamento criado com sucesso!');
    await loadCampaign();
  }

  if (!campaign) return <p className="text-sm text-zinc-500">Carregando campanha...</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/campaigns"
            className="rounded-lg border border-zinc-800 bg-[#111113] p-2 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">{campaign.name}</h1>
            <p className="text-xs text-zinc-500">
              {campaign.groups.length} grupos • Virada: {campaign.maxMembersPerGroup} membros ou {campaign.maxClicksPerGroup} cliques
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleOpenImport}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/25"
          >
            <Users className="h-3.5 w-3.5" /> Puxar Grupos
          </button>
          <button
            type="button"
            onClick={() => setBatchEditOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
          >
            <Pencil className="h-3.5 w-3.5" /> Editar Todos
          </button>
          <button
            type="button"
            onClick={handleScanDuplicates}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
          >
            <UserX className="h-3.5 w-3.5" /> Duplicados
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
          >
            <Download className="h-3.5 w-3.5" /> Exportar CSV
          </button>
          <button
            onClick={() => handleBatchAction('open')}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
          >
            <Unlock className="h-3.5 w-3.5" /> Abrir Todos
          </button>
          <button
            onClick={() => handleBatchAction('close')}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-400 hover:bg-amber-500/20"
          >
            <Lock className="h-3.5 w-3.5" /> Fechar Todos
          </button>
          <button
            onClick={handleSync}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sincronizar
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">
          {msg}
        </div>
      )}

      {/* Batch Create Groups */}
      <form onSubmit={handleBatchCreate} className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Users className="h-4 w-4 text-emerald-400" /> Criar Grupos em Lote
        </h2>
        <div className="grid gap-3 md:grid-cols-5">
          <input
            type="text"
            required
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder="Prefixo (ex: VIP Abril)"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            placeholder="Qtd"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
          <input
            type="url"
            value={photoUrl}
            onChange={(e) => setPhotoUrl(e.target.value)}
            placeholder="URL da foto (opcional)"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descrição padrão"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" /> Gerar Grupos
          </button>
        </div>
      </form>

      {/* Guardiã Anti-Golpe + Boas-Vindas + Blacklist/Whitelist */}
      <form onSubmit={handleSaveGuardia} className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Shield className="h-4 w-4 text-emerald-400" /> Guardiã Anti-Golpe &amp; Boas-Vindas 1x1
          </h2>
          <label className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <input
              type="checkbox"
              checked={antiSpam}
              onChange={(e) => setAntiSpam(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-950 accent-emerald-500"
            />
            Ativar remoção automática de links/invasores
          </label>
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            type="text"
            value={welcomeMsg}
            onChange={(e) => setWelcomeMsg(e.target.value)}
            placeholder="Mensagem automática no privado ao entrar no grupo (ex: {Oi|Olá}! Bem-vindo ao {{grupo}})"
            className="flex-1 min-w-[260px] rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700"
          >
            Salvar Regras
          </button>
        </div>
        <div className="grid gap-3 pt-1 md:grid-cols-2">
          <div>
            <label className="text-[11px] font-medium text-zinc-400">
              Whitelist (admins/equipe que podem mandar link — 1 por linha)
            </label>
            <textarea
              rows={2}
              value={whitelistText}
              onChange={(e) => setWhitelistText(e.target.value)}
              placeholder="5511999990001"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-rose-400">
              Blacklist (removidos automaticamente ao entrar/falar — 1 por linha)
            </label>
            <textarea
              rows={2}
              value={blacklistText}
              onChange={(e) => setBlacklistText(e.target.value)}
              placeholder="5511988887777"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
            />
          </div>
        </div>
      </form>

      {/* Groups Table */}
      <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-800/80 bg-zinc-950/60 text-[11px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="px-4 py-3 font-medium">Grupo</th>
              <th className="px-4 py-3 font-medium">Membros</th>
              <th className="px-4 py-3 font-medium">Cliques</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {campaign.groups.map((g) => (
              <tr key={g.id} className="hover:bg-zinc-900/40">
                <td className="px-4 py-3 font-medium text-zinc-100">{g.name}</td>
                <td className="px-4 py-3 text-zinc-400">
                  {g.memberCount} / {campaign.maxMembersPerGroup}
                </td>
                <td className="px-4 py-3 text-zinc-400">
                  {g.clickCount} / {campaign.maxClicksPerGroup}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      g.isFull
                        ? 'bg-rose-500/10 text-rose-400'
                        : g.isClosed
                          ? 'bg-amber-500/10 text-amber-400'
                          : 'bg-emerald-500/10 text-emerald-400'
                    }`}
                  >
                    {g.isFull ? 'Lotado' : g.isClosed ? 'Fechado (Admins)' : 'Aberto'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Meteoric Launch Scheduler */}
      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={handleCreateSchedule} className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Calendar className="h-4 w-4 text-sky-400" /> Agendar Lançamento Meteórico
          </h2>

          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as typeof actionType)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
            >
              <option value="send_message">Enviar Mensagem nos Grupos</option>
              <option value="open_group">Abrir Grupos</option>
              <option value="close_group">Fechar Grupos (Admins)</option>
            </select>
            <input
              type="datetime-local"
              required
              value={scheduledFor}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
            />
            <select
              value={recurrenceRule}
              onChange={(e) => setRecurrenceRule(e.target.value as typeof recurrenceRule)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
            >
              <option value="none">Envio único</option>
              <option value="daily">Repetir todo dia</option>
              <option value="weekdays">Seg a Sex (dias úteis)</option>
            </select>
          </div>

          {actionType === 'send_message' && (
            <>
              <select
                value={messageType}
                onChange={(e) => setMessageType(e.target.value as typeof messageType)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-700 focus:outline-none"
              >
                <option value="text">Texto</option>
                <option value="poll">Enquete (100% compatível Mobile)</option>
                <option value="ptt">Áudio (como gravado na hora)</option>
                <option value="image">Imagem com legenda</option>
              </select>

              {(messageType === 'ptt' || messageType === 'image') && (
                <input
                  type="url"
                  value={schedFileUrl}
                  onChange={(e) => setSchedFileUrl(e.target.value)}
                  placeholder="URL pública da mídia/áudio"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
                />
              )}

              <textarea
                rows={3}
                value={schedText}
                onChange={(e) => setSchedText(e.target.value)}
                placeholder="Mensagem do lançamento..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
              />

              {messageType === 'poll' && (
                <textarea
                  rows={2}
                  value={schedChoices}
                  onChange={(e) => setSchedChoices(e.target.value)}
                  placeholder="Opções da enquete (uma por linha)"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
                />
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={mentionAll}
                  onChange={(e) => setMentionAll(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-950 accent-emerald-500"
                />
                Mencionar todos (@todos) silenciosamente
              </label>
            </>
          )}

          <button
            type="submit"
            className="w-full rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-sky-400"
          >
            Agendar Ação
          </button>
        </form>

        <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
          <h2 className="text-sm font-semibold text-zinc-100">Cronograma ({campaign.scheduledActions.length})</h2>
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {campaign.scheduledActions.map((s) => (
              <div key={s.id} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-100">{s.actionType}</span>
                  <div className="flex items-center gap-1.5">
                    {s.recurrenceRule && (
                      <span className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300">
                        <Repeat className="h-2.5 w-2.5" /> {s.recurrenceRule === 'daily' ? 'Diário' : 'Dias úteis'}
                      </span>
                    )}
                    <span className="rounded border border-zinc-800 bg-[#111113] px-2 py-0.5 text-zinc-400">{s.status}</span>
                  </div>
                </div>
                <p className="mt-1 text-zinc-500">
                  {new Date(s.scheduledFor).toLocaleString('pt-BR')}
                </p>
                {s.payload?.text && <p className="mt-1 truncate text-zinc-300">{s.payload.text}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>

      {analytics && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-4 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Funil da Campanha</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <p className="text-zinc-500">Cliques no Link</p>
                <p className="mt-1 text-lg font-bold text-zinc-100">{analytics.funnel.clicks}</p>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <p className="text-zinc-500">Membros Ativos</p>
                <p className="mt-1 text-lg font-bold text-emerald-400">{analytics.funnel.activeMembers}</p>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <p className="text-zinc-500">Entradas</p>
                <p className="mt-1 text-lg font-bold text-sky-400">{analytics.funnel.joins}</p>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <p className="text-zinc-500">Saídas</p>
                <p className="mt-1 text-lg font-bold text-rose-400">{analytics.funnel.leaves}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={analytics.leavePhones.length === 0}
                onClick={() => handleSendToBroadcast(analytics.leavePhones, 'Recuperação de Saídas')}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Disparar 1x1 para Quem Saiu ({analytics.leavePhones.length})
              </button>
              <button
                type="button"
                disabled={analytics.joinPhones.length === 0}
                onClick={() => handleSendToBroadcast(analytics.joinPhones, 'Entradas nos Grupos')}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" /> Disparar 1x1 para Quem Entrou ({analytics.joinPhones.length})
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <h2 className="text-sm font-semibold text-zinc-100">Lead Scoring (Mais Engajados)</h2>
            {analytics.topLeads.length === 0 ? (
              <p className="text-xs text-zinc-500">Sem interações registradas ainda nesta campanha.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {analytics.topLeads.map((lead, idx) => (
                  <Link
                    key={lead.contactId}
                    href={`/leads/${lead.contactId}`}
                    className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs hover:border-zinc-700"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-100">
                        #{idx + 1} {lead.name || lead.phone}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">{lead.lastAction}</p>
                    </div>
                    <span className="ml-2 shrink-0 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-400">
                      {lead.score} pts
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-5">
            <h2 className="text-sm font-semibold text-zinc-100">Histórico de Entradas &amp; Saídas</h2>
            {analytics.recentActivities.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhuma atividade registrada ainda.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {analytics.recentActivities.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-200">{act.title}</p>
                      <p className="text-[11px] text-zinc-500">
                        {act.name ? `${act.name} (${act.phone})` : act.phone}
                      </p>
                    </div>
                    <span
                      className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        act.eventType === 'group_leave'
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {act.eventType === 'group_leave' ? 'Saiu' : 'Entrou'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Puxar Grupos do WhatsApp</h3>
                <p className="text-[11px] text-zinc-500">
                  Selecione os grupos da instância {campaign.instance.name} para vincular à campanha.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJids(remoteGroups.map((g) => g.groupJid))}
                className="text-xs text-emerald-400 hover:underline"
              >
                Selecionar todos
              </button>
            </div>

            <div className="my-4 max-h-72 space-y-2 overflow-y-auto pr-1">
              {loadingRemote ? (
                <p className="py-6 text-center text-xs text-zinc-400">Buscando grupos no WhatsApp...</p>
              ) : remoteGroups.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  Nenhum grupo novo encontrado no WhatsApp para importar.
                </p>
              ) : (
                remoteGroups.map((g) => {
                  const checked = selectedJids.includes(g.groupJid);
                  return (
                    <label
                      key={g.groupJid}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs hover:border-zinc-700"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedJids((prev) =>
                              checked ? prev.filter((x) => x !== g.groupJid) : [...prev, g.groupJid],
                            )
                          }
                          className="accent-emerald-500"
                        />
                        <span className="font-medium text-zinc-100">{g.name}</span>
                      </div>
                      <span className="text-[11px] text-zinc-500">{g.memberCount} membros</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || selectedJids.length === 0}
                onClick={handleConfirmImport}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {importing ? 'Importando...' : `Importar (${selectedJids.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {batchEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmBatchEdit}
            className="w-full max-w-md space-y-4 rounded-xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-zinc-100">
              Editar Todos os Grupos ({campaign.groups.length})
            </h3>
            <div>
              <label className="text-xs font-medium text-zinc-400">O que alterar em lote?</label>
              <select
                value={batchEditAction}
                onChange={(e) => setBatchEditAction(e.target.value as typeof batchEditAction)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
              >
                <option value="rename">Renomear todos (Prefixo #01, #02...)</option>
                <option value="description">Alterar Descrição de todos</option>
                <option value="photo">Alterar Foto de todos (URL)</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-400">
                {batchEditAction === 'rename'
                  ? 'Novo Prefixo'
                  : batchEditAction === 'description'
                    ? 'Nova Descrição'
                    : 'URL Pública da Nova Foto'}
              </label>
              {batchEditAction === 'description' ? (
                <textarea
                  rows={3}
                  required
                  value={batchEditValue}
                  onChange={(e) => setBatchEditValue(e.target.value)}
                  placeholder="Regras e link oficial do lançamento..."
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              ) : (
                <input
                  type="text"
                  required
                  value={batchEditValue}
                  onChange={(e) => setBatchEditValue(e.target.value)}
                  placeholder={batchEditAction === 'rename' ? 'Ex: Lançamento VIP' : 'https://...'}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                />
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBatchEditOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400"
              >
                Aplicar em Todos
              </button>
            </div>
          </form>
        </div>
      )}

      {duplicatesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Contatos Duplicados nos Grupos</h3>
                <p className="text-[11px] text-zinc-500">
                  Números presentes em mais de 1 grupo desta campanha.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicatesOpen(false)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Fechar
              </button>
            </div>
            <div className="my-4 max-h-80 space-y-2 overflow-y-auto pr-1">
              {loadingDuplicates ? (
                <p className="py-6 text-center text-xs text-zinc-400">Escaneando participantes...</p>
              ) : duplicates.length === 0 ? (
                <p className="py-6 text-center text-xs text-emerald-400">
                  Nenhum contato duplicado encontrado nos grupos!
                </p>
              ) : (
                duplicates.map((d) => (
                  <div key={d.phone} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
                    <div className="font-mono font-semibold text-zinc-100">{d.phone}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {d.groups.map((g, idx) => (
                        <div
                          key={g.groupJid}
                          className="flex items-center gap-1.5 rounded border border-zinc-800 bg-[#111113] px-2 py-1 text-[11px]"
                        >
                          <span className="text-zinc-300">{g.name}</span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDuplicate(d.phone, g.groupJid)}
                              className="text-rose-400 hover:underline"
                            >
                              Remover
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

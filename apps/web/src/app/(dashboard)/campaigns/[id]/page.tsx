'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Lock, Unlock, RefreshCw, Plus, Calendar, Users, Download, Shield } from 'lucide-react';
import { apiFetch } from '@/lib/api';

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
  status: string;
  payload: { text?: string; messageType?: string; mentionAll?: boolean };
}

interface CampaignDetail {
  id: string;
  name: string;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  welcomeMessage?: string | null;
  groups: GroupItem[];
  scheduledActions: ScheduleItem[];
}

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [prefix, setPrefix] = useState('');
  const [count, setCount] = useState(5);
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [msg, setMsg] = useState('');

  // Guardiã & Welcome
  const [antiSpam, setAntiSpam] = useState(false);
  const [welcomeMsg, setWelcomeMsg] = useState('');

  // Scheduler state
  const [actionType, setActionType] = useState<'send_message' | 'open_group' | 'close_group'>('send_message');
  const [messageType, setMessageType] = useState<'text' | 'poll' | 'ptt' | 'image'>('text');
  const [schedText, setSchedText] = useState('');
  const [schedFileUrl, setSchedFileUrl] = useState('');
  const [schedChoices, setSchedChoices] = useState('');
  const [mentionAll, setMentionAll] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');

  async function loadCampaign() {
    const res = await apiFetch<{ campaign: CampaignDetail }>(`/api/campaigns/${id}`);
    setCampaign(res.campaign);
    setAntiSpam(res.campaign.antiSpamEnabled);
    setWelcomeMsg(res.campaign.welcomeMessage || '');
    if (!prefix) setPrefix(res.campaign.name);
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

  async function handleSaveGuardia(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch(`/api/campaigns/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        antiSpamEnabled: antiSpam,
        welcomeMessage: welcomeMsg.trim() || null,
      }),
    });
    setMsg('Configurações da Guardiã e Boas-vindas salvas!');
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

  if (!campaign) return <p className="text-sm text-slate-500">Carregando campanha...</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/campaigns" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{campaign.name}</h1>
            <p className="text-xs text-slate-500">
              {campaign.groups.length} grupos • Virada: {campaign.maxMembersPerGroup} membros ou {campaign.maxClicksPerGroup} cliques
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/campaigns/${id}/export-contacts`}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <Download className="h-3.5 w-3.5" /> Exportar CSV
          </a>
          <button
            onClick={() => handleBatchAction('open')}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Unlock className="h-3.5 w-3.5" /> Abrir Todos
          </button>
          <button
            onClick={() => handleBatchAction('close')}
            className="flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-100"
          >
            <Lock className="h-3.5 w-3.5" /> Fechar Todos
          </button>
          <button
            onClick={handleSync}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sincronizar
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {/* Batch Create Groups */}
      <form onSubmit={handleBatchCreate} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Users className="h-4 w-4 text-emerald-500" /> Criar Grupos em Lote
        </h2>
        <div className="grid gap-3 md:grid-cols-5">
          <input
            type="text"
            required
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            placeholder="Prefixo (ex: VIP Abril)"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            placeholder="Qtd"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="url"
            value={photoUrl}
            onChange={(e) => setPhotoUrl(e.target.value)}
            placeholder="URL da foto (opcional)"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descrição padrão"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
          >
            <Plus className="h-4 w-4" /> Gerar Grupos
          </button>
        </div>
      </form>

      {/* Guardiã Anti-Golpe + Boas-Vindas */}
      <form onSubmit={handleSaveGuardia} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="h-4 w-4 text-emerald-500" /> Guardiã Anti-Golpe &amp; Boas-Vindas 1x1
          </h2>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={antiSpam} onChange={(e) => setAntiSpam(e.target.checked)} />
            Ativar remoção automática de links/invasores
          </label>
        </div>
        <div className="flex gap-3">
          <input
            type="text"
            value={welcomeMsg}
            onChange={(e) => setWelcomeMsg(e.target.value)}
            placeholder="Mensagem automática no privado ao entrar no grupo (ex: {Oi|Olá}! Bem-vindo ao {{grupo}})"
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
          />
          <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
            Salvar Regras
          </button>
        </div>
      </form>

      {/* Groups Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Grupo</th>
              <th className="px-4 py-3">Membros</th>
              <th className="px-4 py-3">Cliques</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {campaign.groups.map((g) => (
              <tr key={g.id}>
                <td className="px-4 py-3 font-medium text-slate-900">{g.name}</td>
                <td className="px-4 py-3 text-slate-600">
                  {g.memberCount} / {campaign.maxMembersPerGroup}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {g.clickCount} / {campaign.maxClicksPerGroup}
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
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
        <form onSubmit={handleCreateSchedule} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Calendar className="h-4 w-4 text-sky-500" /> Agendar Lançamento Meteórico
          </h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as typeof actionType)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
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
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          {actionType === 'send_message' && (
            <>
              <select
                value={messageType}
                onChange={(e) => setMessageType(e.target.value as typeof messageType)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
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
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              )}

              <textarea
                rows={3}
                value={schedText}
                onChange={(e) => setSchedText(e.target.value)}
                placeholder="Mensagem do lançamento..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />

              {messageType === 'poll' && (
                <textarea
                  rows={2}
                  value={schedChoices}
                  onChange={(e) => setSchedChoices(e.target.value)}
                  placeholder="Opções da enquete (uma por linha)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
                />
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={mentionAll}
                  onChange={(e) => setMentionAll(e.target.checked)}
                />
                Mencionar todos (@todos) silenciosamente
              </label>
            </>
          )}

          <button
            type="submit"
            className="w-full rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-600"
          >
            Agendar Ação
          </button>
        </form>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Cronograma ({campaign.scheduledActions.length})</h2>
          <div className="space-y-2">
            {campaign.scheduledActions.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{s.actionType}</span>
                  <span className="rounded bg-white px-2 py-0.5 text-slate-600 border border-slate-200">{s.status}</span>
                </div>
                <p className="mt-1 text-slate-500">
                  {new Date(s.scheduledFor).toLocaleString('pt-BR')}
                </p>
                {s.payload?.text && <p className="mt-1 truncate text-slate-700">{s.payload.text}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

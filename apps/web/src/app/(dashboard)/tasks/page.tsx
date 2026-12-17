'use client';

import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  AlertTriangle,
  MessageSquare,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface WhatsAppGroupOption {
  groupJid: string;
  name: string;
  memberCount: number;
}

interface FollowupTask {
  id: string;
  contactName: string;
  groupNameMatch: string;
  groupJid?: string;
  resolvedGroupName?: string;
  topic: string;
  alertGroupName: string;
  intervalMinutes: number;
  startHour: number;
  endHour: number;
  maxFollowups: number;
  sentCount: number;
  sentMessages: string[];
  status: 'active' | 'answered' | 'completed' | 'paused';
  nextFollowupAt: number;
  createdAt: string;
  answeredAt?: string;
  replySender?: string;
  replyText?: string;
}

interface AzaPendingGroup {
  groupJid: string;
  name: string;
  waitingMinutes: number;
  senderName: string;
  lastMessageText: string;
  urgent: boolean;
  summary: string;
  classifiedBy: 'gemini' | 'heuristic';
}

interface AzaMonitorReport {
  checkedAt: string;
  businessHours: boolean;
  instanceName: string;
  alertGroupName: string | null;
  totalAzaGroups: number;
  pendingGroups: AzaPendingGroup[];
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<FollowupTask[]>([]);
  const [groups, setGroups] = useState<WhatsAppGroupOption[]>([]);
  const [monitor, setMonitor] = useState<AzaMonitorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingMonitor, setCheckingMonitor] = useState(false);
  const [checkingTasks, setCheckingTasks] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'answered'>('all');

  // Form state
  const [selectedGroupJid, setSelectedGroupJid] = useState('');
  const [groupNameMatch, setGroupNameMatch] = useState('');
  const [contactName, setContactName] = useState('');
  const [topic, setTopic] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(150);
  const [firstFollowupMinutes, setFirstFollowupMinutes] = useState(60);
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(21);
  const [maxFollowups, setMaxFollowups] = useState(6);
  const [alertGroupName, setAlertGroupName] = useState('TESTE AUTOMACAO');

  async function loadTasksAndGroups() {
    try {
      const [tasksRes, groupsRes] = await Promise.all([
        apiFetch<{ tasks: FollowupTask[] }>('/api/followups'),
        apiFetch<{ groups: WhatsAppGroupOption[] }>('/api/followups/groups').catch(() => ({ groups: [] })),
      ]);
      setTasks(tasksRes.tasks || []);
      setGroups(groupsRes.groups || []);
    } finally {
      setLoading(false);
    }
  }

  async function loadMonitor() {
    setCheckingMonitor(true);
    try {
      const data = await apiFetch<AzaMonitorReport>('/api/aza-monitor');
      setMonitor(data);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao consultar monitor AZA');
    } finally {
      setCheckingMonitor(false);
    }
  }

  useEffect(() => {
    loadTasksAndGroups();
    loadMonitor();
  }, []);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const chosenGroup = groups.find((g) => g.groupJid === selectedGroupJid);
    const matchText = groupNameMatch.trim() || chosenGroup?.name || '';
    if (!matchText || !contactName.trim() || !topic.trim()) {
      setFeedback('Preencha o grupo, o nome do contato e o assunto da cobrança.');
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/followups', {
        method: 'POST',
        body: JSON.stringify({
          contactName: contactName.trim(),
          groupNameMatch: matchText,
          groupJid: chosenGroup?.groupJid,
          topic: topic.trim(),
          alertGroupName: alertGroupName.trim() || 'TESTE AUTOMACAO',
          intervalMinutes: Number(intervalMinutes),
          firstFollowupMinutes: Number(firstFollowupMinutes),
          startHour: Number(startHour),
          endHour: Number(endHour),
          maxFollowups: Number(maxFollowups),
        }),
      });
      setContactName('');
      setTopic('');
      setSelectedGroupJid('');
      setGroupNameMatch('');
      setFeedback('Tarefa criada! A IA já está monitorando o grupo.');
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao criar tarefa');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckNow() {
    setCheckingTasks(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ checked: number; answered: number; sent: number }>(
        '/api/followups/check',
        { method: 'POST' },
      );
      setFeedback(
        `Verificadas ${res.checked} tarefa(s): ${res.answered} respondida(s), ${res.sent} follow-up(s) enviado(s).`,
      );
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao verificar tarefas');
    } finally {
      setCheckingTasks(false);
    }
  }

  async function handleToggle(id: string) {
    await apiFetch(`/api/followups/${id}`, { method: 'PATCH' });
    await loadTasksAndGroups();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/followups/${id}`, { method: 'DELETE' });
    await loadTasksAndGroups();
  }

  async function handleNotifyAzaNow() {
    setCheckingMonitor(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ sent?: boolean; count?: number; reason?: string }>(
        '/api/aza-monitor/notify',
        { method: 'POST' },
      );
      setFeedback(
        res.sent
          ? `Alerta enviado para ${monitor?.alertGroupName || 'TESTE AUTOMACAO'} (${res.count} grupo(s)).`
          : 'Nenhum grupo AZA pendente no momento.',
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro ao enviar alerta');
    } finally {
      setCheckingMonitor(false);
    }
  }

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'active') return t.status === 'active' || t.status === 'paused';
    if (filter === 'answered') return t.status === 'answered';
    return true;
  });

  const statusBadge = (status: FollowupTask['status']) => {
    switch (status) {
      case 'active':
        return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
      case 'paused':
        return 'border-amber-500/30 bg-amber-500/10 text-amber-400';
      case 'answered':
        return 'border-sky-500/30 bg-sky-500/10 text-sky-400';
      default:
        return 'border-zinc-700 bg-zinc-800 text-zinc-400';
    }
  };

  const statusLabel = (status: FollowupTask['status']) => {
    switch (status) {
      case 'active':
        return 'Monitorando';
      case 'paused':
        return 'Pausada';
      case 'answered':
        return 'Respondida';
      default:
        return 'Concluída';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-zinc-100">
            <Bot className="h-5 w-5 text-emerald-400" />
            Tarefas &amp; Monitor IA
          </h1>
          <p className="text-xs text-zinc-400">
            Crie cobranças inteligentes em grupos (com leitura de texto e áudio via Gemini) e acompanhe o Monitor AZA.
          </p>
        </div>

        <button
          onClick={handleCheckNow}
          disabled={checkingTasks}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingTasks ? 'animate-spin' : ''}`} />
          Verificar Tarefas Agora
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Create Task Form */}
        <form
          onSubmit={handleCreateTask}
          className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Plus className="h-4 w-4 text-emerald-400" />
            Nova Tarefa de Follow-up
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400">Selecionar Grupo do WhatsApp</label>
            <select
              value={selectedGroupJid}
              onChange={(e) => {
                setSelectedGroupJid(e.target.value);
                const g = groups.find((item) => item.groupJid === e.target.value);
                if (g) setGroupNameMatch(g.name);
              }}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="">-- Escolha um grupo ou digite abaixo --</option>
              {groups.map((g) => (
                <option key={g.groupJid} value={g.groupJid}>
                  {g.name} ({g.memberCount})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400">
              Ou parte do nome do grupo
            </label>
            <input
              type="text"
              value={groupNameMatch}
              onChange={(e) => setGroupNameMatch(e.target.value)}
              placeholder="Ex: Sara Renata"
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400">Pessoa a cobrar</label>
            <input
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Ex: Sara Renata"
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400">Assunto / Objetivo</label>
            <textarea
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Ex: pagamento da conta de anúncio que está travado"
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400">1º follow-up em (min)</label>
              <input
                type="number"
                min={0}
                max={1440}
                value={firstFollowupMinutes}
                onChange={(e) => setFirstFollowupMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400">Repetir a cada (min)</label>
              <input
                type="number"
                min={15}
                max={1440}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400">Janela (hora início - fim)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={startHour}
                  onChange={(e) => setStartHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <span className="text-xs text-zinc-500">às</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={endHour}
                  onChange={(e) => setEndHour(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-100"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400">Máx. tentativas</label>
              <input
                type="number"
                min={1}
                max={20}
                value={maxFollowups}
                onChange={(e) => setMaxFollowups(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-zinc-400">Avisar quando responder no grupo</label>
            <input
              type="text"
              value={alertGroupName}
              onChange={(e) => setAlertGroupName(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Criando...' : 'Criar Tarefa IA'}
          </button>
        </form>

        {/* Right column: Tasks List + AZA Monitor */}
        <div className="space-y-6 lg:col-span-7">
          {/* Tasks */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Tarefas de Follow-up ({tasks.length})
              </h2>
              <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#09090b] p-0.5 text-[11px]">
                {(['all', 'active', 'answered'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setFilter(tab)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      filter === tab ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab === 'all' ? 'Todas' : tab === 'active' ? 'Ativas' : 'Respondidas'}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <p className="text-xs text-zinc-500">Carregando tarefas...</p>
            ) : filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                Nenhuma tarefa encontrada. Crie uma ao lado para a IA acompanhar e cobrar naturalmente.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTasks.map((task) => (
                  <div
                    key={task.id}
                    className="rounded-xl border border-zinc-800/80 bg-[#09090b] p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100">
                            {task.contactName}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusBadge(
                              task.status,
                            )}`}
                          >
                            {statusLabel(task.status)}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400">
                          Grupo: <span className="text-zinc-200">{task.resolvedGroupName || task.groupNameMatch}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1">
                        {(task.status === 'active' || task.status === 'paused') && (
                          <button
                            onClick={() => handleToggle(task.id)}
                            title={task.status === 'active' ? 'Pausar' : 'Retomar'}
                            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          >
                            {task.status === 'active' ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(task.id)}
                          title="Excluir"
                          className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-300">
                      <span className="text-zinc-500">Assunto:</span> {task.topic}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                      <span className="flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        Enviadas: {task.sentCount}/{task.maxFollowups}
                      </span>
                      {task.status === 'active' && (
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Próximo: {new Date(task.nextFollowupAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      <span>
                        Janela: {task.startHour}h–{task.endHour}h
                      </span>
                    </div>

                    {task.status === 'answered' && task.replyText && (
                      <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs text-sky-200">
                        <div className="flex items-center gap-1.5 font-medium text-sky-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Resposta de {task.replySender || task.contactName}:
                        </div>
                        <p className="mt-1 text-zinc-200">&ldquo;{task.replyText}&rdquo;</p>
                      </div>
                    )}

                    {task.sentMessages.length > 0 && (
                      <details className="text-[11px] text-zinc-400">
                        <summary className="cursor-pointer hover:text-zinc-200">
                          Ver {task.sentMessages.length} cobrança(s) enviada(s) pela IA
                        </summary>
                        <ul className="mt-1.5 space-y-1 border-l border-zinc-800 pl-3">
                          {task.sentMessages.map((m, i) => (
                            <li key={i} className="text-zinc-300">
                              {i + 1}. {m}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AZA Monitor Panel */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Monitor Automático · Grupos AZA
                </h2>
                <p className="text-[11px] text-zinc-400">
                  {monitor
                    ? `${monitor.totalAzaGroups} grupo(s) AZA ativos • ${
                        monitor.businessHours ? 'Horário comercial (40m)' : 'Fora do horário (3h / urgente na hora)'
                      }`
                    : 'Carregando status do monitor...'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadMonitor}
                  disabled={checkingMonitor}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingMonitor ? 'animate-spin' : ''}`} />
                  Atualizar
                </button>
                <button
                  onClick={handleNotifyAzaNow}
                  disabled={checkingMonitor}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Send className="h-3 w-3" />
                  Enviar Alerta Agora
                </button>
              </div>
            </div>

            {monitor && monitor.pendingGroups.length === 0 ? (
              <div className="rounded-xl border border-zinc-800/80 bg-[#09090b] p-4 text-xs text-emerald-400">
                Todos os grupos AZA estão respondidos no momento.
              </div>
            ) : (
              <div className="space-y-2">
                {monitor?.pendingGroups.map((g) => (
                  <div
                    key={g.groupJid}
                    className="rounded-xl border border-zinc-800/80 bg-[#09090b] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">{g.name}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          g.urgent
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                        }`}
                      >
                        {g.urgent && <AlertTriangle className="h-2.5 w-2.5" />}
                        {g.urgent ? 'URGENTE' : 'Pendente'} • {g.waitingMinutes} min
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      <span className="text-zinc-200">{g.senderName}:</span> {g.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

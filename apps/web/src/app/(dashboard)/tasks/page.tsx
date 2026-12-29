'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  Clock,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { AzaWhitelistManager } from '@/components/tasks/AzaWhitelistManager';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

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
  classifiedBy: 'groq' | 'heuristic';
}

interface AzaMonitorReport {
  checkedAt: string;
  businessHours: boolean;
  instanceName: string;
  alertGroupName: string | null;
  totalAzaGroups: number;
  pendingGroups: AzaPendingGroup[];
}

const CADENCE_PRESETS = [
  { id: 'intense', label: 'Ativa', desc: '~1h', interval: 60 },
  { id: 'natural', label: 'Natural', desc: '~2h30', interval: 150 },
  { id: 'light', label: 'Leve', desc: '~4h', interval: 240 },
] as const;

const START_PRESETS = [
  { label: 'Agora', minutes: 0 },
  { label: 'Em 30 min', minutes: 30 },
  { label: 'Em 1 hora', minutes: 60 },
  { label: 'Em 2 horas', minutes: 120 },
] as const;

function formatRelativeTarget(targetMs: number): string {
  const diffMin = Math.round((targetMs - Date.now()) / 60000);
  if (diffMin <= 0) return 'no próximo ciclo (~3 min)';
  if (diffMin < 60) return `em ${diffMin} min`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m > 0 ? `em ${h}h ${m}m` : `em ${h}h`;
}

export default function TasksPage() {
  const [tasks, setTasks] = useState<FollowupTask[]>([]);
  const [groups, setGroups] = useState<WhatsAppGroupOption[]>([]);
  const [monitor, setMonitor] = useState<AzaMonitorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingMonitor, setCheckingMonitor] = useState(false);
  const [checkingTasks, setCheckingTasks] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletingTask, setDeletingTask] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<'followups' | 'aza' | 'whitelist'>('followups');
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'answered'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedGroupJid, setSelectedGroupJid] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [contactName, setContactName] = useState('');
  const [topic, setTopic] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(150);
  const [firstFollowupMinutes, setFirstFollowupMinutes] = useState(60);
  const [startHour, setStartHour] = useState(8);
  const [endHour, setEndHour] = useState(21);
  const [maxFollowups, setMaxFollowups] = useState(6);
  const [alertGroupName, setAlertGroupName] = useState('');

  async function loadTasksAndGroups() {
    try {
      const [tasksRes, groupsRes] = await Promise.all([
        apiFetch<{ tasks: FollowupTask[] }>('/api/followups'),
        apiFetch<{ groups: WhatsAppGroupOption[] }>('/api/followups/groups').catch(() => ({ groups: [] })),
      ]);
      setTasks(tasksRes.tasks || []);
      setGroups(groupsRes.groups || []);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar tarefas de follow-up.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function loadMonitor() {
    setCheckingMonitor(true);
    try {
      const data = await apiFetch<AzaMonitorReport>('/api/aza-monitor');
      setMonitor(data);
      if (data.alertGroupName) {
        setAlertGroupName((prev) => prev || data.alertGroupName || '');
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao consultar monitor de grupos',
      });
    } finally {
      setCheckingMonitor(false);
    }
  }

  useEffect(() => {
    loadTasksAndGroups();
    loadMonitor();
  }, []);

  const filteredGroupOptions = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups.slice(0, 40);
    return groups.filter((g) => g.name.toLowerCase().includes(q)).slice(0, 40);
  }, [groups, groupSearch]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (taskFilter === 'active' && t.status !== 'active' && t.status !== 'paused') return false;
      if (taskFilter === 'answered' && t.status !== 'answered') return false;
      if (!q) return true;
      return (
        t.contactName.toLowerCase().includes(q) ||
        (t.resolvedGroupName || t.groupNameMatch).toLowerCase().includes(q) ||
        t.topic.toLowerCase().includes(q)
      );
    });
  }, [tasks, taskFilter, searchQuery]);

  const stats = useMemo(() => {
    const active = tasks.filter((t) => t.status === 'active').length;
    const answered = tasks.filter((t) => t.status === 'answered').length;
    const urgentAza = monitor?.pendingGroups.filter((g) => g.urgent).length ?? 0;
    return { active, answered, urgentAza };
  }, [tasks, monitor]);

  function openNewTaskModal(prefill?: { groupJid?: string; groupName?: string; contact?: string; topic?: string }) {
    setSelectedGroupJid(prefill?.groupJid || '');
    setGroupSearch(prefill?.groupName || '');
    setContactName(prefill?.contact || '');
    setTopic(prefill?.topic || '');
    setShowAdvanced(false);
    setGroupDropdownOpen(false);
    setModalOpen(true);
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const chosenGroup = groups.find((g) => g.groupJid === selectedGroupJid);
    const matchText = groupSearch.trim() || chosenGroup?.name || '';
    if (!matchText || !contactName.trim() || topic.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Selecione um grupo, preencha o contato e informe um assunto (mín. 2 caracteres).' });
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
          alertGroupName: alertGroupName.trim() || monitor?.alertGroupName || undefined,
          intervalMinutes: Math.max(15, Math.min(1440, Number(intervalMinutes) || 60)),
          firstFollowupMinutes: Math.max(0, Math.min(1440, Number(firstFollowupMinutes) || 0)),
          startHour: Math.max(0, Math.min(23, Number(startHour) || 8)),
          endHour: Math.max(1, Math.min(24, Number(endHour) || 18)),
          maxFollowups: Math.max(1, Math.min(20, Number(maxFollowups) || 3)),
        }),
      });
      setModalOpen(false);
      setFeedback({ type: 'ok', text: `Tarefa para ${contactName.trim()} criada e ativa.` });
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao criar tarefa' });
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
      setFeedback({
        type: 'ok',
        text: `Verificação concluída: ${res.checked} tarefa(s) checada(s), ${res.answered} resposta(s), ${res.sent} cobrança(s) enviada(s).`,
      });
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao verificar tarefas' });
    } finally {
      setCheckingTasks(false);
    }
  }

  async function handleToggle(id: string) {
    try {
      await apiFetch(`/api/followups/${id}`, { method: 'PATCH' });
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao alterar status da tarefa.' });
    }
  }

  function handleDelete(id: string) {
    setPendingDeleteId(id);
  }

  async function confirmDeleteTask() {
    if (!pendingDeleteId) return;
    setDeletingTask(true);
    try {
      await apiFetch(`/api/followups/${pendingDeleteId}`, { method: 'DELETE' });
      setPendingDeleteId(null);
      await loadTasksAndGroups();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao excluir tarefa.' });
    } finally {
      setDeletingTask(false);
    }
  }

  async function handleNotifyAzaNow() {
    setCheckingMonitor(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ sent?: boolean; count?: number }>('/api/aza-monitor/notify', {
        method: 'POST',
      });
      setFeedback({
        type: 'ok',
        text: res.sent
          ? `Alerta enviado para ${monitor?.alertGroupName || 'TESTE AUTOMACAO'} (${res.count} grupo(s)).`
          : 'Nenhum grupo monitorado pendente no momento.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao enviar alerta' });
    } finally {
      setCheckingMonitor(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Tarefas &amp; Monitor IA</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
              <Sparkles className="h-2.5 w-2.5" />
              Groq · Texto &amp; Áudio
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Follow-ups naturais em grupos com detecção instantânea de resposta e monitoramento de grupos.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCheckNow}
            disabled={checkingTasks}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingTasks ? 'animate-spin' : ''}`} />
            Verificar agora
          </button>
          <button
            onClick={() => openNewTaskModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 shadow-sm shadow-emerald-500/20 transition hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova Tarefa IA
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="text-current/70 hover:text-current">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Follow-ups Ativos</span>
            <Radio className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{stats.active}</div>
          <p className="mt-0.5 text-[11px] text-zinc-500">Checagem a cada 3 min</p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Respondidas</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">{stats.answered}</div>
          <p className="mt-0.5 text-[11px] text-zinc-500">Encerradas automaticamente</p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Grupos Monitorados</span>
            <Users className="h-3.5 w-3.5 text-zinc-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-100">
            {monitor ? monitor.totalAzaGroups : '—'}
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            {monitor
              ? monitor.businessHours
                ? 'Comercial · ciclo 40 min'
                : 'Fora horário · ciclo 3h'
              : 'Sincronizando...'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Pendências</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 ${stats.urgentAza > 0 ? 'text-rose-400' : 'text-amber-400'}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-zinc-100">
              {monitor ? monitor.pendingGroups.length : '—'}
            </span>
            {stats.urgentAza > 0 && (
              <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-400">
                {stats.urgentAza} urgente(s)
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Alerta em {monitor?.alertGroupName || 'grupo configurado'}
          </p>
        </div>
      </div>

      {/* Navigation Tabs + Search */}
      <div className="flex flex-col gap-3 border-b border-zinc-800/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-[#111114] p-1">
          <button
            onClick={() => setActiveTab('followups')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              activeTab === 'followups'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Follow-ups IA ({tasks.length})
          </button>
          <button
            onClick={() => setActiveTab('aza')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              activeTab === 'aza' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Monitor de Grupos
            {monitor && monitor.pendingGroups.length > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] text-amber-300">
                {monitor.pendingGroups.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('whitelist')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              activeTab === 'whitelist'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Lista Monitorada
          </button>
        </div>

        {activeTab === 'followups' ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar contato, grupo ou assunto..."
                className="w-60 rounded-lg border border-zinc-800 bg-[#111114] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
              />
            </div>
            <div className="flex items-center rounded-lg border border-zinc-800 bg-[#111114] p-0.5 text-[11px]">
              {(['all', 'active', 'answered'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setTaskFilter(tab)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    taskFilter === tab
                      ? 'bg-zinc-800 font-medium text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab === 'all' ? 'Todas' : tab === 'active' ? 'Ativas' : 'Respondidas'}
                </button>
              ))}
            </div>
          </div>
        ) : activeTab === 'aza' ? (
          <div className="flex items-center gap-2">
            <button
              onClick={loadMonitor}
              disabled={checkingMonitor}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingMonitor ? 'animate-spin' : ''}`} />
              Reescanear grupos
            </button>
            <button
              onClick={handleNotifyAzaNow}
              disabled={checkingMonitor}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar Resumo no Grupo
            </button>
          </div>
        ) : null}
      </div>

      {/* Tab Content */}
      {activeTab === 'whitelist' ? (
        <AzaWhitelistManager
          connectedGroups={groups}
          onFeedback={setFeedback}
          onChanged={() => void loadMonitor()}
        />
      ) : activeTab === 'followups' ? (
        loading ? (
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-8 text-center text-xs text-zinc-500">
            Carregando tarefas...
          </div>
        ) : filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-14 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-zinc-200">
              Nenhuma tarefa de follow-up por aqui
            </h3>
            <p className="mt-1 max-w-md text-xs text-zinc-500">
              Crie uma tarefa para a IA cobrar alguém no grupo de forma natural, parar sozinha quando
              responder e te avisar na hora no grupo de alertas configurado.
            </p>
            <button
              onClick={() => openNewTaskModal()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Criar primeira tarefa
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {filteredTasks.map((task) => {
              const progressPct =
                task.maxFollowups > 0
                  ? Math.min(100, Math.round((task.sentCount / task.maxFollowups) * 100))
                  : 0;
              return (
                <div
                  key={task.id}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 transition hover:border-zinc-700/80"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-zinc-100">
                            {task.contactName}
                          </h3>
                          {task.status === 'active' && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                              Monitorando
                            </span>
                          )}
                          {task.status === 'paused' && (
                            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                              Pausada
                            </span>
                          )}
                          {task.status === 'answered' && (
                            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-400">
                              Respondida
                            </span>
                          )}
                          {task.status === 'completed' && (
                            <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                              Limite atingido
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-zinc-400">
                          {task.resolvedGroupName || task.groupNameMatch}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {(task.status === 'active' || task.status === 'paused') && (
                          <button
                            onClick={() => handleToggle(task.id)}
                            title={task.status === 'active' ? 'Pausar tarefa' : 'Retomar tarefa'}
                            className="rounded-lg border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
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
                          title="Excluir tarefa"
                          className="rounded-lg border border-zinc-800 bg-[#09090b] p-1.5 text-zinc-400 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-zinc-800/70 bg-[#09090b] px-3 py-2 text-xs text-zinc-300">
                      {task.topic}
                    </div>

                    {task.status === 'answered' && task.replyText && (
                      <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-sky-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {task.replySender || task.contactName} respondeu
                        </div>
                        <p className="mt-1 text-zinc-200">&ldquo;{task.replyText}&rdquo;</p>
                      </div>
                    )}

                    {task.sentMessages.length > 0 && (
                      <details className="rounded-xl border border-zinc-800/60 bg-[#09090b]/60 px-3 py-2 text-[11px] text-zinc-400">
                        <summary className="cursor-pointer font-medium text-zinc-300 hover:text-zinc-100">
                          Histórico: {task.sentMessages.length} mensagem(ns) enviada(s)
                        </summary>
                        <ul className="mt-2 space-y-1.5 border-l border-zinc-800 pl-3">
                          {task.sentMessages.map((m, i) => (
                            <li key={i} className="text-zinc-300">
                              <span className="text-zinc-500">#{i + 1}</span> {m}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>

                  {/* Footer meta + progress */}
                  <div className="mt-4 space-y-2 border-t border-zinc-800/60 pt-3">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="flex items-center gap-1 tabular-nums">
                        <MessageSquare className="h-3 w-3" />
                        {task.sentCount} de {task.maxFollowups} envios
                      </span>
                      {task.status === 'active' ? (
                        <span className="flex items-center gap-1 text-zinc-300">
                          <Clock className="h-3 w-3 text-emerald-400" />
                          Próxima: {formatRelativeTarget(task.nextFollowupAt)}
                        </span>
                      ) : (
                        <span>Janela {task.startHour}h–{task.endHour}h</span>
                      )}
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          task.status === 'answered' ? 'bg-sky-400' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* AZA Monitor Tab */
        <div className="space-y-3">
          {!monitor || monitor.pendingGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800/80 bg-[#111114] px-6 py-12 text-center">
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
              <p className="mt-2.5 text-sm font-medium text-zinc-200">
                {monitor?.totalAzaGroups
                  ? `Todos os ${monitor.totalAzaGroups} grupos monitorados estão respondidos`
                  : 'Nenhum grupo monitorado pendente no momento'}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Instância: {monitor?.instanceName || '—'} • Alerta configurado para{' '}
                {monitor?.alertGroupName || 'TESTE AUTOMACAO'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {monitor.pendingGroups.map((g) => (
                <div
                  key={g.groupJid}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-800/80 bg-[#111114] p-4 space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-zinc-100">{g.name}</h3>
                        <p className="text-[11px] text-zinc-500">
                          Última msg de <span className="text-zinc-300">{g.senderName}</span>
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          g.urgent
                            ? 'border-rose-500/30 bg-rose-500/15 text-rose-400'
                            : 'border-amber-500/30 bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {g.urgent && <AlertTriangle className="h-2.5 w-2.5" />}
                        {g.urgent ? 'URGENTE' : 'Pendente'} · {g.waitingMinutes}m
                      </span>
                    </div>
                    <p className="rounded-xl border border-zinc-800/70 bg-[#09090b] p-3 text-xs text-zinc-300">
                      {g.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                      IA: {g.classifiedBy}
                    </span>
                    <button
                      onClick={() =>
                        openNewTaskModal({
                          groupJid: g.groupJid,
                          groupName: g.name,
                          contact: g.senderName,
                          topic: g.summary,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      <Plus className="h-3 w-3 text-emerald-400" />
                      Criar Follow-up
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create Task Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">Nova Tarefa de Follow-up IA</h2>
                  <p className="text-[11px] text-zinc-400">
                    Para automaticamente assim que houver resposta no grupo.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4 p-5">
              {/* Searchable Group Combobox */}
              <div className="relative space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">Grupo do WhatsApp</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={groupSearch}
                    onFocus={() => setGroupDropdownOpen(true)}
                    onChange={(e) => {
                      setGroupSearch(e.target.value);
                      setSelectedGroupJid('');
                      setGroupDropdownOpen(true);
                    }}
                    placeholder={
                      groups.length > 0
                        ? `Buscar entre ${groups.length} grupos (ex: Sara)...`
                        : 'Digite o nome ou parte do nome do grupo...'
                    }
                    className="w-full rounded-xl border border-zinc-800 bg-[#09090b] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                    required
                  />
                </div>
                {groupDropdownOpen && filteredGroupOptions.length > 0 && (
                  <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-zinc-800 bg-[#0c0c0e] p-1 shadow-xl">
                    {filteredGroupOptions.map((g) => (
                      <button
                        type="button"
                        key={g.groupJid}
                        onClick={() => {
                          setSelectedGroupJid(g.groupJid);
                          setGroupSearch(g.name);
                          setGroupDropdownOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <span className="truncate">{g.name}</span>
                        <span className="ml-2 shrink-0 text-[10px] text-zinc-500">
                          {g.memberCount} membros
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">Pessoa a cobrar</label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Ex: Sara Renata"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">O que a IA deve cobrar</label>
                <textarea
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Ex: pagamento da conta de anúncio que está travado"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                  required
                />
              </div>

              {/* Cadence Presets */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">Ritmo das cobranças</label>
                <div className="grid grid-cols-3 gap-2">
                  {CADENCE_PRESETS.map((preset) => {
                    const selected = intervalMinutes === preset.interval;
                    return (
                      <button
                        type="button"
                        key={preset.id}
                        onClick={() => setIntervalMinutes(preset.interval)}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          selected
                            ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        <div className="text-xs font-medium">{preset.label}</div>
                        <div className="text-[10px] opacity-75">{preset.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* First Follow-up Presets */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-zinc-400">1ª cobrança</label>
                <div className="grid grid-cols-4 gap-2">
                  {START_PRESETS.map((s) => (
                    <button
                      type="button"
                      key={s.minutes}
                      onClick={() => setFirstFollowupMinutes(s.minutes)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        firstFollowupMinutes === s.minutes
                          ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                          : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Collapsible Advanced */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                  />
                  Ajustes avançados (horário, limite e grupo de aviso)
                </button>

                {showAdvanced && (
                  <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-zinc-800/80 bg-[#09090b] p-3">
                    <div>
                      <label className="text-[10px] text-zinc-400">Janela (h)</label>
                      <div className="mt-1 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={startHour}
                          onChange={(e) => setStartHour(Number(e.target.value))}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2 py-1 text-xs text-zinc-100"
                        />
                        <span className="text-[10px] text-zinc-500">às</span>
                        <input
                          type="number"
                          min={1}
                          max={24}
                          value={endHour}
                          onChange={(e) => setEndHour(Number(e.target.value))}
                          className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2 py-1 text-xs text-zinc-100"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] text-zinc-400">Máx. tentativas</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={maxFollowups}
                        onChange={(e) => setMaxFollowups(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111114] px-2 py-1 text-xs text-zinc-100"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="text-[10px] text-zinc-400">Avisar quando responder no grupo</label>
                      <input
                        type="text"
                        value={alertGroupName}
                        onChange={(e) => setAlertGroupName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-xs text-zinc-100"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting ? 'Ativando...' : 'Ativar Tarefa IA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmModal
        open={Boolean(pendingDeleteId)}
        title="Excluir tarefa?"
        description="Deseja excluir esta tarefa de acompanhamento?"
        confirmLabel="Excluir"
        variant="danger"
        loading={deletingTask}
        onConfirm={() => void confirmDeleteTask()}
        onCancel={() => {
          if (!deletingTask) setPendingDeleteId(null);
        }}
      />
    </div>
  );
}

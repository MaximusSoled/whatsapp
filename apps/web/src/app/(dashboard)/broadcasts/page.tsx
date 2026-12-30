'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Play,
  Pause,
  Send,
  Users,
  Smartphone,
  Database,
  Upload,
  Search,
  Check,
  Trash2,
  MessageSquare,
  Image as ImageIcon,
  Video,
  Mic,
  FileText,
  BarChart2,
  ListChecks,
  ShieldCheck,
  Sparkles,
  FileSpreadsheet,
  Eye,
  X,
  MessageCircleReply,
} from 'lucide-react';
import { apiFetch, getApiBaseUrl } from '@/lib/api';
import { formatBroadcastStatus, formatExecutionStatus } from '@/lib/labels';
import { MediaUploadField } from '@/components/campaigns/MediaUploadField';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

type BroadcastObjective =
  | 'reativacao'
  | 'convite'
  | 'oferta'
  | 'pesquisa'
  | 'aviso'
  | 'funil'
  | 'outro';

const OBJECTIVE_LABELS: Record<BroadcastObjective, string> = {
  reativacao: 'Reativação',
  convite: 'Convite',
  oferta: 'Oferta',
  pesquisa: 'Pesquisa',
  aviso: 'Aviso',
  funil: 'Iniciar Funil',
  outro: 'Outro',
};

interface Instance {
  id: string;
  name: string;
  status: string;
}

interface ContactOption {
  phone: string;
  name?: string;
  avatarUrl?: string;
  source?: string;
  tags?: string[];
  leadScore?: number;
  leadTemperature?: 'hot' | 'warm' | 'cold';
  surveyCompleted?: boolean;
}

interface BroadcastPayloadMeta {
  type?: string;
  funnelId?: string;
  text?: string;
  objective?: BroadcastObjective;
  audienceLabel?: string;
  goalNote?: string;
}

interface Broadcast {
  id: string;
  name: string;
  status: string;
  minDelaySec: number;
  maxDelaySec: number;
  createdAt?: string;
  messagePayload?: BroadcastPayloadMeta;
  _count: { items: number };
  stats?: { sent: number; failed: number; queued: number; interacted?: number };
}

interface BroadcastDetailItem {
  id: string;
  status: string;
  errorMessage?: string | null;
  sentAt?: string | null;
  interacted?: boolean;
  lastReplyAt?: string | null;
  lastReplyPreview?: string | null;
  funnelStatus?: string | null;
  contact: {
    id: string;
    name?: string | null;
    phone: string;
    leadScore?: number;
    tags?: string[];
  };
  instance?: { id: string; name: string } | null;
}

interface BroadcastDetail extends Broadcast {
  items: BroadcastDetailItem[];
  summary?: {
    total: number;
    sent: number;
    failed: number;
    queued: number;
    interacted: number;
    notInteracted: number;
  };
}

type AudienceTab = 'whatsapp' | 'group' | 'crm' | 'manual';
type CrmFilter = 'all' | 'hot' | 'warm' | 'cold' | 'survey';
type MsgType = 'text' | 'image' | 'video' | 'ptt' | 'audio' | 'document' | 'poll' | 'menu' | 'funnel';
type DetailFilter = 'all' | 'interacted' | 'not_interacted' | 'failed' | 'queued';

const MSG_TYPES: Array<{ id: MsgType; label: string; Icon: typeof MessageSquare }> = [
  { id: 'text', label: 'Texto', Icon: MessageSquare },
  { id: 'funnel', label: 'Iniciar Funil 1x1', Icon: ListChecks },
  { id: 'image', label: 'Imagem', Icon: ImageIcon },
  { id: 'video', label: 'Vídeo', Icon: Video },
  { id: 'ptt', label: 'Áudio', Icon: Mic },
  { id: 'document', label: 'PDF / Doc', Icon: FileText },
  { id: 'poll', label: 'Enquete', Icon: BarChart2 },
  { id: 'menu', label: 'Menu', Icon: ListChecks },
];

export default function BroadcastsPage() {
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [funnels, setFunnels] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [selectedFunnelId, setSelectedFunnelId] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [selectedInstances, setSelectedInstances] = useState<string[]>([]);

  // Audience state
  const [audienceTab, setAudienceTab] = useState<AudienceTab>('whatsapp');
  const [crmFilter, setCrmFilter] = useState<CrmFilter>('all');
  const [availableContacts, setAvailableContacts] = useState<ContactOption[]>([]);
  const [selectedPhones, setSelectedPhones] = useState<Record<string, ContactOption>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [manualText, setManualText] = useState('');
  const [groups, setGroups] = useState<Array<{ groupJid: string; name: string; memberCount: number }>>([]);
  const [selectedGroupJid, setSelectedGroupJid] = useState('');

  // Message & Cadence state
  const [name, setName] = useState('');
  const [objective, setObjective] = useState<BroadcastObjective>('reativacao');
  const [goalNote, setGoalNote] = useState('');
  const [msgType, setMsgType] = useState<MsgType>('text');
  const [buttonMode, setButtonMode] = useState<'poll' | 'text_menu' | 'native_buttons'>('poll');
  const [text, setText] = useState('{Oi|Olá} {{nome}}, tudo bem? Passando para te avisar que...');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [choices, setChoices] = useState('Quero saber mais\nAgora não');
  const [minDelay, setMinDelay] = useState(20);
  const [maxDelay, setMaxDelay] = useState(50);
  const [speedPreset, setSpeedPreset] = useState<'safe' | 'balanced' | 'fast'>('safe');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [confirmLaunchOpen, setConfirmLaunchOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingBroadcast, setDeletingBroadcast] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<BroadcastDetail | null>(null);
  const [detailFilter, setDetailFilter] = useState<DetailFilter>('all');
  const prefilledRef = useRef(false);
  const didAutoLoadContactsRef = useRef(false);

  async function loadData() {
    const [bRes, iRes, fRes] = await Promise.all([
      apiFetch<{ broadcasts: Broadcast[] }>('/api/broadcasts'),
      apiFetch<{ instances: Instance[] }>('/api/instances'),
      apiFetch<{ funnels: Array<{ id: string; name: string; active: boolean }> }>('/api/funnels').catch(() => ({ funnels: [] })),
    ]);
    setBroadcasts(bRes.broadcasts);
    setInstances(iRes.instances);
    setFunnels(fRes.funnels || []);
    if (!selectedFunnelId && fRes.funnels?.[0]) {
      setSelectedFunnelId(fRes.funnels[0].id);
    }
    if (selectedInstances.length === 0) {
      const connected = iRes.instances.find((i) => i.status === 'connected') || iRes.instances[0];
      if (connected) setSelectedInstances([connected.id]);
    }
  }

  useEffect(() => {
    loadData().catch(() => {});
    try {
      const raw = sessionStorage.getItem('broadcast_prefill');
      if (raw) {
        sessionStorage.removeItem('broadcast_prefill');
        const parsed = JSON.parse(raw) as { name?: string; phones?: string[] };
        if (parsed.name) setName(parsed.name);
        if (Array.isArray(parsed.phones) && parsed.phones.length > 0) {
          prefilledRef.current = true;
          const preMap: Record<string, ContactOption> = {};
          for (const p of parsed.phones) {
            const clean = p.replace(/\D/g, '');
            if (clean) preMap[clean] = { phone: clean, source: 'Campanha' };
          }
          setSelectedPhones(preMap);
          setAvailableContacts(Object.values(preMap));
          setInfoMsg(`${parsed.phones.length} contato(s) carregado(s) da campanha!`);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Poll running broadcasts every 6s
  useEffect(() => {
    const hasRunning = broadcasts.some((b) => b.status === 'running');
    if (!hasRunning) return;
    const t = setInterval(() => {
      loadData().catch(() => {});
    }, 6000);
    return () => clearInterval(t);
  }, [broadcasts]);

  const activeInstanceId = selectedInstances[0] || instances[0]?.id;

  useEffect(() => {
    if (
      !activeInstanceId ||
      audienceTab !== 'whatsapp' ||
      prefilledRef.current ||
      didAutoLoadContactsRef.current ||
      availableContacts.length > 0
    ) {
      return;
    }
    didAutoLoadContactsRef.current = true;
    void loadWhatsappContacts();
  }, [activeInstanceId, audienceTab, availableContacts.length]);

  async function loadWhatsappContacts() {
    if (!activeInstanceId) return;
    setLoadingAudience(true);
    setError('');
    try {
      const res = await apiFetch<{ contacts: Array<{ phone: string; name?: string; avatarUrl?: string }> }>(
        `/api/instances/${activeInstanceId}/contacts`,
      );
      setAvailableContacts(
        res.contacts.map((c) => ({
          phone: c.phone,
          name: c.name,
          avatarUrl: c.avatarUrl,
          source: 'WhatsApp',
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar contatos do WhatsApp');
    } finally {
      setLoadingAudience(false);
    }
  }

  async function loadCrmLeads() {
    setLoadingAudience(true);
    setError('');
    try {
      const res = await apiFetch<{
        leads: Array<{
          phone: string;
          name?: string | null;
          tags?: string[];
          leadScore?: number;
          customFields?: Record<string, unknown> | null;
        }>;
      }>('/api/leads?limit=1000');
      setAvailableContacts(
        res.leads.map((l) => {
          const tags = l.tags || [];
          const rawTemp = l.customFields?.leadTemperature;
          const leadTemperature: 'hot' | 'warm' | 'cold' | undefined =
            rawTemp === 'hot' || tags.includes('lead-quente')
              ? 'hot'
              : rawTemp === 'warm' || tags.includes('lead-morno')
                ? 'warm'
                : rawTemp === 'cold' || tags.includes('lead-frio')
                  ? 'cold'
                  : undefined;
          return {
            phone: l.phone,
            name: l.name || undefined,
            tags,
            leadScore: typeof l.leadScore === 'number' ? l.leadScore : 0,
            leadTemperature,
            surveyCompleted: tags.includes('respondeu-pesquisa'),
            source: 'CRM',
          };
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar leads do CRM');
    } finally {
      setLoadingAudience(false);
    }
  }

  async function loadGroupsList() {
    if (!activeInstanceId) return;
    setLoadingAudience(true);
    setError('');
    try {
      const res = await apiFetch<{ groups: Array<{ groupJid: string; name: string; memberCount: number }> }>(
        `/api/instances/${activeInstanceId}/groups`,
      );
      setGroups(res.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar grupos');
    } finally {
      setLoadingAudience(false);
    }
  }

  async function loadGroupParticipants(groupJid: string) {
    if (!activeInstanceId || !groupJid) return;
    setSelectedGroupJid(groupJid);
    setLoadingAudience(true);
    setError('');
    try {
      const res = await apiFetch<{ phones: string[] }>(
        `/api/instances/${activeInstanceId}/groups/${encodeURIComponent(groupJid)}/participants`,
      );
      setAvailableContacts(res.phones.map((p) => ({ phone: p, source: 'Grupo' })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar membros do grupo');
    } finally {
      setLoadingAudience(false);
    }
  }

  function handleTabChange(tab: AudienceTab) {
    setAudienceTab(tab);
    if (tab === 'whatsapp') loadWhatsappContacts();
    if (tab === 'crm') loadCrmLeads();
    if (tab === 'group') loadGroupsList();
  }

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableContacts.filter((c) => {
      if (audienceTab === 'crm' && crmFilter !== 'all') {
        if (crmFilter === 'survey' && !c.surveyCompleted) return false;
        if (crmFilter === 'hot' && c.leadTemperature !== 'hot') return false;
        if (crmFilter === 'warm' && c.leadTemperature !== 'warm') return false;
        if (crmFilter === 'cold' && c.leadTemperature !== 'cold') return false;
      }
      if (!q) return true;
      return (
        c.phone.includes(q) ||
        (c.name || '').toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [availableContacts, searchQuery, audienceTab, crmFilter]);

  function toggleContact(c: ContactOption) {
    setSelectedPhones((prev) => {
      const next = { ...prev };
      if (next[c.phone]) delete next[c.phone];
      else next[c.phone] = c;
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedPhones((prev) => {
      const next = { ...prev };
      for (const c of filteredContacts) next[c.phone] = c;
      return next;
    });
  }

  function clearSelection() {
    setSelectedPhones({});
  }

  function handleImportManual() {
    const lines = manualText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const next = { ...selectedPhones };
    let count = 0;
    for (const line of lines) {
      const [rawP, rawN] = line.split(/[,;\t]/).map((s) => s.trim());
      const clean = (rawP || '').replace(/\D/g, '');
      if (clean.length >= 10) {
        next[clean] = { phone: clean, name: rawN || undefined, source: 'Manual' };
        count++;
      }
    }
    setSelectedPhones(next);
    setInfoMsg(`${count} contato(s) adicionado(s) à seleção.`);
  }

  async function handleFileUpload(file: File) {
    setUploading(true);
    setError('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64: base64,
        }),
      });
      setFileUrl(res.url);
      setFileName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao subir arquivo');
    } finally {
      setUploading(false);
    }
  }

  function applySpeedPreset(preset: 'safe' | 'balanced' | 'fast') {
    setSpeedPreset(preset);
    if (preset === 'safe') {
      setMinDelay(25);
      setMaxDelay(60);
    } else if (preset === 'balanced') {
      setMinDelay(15);
      setMaxDelay(35);
    } else {
      setMinDelay(6);
      setMaxDelay(15);
    }
  }

  async function handleCreate(
    e: React.FormEvent | null,
    autoStart = false,
    confirmedImmediate = false,
  ) {
    e?.preventDefault();
    setError('');
    setInfoMsg('');

    const contacts = Object.values(selectedPhones);
    if (contacts.length === 0) {
      setError('Selecione pelo menos 1 contato na lista acima antes de disparar.');
      return;
    }
    if (selectedInstances.length === 0) {
      setError('Selecione pelo menos 1 chip conectado.');
      return;
    }

    if (msgType === 'funnel' && !selectedFunnelId) {
      setError('Selecione um funil para disparar.');
      return;
    }

    if (autoStart && !scheduledFor && !confirmedImmediate) {
      setConfirmLaunchOpen(true);
      return;
    }

    const audienceLabel = (() => {
      if (audienceTab === 'group') {
        const g = groups.find((x) => x.groupJid === selectedGroupJid);
        return g ? `Grupo · ${g.name}` : 'Grupo WhatsApp';
      }
      if (audienceTab === 'crm') {
        const crmMap: Record<CrmFilter, string> = {
          all: 'Todos',
          hot: 'Quentes',
          warm: 'Mornos',
          cold: 'Frios',
          survey: 'Responderam Pesquisa',
        };
        return `CRM · ${crmMap[crmFilter]}`;
      }
      if (audienceTab === 'manual') return 'Lista Manual / CSV';
      return 'Agenda WhatsApp';
    })();

    setSubmitting(true);
    try {
      const res = await apiFetch<{ broadcast: Broadcast }>('/api/broadcasts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || `Disparo 1x1 (${new Date().toLocaleDateString('pt-BR')})`,
          minDelaySec: Number(minDelay),
          maxDelaySec: Number(maxDelay),
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
          instanceIds: selectedInstances,
          contacts: contacts.map((c) => ({ phone: c.phone, name: c.name })),
          messagePayload: {
            type: msgType,
            funnelId: msgType === 'funnel' ? selectedFunnelId : undefined,
            text,
            fileUrl: fileUrl || undefined,
            fileName: fileName || undefined,
            choices: choices ? choices.split('\n').map((s) => s.trim()).filter(Boolean) : undefined,
            buttonMode,
            objective: msgType === 'funnel' ? 'funil' : objective,
            audienceLabel,
            goalNote: goalNote.trim() || undefined,
          },
        }),
      });

      if (autoStart) {
        const startRes = await apiFetch<{ status: string; scheduledDelayMs: number }>(
          `/api/broadcasts/${res.broadcast.id}/start`,
          {
            method: 'POST',
            body: JSON.stringify({}),
          },
        );
        const isScheduled = startRes.status === 'scheduled' || Boolean(scheduledFor);
        setInfoMsg(
          isScheduled
            ? `Disparo "${res.broadcast.name}" agendado para ${contacts.length} contatos!`
            : `Disparo "${res.broadcast.name}" iniciado para ${contacts.length} contatos!`,
        );
      } else {
        setInfoMsg(`Disparo salvo na fila com ${contacts.length} contatos.`);
      }

      setName('');
      setGoalNote('');
      setSelectedPhones({});
      setConfirmLaunchOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar disparo');
    } finally {
      setSubmitting(false);
    }
  }

  async function openBroadcastDetail(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailFilter('all');
    setDetailData(null);
    try {
      const res = await apiFetch<{ broadcast: BroadcastDetail }>(`/api/broadcasts/${id}`);
      setDetailData(res.broadcast);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar detalhes do disparo.');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  function retargetFromDetail(mode: 'interacted' | 'not_interacted') {
    if (!detailData) return;
    const filtered = detailData.items.filter((it) =>
      mode === 'interacted' ? Boolean(it.interacted) : it.status === 'sent' && !it.interacted,
    );
    if (filtered.length === 0) return;

    const preMap: Record<string, ContactOption> = {};
    for (const it of filtered) {
      const clean = it.contact.phone.replace(/\D/g, '');
      if (!clean) continue;
      preMap[clean] = {
        phone: clean,
        name: it.contact.name || undefined,
        source: mode === 'interacted' ? 'Interagiu' : 'Não interagiu',
      };
    }
    setSelectedPhones(preMap);
    setAvailableContacts(Object.values(preMap));
    setName(
      `${mode === 'interacted' ? 'Follow-up (Interagiram)' : 'Reativação (Sem resposta)'} — ${detailData.name}`.slice(
        0,
        95,
      ),
    );
    setObjective(mode === 'interacted' ? 'oferta' : 'reativacao');
    setDetailOpen(false);
    setInfoMsg(
      `${Object.keys(preMap).length} contato(s) carregado(s) do disparo "${detailData.name}".`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleAction(id: string, action: 'start' | 'pause') {
    setError('');
    try {
      await apiFetch(`/api/broadcasts/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar disparo.');
    }
  }

  function handleDeleteBroadcast(id: string, broadcastName: string) {
    setDeleteTarget({ id, name: broadcastName });
  }

  async function confirmDeleteBroadcast() {
    if (!deleteTarget) return;
    setDeletingBroadcast(true);
    setError('');
    try {
      await apiFetch(`/api/broadcasts/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir disparo.');
    } finally {
      setDeletingBroadcast(false);
    }
  }

  const selectedList = Object.values(selectedPhones);
  const previewText = text
    .replace(/\{([^|}]+)\|[^}]+\}/g, '$1')
    .replace(/\{\{nome\}\}/gi, 'Maria Silva')
    .replace(/\{\{primeiro_nome\}\}/gi, 'Maria');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Disparador 1x1 Profissional
          </h1>
          <p className="text-xs text-zinc-500">
            Selecione contatos do seu WhatsApp, grupos ou CRM, personalize com variáveis e visualize no celular antes de disparar.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          Ritmo de envio ativo ({minDelay}–{maxDelay}s)
        </div>
      </div>

      {/* Main 2-Column SaaS Workspace */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left Builder (8 cols) */}
        <form
          onSubmit={(e) => handleCreate(e, true)}
          className="min-w-0 space-y-5 xl:col-span-8"
        >
          {/* Card 1: Campanha & Chips */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                1. Configuração &amp; Chips de Envio
              </span>
              <span className="text-[11px] text-zinc-500">
                {selectedInstances.length} {selectedInstances.length === 1 ? 'chip selecionado' : 'chips selecionados'}
              </span>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Nome da Campanha 1x1
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Recuperação Lançamento — Dia D"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-100 outline-none transition focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Objetivo do Disparo
                </label>
                <ObsidianSelect
                  ariaLabel="Objetivo do Disparo"
                  value={msgType === 'funnel' ? 'funil' : objective}
                  disabled={msgType === 'funnel'}
                  onChange={(v) => setObjective(v as BroadcastObjective)}
                  options={(Object.keys(OBJECTIVE_LABELS) as BroadcastObjective[]).map((k) => ({
                    value: k,
                    label: OBJECTIVE_LABELS[k],
                  }))}
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Observação / Meta (opcional — ajuda a identificar depois no histórico)
                </label>
                <input
                  type="text"
                  value={goalNote}
                  onChange={(e) => setGoalNote(e.target.value)}
                  placeholder="Ex: Reativar leads quentes que responderam pesquisa e não compraram"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2 text-xs text-zinc-100 outline-none transition focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Chips para alternância de envio
                </label>
                <div className="flex flex-wrap gap-2">
                  {instances.length === 0 ? (
                    <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-400">
                      <span>Nenhum WhatsApp conectado neste cliente.</span>
                      <Link
                        href="/instances"
                        className="font-medium text-emerald-400 hover:text-emerald-300"
                      >
                        Conectar WhatsApp →
                      </Link>
                    </div>
                  ) : instances.map((i) => {
                    const active = selectedInstances.includes(i.id);
                    return (
                      <button
                        type="button"
                        key={i.id}
                        onClick={() =>
                          setSelectedInstances((prev) =>
                            active ? prev.filter((x) => x !== i.id) : [...prev, i.id],
                          )
                        }
                        className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                          active
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            i.status === 'connected' ? 'bg-emerald-400' : 'bg-zinc-600'
                          }`}
                        />
                        {i.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Seletor de Audiência (Tabela Interativa) */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  2. Selecionar Destinatários
                </span>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                  {selectedList.length} {selectedList.length === 1 ? 'selecionado' : 'selecionados'}
                </span>
              </div>

              {selectedList.length > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-[11px] text-zinc-500 hover:text-rose-400"
                >
                  Limpar seleção
                </button>
              )}
            </div>

            {/* Source Tabs */}
            <div className="mb-4 flex flex-wrap gap-1.5 rounded-xl border border-zinc-800 bg-[#09090b] p-1">
              {(
                [
                  { id: 'whatsapp', label: 'Contatos do WhatsApp', Icon: Smartphone },
                  { id: 'group', label: 'Membros de Grupo', Icon: Users },
                  { id: 'crm', label: 'Leads do CRM', Icon: Database },
                  { id: 'manual', label: 'Colar / CSV', Icon: FileSpreadsheet },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleTabChange(id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition ${
                    audienceTab === id
                      ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {audienceTab === 'group' && (
              <div className="mb-3">
                <ObsidianSelect
                  ariaLabel="Grupo do WhatsApp"
                  value={selectedGroupJid}
                  onChange={(v) => loadGroupParticipants(v)}
                  placeholder="Escolha um grupo do seu WhatsApp para listar os membros..."
                  emptyText="Nenhum grupo encontrado"
                  options={groups.map((g) => ({
                    value: g.groupJid,
                    label: `${g.name} (${g.memberCount} membros)`,
                  }))}
                />
              </div>
            )}

            {audienceTab === 'manual' ? (
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder={'Cole uma lista (numero,nome):\n5511999999999,Maria\n5521988888888,João'}
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleImportManual}
                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                >
                  Adicionar à Seleção
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {audienceTab === 'crm' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'hot', label: 'Quentes' },
                        { id: 'warm', label: 'Mornos' },
                        { id: 'cold', label: 'Frios' },
                        { id: 'survey', label: 'Responderam Pesquisa' },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setCrmFilter(pill.id)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                          crmFilter === pill.id
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar por nome, telefone ou etiqueta..."
                      className="w-full rounded-xl border border-zinc-800 bg-[#09090b] py-2 pl-9 pr-3 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTabChange(audienceTab)}
                    disabled={loadingAudience}
                    className="rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    {loadingAudience ? 'Buscando...' : 'Atualizar Lista'}
                  </button>
                  {filteredContacts.length > 0 && (
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
                    >
                      Selecionar Todos ({filteredContacts.length})
                    </button>
                  )}
                </div>

                {/* Interactive Contacts List */}
                <div className="max-h-56 divide-y divide-zinc-800/60 overflow-y-auto rounded-xl border border-zinc-800 bg-[#09090b]">
                  {loadingAudience ? (
                    <p className="py-8 text-center text-xs text-zinc-500">
                      Carregando contatos do WhatsApp...
                    </p>
                  ) : filteredContacts.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-xs text-zinc-500">
                        Clique em &quot;Atualizar Lista&quot; para puxar os contatos.
                      </p>
                    </div>
                  ) : (
                    filteredContacts.slice(0, 200).map((c) => {
                      const isSelected = Boolean(selectedPhones[c.phone]);
                      const initials = (c.name || c.phone).slice(0, 2).toUpperCase();
                      return (
                        <button
                          key={c.phone}
                          type="button"
                          onClick={() => toggleContact(c)}
                          className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left transition ${
                            isSelected ? 'bg-emerald-500/10' : 'hover:bg-zinc-900/80'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                                isSelected
                                  ? 'border-emerald-500 bg-emerald-500 text-zinc-950'
                                  : 'border-zinc-700 bg-zinc-900'
                              }`}
                            >
                              {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                            </div>
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-800 text-[10px] font-semibold text-zinc-300">
                              {c.avatarUrl ? (
                                <img
                                  src={c.avatarUrl}
                                  alt={c.name || c.phone}
                                  className="h-full w-full object-cover"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                initials
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-zinc-100">
                                {c.name || c.phone}
                              </p>
                              <p className="font-mono text-[11px] text-zinc-500">{c.phone}</p>
                            </div>
                          </div>
                          {c.source && (
                            <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400">
                              {c.source}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                  {filteredContacts.length > 200 && (
                    <div className="px-3.5 py-2 text-center text-[11px] text-zinc-500">
                      Exibindo os primeiros 200 de {filteredContacts.length} contatos (use &quot;Selecionar Todos&quot; ou a busca para filtrar).
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Mensagem & Ritmo de envio */}
          <div className="rounded-2xl border border-zinc-800/80 bg-[#111113] p-5 shadow-sm">
            <span className="mb-3 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              3. Mensagem &amp; Velocidade de Envio
            </span>

            {/* Visual Message Type Pills */}
            <div className="mb-4 flex flex-wrap gap-1.5">
              {MSG_TYPES.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMsgType(id)}
                  className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    msgType === id
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {msgType === 'funnel' && (
              <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
                <label className="text-xs font-medium text-emerald-300">
                  Qual Funil 1x1 iniciar para cada contato?
                </label>
                <div className="mt-1.5">
                  <ObsidianSelect
                    ariaLabel="Funil 1x1"
                    value={selectedFunnelId}
                    onChange={setSelectedFunnelId}
                    placeholder="Selecione um fluxo..."
                    emptyText="Nenhum fluxo disponível"
                    options={funnels.map((f) => ({
                      value: f.id,
                      label: `${f.active ? "● " : "○ "}${f.name}`,
                    }))}
                  />
                </div>
                <p className="mt-1 text-[10px] text-zinc-500">
                  O fluxo será iniciado individualmente para cada lead selecionado respeitando o ritmo de envio.
                </p>
              </div>
            )}

            {['image', 'video', 'audio', 'ptt', 'document'].includes(msgType) && (
              <div className="mb-3">
                <MediaUploadField
                  kind={(msgType === 'audio' ? 'ptt' : msgType) as 'image' | 'video' | 'ptt' | 'document'}
                  value={fileUrl}
                  fileName={fileName}
                  onChange={(url, nextName) => {
                    setFileUrl(url);
                    setFileName(nextName || '');
                  }}
                />
              </div>
            )}

            {msgType !== 'funnel' && (
              <>
                {/* Variable Quick Pills */}
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-zinc-500">Inserir:</span>
                  <button
                    type="button"
                    onClick={() => setText((t) => `${t} {{nome}}`)}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-emerald-500/40"
                  >
                    + &#123;&#123;nome&#125;&#125;
                  </button>
                  <button
                    type="button"
                    onClick={() => setText((t) => `${t} {{primeiro_nome}}`)}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-emerald-500/40"
                  >
                    + &#123;&#123;primeiro_nome&#125;&#125;
                  </button>
                  <button
                    type="button"
                    onClick={() => setText((t) => `${t} {Oi|Olá|Tudo bem?}`)}
                    title="Alterna automaticamente entre Oi / Olá / Tudo bem? para evitar bloqueio"
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-emerald-500/40"
                  >
                    <Sparkles className="h-3 w-3 text-amber-400" /> + Variar saudação
                  </button>
                </div>

                <textarea
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="{Oi|Olá} {{nome}}, tudo bem?"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-xs leading-relaxed text-zinc-100 outline-none focus:border-emerald-500"
                />
              </>
            )}

            {(msgType === 'menu' || msgType === 'poll') && (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <textarea
                  rows={2}
                  value={choices}
                  onChange={(e) => setChoices(e.target.value)}
                  placeholder="Opções (uma por linha)"
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
                />
                <ObsidianSelect
                  ariaLabel="Formato das opções"
                  value={buttonMode}
                  onChange={(v) => setButtonMode(v as typeof buttonMode)}
                  options={[
                    { value: "poll", label: "Enquete (iOS e Android)" },
                    { value: "text_menu", label: "Menu Numerado 1/2/3" },
                    { value: "native_buttons", label: "Botões Nativos" },
                  ]}
                />
              </div>
            )}

            {/* Speed Presets */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-zinc-400">Cadência:</span>
                {(
                  [
                    { id: 'safe', label: 'Seguro (25–60s)' },
                    { id: 'balanced', label: 'Moderado (15–35s)' },
                    { id: 'fast', label: 'Rápido (6–15s)' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applySpeedPreset(p.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      speedPreset === p.id
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-800 bg-[#09090b] text-zinc-400'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                <label className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                  <span>Agendar envio (opcional):</span>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    title="Agendar disparo para depois (opcional)"
                    className="rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-200 outline-none focus:border-emerald-500"
                  />
                </label>
                {selectedList.length > 0 && (
                  <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300">
                    Tempo estimado: ~
                    {Math.max(
                      1,
                      Math.ceil(
                        ((selectedList.length * ((minDelay + maxDelay) / 2)) /
                          Math.max(1, selectedInstances.length)) /
                          60,
                      ),
                    )}{' '}
                    min
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={(e) => handleCreate(e, false)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                >
                  Salvar Rascunho
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-500/10 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting
                    ? 'Iniciando...'
                    : scheduledFor
                      ? `Agendar (${selectedList.length})`
                      : `Disparar Agora (${selectedList.length})`}
                </button>
              </div>
            </div>

            {infoMsg && (
              <p className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                {infoMsg}
              </p>
            )}
            {error && (
              <p className="mt-3 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {error}
              </p>
            )}
          </div>
        </form>

        {/* Right Column: Live WhatsApp Phone Mockup (4 cols) */}
        <div className="xl:col-span-4">
          <div className="sticky top-6 rounded-2xl border border-zinc-800/80 bg-[#111113] p-4">
            <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Pré-visualização no WhatsApp
            </p>
            <div className="mx-auto max-w-[300px] overflow-hidden rounded-[28px] border-[5px] border-zinc-800 bg-[#0b141a] shadow-2xl">
              {/* WhatsApp Header */}
              <div className="flex items-center gap-2.5 bg-[#202c33] px-3.5 py-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/20 text-xs font-bold text-emerald-400">
                  Z
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-100">Maria Silva</p>
                  <p className="text-[10px] text-emerald-400">online</p>
                </div>
              </div>

              {/* Chat Area */}
              <div className="min-h-[340px] space-y-2.5 p-3.5">
                <div className="mx-auto w-fit rounded-md bg-[#182229] px-2.5 py-0.5 text-[10px] text-zinc-400">
                  Hoje
                </div>

                {/* Outgoing Bubble */}
                <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-none bg-[#005c4b] p-2.5 text-[12px] leading-relaxed text-zinc-100 shadow">
                  {msgType === 'funnel' ? (
                    <div className="space-y-1.5 rounded-lg bg-black/25 p-2.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                        <ListChecks className="h-3.5 w-3.5" />
                        Funil 1x1 Iniciado
                      </div>
                      <p className="text-[11px] font-medium text-zinc-100">
                        {funnels.find((f) => f.id === selectedFunnelId)?.name || 'Selecione um funil'}
                      </p>
                      <p className="text-[10px] text-emerald-200/70">
                        As mensagens do fluxo serão disparadas automaticamente no ritmo de envio.
                      </p>
                    </div>
                  ) : (
                    <>
                      {msgType === 'image' && (
                        <div className="mb-2 flex h-28 items-center justify-center overflow-hidden rounded-lg bg-black/30">
                          {fileUrl ? (
                            <img
                              src={fileUrl.startsWith('http') ? fileUrl : `${getApiBaseUrl()}${fileUrl}`}
                              alt="Preview"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="h-6 w-6 text-emerald-300/60" />
                          )}
                        </div>
                      )}
                      {msgType === 'video' && (
                        <div className="mb-2 flex h-28 flex-col items-center justify-center gap-1.5 rounded-lg bg-black/35 px-2 text-center">
                          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/25 text-emerald-200">
                            <Play className="ml-0.5 h-4 w-4" />
                          </div>
                          <span className="max-w-full truncate text-[10px] text-emerald-100/80">
                            {fileName || 'video.mp4'}
                          </span>
                        </div>
                      )}
                      {msgType === 'ptt' && (
                        <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-black/20 px-2.5 py-2">
                          <Mic className="h-4 w-4 shrink-0 text-emerald-300" />
                          <span className="truncate text-[10px] text-emerald-100">
                            {fileUrl ? (fileName || 'Áudio de voz pronto para envio') : 'Grave ou anexe um áudio'}
                          </span>
                        </div>
                      )}
                      {msgType === 'document' && (
                        <div className="mb-2 flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-2 text-[11px]">
                          <FileText className="h-4 w-4 text-rose-300" />
                          <span className="truncate">{fileName || 'documento.pdf'}</span>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">{previewText || 'Sua mensagem...'}</p>

                      {(msgType === 'poll' || msgType === 'menu') && choices.trim() && (
                        <div className="mt-2 space-y-1 border-t border-white/10 pt-2">
                          {choices
                            .split('\n')
                            .map((c) => c.trim())
                            .filter(Boolean)
                            .map((c, idx) => (
                              <div
                                key={idx}
                                className="rounded-md bg-black/20 px-2.5 py-1 text-[11px] text-emerald-200"
                              >
                                {msgType === 'poll' ? `○ ${c}` : `${idx + 1}. ${c}`}
                              </div>
                            ))}
                        </div>
                      )}
                    </>
                  )}

                  <div className="mt-1 text-right text-[9.5px] text-emerald-200/70">
                    15:42 ✓✓
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Broadcast History with Real Progress Bars */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-200">
          Histórico de Disparos ({broadcasts.length})
        </h2>
        {broadcasts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111113] p-10 text-center">
            <Send className="mx-auto h-7 w-7 text-zinc-600" />
            <p className="mt-2.5 text-sm font-medium text-zinc-200">
              Nenhum disparo criado ainda
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Escolha seus destinatários acima, escreva a mensagem ou selecione um Funil 1x1 e dispare com ritmo de envio.
            </p>
          </div>
        ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {broadcasts.map((b) => {
            const total = b._count.items || 0;
            const sent = b.stats?.sent || 0;
            const failed = b.stats?.failed || 0;
            const queued = b.stats?.queued || 0;
            const interacted = b.stats?.interacted || 0;
            const pct = total > 0 ? Math.round(((sent + failed) / total) * 100) : 0;
            const replyRate = sent > 0 ? Math.round((interacted / sent) * 100) : 0;
            const meta = b.messagePayload || {};
            const objLabel = meta.objective ? OBJECTIVE_LABELS[meta.objective] : undefined;
            const linkedFunnel = meta.funnelId
              ? funnels.find((f) => f.id === meta.funnelId)?.name
              : undefined;

            return (
              <div
                key={b.id}
                className="space-y-3 rounded-2xl border border-zinc-800/80 bg-[#111113] p-4 transition hover:border-zinc-700"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <h3 className="truncate text-sm font-semibold text-zinc-100">{b.name}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {objLabel && (
                        <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                          {objLabel}
                        </span>
                      )}
                      {meta.audienceLabel && (
                        <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300">
                          {meta.audienceLabel}
                        </span>
                      )}
                      {linkedFunnel && (
                        <span className="max-w-[180px] truncate rounded-md border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-300">
                          Funil: {linkedFunnel}
                        </span>
                      )}
                    </div>
                    {meta.goalNote && (
                      <p className="line-clamp-1 text-[11px] text-zinc-400">{meta.goalNote}</p>
                    )}
                    <p className="text-[11px] text-zinc-500">
                      {total} contatos · Delay {b.minDelaySec}–{b.maxDelaySec}s
                      {b.createdAt
                        ? ` · ${new Date(b.createdAt).toLocaleDateString('pt-BR')}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        b.status === 'running'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : b.status === 'scheduled'
                            ? 'bg-amber-500/15 text-amber-400'
                            : b.status === 'completed'
                              ? 'bg-sky-500/15 text-sky-400'
                              : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {formatBroadcastStatus(b.status)}
                    </span>
                    <button
                      onClick={() => void openBroadcastDetail(b.id)}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
                      title="Ver detalhes e interações"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    {b.status !== 'running' && b.status !== 'completed' && (
                      <button
                        onClick={() => handleAction(b.id, 'start')}
                        className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-400 hover:bg-emerald-500/25"
                        title="Iniciar"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {b.status === 'running' && (
                      <button
                        onClick={() => handleAction(b.id, 'pause')}
                        className="rounded-lg bg-amber-500/15 p-1.5 text-amber-400 hover:bg-amber-500/25"
                        title="Pausar"
                      >
                        <Pause className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => handleDeleteBroadcast(b.id, b.name)}
                      className="rounded-lg bg-rose-500/10 p-1.5 text-rose-400 hover:bg-rose-500/20"
                      title="Excluir"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Progress & Interaction Stats */}
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span>{sent} enviados · {failed} falhas · {queued} fila</span>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                        <MessageCircleReply className="h-3 w-3" />
                        {interacted} interagiram ({replyRate}%)
                      </span>
                      <span className="font-mono text-zinc-300">{pct}%</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Broadcast Detail Modal */}
      {detailOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-zinc-100">
                  {detailData?.name || 'Carregando detalhes...'}
                </h3>
                {detailData?.messagePayload && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {detailData.messagePayload.objective && (
                      <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
                        {OBJECTIVE_LABELS[detailData.messagePayload.objective]}
                      </span>
                    )}
                    {detailData.messagePayload.audienceLabel && (
                      <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10.5px] text-zinc-300">
                        {detailData.messagePayload.audienceLabel}
                      </span>
                    )}
                    {detailData.messagePayload.goalNote && (
                      <span className="text-xs text-zinc-400">
                        · {detailData.messagePayload.goalNote}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading ? (
              <p className="py-12 text-center text-xs text-zinc-400">
                Carregando destinatários e interações...
              </p>
            ) : detailData ? (
              <div className="mt-4 space-y-4">
                {/* Summary KPIs */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {[
                    { label: 'Total', value: detailData.summary?.total || 0, cls: 'text-zinc-100' },
                    { label: 'Enviados', value: detailData.summary?.sent || 0, cls: 'text-sky-300' },
                    {
                      label: 'Interagiram',
                      value: `${detailData.summary?.interacted || 0} (${
                        detailData.summary?.sent
                          ? Math.round(
                              ((detailData.summary?.interacted || 0) / detailData.summary.sent) *
                                100,
                            )
                          : 0
                      }%)`,
                      cls: 'text-emerald-400',
                    },
                    {
                      label: 'Sem resposta',
                      value: detailData.summary?.notInteracted || 0,
                      cls: 'text-amber-300',
                    },
                    { label: 'Falhas', value: detailData.summary?.failed || 0, cls: 'text-rose-400' },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-xl border border-zinc-800 bg-[#09090b] p-3"
                    >
                      <p className="text-[10.5px] text-zinc-500">{kpi.label}</p>
                      <p className={`mt-1 text-base font-semibold tabular-nums ${kpi.cls}`}>
                        {kpi.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Filters + Retarget Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'interacted', label: 'Interagiram' },
                        { id: 'not_interacted', label: 'Não interagiram' },
                        { id: 'failed', label: 'Falhas' },
                        { id: 'queued', label: 'Na fila' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDetailFilter(f.id)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                          detailFilter === f.id
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={(detailData.summary?.notInteracted || 0) === 0}
                      onClick={() => retargetFromDetail('not_interacted')}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
                    >
                      Reativar sem resposta ({detailData.summary?.notInteracted || 0})
                    </button>
                    <button
                      type="button"
                      disabled={(detailData.summary?.interacted || 0) === 0}
                      onClick={() => retargetFromDetail('interacted')}
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                    >
                      Novo disparo p/ quem interagiu ({detailData.summary?.interacted || 0})
                    </button>
                  </div>
                </div>

                {/* Recipient Table */}
                <div className="max-h-[45vh] overflow-auto rounded-xl border border-zinc-800">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#09090b] text-[10.5px] uppercase tracking-wider text-zinc-500">
                      <tr>
                        <th className="px-3 py-2.5">Lead</th>
                        <th className="px-3 py-2.5">Chip</th>
                        <th className="px-3 py-2.5">Entrega</th>
                        <th className="px-3 py-2.5">Interação</th>
                        {detailData.messagePayload?.type === 'funnel' && (
                          <th className="px-3 py-2.5">Funil</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/80">
                      {detailData.items
                        .filter((it) => {
                          if (detailFilter === 'interacted') return Boolean(it.interacted);
                          if (detailFilter === 'not_interacted')
                            return it.status === 'sent' && !it.interacted;
                          if (detailFilter === 'failed') return it.status === 'failed';
                          if (detailFilter === 'queued') return it.status === 'queued';
                          return true;
                        })
                        .map((it) => (
                          <tr key={it.id} className="hover:bg-zinc-900/50">
                            <td className="px-3 py-2.5">
                              <Link
                                href={`/leads/${it.contact.id}`}
                                className="font-medium text-zinc-100 hover:text-emerald-400"
                              >
                                {it.contact.name || it.contact.phone}
                              </Link>
                              <p className="font-mono text-[10.5px] text-zinc-500">
                                {it.contact.phone}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 text-zinc-400">
                              {it.instance?.name || '—'}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  it.status === 'sent'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : it.status === 'failed'
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {it.status === 'sent'
                                  ? 'Enviado'
                                  : it.status === 'failed'
                                    ? 'Falhou'
                                    : 'Na fila'}
                              </span>
                              {it.errorMessage && (
                                <p className="mt-0.5 max-w-[180px] truncate text-[10px] text-rose-400">
                                  {it.errorMessage}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {it.interacted ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                    <MessageCircleReply className="h-3 w-3" /> Respondeu
                                  </span>
                                  {it.lastReplyAt && (
                                    <p className="mt-0.5 text-[10px] text-zinc-500">
                                      {new Date(it.lastReplyAt).toLocaleString('pt-BR')}
                                    </p>
                                  )}
                                </div>
                              ) : it.status === 'sent' ? (
                                <span className="text-[11px] text-zinc-500">Sem resposta</span>
                              ) : (
                                <span className="text-[11px] text-zinc-600">—</span>
                              )}
                            </td>
                            {detailData.messagePayload?.type === 'funnel' && (
                              <td className="px-3 py-2.5 text-[11px] text-zinc-300">
                                {it.funnelStatus ? formatExecutionStatus(it.funnelStatus) : '—'}
                              </td>
                            )}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmLaunchOpen}
        title="Iniciar disparo imediato?"
        description={`Você está prestes a iniciar o envio imediato para ${Object.keys(selectedPhones).length} contato(s) usando ${selectedInstances.length} chip(s).` }
        confirmLabel="Disparar agora"
        variant="warning"
        loading={submitting}
        onConfirm={() => void handleCreate(null, true, true)}
        onCancel={() => setConfirmLaunchOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Excluir disparo "${deleteTarget?.name || ''}"?`}
        description="O histórico e a fila deste disparo serão removidos permanentemente."
        confirmLabel="Excluir disparo"
        loading={deletingBroadcast}
        onConfirm={() => void confirmDeleteBroadcast()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

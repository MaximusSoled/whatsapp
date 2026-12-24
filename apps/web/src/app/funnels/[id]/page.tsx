'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  MarkerType,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Save,
  Play,
  Plus,
  Trash2,
  Send,
  Folder,
  LayoutGrid,
  MessageSquare,
  Clock,
  Hourglass,
  GitBranch,
  Shuffle,
  ListChecks,
  Tag,
  Link2,
  Globe,
  Upload,
  Image as ImageIcon,
  Video,
  FileText,
  Mic,
  X,
  Users,
  Activity,
  Pause,
  Square,
  Copy,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  FunnelNodeCard,
  type ContentStepItem,
  type CustomNodeData,
} from '@/components/funnels/FunnelNodeCard';

const nodeTypes = { custom: FunnelNodeCard };

function resolvePreviewSpintax(text: string): string {
  return text
    .replace(/\{\{nome\}\}/gi, 'Mariana')
    .replace(/\{\{primeiro_nome\}\}/gi, 'Mariana')
    .replace(/\{\{produto\}\}/gi, 'Curso VIP')
    .replace(/\{\{pix_copia_cola\}\}/gi, '00020126580014BR.GOV.BCB.PIX...')
    .replace(/\{([^{}]+\|[^{}]+)\}/g, (_m, group: string) => group.split('|')[0] ?? '');
}

export default function FunnelEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [name, setName] = useState('Carregando...');
  const [folder, setFolder] = useState('Geral');
  const [triggerType, setTriggerType] = useState('keyword');
  const [triggerKey, setTriggerKey] = useState('');
  const [priority, setPriority] = useState(100);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [instanceId, setInstanceId] = useState<string | null>(null);
  const [webhookToken, setWebhookToken] = useState<string>('');
  const [productFilter, setProductFilter] = useState<string>('');
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [instances, setInstances] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [remoteGroups, setRemoteGroups] = useState<
    Array<{ groupJid: string; name: string; memberCount: number }>
  >([]);
  const [active, setActive] = useState(true);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CustomNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [rightTab, setRightTab] = useState<'inspector' | 'simulator'>('inspector');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<Node<CustomNodeData>, Edge> | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    flowX: number;
    flowY: number;
    nodeId?: string;
  } | null>(null);
  const [uploadingStepId, setUploadingStepId] = useState<string | null>(null);
  const [recordingStepId, setRecordingStepId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const [execModalOpen, setExecModalOpen] = useState(false);
  const [loadingExecs, setLoadingExecs] = useState(false);
  const [executions, setExecutions] = useState<
    Array<{
      id: string;
      status: string;
      updatedAt: string;
      contact: { id: string; name?: string | null; phone: string };
    }>
  >([]);
  const [simMessages, setSimMessages] = useState<Array<{ from: 'bot' | 'user'; text: string }>>([]);
  const [simNodeId, setSimNodeId] = useState<string | null>(null);
  const [simInput, setSimInput] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    apiFetch<{
      funnel: {
        id: string;
        name: string;
        folder: string;
        triggerType: string;
        triggerKey?: string;
        priority?: number;
        campaignId?: string | null;
        instanceId?: string | null;
        webhookToken?: string | null;
        productFilter?: string | null;
        active: boolean;
        nodes: Array<{
          id: string;
          type: CustomNodeData['nodeType'];
          label?: string;
          position: { x: number; y: number };
          data: Record<string, unknown>;
        }>;
        edges: Array<{
          id: string;
          sourceNodeId: string;
          targetNodeId: string;
          sourceHandle?: string | null;
        }>;
      };
    }>(`/api/funnels/${id}`).then((res) => {
      setName(res.funnel.name);
      setFolder(res.funnel.folder || 'Geral');
      setTriggerType(res.funnel.triggerType);
      setTriggerKey(res.funnel.triggerKey || '');
      setPriority(res.funnel.priority ?? 100);
      setCampaignId(res.funnel.campaignId || null);
      setInstanceId(res.funnel.instanceId || null);
      setWebhookToken(res.funnel.webhookToken || '');
      setProductFilter(res.funnel.productFilter || '');
      setActive(res.funnel.active);
      const loadedNodes = res.funnel.nodes.map((n, idx) => ({
        id: n.id,
        type: 'custom' as const,
        position: n.position?.x === 250 ? { x: 60 + idx * 340, y: 120 } : n.position,
        data: {
          nodeType: n.type,
          label: n.label || n.type,
          ...n.data,
          ...(n.type === 'start'
            ? {
                triggerType: res.funnel.triggerType,
                triggerKey: res.funnel.triggerKey || '',
                campaignId: res.funnel.campaignId || undefined,
              }
            : {}),
        },
      }));
      setNodes(loadedNodes);
      setEdges(
        res.funnel.edges.map((e) => ({
          id: e.id,
          source: e.sourceNodeId,
          target: e.targetNodeId,
          sourceHandle: e.sourceHandle || undefined,
          type: 'default',
          style: { stroke: '#71717a', strokeWidth: 2 },
        })),
      );
      if (loadedNodes[1]) setSelectedNodeId(loadedNodes[1].id);
    });

    apiFetch<{ campaigns: Array<{ id: string; name: string }> }>('/api/campaigns')
      .then((res) => setCampaigns(res.campaigns || []))
      .catch(() => {});

    apiFetch<{ instances: Array<{ id: string; name: string; status: string }> }>('/api/instances')
      .then((res) => {
        setInstances(res.instances || []);
        const connected =
          res.instances.find((inst) => inst.status === 'connected') || res.instances[0];
        if (!connected) return;
        return apiFetch<{
          groups: Array<{ groupJid: string; name: string; memberCount: number }>;
        }>(`/api/instances/${connected.id}/groups`).then((gRes) => {
          setRemoteGroups(gRes.groups || []);
        });
      })
      .catch(() => {});
  }, [id, setNodes, setEdges]);

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) =>
        addEdge({ ...params, animated: true, style: { stroke: '#10b981', strokeWidth: 2 } }, eds),
      ),
    [setEdges],
  );

  function addBlock(
    nodeType: CustomNodeData['nodeType'],
    atPos?: { x: number; y: number },
  ) {
    const nid = `n_${Date.now().toString(36)}`;
    const defaults: Record<CustomNodeData['nodeType'], Partial<CustomNodeData>> = {
      start: { label: 'Início' },
      content: {
        label: 'Enviar mensagem',
        items: [{ id: `i_${Date.now()}`, kind: 'text', text: '{Oi|Olá} {{nome}}! Tudo bem?' }],
      },
      message: { label: 'Mensagem', text: '{Oi|Olá} {{nome}}!' },
      audio: { label: 'Áudio PTT', fileUrl: '' },
      menu: { label: 'Botões', text: 'Escolha uma opção:', choices: ['Sim, quero!', 'Tenho dúvida'] },
      delay: { label: 'Atraso Inteligente', seconds: 300, windowStartHour: 8, windowEndHour: 21 },
      wait_reply: { label: 'Aguardar Resposta', timeoutSeconds: 7200 },
      condition: { label: 'Condição', expectedReply: 'sim' },
      randomizer: { label: 'Teste A/B', splitPercent: 50 },
      tag: { label: 'Aplicar Tag', tag: 'lead-quente' },
      subfunnel: { label: 'Chamar Funil', targetFunnelId: '' },
      webhook: { label: 'Enviar Webhook', webhookUrl: '' },
      group_action: {
        label: 'Ação de Grupo (Meteórico)',
        groupAction: 'send_message',
        text: '🔥 Atenção pessoal! Últimas vagas liberadas agora:',
        mentionAll: true,
      },
    };

    const anchorNode = !atPos
      ? nodes.find((n) => n.id === selectedNodeId) || nodes[nodes.length - 1]
      : undefined;
    const pos =
      atPos ||
      (anchorNode
        ? { x: anchorNode.position.x + 340, y: anchorNode.position.y }
        : { x: 80 + nodes.length * 320, y: 140 });

    setNodes((nds) => [
      ...nds,
      {
        id: nid,
        type: 'custom',
        position: pos,
        data: { nodeType, label: defaults[nodeType].label || nodeType, ...defaults[nodeType] },
      },
    ]);
    if (anchorNode) {
      setEdges((eds) =>
        addEdge(
          {
            id: `e_${anchorNode.id}_${nid}`,
            source: anchorNode.id,
            target: nid,
            sourceHandle: null,
          },
          eds,
        ),
      );
    }
    setSelectedNodeId(nid);
    setRightTab('inspector');
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  function updateSelectedData(key: string, value: unknown) {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, [key]: value } } : n)),
    );
  }

  function addContentStep(kind: ContentStepItem['kind']) {
    if (!selectedNode) return;
    const currentItems = Array.isArray(selectedNode.data.items) ? selectedNode.data.items : [];
    const newItem: ContentStepItem = {
      id: `step_${Date.now().toString(36)}`,
      kind,
      ...(kind === 'text' ? { text: 'Nova mensagem...' } : {}),
      ...(kind === 'delay' ? { seconds: 3 } : {}),
      ...(kind === 'ptt' || kind === 'image' || kind === 'video' || kind === 'file'
        ? { fileUrl: '', fileName: '' }
        : {}),
    };
    updateSelectedData('items', [...currentItems, newItem]);
  }

  async function handleStepFileUpload(stepId: string, file: File) {
    setUploadingStepId(stepId);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });

      const uploaded = await apiFetch<{ url: string; filename: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          dataBase64,
        }),
      });

      updateContentStep(stepId, {
        fileUrl: uploaded.url,
        fileName: uploaded.filename,
      });
      setFeedback('Anexo enviado!');
      setTimeout(() => setFeedback(''), 2000);
    } catch {
      setFeedback('Erro ao anexar arquivo');
      setTimeout(() => setFeedback(''), 2500);
    } finally {
      setUploadingStepId(null);
    }
  }

  function updateContentStep(stepId: string, patch: Partial<ContentStepItem>) {
    if (!selectedNode) return;
    const currentItems = Array.isArray(selectedNode.data.items) ? selectedNode.data.items : [];
    updateSelectedData(
      'items',
      currentItems.map((it) => (it.id === stepId ? { ...it, ...patch } : it)),
    );
  }

  function removeContentStep(stepId: string) {
    if (!selectedNode) return;
    const currentItems = Array.isArray(selectedNode.data.items) ? selectedNode.data.items : [];
    updateSelectedData(
      'items',
      currentItems.filter((it) => it.id !== stepId),
    );
  }

  function deleteSelectedNode() {
    if (!selectedNodeId || selectedNode?.data.nodeType === 'start') return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId));
    setSelectedNodeId(null);
  }

  async function handleSave() {
    await apiFetch(`/api/funnels/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        name,
        folder,
        triggerType,
        triggerKey: triggerKey || undefined,
        priority: Number(priority) || 100,
        campaignId: campaignId || null,
        instanceId: instanceId || null,
        productFilter: productFilter.trim() || null,
        active,
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.data.nodeType,
          label: n.data.label,
          position: n.position,
          data: n.data,
        })),
        edges: edges.map((e) => ({
          sourceNodeId: e.source,
          targetNodeId: e.target,
          sourceHandle: e.sourceHandle ?? null,
        })),
      }),
    });
    setFeedback('Salvo!');
    setTimeout(() => setFeedback(''), 2000);
  }

  async function loadExecutions() {
    setExecModalOpen(true);
    setLoadingExecs(true);
    try {
      const res = await apiFetch<{ executions: typeof executions }>(`/api/funnels/${id}/executions`);
      setExecutions(res.executions || []);
    } finally {
      setLoadingExecs(false);
    }
  }

  async function handleExecutionAction(execId: string, action: 'pause' | 'resume' | 'cancel') {
    await apiFetch(`/api/funnels/${id}/executions/${execId}/${action}`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await loadExecutions();
  }

  async function toggleRecordAudio(stepId: string) {
    if (recordingStepId === stepId && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingStepId(null);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/ogg; codecs=opus' });
        setUploadingStepId(stepId);
        try {
          const dataBase64 = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.onerror = reject;
            r.readAsDataURL(blob);
          });
          const res = await apiFetch<{ url: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({
              filename: `gravacao-${Date.now()}.ogg`,
              mimeType: 'audio/ogg',
              dataBase64,
            }),
          });
          const fullUrl = res.url.startsWith('http')
            ? res.url
            : `${window.location.origin}${res.url}`;
          updateContentStep(stepId, { fileUrl: fullUrl, fileName: 'Áudio gravado na hora.ogg' });
        } finally {
          setUploadingStepId(null);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingStepId(stepId);
    } catch {
      setFeedback('Permita o microfone no navegador para gravar PTT.');
      setTimeout(() => setFeedback(''), 3000);
    }
  }

  function autoOrganizeNodes() {
    const start = nodes.find((n) => n.data.nodeType === 'start') || nodes[0];
    if (!start) return;

    const levels = new Map<string, number>();
    const queue: Array<{ id: string; level: number }> = [{ id: start.id, level: 0 }];
    const visited = new Set<string>();

    while (queue.length > 0) {
      const item = queue.shift()!;
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      levels.set(item.id, Math.max(levels.get(item.id) || 0, item.level));

      const outgoing = edges.filter((e) => e.source === item.id);
      for (const edge of outgoing) {
        if (!visited.has(edge.target)) {
          queue.push({ id: edge.target, level: item.level + 1 });
        }
      }
    }

    // Assign any disconnected nodes
    let maxLevel = 0;
    levels.forEach((lvl) => {
      if (lvl > maxLevel) maxLevel = lvl;
    });
    for (const n of nodes) {
      if (!levels.has(n.id)) {
        levels.set(n.id, maxLevel + 1);
      }
    }

    const rowCountByLevel = new Map<number, number>();
    setNodes((nds) =>
      nds.map((n) => {
        const lvl = levels.get(n.id) || 0;
        const row = rowCountByLevel.get(lvl) || 0;
        rowCountByLevel.set(lvl, row + 1);
        return {
          ...n,
          position: { x: 60 + lvl * 360, y: 80 + row * 240 },
        };
      }),
    );
    setFeedback('Fluxo organizado!');
    setTimeout(() => setFeedback(''), 1800);
  }

  function startSimulator() {
    setInspectorOpen(true);
    setRightTab('simulator');
    setSimMessages([]);
    const start = nodes.find((n) => n.data.nodeType === 'start') || nodes[0];
    if (start) advanceSimulator(start.id, []);
  }

  function advanceSimulator(
    nodeId: string,
    history: Array<{ from: 'bot' | 'user'; text: string }>,
    reply?: string,
    depth = 0,
  ) {
    if (depth >= 40) {
      setSimMessages([...history, { from: 'bot', text: '⚠️ Loop detectado no fluxo (limite de 40 passos atingido).' }]);
      setSimNodeId(null);
      return;
    }
    const current = nodes.find((n) => n.id === nodeId);
    if (!current) {
      setSimMessages([...history, { from: 'bot', text: '✅ Fim do fluxo.' }]);
      setSimNodeId(null);
      return;
    }

    const nextHistory = [...history];
    if (current.data.nodeType === 'content' && Array.isArray(current.data.items)) {
      for (const item of current.data.items) {
        if (item.kind === 'text') {
          nextHistory.push({ from: 'bot', text: resolvePreviewSpintax(item.text || '') });
        } else if (item.kind === 'ptt') {
          nextHistory.push({ from: 'bot', text: '🎙️ [Áudio gravado na hora]' });
        } else if (item.kind === 'image') {
          nextHistory.push({ from: 'bot', text: `🖼️ [Imagem${item.text ? `: ${resolvePreviewSpintax(item.text)}` : ''}]` });
        } else if (item.kind === 'video') {
          nextHistory.push({ from: 'bot', text: '🎬 [Vídeo]' });
        } else if (item.kind === 'file') {
          nextHistory.push({ from: 'bot', text: `📎 [Arquivo: ${item.fileName || 'documento'}]` });
        } else if (item.kind === 'delay') {
          nextHistory.push({ from: 'bot', text: `✍️ [Digitando ${item.seconds || 3}s...]` });
        }
      }
      const choices = Array.isArray(current.data.choices) ? current.data.choices.filter(Boolean) : [];
      if (choices.length > 0) {
        nextHistory.push({ from: 'bot', text: `📊 Opções: ${choices.join(' | ')}` });
      }
      if (current.data.waitForReply || choices.length > 0) {
        setSimMessages(nextHistory);
        setSimNodeId(current.id);
        return;
      }
    } else if (current.data.nodeType === 'message') {
      nextHistory.push({ from: 'bot', text: resolvePreviewSpintax(String(current.data.text || '')) });
      if (current.data.waitForReply) {
        setSimMessages(nextHistory);
        setSimNodeId(current.id);
        return;
      }
    } else if (current.data.nodeType === 'audio') {
      nextHistory.push({ from: 'bot', text: '🎙️ [Áudio PTT gravado na hora]' });
    } else if (current.data.nodeType === 'delay') {
      nextHistory.push({ from: 'bot', text: `⏳ [Espera de ${current.data.seconds || 60}s]` });
    } else if (current.data.nodeType === 'wait_reply') {
      nextHistory.push({ from: 'bot', text: '⏳ [Aguardando resposta do lead...]' });
      setSimMessages(nextHistory);
      setSimNodeId(current.id);
      return;
    } else if (current.data.nodeType === 'tag') {
      const actions = Array.isArray(current.data.actions) ? current.data.actions : [];
      nextHistory.push({
        from: 'bot',
        text:
          actions.length > 0
            ? `⚡ [${actions.length} ação(ões) silenciosa(s) executada(s)]`
            : `🏷️ [Tag aplicada: #${current.data.tag || 'lead'}]`,
      });
    } else if (current.data.nodeType === 'group_action') {
      const act = current.data.groupAction || 'send_message';
      const label =
        act === 'open_group'
          ? 'Abrir todos os grupos'
          : act === 'close_group'
            ? 'Fechar todos os grupos'
            : `Enviar nos grupos: "${resolvePreviewSpintax(String(current.data.text || ''))}"`;
      nextHistory.push({ from: 'bot', text: `👥 [Ação de Grupo: ${label}]` });
    } else if (current.data.nodeType === 'webhook') {
      nextHistory.push({ from: 'bot', text: `🌐 [POST Webhook: ${current.data.webhookUrl || 'URL'}]` });
    } else if (current.data.nodeType === 'subfunnel') {
      nextHistory.push({ from: 'bot', text: '🔗 [Redirecionando para outro fluxo]' });
    } else if (current.data.nodeType === 'menu') {
      const choices = Array.isArray(current.data.choices) ? current.data.choices.join(' / ') : '';
      nextHistory.push({
        from: 'bot',
        text: `${resolvePreviewSpintax(String(current.data.text || ''))}\n[Opções: ${choices}]`,
      });
      setSimMessages(nextHistory);
      setSimNodeId(current.id);
      return;
    }

    const outgoing = edges.filter((e) => e.source === current.id);
    if (outgoing.length === 0) {
      setSimMessages([...nextHistory, { from: 'bot', text: '✅ Fim do fluxo.' }]);
      setSimNodeId(null);
      return;
    }

    let nextEdge = outgoing[0];
    if (current.data.nodeType === 'condition' && reply !== undefined) {
      const expected = String(current.data.expectedReply || '').toLowerCase();
      const matched = reply.toLowerCase().includes(expected);
      nextEdge = outgoing.find((e) => e.sourceHandle === (matched ? 'true' : 'false')) || outgoing[0];
    }

    advanceSimulator(nextEdge.target, nextHistory, reply, depth + 1);
  }

  function sendSimReply(e: React.FormEvent) {
    e.preventDefault();
    if (!simInput.trim() || !simNodeId) return;
    const reply = simInput.trim();
    const updatedHistory = [...simMessages, { from: 'user' as const, text: reply }];
    setSimInput('');
    const current = nodes.find((n) => n.id === simNodeId);
    const outgoing = edges.filter((ed) => ed.source === simNodeId);
    if (outgoing.length === 0) {
      setSimMessages([...updatedHistory, { from: 'bot', text: '✅ Fim do fluxo.' }]);
      setSimNodeId(null);
      return;
    }
    let nextEdge = outgoing[0];
    if (current && Array.isArray(current.data.choices) && current.data.choices.length > 0) {
      const idx = current.data.choices.findIndex(
        (c) => String(c).trim().toLowerCase() === reply.toLowerCase(),
      );
      if (idx >= 0) {
        nextEdge = outgoing.find((ed) => ed.sourceHandle === `choice_${idx}`) || outgoing[0];
      }
    } else {
      nextEdge = outgoing.find((ed) => ed.sourceHandle === 'replied') || outgoing[0];
    }
    advanceSimulator(nextEdge.target, updatedHistory, reply);
  }

  return (
    <div className="flex h-screen flex-col bg-[#09090b] text-zinc-100">
      {/* Dark Minimalist Topbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#0c0c0e] px-5 py-2.5">
        <div className="flex items-center gap-3">
          <Link
            href="/funnels"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Automações
          </Link>
          <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
            <Folder className="h-3 w-3" /> {folder}
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-zinc-100 hover:border-zinc-800 focus:border-emerald-500 focus:bg-zinc-900 focus:outline-none"
          />
          <select
            value={triggerType}
            onChange={(e) => {
              const val = e.target.value;
              setTriggerType(val);
              setNodes((nds) =>
                nds.map((n) =>
                  n.data.nodeType === 'start'
                    ? { ...n, data: { ...n.data, triggerType: val, triggerKey } }
                    : n,
                ),
              );
            }}
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 outline-none"
          >
            <option value="keyword">🔑 Gatilho: Palavra-chave no PV</option>
            <option value="welcome">👋 Gatilho: Boas-vindas (1º contato)</option>
            <option value="media_fallback">🖼️ Gatilho: Padrão para Mídia</option>
            <option value="default_fallback">🛡️ Gatilho: Resposta Padrão (Fallback)</option>
            <option value="group_join">👥 Gatilho: Entrou no Grupo</option>
            <option value="group_leave">🚪 Gatilho: Saiu do Grupo</option>
            <option value="checkout_pix">💸 Gatilho: PIX Pendente</option>
            <option value="checkout_abandoned">🛒 Gatilho: Carrinho Abandonado</option>
            <option value="checkout_approved">✅ Gatilho: Compra Aprovada</option>
            <option value="manual">🚀 Gatilho: Manual / Disparo</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {feedback && <span className="text-xs font-medium text-emerald-400">{feedback}</span>}
          <button
            onClick={autoOrganizeNodes}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            title="Auto-organizar nós"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-zinc-400" /> Organizar
          </button>
          <button
            onClick={() => setActive(!active)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
              active
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            {active ? '● Ativo' : '○ Pausado'}
          </button>
          <button
            onClick={loadExecutions}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Activity className="h-3.5 w-3.5 text-emerald-400" /> Ao Vivo
          </button>
          <button
            onClick={startSimulator}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Play className="h-3.5 w-3.5 text-sky-400" /> Testar
          </button>
          <button
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Save className="h-3.5 w-3.5" /> Salvar
          </button>
        </div>
      </header>

      {/* Workspace — BotConversa / DevZapp Full-Canvas Architecture */}
      <div className="relative flex flex-1 min-h-0">
        {/* Full-Width Dark Canvas */}
        <div className="dark relative flex-1 bg-[#09090b]">
          {/* Floating + Add Block Button & Menu (Top-Right, BotConversa style) */}
          <div className="absolute right-4 top-4 z-30">
            <button
              type="button"
              onClick={() => setShowAddMenu((v) => !v)}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-[0_8px_24px_rgba(16,185,129,0.35)] transition hover:scale-105 hover:bg-emerald-400"
              title="Adicionar bloco"
            >
              <Plus className={`h-5 w-5 transition-transform ${showAddMenu ? 'rotate-45' : ''}`} />
            </button>

            {showAddMenu && (
              <div className="mt-2 w-60 rounded-2xl border border-white/[0.1] bg-[#141417]/95 p-2 shadow-[0_20px_50px_rgba(0,0,0,0.8)] backdrop-blur-xl">
                <p className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
                  Adicionar Bloco
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('content');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <MessageSquare className="h-4 w-4 text-emerald-400" />
                    Enviar mensagem
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('menu');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <ListChecks className="h-4 w-4 text-sky-400" />
                    Botões / Enquete
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('group_action');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Users className="h-4 w-4 text-emerald-400" />
                    Ação de Grupo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('tag');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Tag className="h-4 w-4 text-teal-400" />
                    Ação (Tag / Campo / Pausar)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('condition');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <GitBranch className="h-4 w-4 text-indigo-400" />
                    Condição
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('randomizer');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Shuffle className="h-4 w-4 text-fuchsia-400" />
                    Randomizador (A/B)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('delay');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Clock className="h-4 w-4 text-amber-400" />
                    Atraso Inteligente
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('wait_reply');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Hourglass className="h-4 w-4 text-orange-400" />
                    Capturar Resposta
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('webhook');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Globe className="h-4 w-4 text-pink-400" />
                    Integração Webhook
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addBlock('subfunnel');
                      setShowAddMenu(false);
                      setInspectorOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-zinc-100 transition hover:bg-white/[0.07]"
                  >
                    <Link2 className="h-4 w-4 text-cyan-400" />
                    Conexão de Fluxo
                  </button>
                </div>
              </div>
            )}
          </div>

          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            proOptions={{ hideAttribution: true }}
            defaultEdgeOptions={{
              type: 'default',
              style: { stroke: '#52525b', strokeWidth: 2.2 },
              markerEnd: { type: MarkerType.ArrowClosed, color: '#71717a', width: 18, height: 18 },
            }}
            onInit={setRfInstance}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onPaneClick={() => {
              setInspectorOpen(false);
              setShowAddMenu(false);
              setContextMenu(null);
            }}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setRightTab('inspector');
              setInspectorOpen(true);
              setShowAddMenu(false);
              setContextMenu(null);
            }}
            onNodeContextMenu={(e, node) => {
              e.preventDefault();
              setShowAddMenu(false);
              setContextMenu({
                x: e.clientX,
                y: e.clientY,
                flowX: node.position.x,
                flowY: node.position.y,
                nodeId: node.id,
              });
            }}
            onPaneContextMenu={(e) => {
              e.preventDefault();
              setShowAddMenu(false);
              const flowPos = rfInstance
                ? rfInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY })
                : { x: 250, y: 150 };
              setContextMenu({
                x: e.clientX,
                y: e.clientY,
                flowX: flowPos.x,
                flowY: flowPos.y,
              });
            }}
            fitView
            fitViewOptions={{ maxZoom: 0.95, padding: 0.22 }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="#2e2e38" />
            <MiniMap
              nodeColor="#27272a"
              maskColor="rgba(17, 17, 19, 0.78)"
              style={{
                backgroundColor: '#18181b',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 12,
              }}
            />
            <Controls
              style={{
                backgroundColor: '#18181b',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 10,
              }}
            />
          </ReactFlow>

          {/* Right-Click Context Menu (Card or Canvas) */}
          {contextMenu && (
            <div
              style={{ left: contextMenu.x, top: contextMenu.y }}
              className="fixed z-50 w-56 rounded-2xl border border-white/[0.12] bg-[#141417]/95 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)] backdrop-blur-xl"
            >
              {contextMenu.nodeId ? (
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(contextMenu.nodeId!);
                      setRightTab('inspector');
                      setInspectorOpen(true);
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08]"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-400" /> Editar Bloco
                  </button>
                  {nodes.find((n) => n.id === contextMenu.nodeId)?.data.nodeType !== 'start' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const target = nodes.find((n) => n.id === contextMenu.nodeId);
                          if (target) {
                            const copyId = `n_${Date.now().toString(36)}`;
                            setNodes((nds) => [
                              ...nds,
                              {
                                ...target,
                                id: copyId,
                                position: {
                                  x: target.position.x + 40,
                                  y: target.position.y + 40,
                                },
                                data: { ...target.data, label: `${target.data.label} (cópia)` },
                              },
                            ]);
                          }
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
                      >
                        <Plus className="h-3.5 w-3.5 text-sky-400" /> Duplicar Bloco
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const idToDel = contextMenu.nodeId!;
                          setNodes((nds) => nds.filter((n) => n.id !== idToDel));
                          setEdges((eds) =>
                            eds.filter((e) => e.source !== idToDel && e.target !== idToDel),
                          );
                          if (selectedNodeId === idToDel) {
                            setSelectedNodeId(null);
                            setInspectorOpen(false);
                          }
                          setContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir Bloco
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-0.5">
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Adicionar Aqui
                  </p>
                  {(
                    [
                      { type: 'content' as const, label: 'Enviar mensagem', Icon: MessageSquare, color: 'text-emerald-400' },
                      { type: 'menu' as const, label: 'Botões / Enquete', Icon: ListChecks, color: 'text-sky-400' },
                      { type: 'group_action' as const, label: 'Ação de Grupo', Icon: Users, color: 'text-emerald-400' },
                      { type: 'tag' as const, label: 'Ação (Tag / Campo / Pausar)', Icon: Tag, color: 'text-teal-400' },
                      { type: 'condition' as const, label: 'Condição', Icon: GitBranch, color: 'text-indigo-400' },
                      { type: 'randomizer' as const, label: 'Randomizador (A/B)', Icon: Shuffle, color: 'text-fuchsia-400' },
                      { type: 'delay' as const, label: 'Atraso Inteligente', Icon: Clock, color: 'text-amber-400' },
                      { type: 'wait_reply' as const, label: 'Capturar Resposta', Icon: Hourglass, color: 'text-orange-400' },
                      { type: 'webhook' as const, label: 'Integração Webhook', Icon: Globe, color: 'text-pink-400' },
                      { type: 'subfunnel' as const, label: 'Conexão de Fluxo', Icon: Link2, color: 'text-cyan-400' },
                    ] as const
                  ).map(({ type, label, Icon, color }) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => {
                        addBlock(type, { x: contextMenu.flowX, y: contextMenu.flowY });
                        setInspectorOpen(true);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-zinc-100 hover:bg-white/[0.08]"
                    >
                      <Icon className={`h-3.5 w-3.5 ${color}`} />
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Left Floating Inspector Drawer (BotConversa style) */}
        {inspectorOpen && (
        <aside className="absolute left-4 top-4 bottom-4 z-20 flex w-[360px] flex-col overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#141417]/95 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          <div className="mb-4 flex items-center gap-2">
            <div className="flex flex-1 gap-1 rounded-lg bg-zinc-900 p-1">
              <button
                onClick={() => setRightTab('inspector')}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium ${
                  rightTab === 'inspector' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500'
                }`}
              >
                Editar Bloco
              </button>
              <button
                onClick={() => setRightTab('simulator')}
                className={`flex-1 rounded-md py-1.5 text-xs font-medium ${
                  rightTab === 'simulator' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500'
                }`}
              >
                Simulador
              </button>
            </div>
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              title="Fechar painel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {rightTab === 'inspector' ? (
            selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase text-emerald-400">
                    {selectedNode.data.nodeType === 'start'
                      ? 'Gatilho do Fluxo'
                      : selectedNode.data.nodeType === 'content' || selectedNode.data.nodeType === 'message'
                        ? 'Mensagem WhatsApp'
                        : selectedNode.data.nodeType === 'group_action'
                          ? 'Ação em Grupos (Meteórico)'
                          : selectedNode.data.nodeType === 'wait_reply'
                            ? 'Aguardar Resposta'
                            : selectedNode.data.nodeType === 'delay'
                              ? 'Espera Inteligente'
                              : selectedNode.data.nodeType === 'condition'
                                ? 'Condição (Se / Senão)'
                                : selectedNode.data.nodeType}
                  </span>
                  {selectedNode.data.nodeType !== 'start' && (
                    <button onClick={deleteSelectedNode} className="text-rose-400 hover:text-rose-300">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div>
                  <label className="text-xs font-medium text-zinc-400">Título do Bloco</label>
                  <input
                    type="text"
                    value={selectedNode.data.label}
                    onChange={(e) => updateSelectedData('label', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                  />
                </div>

                {selectedNode.data.nodeType === 'start' && (
                  <div className="space-y-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                    <div>
                      <label className="text-xs font-medium text-zinc-300">Quando este fluxo dispara?</label>
                      <select
                        value={triggerType}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTriggerType(val);
                          updateSelectedData('triggerType', val);
                        }}
                        className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                      >
                        <option value="keyword">Palavra-chave no WhatsApp (PV)</option>
                        <option value="welcome">Boas-vindas (1ª mensagem de contato novo)</option>
                        <option value="media_fallback">Padrão para Mídia (áudio, foto, PDF)</option>
                        <option value="default_fallback">Resposta Padrão (Fallback)</option>
                        <option value="group_join">Entrou no Grupo do WhatsApp</option>
                        <option value="group_leave">Saiu do Grupo (Recuperação)</option>
                        <option value="checkout_pix">PIX Pendente (Checkout)</option>
                        <option value="checkout_abandoned">Carrinho Abandonado</option>
                        <option value="checkout_approved">Compra Aprovada (Onboarding)</option>
                        <option value="manual">Disparo Manual / Via API</option>
                      </select>
                    </div>

                    {triggerType === 'keyword' && (
                      <div className="space-y-2">
                        <div>
                          <label className="text-xs font-medium text-zinc-400">
                            Palavra-chave que ativa o robô
                          </label>
                          <input
                            type="text"
                            value={triggerKey}
                            onChange={(e) => {
                              setTriggerKey(e.target.value);
                              updateSelectedData('triggerKey', e.target.value);
                            }}
                            placeholder="ex: quero, aula, link"
                            className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-medium text-zinc-400">
                            Prioridade (menor número = maior prioridade)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={9999}
                            value={priority}
                            onChange={(e) => setPriority(Number(e.target.value) || 100)}
                            className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                    )}

                    {(triggerType === 'group_join' || triggerType === 'group_leave') && (
                      <div>
                        <label className="text-xs font-medium text-zinc-400">
                          Qual Campanha ou Grupo?
                        </label>
                        <select
                          value={
                            campaignId
                              ? `campaign:${campaignId}`
                              : triggerKey
                                ? `group:${triggerKey}`
                                : ''
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) {
                              setCampaignId(null);
                              setTriggerKey('');
                              updateSelectedData('campaignId', undefined);
                              updateSelectedData('triggerKey', '');
                              updateSelectedData('triggerTargetLabel', 'Qualquer grupo do WhatsApp');
                            } else if (val.startsWith('campaign:')) {
                              const cId = val.replace('campaign:', '');
                              const cName = campaigns.find((c) => c.id === cId)?.name || 'Campanha';
                              setCampaignId(cId);
                              setTriggerKey('');
                              updateSelectedData('campaignId', cId);
                              updateSelectedData('triggerKey', '');
                              updateSelectedData('triggerTargetLabel', `Campanha: ${cName}`);
                            } else if (val.startsWith('group:')) {
                              const gJid = val.replace('group:', '');
                              const gName =
                                remoteGroups.find((g) => g.groupJid === gJid)?.name || gJid;
                              setCampaignId(null);
                              setTriggerKey(gJid);
                              updateSelectedData('campaignId', undefined);
                              updateSelectedData('triggerKey', gJid);
                              updateSelectedData('triggerTargetLabel', gName);
                            }
                          }}
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                        >
                          <option value="">Qualquer grupo do WhatsApp</option>
                          {campaigns.length > 0 && (
                            <optgroup label="Campanhas de Grupos">
                              {campaigns.map((c) => (
                                <option key={c.id} value={`campaign:${c.id}`}>
                                  📢 Campanha: {c.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {remoteGroups.length > 0 && (
                            <optgroup label="Grupos Conectados do WhatsApp">
                              {remoteGroups.map((g) => (
                                <option key={g.groupJid} value={`group:${g.groupJid}`}>
                                  👥 {g.name} ({g.memberCount} membros)
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        <p className="mt-1 text-[10px] text-zinc-500">
                          Escolha uma campanha inteira, um grupo específico ou qualquer grupo conectado.
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="text-xs font-medium text-zinc-400">
                        Chip (WhatsApp) que envia este funil
                      </label>
                      <select
                        value={instanceId || ''}
                        onChange={(e) => setInstanceId(e.target.value || null)}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                      >
                        <option value="">Automático (primeiro chip conectado)</option>
                        {instances.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            📱 {inst.name} ({inst.status})
                          </option>
                        ))}
                      </select>
                    </div>

                    {triggerType.startsWith('checkout_') && (
                      <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090b] p-3 text-[11px] text-zinc-400">
                        <div>
                          <p className="font-medium text-zinc-300">
                            URL Única deste Funil (Hotmart / Kiwify / Eduzz / Make):
                          </p>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <code className="flex-1 break-all rounded bg-zinc-950 px-2 py-1.5 font-mono text-[10px] text-emerald-400">
                              {`${typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech'}${
                                webhookToken
                                  ? `/api/webhooks/funnel/${webhookToken}`
                                  : '/api/webhooks/checkout/hotmart'
                              }`}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                const base =
                                  typeof window !== 'undefined'
                                    ? window.location.origin
                                    : 'https://zap.fluxohub.tech';
                                const url = webhookToken
                                  ? `${base}/api/webhooks/funnel/${webhookToken}`
                                  : `${base}/api/webhooks/checkout/hotmart`;
                                navigator.clipboard.writeText(url);
                                setFeedback('Webhook copiado!');
                                setTimeout(() => setFeedback(''), 2000);
                              }}
                              className="rounded border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
                              title="Copiar Webhook"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] font-medium text-zinc-400">
                            Filtrar por Produto (opcional)
                          </label>
                          <input
                            type="text"
                            value={productFilter}
                            onChange={(e) => setProductFilter(e.target.value)}
                            placeholder="Ex: Mentoria VIP (vazio = qualquer produto)"
                            className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Unified BotConversa-style Enviar mensagem WhatsApp Inspector */}
                {(selectedNode.data.nodeType === 'content' ||
                  selectedNode.data.nodeType === 'message' ||
                  selectedNode.data.nodeType === 'menu') && (() => {
                  const isContent = selectedNode.data.nodeType === 'content';
                  const items = isContent ? selectedNode.data.items || [] : [];
                  const firstTextItem = items.find((i) => i.kind === 'text');
                  const mainText = isContent
                    ? firstTextItem?.text ?? ''
                    : selectedNode.data.text || '';
                  const choices = Array.isArray(selectedNode.data.choices)
                    ? selectedNode.data.choices
                    : [];
                  const extraSteps = isContent
                    ? items.filter((i) => i.id !== firstTextItem?.id)
                    : [];

                  const updateMainText = (val: string) => {
                    if (!isContent) {
                      updateSelectedData('text', val);
                      return;
                    }
                    if (firstTextItem) {
                      updateContentStep(firstTextItem.id, { text: val });
                    } else {
                      updateSelectedData('items', [
                        { id: `step_${Date.now().toString(36)}`, kind: 'text', text: val },
                        ...items,
                      ]);
                    }
                  };

                  const appendMediaToBlock = (kind: 'image' | 'video' | 'ptt' | 'file' | 'delay') => {
                    const newStep: ContentStepItem = {
                      id: `step_${Date.now().toString(36)}`,
                      kind,
                      ...(kind === 'delay' ? { seconds: 3 } : {}),
                    };
                    if (!isContent) {
                      const initialItems: ContentStepItem[] = mainText
                        ? [{ id: `step_txt_${Date.now().toString(36)}`, kind: 'text', text: mainText }]
                        : [];
                      setNodes((nds) =>
                        nds.map((n) =>
                          n.id === selectedNodeId
                            ? {
                                ...n,
                                data: {
                                  ...n.data,
                                  nodeType: 'content',
                                  items: [...initialItems, newStep],
                                },
                              }
                            : n,
                        ),
                      );
                    } else {
                      updateSelectedData('items', [...items, newStep]);
                    }
                  };

                  return (
                    <div className="space-y-3 pt-1">
                      {/* Rich Text Box with Formatting Toolbar */}
                      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b] focus-within:border-emerald-500/60">
                        <div className="flex items-center gap-1 border-b border-zinc-800/80 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-400">
                          <button
                            type="button"
                            onClick={() => updateMainText(`${mainText} *negrito*`.trim())}
                            className="rounded px-1.5 py-0.5 font-bold hover:bg-zinc-800 hover:text-zinc-100"
                            title="Negrito (*texto*)"
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() => updateMainText(`${mainText} _itálico_`.trim())}
                            className="rounded px-1.5 py-0.5 italic hover:bg-zinc-800 hover:text-zinc-100"
                            title="Itálico (_texto_)"
                          >
                            I
                          </button>
                          <span className="mx-1 h-3.5 w-px bg-zinc-800" />
                          <button
                            type="button"
                            onClick={() => updateMainText(`${mainText} {{nome}}`.trim())}
                            className="rounded px-1.5 py-0.5 font-mono text-[11px] text-emerald-400 hover:bg-zinc-800"
                            title="Inserir variável {{nome}}"
                          >
                            &#123;&#125; nome
                          </button>
                          <button
                            type="button"
                            onClick={() => updateMainText(`{Oi|Olá} ${mainText}`.trim())}
                            className="rounded px-1.5 py-0.5 text-[11px] text-amber-400 hover:bg-zinc-800"
                            title="Inserir Spintax"
                          >
                            ✨ Spintax
                          </button>
                        </div>
                        <textarea
                          rows={4}
                          value={mainText}
                          onChange={(e) => updateMainText(e.target.value)}
                          placeholder="Olá {{nome}}! Digite a mensagem do WhatsApp..."
                          className="w-full resize-none bg-transparent p-3 text-xs leading-relaxed text-zinc-100 outline-none"
                        />
                      </div>

                      {/* Interactive Buttons (BotConversa / WhatsApp API) */}
                      <div className="space-y-2">
                        {choices.map((choice, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                            <input
                              type="text"
                              value={choice}
                              onChange={(e) => {
                                const next = [...choices];
                                next[idx] = e.target.value;
                                updateSelectedData('choices', next);
                              }}
                              placeholder={`Botão ${idx + 1}`}
                              className="flex-1 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = choices.filter((_, i) => i !== idx);
                                updateSelectedData('choices', next);
                              }}
                              className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => {
                            const next = [...choices, `Botão ${choices.length + 1}`];
                            if (selectedNode.data.nodeType === 'message') {
                              setNodes((nds) =>
                                nds.map((n) =>
                                  n.id === selectedNodeId
                                    ? {
                                        ...n,
                                        data: {
                                          ...n.data,
                                          nodeType: 'menu',
                                          choices: next,
                                        },
                                      }
                                    : n,
                                ),
                              );
                            } else {
                              updateSelectedData('choices', next);
                            }
                          }}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-700 bg-[#09090b]/60 py-2 text-xs font-medium text-zinc-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          <Plus className="h-3.5 w-3.5" /> Adicionar botão
                        </button>

                        {choices.length > 0 && (
                          <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-2.5 space-y-1.5">
                            <label className="text-[11px] font-medium text-zinc-400">
                              Formato de envio no WhatsApp
                            </label>
                            <select
                              value={String(selectedNode.data.buttonMode || 'poll')}
                              onChange={(e) => updateSelectedData('buttonMode', e.target.value)}
                              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                            >
                              <option value="poll">📊 Enquete Interativa (100% no QR Code)</option>
                              <option value="text_menu">🔢 Menu Numérico (1, 2, 3)</option>
                            </select>
                            <p className="text-[10px] text-zinc-500">
                              Enquetes funcionam perfeitamente no celular via QR Code (Baileys).
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Resposta do usuário Toggle + Timeout */}
                      <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#09090b] px-3 py-2.5">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-xs font-medium text-zinc-200">Resposta do usuário</p>
                            <p className="text-[10.5px] text-zinc-500">
                              Aguardar resposta do lead antes de seguir
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedData('waitForReply', !selectedNode.data.waitForReply)
                            }
                            className={`relative h-5 w-9 rounded-full transition-colors ${
                              selectedNode.data.waitForReply ? 'bg-emerald-500' : 'bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                                selectedNode.data.waitForReply ? 'translate-x-4' : ''
                              }`}
                            />
                          </button>
                        </div>

                        {Boolean(selectedNode.data.waitForReply) && (
                          <div className="border-t border-zinc-800/80 pt-2.5 space-y-2.5">
                            <div>
                              <label className="text-[11px] font-medium text-emerald-400">
                                💾 Salvar resposta em qual campo?
                              </label>
                              <select
                                value={
                                  String(selectedNode.data.saveToField || '').startsWith('customFields.')
                                    ? 'custom'
                                    : String(selectedNode.data.saveToField || '')
                                }
                                onChange={(e) => {
                                  const v = e.target.value;
                                  if (v === 'custom') {
                                    updateSelectedData('saveToField', 'customFields.resposta');
                                  } else {
                                    updateSelectedData('saveToField', v || undefined);
                                  }
                                }}
                                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                              >
                                <option value="">Não salvar (apenas aguardar)</option>
                                <option value="name">Nome do Lead ({'{{nome}}'})</option>
                                <option value="email">E-mail do Lead ({'{{email}}'})</option>
                                <option value="custom">Campo Personalizado...</option>
                              </select>
                              {String(selectedNode.data.saveToField || '').startsWith('customFields.') && (
                                <input
                                  type="text"
                                  value={String(selectedNode.data.saveToField || '').replace('customFields.', '')}
                                  onChange={(e) =>
                                    updateSelectedData(
                                      'saveToField',
                                      `customFields.${e.target.value.replace(/[^a-zA-Z0-9_]/g, '')}`,
                                    )
                                  }
                                  placeholder="ex: cidade, plano, cpf"
                                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                                />
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="text-[11px] font-medium text-zinc-400">
                                  Tipo / Validação
                                </label>
                                <select
                                  value={String(selectedNode.data.validationType || 'text')}
                                  onChange={(e) => updateSelectedData('validationType', e.target.value)}
                                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                                >
                                  <option value="text">Texto livre</option>
                                  <option value="number">Apenas números</option>
                                  <option value="email">E-mail válido</option>
                                  <option value="cpf">CPF (11 dígitos)</option>
                                  <option value="date">Data (DD/MM)</option>
                                </select>
                              </div>
                              <div>
                                <label className="text-[11px] font-medium text-zinc-400">
                                  Tentativas
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={10}
                                  value={Number(selectedNode.data.maxRetries || 3)}
                                  onChange={(e) =>
                                    updateSelectedData('maxRetries', Number(e.target.value) || 3)
                                  }
                                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                                />
                              </div>
                            </div>

                            {String(selectedNode.data.validationType || 'text') !== 'text' && (
                              <div>
                                <label className="text-[11px] font-medium text-rose-400">
                                  Mensagem se resposta inválida
                                </label>
                                <input
                                  type="text"
                                  value={String(selectedNode.data.errorMessage || '')}
                                  onChange={(e) => updateSelectedData('errorMessage', e.target.value)}
                                  placeholder="Formato inválido! Tente novamente:"
                                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-rose-500"
                                />
                              </div>
                            )}

                            <div>
                              <label className="text-[11px] font-medium text-amber-400">
                                ⏱️ Se não responder em quanto tempo?
                              </label>
                              <select
                                value={Number(selectedNode.data.timeoutSeconds || 7200)}
                                onChange={(e) =>
                                  updateSelectedData('timeoutSeconds', Number(e.target.value))
                                }
                                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-amber-500"
                              >
                                <option value={300}>5 minutos</option>
                                <option value={900}>15 minutos</option>
                                <option value={1800}>30 minutos</option>
                                <option value={3600}>1 hora</option>
                                <option value={7200}>2 horas (padrão)</option>
                                <option value={21600}>6 horas</option>
                                <option value={86400}>24 horas</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Media & Delay 2x3 Grid (Exact match to mockup) */}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => appendMediaToBlock('image')}
                          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-[#09090b] py-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-white"
                        >
                          <ImageIcon className="h-4 w-4 text-sky-400" />
                          Imagem
                        </button>
                        <button
                          type="button"
                          onClick={() => appendMediaToBlock('video')}
                          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-[#09090b] py-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-white"
                        >
                          <Video className="h-4 w-4 text-sky-400" />
                          Vídeo
                        </button>
                        <button
                          type="button"
                          onClick={() => appendMediaToBlock('ptt')}
                          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-[#09090b] py-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-white"
                        >
                          <Mic className="h-4 w-4 text-purple-400" />
                          Áudio PTT
                        </button>
                        <button
                          type="button"
                          onClick={() => appendMediaToBlock('file')}
                          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-[#09090b] py-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-white"
                        >
                          <FileText className="h-4 w-4 text-amber-400" />
                          Arquivo
                        </button>
                        <button
                          type="button"
                          onClick={() => appendMediaToBlock('delay')}
                          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-[#09090b] py-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:text-white"
                        >
                          <Clock className="h-4 w-4 text-amber-400" />
                          Atraso
                        </button>
                      </div>

                      {/* Attached Media / Delay Steps */}
                      {extraSteps.map((item) => (
                        <div
                          key={item.id}
                          className="space-y-2 rounded-xl border border-zinc-800 bg-[#111113] p-3"
                        >
                          <div className="flex items-center justify-between text-[11px] text-zinc-400">
                            <span className="font-semibold uppercase">{item.kind}</span>
                            <button
                              type="button"
                              onClick={() => removeContentStep(item.id)}
                              className="text-rose-400 hover:text-rose-300"
                            >
                              Remover
                            </button>
                          </div>

                          {(item.kind === 'image' ||
                            item.kind === 'ptt' ||
                            item.kind === 'video' ||
                            item.kind === 'file') && (
                            <div className="space-y-2">
                              {item.kind === 'image' && item.fileUrl && (
                                <img
                                  src={item.fileUrl}
                                  alt={item.fileName || 'Preview'}
                                  className="h-24 w-full rounded-lg border border-zinc-800 object-cover"
                                />
                              )}
                              {item.kind === 'ptt' && (
                                <button
                                  type="button"
                                  onClick={() => toggleRecordAudio(item.id)}
                                  className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                                    recordingStepId === item.id
                                      ? 'border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse'
                                      : 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20'
                                  }`}
                                >
                                  <Mic className="h-3.5 w-3.5" />
                                  {recordingStepId === item.id
                                    ? 'Parar e Salvar Áudio PTT'
                                    : 'Gravar Áudio PTT pelo Microfone'}
                                </button>
                              )}
                              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 bg-[#09090b] px-3 py-2 text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-400">
                                <Upload className="h-3.5 w-3.5" />
                                <span>
                                  {uploadingStepId === item.id
                                    ? 'Enviando...'
                                    : item.fileName
                                      ? `Trocar: ${item.fileName}`
                                      : 'Anexar arquivo do computador'}
                                </span>
                                <input
                                  type="file"
                                  className="hidden"
                                  accept={
                                    item.kind === 'image'
                                      ? 'image/*'
                                      : item.kind === 'video'
                                        ? 'video/*'
                                        : item.kind === 'ptt'
                                          ? 'audio/*'
                                          : '*/*'
                                  }
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleStepFileUpload(item.id, f);
                                  }}
                                />
                              </label>
                            </div>
                          )}

                          {item.kind === 'delay' && (
                            <input
                              type="number"
                              min={1}
                              value={item.seconds || 3}
                              onChange={(e) =>
                                updateContentStep(item.id, { seconds: Number(e.target.value) })
                              }
                              className="w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-100"
                            />
                          )}
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={handleSave}
                        className="w-full rounded-xl bg-zinc-800 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-emerald-500 hover:text-zinc-950"
                      >
                        Salvar Bloco
                      </button>
                    </div>
                  );
                })()}

                {selectedNode.data.nodeType === 'delay' && (
                  <div className="space-y-2">
                    <div>
                      <label className="text-xs font-medium text-zinc-400">Espera (segundos)</label>
                      <input
                        type="number"
                        min={5}
                        value={selectedNode.data.seconds || 60}
                        onChange={(e) => updateSelectedData('seconds', Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-zinc-400">Janela Início (h)</label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={selectedNode.data.windowStartHour ?? 8}
                          onChange={(e) => updateSelectedData('windowStartHour', Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400">Janela Fim (h)</label>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={selectedNode.data.windowEndHour ?? 21}
                          onChange={(e) => updateSelectedData('windowEndHour', Number(e.target.value))}
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {selectedNode.data.nodeType === 'wait_reply' && (
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-emerald-400">
                        💾 Salvar resposta em qual campo?
                      </label>
                      <select
                        value={
                          String(selectedNode.data.saveToField || '').startsWith('customFields.')
                            ? 'custom'
                            : String(selectedNode.data.saveToField || '')
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === 'custom') {
                            updateSelectedData('saveToField', 'customFields.resposta');
                          } else {
                            updateSelectedData('saveToField', v || undefined);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                      >
                        <option value="">Não salvar (apenas aguardar)</option>
                        <option value="name">Nome do Lead ({'{{nome}}'})</option>
                        <option value="email">E-mail do Lead ({'{{email}}'})</option>
                        <option value="custom">Campo Personalizado...</option>
                      </select>
                      {String(selectedNode.data.saveToField || '').startsWith('customFields.') && (
                        <input
                          type="text"
                          value={String(selectedNode.data.saveToField || '').replace('customFields.', '')}
                          onChange={(e) =>
                            updateSelectedData(
                              'saveToField',
                              `customFields.${e.target.value.replace(/[^a-zA-Z0-9_]/g, '')}`,
                            )
                          }
                          placeholder="ex: cidade, plano, cpf"
                          className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                        />
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-medium text-zinc-400">Tipo / Validação</label>
                        <select
                          value={String(selectedNode.data.validationType || 'text')}
                          onChange={(e) => updateSelectedData('validationType', e.target.value)}
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                        >
                          <option value="text">Texto livre</option>
                          <option value="number">Apenas números</option>
                          <option value="email">E-mail válido</option>
                          <option value="cpf">CPF (11 dígitos)</option>
                          <option value="date">Data (DD/MM)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-zinc-400">Tentativas</label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={Number(selectedNode.data.maxRetries || 3)}
                          onChange={(e) =>
                            updateSelectedData('maxRetries', Number(e.target.value) || 3)
                          }
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    {String(selectedNode.data.validationType || 'text') !== 'text' && (
                      <div>
                        <label className="text-[11px] font-medium text-rose-400">
                          Mensagem se resposta inválida
                        </label>
                        <input
                          type="text"
                          value={String(selectedNode.data.errorMessage || '')}
                          onChange={(e) => updateSelectedData('errorMessage', e.target.value)}
                          placeholder="Formato inválido! Tente novamente:"
                          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-rose-500"
                        />
                      </div>
                    )}

                    <div>
                      <label className="text-xs font-medium text-amber-400">
                        ⏱️ Se não responder em quanto tempo?
                      </label>
                      <select
                        value={Number(selectedNode.data.timeoutSeconds || 7200)}
                        onChange={(e) => updateSelectedData('timeoutSeconds', Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-500"
                      >
                        <option value={300}>5 minutos</option>
                        <option value={900}>15 minutos</option>
                        <option value={1800}>30 minutos</option>
                        <option value={3600}>1 hora</option>
                        <option value={7200}>2 horas (padrão)</option>
                        <option value={21600}>6 horas</option>
                        <option value={86400}>24 horas</option>
                      </select>
                    </div>
                  </div>
                )}

                {selectedNode.data.nodeType === 'randomizer' && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">% para Caminho A (restante vai para B)</label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={selectedNode.data.splitPercent ?? 50}
                      onChange={(e) => updateSelectedData('splitPercent', Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

                {selectedNode.data.nodeType === 'condition' && (() => {
                  const rules = Array.isArray(selectedNode.data.rules)
                    ? (selectedNode.data.rules as Array<{
                        field: string;
                        operator: string;
                        value?: string;
                      }>)
                    : [
                        {
                          field: 'last_reply',
                          operator: 'contains',
                          value: String(selectedNode.data.expectedReply || ''),
                        },
                      ];
                  const combinator = String(selectedNode.data.combinator || 'AND');
                  const updateRules = (next: typeof rules) => updateSelectedData('rules', next);

                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-zinc-400">
                          Lógica das Regras
                        </label>
                        <select
                          value={combinator}
                          onChange={(e) => updateSelectedData('combinator', e.target.value)}
                          className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-[11px] font-semibold text-indigo-300"
                        >
                          <option value="AND">TODAS (E)</option>
                          <option value="OR">QUALQUER (OU)</option>
                        </select>
                      </div>

                      {rules.map((r, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold uppercase text-zinc-500">
                              Regra {idx + 1}
                            </span>
                            {rules.length > 1 && (
                              <button
                                type="button"
                                onClick={() => updateRules(rules.filter((_, i) => i !== idx))}
                                className="text-[10px] text-rose-400 hover:underline"
                              >
                                Remover
                              </button>
                            )}
                          </div>
                          <select
                            value={r.field.startsWith('customFields.') ? 'custom' : r.field}
                            onChange={(e) => {
                              const next = [...rules];
                              const f = e.target.value;
                              next[idx] = {
                                ...r,
                                field: f === 'custom' ? 'customFields.cidade' : f,
                                operator:
                                  f === 'tag'
                                    ? 'has'
                                    : f === 'business_hours'
                                      ? 'in_hours'
                                      : 'contains',
                              };
                              updateRules(next);
                            }}
                            className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-xs text-zinc-100"
                          >
                            <option value="last_reply">Última Resposta do Lead</option>
                            <option value="tag">Etiqueta (Tag)</option>
                            <option value="business_hours">Horário de Atendimento</option>
                            <option value="name">Nome do Lead</option>
                            <option value="email">E-mail do Lead</option>
                            <option value="custom">Campo Personalizado...</option>
                          </select>

                          {r.field.startsWith('customFields.') && (
                            <input
                              type="text"
                              value={r.field.replace('customFields.', '')}
                              onChange={(e) => {
                                const next = [...rules];
                                next[idx] = {
                                  ...r,
                                  field: `customFields.${e.target.value.replace(/[^a-zA-Z0-9_]/g, '')}`,
                                };
                                updateRules(next);
                              }}
                              placeholder="Chave (ex: cidade, plano)"
                              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-xs text-zinc-100"
                            />
                          )}

                          <div className="grid grid-cols-2 gap-1.5">
                            <select
                              value={r.operator}
                              onChange={(e) => {
                                const next = [...rules];
                                next[idx] = { ...r, operator: e.target.value };
                                updateRules(next);
                              }}
                              className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-[11px] text-zinc-100"
                            >
                              {r.field === 'tag' ? (
                                <>
                                  <option value="has">Tem a tag</option>
                                  <option value="not_has">Não tem a tag</option>
                                </>
                              ) : r.field === 'business_hours' ? (
                                <>
                                  <option value="in_hours">Dentro do horário</option>
                                  <option value="out_hours">Fora do horário</option>
                                </>
                              ) : (
                                <>
                                  <option value="contains">Contém</option>
                                  <option value="equals">É igual a</option>
                                  <option value="not_equals">Diferente de</option>
                                  <option value="starts_with">Começa com</option>
                                  <option value="filled">Está preenchido</option>
                                </>
                              )}
                            </select>

                            {r.operator !== 'filled' && (
                              <input
                                type="text"
                                value={r.value || ''}
                                onChange={(e) => {
                                  const next = [...rules];
                                  next[idx] = { ...r, value: e.target.value };
                                  updateRules(next);
                                }}
                                placeholder={
                                  r.field === 'business_hours' ? '08:00-18:00' : 'Valor...'
                                }
                                className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-xs text-zinc-100"
                              />
                            )}
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() =>
                          updateRules([...rules, { field: 'tag', operator: 'has', value: '' }])
                        }
                        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 py-1.5 text-[11px] font-medium text-indigo-300 hover:border-indigo-500/50"
                      >
                        <Plus className="h-3 w-3" /> Adicionar Regra
                      </button>
                    </div>
                  );
                })()}

                {selectedNode.data.nodeType === 'tag' && (() => {
                  const actions = Array.isArray(selectedNode.data.actions)
                    ? (selectedNode.data.actions as Array<{
                        type: string;
                        key?: string;
                        value?: string;
                      }>)
                    : [{ type: 'add_tag', value: String(selectedNode.data.tag || '') }];
                  const updateActions = (next: typeof actions) =>
                    updateSelectedData('actions', next);

                  return (
                    <div className="space-y-3">
                      <p className="text-[11px] text-zinc-400">
                        Ações silenciosas executadas nos bastidores sem enviar mensagem ao lead:
                      </p>
                      {actions.map((op, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-2.5"
                        >
                          <div className="flex items-center justify-between">
                            <select
                              value={op.type}
                              onChange={(e) => {
                                const next = [...actions];
                                next[idx] = { ...op, type: e.target.value };
                                updateActions(next);
                              }}
                              className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-xs font-medium text-teal-300"
                            >
                              <option value="add_tag">+ Aplicar Etiqueta</option>
                              <option value="remove_tag">- Remover Etiqueta</option>
                              <option value="set_field">💾 Preencher Campo</option>
                              <option value="pause_bot">⏸️ Pausar Bot (Humano)</option>
                              <option value="notify_team">🔔 Notificar Equipe (WhatsApp)</option>
                            </select>
                            {actions.length > 1 && (
                              <button
                                type="button"
                                onClick={() => updateActions(actions.filter((_, i) => i !== idx))}
                                className="text-[10px] text-rose-400 hover:underline"
                              >
                                Remover
                              </button>
                            )}
                          </div>

                          {op.type === 'set_field' && (
                            <input
                              type="text"
                              value={op.key || ''}
                              onChange={(e) => {
                                const next = [...actions];
                                next[idx] = { ...op, key: e.target.value };
                                updateActions(next);
                              }}
                              placeholder="Nome do campo (ex: plano)"
                              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                            />
                          )}

                          {op.type !== 'pause_bot' && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={op.value || ''}
                                onChange={(e) => {
                                  const next = [...actions];
                                  next[idx] = { ...op, value: e.target.value };
                                  updateActions(next);
                                }}
                                placeholder={
                                  op.type === 'notify_team'
                                    ? 'WhatsApp do atendente (5511...)'
                                    : op.type === 'set_field'
                                      ? 'Ex: VIP ou {{ultima_resposta}}'
                                      : 'Nome da etiqueta'
                                }
                                className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                              />
                              {op.type === 'set_field' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = [...actions];
                                    next[idx] = { ...op, value: '{{ultima_resposta}}' };
                                    updateActions(next);
                                  }}
                                  className="rounded-md border border-teal-500/30 bg-teal-500/10 px-2 py-0.5 text-[10px] font-medium text-teal-300 hover:bg-teal-500/20"
                                >
                                  + {'{{ultima_resposta}}'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => updateActions([...actions, { type: 'add_tag', value: '' }])}
                        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 py-1.5 text-[11px] font-medium text-teal-300 hover:border-teal-500/50"
                      >
                        <Plus className="h-3 w-3" /> Adicionar Ação
                      </button>
                    </div>
                  );
                })()}

                {selectedNode.data.nodeType === 'subfunnel' && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">ID do Funil de Destino</label>
                    <input
                      type="text"
                      value={selectedNode.data.targetFunnelId || ''}
                      onChange={(e) => updateSelectedData('targetFunnelId', e.target.value)}
                      placeholder="UUID do funil"
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

                {selectedNode.data.nodeType === 'webhook' && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">URL do Webhook (POST)</label>
                    <input
                      type="url"
                      value={selectedNode.data.webhookUrl || ''}
                      onChange={(e) => updateSelectedData('webhookUrl', e.target.value)}
                      placeholder="https://n8n.seudominio.com/webhook/..."
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

                {selectedNode.data.nodeType === 'group_action' && (
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-zinc-400">Qual Campanha?</label>
                      <select
                        value={selectedNode.data.campaignId || ''}
                        onChange={(e) =>
                          updateSelectedData('campaignId', e.target.value || undefined)
                        }
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                      >
                        <option value="">Selecione uma campanha...</option>
                        {campaigns.map((c) => (
                          <option key={c.id} value={c.id}>
                            📢 {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-zinc-400">Ação nos Grupos</label>
                      <select
                        value={selectedNode.data.groupAction || 'send_message'}
                        onChange={(e) => updateSelectedData('groupAction', e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                      >
                        <option value="send_message">Enviar Mensagem nos Grupos</option>
                        <option value="open_group">Abrir Grupos (Todos Falam)</option>
                        <option value="close_group">Fechar Grupos (Só Admins)</option>
                      </select>
                    </div>
                    {(selectedNode.data.groupAction || 'send_message') === 'send_message' && (
                      <>
                        <div>
                          <label className="text-xs font-medium text-zinc-400">Mensagem no Grupo</label>
                          <textarea
                            rows={4}
                            value={selectedNode.data.text || ''}
                            onChange={(e) => updateSelectedData('text', e.target.value)}
                            placeholder="Aviso de abertura de carrinho..."
                            className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs text-zinc-300">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedNode.data.mentionAll)}
                            onChange={(e) => updateSelectedData('mentionAll', e.target.checked)}
                            className="accent-emerald-500"
                          />
                          Mencionar todos (@todos)
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Clique em um bloco no canvas para editar.</p>
            )
          ) : (
            <div className="flex flex-1 flex-col justify-between">
              <div className="mb-3 flex-1 space-y-2 overflow-y-auto rounded-lg border border-zinc-800 bg-[#09090b] p-3">
                {simMessages.length === 0 ? (
                  <p className="mt-8 text-center text-xs text-zinc-500">
                    Clique em &ldquo;Testar&rdquo; acima para simular.
                  </p>
                ) : (
                  simMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`max-w-[85%] rounded-lg p-2.5 text-xs whitespace-pre-wrap ${
                        m.from === 'bot'
                          ? 'border border-zinc-800 bg-[#18181b] text-zinc-200'
                          : 'ml-auto bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {m.text}
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={sendSimReply} className="flex gap-1.5">
                <input
                  type="text"
                  value={simInput}
                  onChange={(e) => setSimInput(e.target.value)}
                  placeholder="Responder como lead..."
                  disabled={!simNodeId}
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!simNodeId}
                  className="rounded-lg bg-emerald-500 p-2 text-zinc-950 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}
        </aside>
        )}
      </div>

      {execModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Monitoramento Ao Vivo</h3>
                <p className="text-[11px] text-zinc-500">
                  Pause, retome ou encerre leads que estão rodando neste funil.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExecModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="my-4 max-h-80 space-y-2 overflow-y-auto pr-1">
              {loadingExecs ? (
                <p className="py-6 text-center text-xs text-zinc-400">Carregando execuções...</p>
              ) : executions.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  Nenhuma execução registrada neste funil ainda.
                </p>
              ) : (
                executions.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-zinc-100">
                        {ex.contact.name || ex.contact.phone}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {ex.contact.phone} · {ex.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {ex.status === 'paused' ? (
                        <button
                          type="button"
                          onClick={() => handleExecutionAction(ex.id, 'resume')}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Play className="h-3 w-3" /> Retomar
                        </button>
                      ) : ex.status !== 'completed' && ex.status !== 'failed' ? (
                        <button
                          type="button"
                          onClick={() => handleExecutionAction(ex.id, 'pause')}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/20"
                        >
                          <Pause className="h-3 w-3" /> Pausar
                        </button>
                      ) : null}
                      {ex.status !== 'completed' && ex.status !== 'failed' && (
                        <button
                          type="button"
                          onClick={() => handleExecutionAction(ex.id, 'cancel')}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                        >
                          <Square className="h-3 w-3" /> Encerrar
                        </button>
                      )}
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

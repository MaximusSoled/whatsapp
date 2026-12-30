'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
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
  Copy,
  Play,
  Plus,
  Trash2,
  LayoutGrid,
  Activity,
  Pause,
  Square,
  X,
  Plug,
  Zap,
  SlidersHorizontal,
  Unlink,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatExecutionStatus } from '@/lib/labels';
import {
  FunnelNodeCard,
  type CustomNodeData,
} from '@/components/funnels/FunnelNodeCard';
import {
  FUNNEL_NODE_DRAG_MIME,
  FunnelBlockPalette,
} from '@/components/funnels/FunnelBlockPalette';
import { FunnelStartInspector } from '@/components/funnels/FunnelStartInspector';
import { FunnelBlockInspector } from '@/components/funnels/FunnelBlockInspector';
import {
  DEFAULT_SIM_CONTEXT,
  FunnelSimulatorPanel,
  type SimContext,
} from '@/components/funnels/FunnelSimulatorPanel';
import {
  TRIGGER_MAP,
  formatDurationPtBr,
  inferTagNodeVariant,
  type IntegrationSummaryItem,
} from '@/components/funnels/funnel-catalog';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';

const nodeTypes = { custom: FunnelNodeCard };

function resolveSimTemplate(text: string, ctx: SimContext): string {
  const firstName = ctx.nome.trim().split(/\s+/)[0] || ctx.nome;
  const now = new Date();
  const hour = now.getHours();
  const saudacao = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const vars: Record<string, string> = {
    nome: ctx.nome,
    primeiro_nome: firstName,
    produto: ctx.produto,
    valor: ctx.valor,
    plataforma: ctx.plataforma,
    pix_copia_cola: ctx.pixCode,
    checkout_url: 'https://pay.exemplo.com/checkout',
    link_boleto: 'https://boleto.exemplo.com/doc.pdf',
    saudacao,
    data_hoje: now.toLocaleDateString('pt-BR'),
    lead_score: ctx.tags.toLowerCase().includes('quente') ? '85' : '40',
    temperatura: ctx.tags.toLowerCase().includes('quente') ? 'Quente' : 'Morno',
  };
  return text
    .replace(/\{\{([a-zA-Z0-9_]+)(?:\|([^}]*))?\}\}/g, (_m, key: string, fallback?: string) => {
      const val = vars[key.toLowerCase()];
      return val !== undefined && val !== '' ? val : fallback ?? '';
    })
    .replace(/\{([^{}]+\|[^{}]+)\}/g, (_m, group: string) => group.split('|')[0] ?? '');
}

export default function FunnelEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [name, setName] = useState('Carregando...');
  const [folder, setFolder] = useState('Geral');
  const [triggerType, setTriggerType] = useState('keyword');
  const [triggerKey, setTriggerKey] = useState('');
  const [priority, setPriority] = useState(100);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [instanceId, setInstanceId] = useState<string | null>(null);
  const [webhookToken, setWebhookToken] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [active, setActive] = useState(true);
  const [isDirty, setIsDirty] = useState(false);

  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [instances, setInstances] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [remoteGroups, setRemoteGroups] = useState<
    Array<{ groupJid: string; name: string; memberCount: number }>
  >([]);
  const [funnelsList, setFunnelsList] = useState<Array<{ id: string; name: string; folder: string }>>([]);
  const [integrations, setIntegrations] = useState<IntegrationSummaryItem[]>([]);
  const [integrationsStatus, setIntegrationsStatus] = useState<'loading' | 'loaded' | 'error'>(
    'loading',
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CustomNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [rightTab, setRightTab] = useState<'inspector' | 'simulator'>('inspector');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [edgeMenu, setEdgeMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [isPaletteDragOver, setIsPaletteDragOver] = useState(false);
  const [rfInstance, setRfInstance] =
    useState<ReactFlowInstance<Node<CustomNodeData>, Edge> | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setShowAddMenu(true);
    }
    const clearDrag = () => setIsPaletteDragOver(false);
    window.addEventListener('dragend', clearDrag);
    return () => window.removeEventListener('dragend', clearDrag);
  }, []);

  const [execModalOpen, setExecModalOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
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
  const [simContext, setSimContext] = useState<SimContext>(DEFAULT_SIM_CONTEXT);
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  const checkoutConnected = integrations.some((i) => i.connected);

  function notify(msg: string) {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 2600);
  }

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    Promise.all([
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
      }>(`/api/funnels/${id}`),
      apiFetch<{ platforms: IntegrationSummaryItem[] }>('/api/integrations')
        .then((res) => ({ ok: true as const, platforms: res.platforms || [] }))
        .catch(() => ({ ok: false as const, platforms: [] as IntegrationSummaryItem[] })),
    ])
      .then(([res, intRes]) => {
        const hasCheckout = intRes.platforms.some((p) => p.connected);
        setIntegrations(intRes.platforms);
        setIntegrationsStatus(intRes.ok ? 'loaded' : 'error');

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
                  productFilter: res.funnel.productFilter || '',
                  checkoutConnected: intRes.ok ? hasCheckout : undefined,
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
        setSelectedNodeId(null);
        setIsDirty(false);
      })
      .catch(() => {
        notify('Erro ao carregar o funil.');
      });

    apiFetch<{ campaigns: Array<{ id: string; name: string }> }>('/api/campaigns')
      .then((res) => setCampaigns(res.campaigns || []))
      .catch(() => {});

    apiFetch<{ funnels: Array<{ id: string; name: string; folder: string }> }>('/api/funnels')
      .then((res) => setFunnelsList(res.funnels || []))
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
    (params: Connection) => {
      setIsDirty(true);
      setEdges((eds) =>
        addEdge({ ...params, animated: true, style: { stroke: '#10b981', strokeWidth: 2 } }, eds),
      );
    },
    [setEdges],
  );

  // Sync start node badge whenever top-level trigger metadata changes
  const syncStartNodeData = useCallback(
    (patch: Partial<CustomNodeData>) => {
      setIsDirty(true);
      setNodes((nds) =>
        nds.map((n) =>
          n.data.nodeType === 'start' ? { ...n, data: { ...n.data, ...patch } } : n,
        ),
      );
    },
    [setNodes],
  );

  function selectStartNode() {
    const start = nodes.find((n) => n.data.nodeType === 'start');
    if (start) {
      setSelectedNodeId(start.id);
      setRightTab('inspector');
      setInspectorOpen(true);
    }
  }

  function addBlock(
    nodeType: CustomNodeData['nodeType'],
    variant?: 'tags' | 'crm',
    positionOverride?: { x: number; y: number },
  ) {
    const nid = `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const defaults: Record<CustomNodeData['nodeType'], Partial<CustomNodeData>> = {
      start: { label: 'Início' },
      content: {
        label: 'Enviar mensagem',
        items: [
          {
            id: `i_${Date.now()}`,
            kind: 'text',
            text: '{Oi|Olá} {{primeiro_nome}}! Tudo bem?',
          },
        ],
      },
      message: { label: 'Mensagem rápida', text: '{Oi|Olá} {{primeiro_nome}}!' },
      audio: { label: 'Áudio', fileUrl: '' },
      menu: {
        label: 'Enquete / Botões',
        text: 'Escolha uma opção:',
        choices: ['Sim, quero!', 'Tenho dúvida'],
      },
      delay: {
        label: 'Espera Inteligente',
        seconds: 900,
        windowStartHour: 8,
        windowEndHour: 21,
        skipWeekends: true,
      },
      wait_reply: { label: 'Capturar Resposta', timeoutSeconds: 7200 },
      condition: {
        label: 'Condição (Se/Senão)',
        combinator: 'AND',
        rules: [{ field: 'is_buyer', operator: 'is_false' }],
      },
      randomizer: { label: 'Teste A/B', splitPercent: 50 },
      tag:
        variant === 'crm'
          ? {
              label: 'Ações CRM',
              variant: 'crm',
              actions: [{ type: 'set_stage', value: 'qualified' }],
            }
          : {
              label: 'Etiquetas',
              variant: 'tags',
              actions: [{ type: 'add_tag', value: 'interessado' }],
            },
      subfunnel: { label: 'Conectar Fluxo', targetFunnelId: '' },
      webhook: { label: 'Webhook Externo', webhookUrl: '' },
      group_action: {
        label: 'Ação em Grupos',
        groupAction: 'send_message',
        text: 'Atenção pessoal! Novidade liberada agora:',
      },
      end: {
        label: 'Fim do Fluxo',
        text: '',
      },
    };

    const anchorNode = nodes.find((n) => n.id === selectedNodeId) || nodes[nodes.length - 1];
    const outgoingIndex = anchorNode ? edges.filter((e) => e.source === anchorNode.id).length : 0;

    const basePos =
      positionOverride ??
      (anchorNode
        ? { x: anchorNode.position.x + 350, y: anchorNode.position.y + outgoingIndex * 180 }
        : { x: 80 + nodes.length * 320, y: 140 });
    // Avoid stacking newly dropped/added blocks directly on top of existing ones
    const pos = { ...basePos };
    let tries = 0;
    while (
      tries < 12 &&
      nodes.some((n) => Math.abs(n.position.x - pos.x) < 42 && Math.abs(n.position.y - pos.y) < 42)
    ) {
      pos.x += 34;
      pos.y += 34;
      tries += 1;
    }

    setNodes((nds) => [
      ...nds,
      {
        id: nid,
        type: 'custom',
        position: pos,
        data: { nodeType, label: defaults[nodeType].label || nodeType, ...defaults[nodeType] },
      },
    ]);

    setIsDirty(true);
    setSelectedNodeId(null);
    setInspectorOpen(false);
  }

  function handleCanvasDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes(FUNNEL_NODE_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isPaletteDragOver) setIsPaletteDragOver(true);
  }

  function handleCanvasDragLeave(e: React.DragEvent) {
    if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) {
      if (isPaletteDragOver) setIsPaletteDragOver(false);
    }
  }

  function handleCanvasDrop(e: React.DragEvent) {
    setIsPaletteDragOver(false);
    const raw = e.dataTransfer.getData(FUNNEL_NODE_DRAG_MIME);
    if (!raw || !rfInstance) return;
    e.preventDefault();
    try {
      const parsed = JSON.parse(raw) as {
        type?: CustomNodeData['nodeType'];
        variant?: 'tags' | 'crm';
      };
      if (!parsed.type) return;
      const flowPos = rfInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addBlock(parsed.type, parsed.variant, {
        x: Math.round(flowPos.x - 152),
        y: Math.round(flowPos.y - 28),
      });
    } catch {
      // ignore invalid drag payload
    }
  }

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  function updateSelectedData(key: string, value: unknown) {
    if (!selectedNodeId) return;
    setIsDirty(true);
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, [key]: value } } : n)),
    );
  }

  function duplicateSelectedNode() {
    if (!selectedNode || selectedNode.data.nodeType === 'start') return;
    const newId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const clonedData: CustomNodeData = JSON.parse(JSON.stringify(selectedNode.data));
    clonedData.label = `${clonedData.label} (Cópia)`;
    setNodes((nds) => [
      ...nds,
      {
        id: newId,
        type: 'custom',
        position: { x: selectedNode.position.x + 60, y: selectedNode.position.y + 60 },
        data: clonedData,
      },
    ]);
    setIsDirty(true);
    setSelectedNodeId(newId);
    setRightTab('inspector');
    setInspectorOpen(true);
  }

  function deleteSelectedNode() {
    if (!selectedNodeId || selectedNode?.data.nodeType === 'start') return;
    setIsDirty(true);
    setNodes((nds) => nds.filter((n) => n.id !== selectedNodeId));
    setEdges((eds) =>
      eds.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId),
    );
    setSelectedNodeId(null);
    setInspectorOpen(false);
  }

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await apiFetch(`/api/funnels/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: name.trim() || 'Funil sem nome',
          folder: folder.trim() || 'Geral',
          triggerType,
          triggerKey: triggerKey || undefined,
          priority: Number(priority) || 100,
          campaignId: campaignId || null,
          instanceId: instanceId || null,
          productFilter: productFilter.trim() || null,
          active,
          nodes: nodes.map((n) => {
            const { checkoutConnected: _rtCheckout, ...persistData } = n.data;
            return {
              id: n.id,
              type: n.data.nodeType,
              label: n.data.label,
              position: n.position,
              data: persistData,
            };
          }),
          edges: edges.map((e) => ({
            sourceNodeId: e.source,
            targetNodeId: e.target,
            sourceHandle: e.sourceHandle ?? null,
          })),
        }),
      });
      setIsDirty(false);
      notify('Funil salvo!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao salvar funil.');
    } finally {
      setSaving(false);
    }
  }, [id, name, folder, triggerType, triggerKey, priority, campaignId, instanceId, productFilter, active, nodes, edges]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (e.key === 'Escape') {
        setEdgeMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave]);

  function handleBack() {
    if (isDirty) {
      setConfirmLeaveOpen(true);
      return;
    }
    router.push('/funnels');
  }

  async function loadExecutions() {
    setExecModalOpen(true);
    setLoadingExecs(true);
    try {
      const res = await apiFetch<{ executions: typeof executions }>(`/api/funnels/${id}/executions`);
      setExecutions(res.executions || []);
    } catch (err) {
      notify(err instanceof Error ? `Erro ao carregar execuções: ${err.message}` : 'Erro ao carregar execuções.');
    } finally {
      setLoadingExecs(false);
    }
  }

  async function handleExecutionAction(execId: string, action: 'pause' | 'resume' | 'cancel') {
    try {
      await apiFetch(`/api/funnels/${id}/executions/${execId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadExecutions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao atualizar execução.');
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

      for (const edge of edges.filter((e) => e.source === item.id)) {
        if (!visited.has(edge.target)) {
          queue.push({ id: edge.target, level: item.level + 1 });
        }
      }
    }

    const columns = new Map<number, string[]>();
    for (const n of nodes) {
      const lvl = levels.get(n.id) ?? 0;
      const list = columns.get(lvl) || [];
      list.push(n.id);
      columns.set(lvl, list);
    }

    setNodes((nds) =>
      nds.map((n) => {
        const lvl = levels.get(n.id) ?? 0;
        const rowList = columns.get(lvl) || [n.id];
        const rowIdx = rowList.indexOf(n.id);
        return { ...n, position: { x: 110 + lvl * 360, y: 90 + rowIdx * 250 } };
      }),
    );

    setTimeout(() => rfInstance?.fitView({ padding: 0.28, duration: 300 }), 60);
  }

  function evaluateSimCondition(nodeData: CustomNodeData, lastReply: string): boolean {
    const rules = Array.isArray(nodeData.rules)
      ? (nodeData.rules as Array<{ field: string; operator: string; value?: string }>)
      : [];
    if (rules.length === 0) {
      const expected = String(nodeData.expectedReply || '').trim().toLowerCase();
      return Boolean(expected && lastReply.toLowerCase().includes(expected));
    }

    const tagList = simContext.tags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const check = (r: { field: string; operator: string; value?: string }) => {
      const val = (r.value || '').trim().toLowerCase();
      if (r.field === 'is_buyer') return r.operator === 'is_false' ? !simContext.isBuyer : simContext.isBuyer;
      if (r.field === 'tag') {
        const has = tagList.includes(val);
        return r.operator === 'not_has' ? !has : has;
      }
      if (r.field === 'produto') return simContext.produto.toLowerCase().includes(val);
      if (r.field === 'plataforma') return simContext.plataforma.toLowerCase().includes(val);
      if (r.field === 'crm_stage') return simContext.crmStage === val;
      if (r.field === 'last_reply') {
        if (r.operator === 'not_contains') return !lastReply.toLowerCase().includes(val);
        return lastReply.toLowerCase().includes(val);
      }
      return true;
    };

    return String(nodeData.combinator || 'AND') === 'OR' ? rules.some(check) : rules.every(check);
  }

  function advanceSimulator(currentNodeId: string, replyText?: string) {
    let cursor: string | undefined = currentNodeId;
    const newMsgs: Array<{ from: 'bot' | 'user'; text: string }> = [];
    let guard = 0;

    while (cursor && guard < 80) {
      guard += 1;
      const node = nodes.find((n) => n.id === cursor);
      if (!node) break;

      const d = node.data;
      if (d.nodeType === 'content' && Array.isArray(d.items)) {
        for (const item of d.items) {
          if (item.kind === 'text' && item.text) {
            newMsgs.push({ from: 'bot', text: resolveSimTemplate(item.text, simContext) });
          } else if (item.kind === 'ptt') {
            newMsgs.push({ from: 'bot', text: `[Áudio: ${item.fileName || 'gravado'}]` });
          } else if (item.kind === 'image') {
            newMsgs.push({ from: 'bot', text: `[Imagem: ${item.text || item.fileName || 'anexo'}]` });
          } else if (item.kind === 'link') {
            newMsgs.push({
              from: 'bot',
              text: `${item.text ? `${resolveSimTemplate(item.text, simContext)}\n` : ''}[Link rastreado: ${item.label || item.url || 'link'}]`,
            });
          } else if (item.kind === 'pix') {
            newMsgs.push({
              from: 'bot',
              text: `[PIX ${item.pixAmount || ''}${item.pixName ? ` — ${item.pixName}` : ''}]\nChave isolada: ${resolveSimTemplate(item.pixKey || '{{pix_copia_cola}}', simContext)}`,
            });
          }
        }
        if (Array.isArray(d.choices) && d.choices.length > 0) {
          const opts = d.choices.map((c, i) => `${i + 1}. ${c}`).join('\n');
          newMsgs.push({
            from: 'bot',
            text: `${resolveSimTemplate(String(d.choicePrompt || 'Escolha uma opção:'), simContext)}\n\n${opts}`,
          });
        }
      } else if (d.nodeType === 'message' && d.text) {
        newMsgs.push({ from: 'bot', text: resolveSimTemplate(d.text, simContext) });
      } else if (d.nodeType === 'audio') {
        newMsgs.push({ from: 'bot', text: `[Áudio: ${d.fileName || 'anexo'}]` });
      } else if (d.nodeType === 'menu') {
        const opts = (d.choices || []).map((c, i) => `${i + 1}. ${c}`).join('\n');
        newMsgs.push({
          from: 'bot',
          text: `${resolveSimTemplate(d.text || '', simContext)}\n\n${opts}`,
        });
      } else if (d.nodeType === 'delay') {
        newMsgs.push({ from: 'bot', text: `Aguardando ${formatDurationPtBr(d.seconds || 60)}` });
      } else if (d.nodeType === 'tag') {
        newMsgs.push({
          from: 'bot',
          text:
            inferTagNodeVariant(d) === 'tags'
              ? `[Etiquetas atualizadas silenciosamente]`
              : `[Ação CRM silenciosa executada]`,
        });
      } else if (d.nodeType === 'group_action') {
        newMsgs.push({ from: 'bot', text: `[Ação em grupos: ${d.groupAction || 'send_message'}]` });
      } else if (d.nodeType === 'condition') {
        const matched = evaluateSimCondition(d, replyText || '');
        newMsgs.push({
          from: 'bot',
          text: `[Condição avaliada: ${matched ? 'Sim' : 'Não'}]`,
        });
        const branch = edges.find(
          (e) => e.source === node.id && e.sourceHandle === (matched ? 'true' : 'false'),
        );
        cursor = branch?.target;
        continue;
      } else if (d.nodeType === 'randomizer') {
        const branch = edges.find((e) => e.source === node.id && e.sourceHandle === 'path_a');
        newMsgs.push({ from: 'bot', text: '[Teste A/B → Caminho A]' });
        cursor = branch?.target;
        continue;
      } else if (d.nodeType === 'end') {
        setSimNodeId(null);
        newMsgs.push({
          from: 'bot',
          text: d.text ? `[Fim do fluxo: ${d.text}]` : '[Fim do fluxo]',
        });
        setSimMessages((prev) => [...prev, ...newMsgs]);
        return;
      }

      if (
        d.nodeType === 'wait_reply' ||
        d.nodeType === 'menu' ||
        d.waitForReply ||
        (d.nodeType === 'content' && Array.isArray(d.choices) && d.choices.length > 0)
      ) {
        setSimNodeId(node.id);
        setSimMessages((prev) => [...prev, ...newMsgs]);
        return;
      }

      cursor = edges.find((e) => e.source === node.id)?.target;
    }

    setSimNodeId(null);
    newMsgs.push({ from: 'bot', text: '[Fim do fluxo]' });
    setSimMessages((prev) => [...prev, ...newMsgs]);
  }

  function startSimulation() {
    const start = nodes.find((n) => n.data.nodeType === 'start') || nodes[0];
    if (!start) return;
    setRightTab('simulator');
    setInspectorOpen(true);
    setSimMessages([]);
    advanceSimulator(start.id);
  }

  function sendSimReply(e: React.FormEvent) {
    e.preventDefault();
    if (!simNodeId || !simInput.trim()) return;
    const reply = simInput.trim();
    setSimInput('');
    setSimMessages((prev) => [...prev, { from: 'user', text: reply }]);

    const curNode = nodes.find((n) => n.id === simNodeId);
    if (!curNode) return;
    const outgoing = edges.filter((ed) => ed.source === curNode.id);

    if (
      (curNode.data.nodeType === 'menu' || curNode.data.nodeType === 'content') &&
      Array.isArray(curNode.data.choices) &&
      curNode.data.choices.length > 0
    ) {
      const idx = curNode.data.choices.findIndex(
        (c, i) => String(i + 1) === reply || c.toLowerCase().includes(reply.toLowerCase()),
      );
      if (idx >= 0) {
        const match = outgoing.find((ed) => ed.sourceHandle === `choice_${idx}`);
        if (match) {
          advanceSimulator(match.target, reply);
          return;
        }
      }
    }

    const nextEdge =
      outgoing.find((ed) => ed.sourceHandle === 'replied') ||
      outgoing.find((ed) => !ed.sourceHandle);
    if (nextEdge) {
      advanceSimulator(nextEdge.target, reply);
    } else {
      setSimNodeId(null);
      setSimMessages((prev) => [...prev, { from: 'bot', text: '[Fim do fluxo]' }]);
    }
  }

  const activeTriggerMeta = TRIGGER_MAP.get(triggerType);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-[#0c0c0e] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={handleBack}
            className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            title="Voltar para Funis"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <input
            type="text"
            value={name}
            onChange={(e) => {
              setIsDirty(true);
              setName(e.target.value);
            }}
            className="w-40 min-w-0 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-zinc-100 hover:border-zinc-800 focus:border-zinc-700 focus:bg-zinc-950 focus:outline-none sm:w-52"
          />

          <div className="hidden items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 lg:flex">
            <span className="text-[10px] text-zinc-500">Pasta:</span>
            <input
              type="text"
              value={folder}
              onChange={(e) => {
                setIsDirty(true);
                setFolder(e.target.value);
              }}
              title="Pasta / Campanha"
              className="w-24 bg-transparent text-[11px] text-zinc-300 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={selectStartNode}
            className={`hidden shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition md:inline-flex ${
              activeTriggerMeta?.badgeClass || 'border-zinc-700 bg-zinc-800 text-zinc-300'
            }`}
            title="Clique para configurar o gatilho"
          >
            <Zap className="h-3 w-3" />
            {activeTriggerMeta?.label || triggerType}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {feedback && (
            <span
              className={`rounded-md border px-2 py-1 text-[11px] ${
                /erro|falha/i.test(feedback)
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {feedback}
            </span>
          )}

          {isDirty && !feedback && (
            <span className="hidden rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10.5px] font-medium text-amber-300 xl:inline">
              Não salvo
            </span>
          )}

          <ObsidianSelect
            compact
            ariaLabel="WhatsApp responsável por este funil"
            value={instanceId || ''}
            onChange={(val) => {
              setIsDirty(true);
              setInstanceId(val || null);
            }}
            options={[
              { value: '', label: 'Qualquer WhatsApp' },
              ...instances.map((inst) => ({ value: inst.id, label: inst.name })),
            ]}
            className="hidden w-[156px] shrink-0 lg:block"
          />

          <label className="hidden cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300 sm:inline-flex">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => {
                setIsDirty(true);
                setActive(e.target.checked);
              }}
              className="accent-emerald-500"
            />
            {active ? 'Ativo' : 'Pausado'}
          </label>

          <Link
            href="/integrations"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-900 xl:inline-flex"
          >
            <Plug className="h-3.5 w-3.5 text-amber-400" />
            Pagamentos
          </Link>

          <button
            type="button"
            onClick={() => void loadExecutions()}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-900"
          >
            <Activity className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden sm:inline">Ao Vivo</span>
          </button>

          <button
            type="button"
            onClick={startSimulation}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-900"
          >
            <Play className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Testar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            title="Salvar funil (Ctrl+S)"
            className={`relative inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-950 disabled:opacity-50 ${
              isDirty ? 'bg-amber-400 hover:bg-amber-300' : 'bg-emerald-500 hover:bg-emerald-400'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : isDirty ? 'Salvar*' : 'Salvar'}
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
            title="Abrir/fechar painel lateral"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Compact Draggable Left Block Palette */}
        {showAddMenu && (
          <>
            <div
              className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px] lg:hidden"
              onClick={() => setShowAddMenu(false)}
            />
            <FunnelBlockPalette
              onSelect={(type, variant) => addBlock(type, variant)}
              onClose={() => setShowAddMenu(false)}
            />
          </>
        )}

        {/* React Flow Canvas */}
        <div
          onDragOver={handleCanvasDragOver}
          onDragLeave={handleCanvasDragLeave}
          onDrop={handleCanvasDrop}
          className={`relative min-w-0 flex-1 bg-[#09090b] transition-shadow ${
            isPaletteDragOver ? 'ring-2 ring-inset ring-emerald-500/55' : ''
          }`}
        >
          {isPaletteDragOver && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-emerald-500/55 bg-[#0c0c0e]/95 px-3.5 py-1 text-[11px] font-medium text-emerald-300 shadow-lg backdrop-blur-md">
              Solte para adicionar este bloco
            </div>
          )}

          {nodes.length <= 2 && !isPaletteDragOver && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-20 hidden -translate-x-1/2 rounded-full border border-zinc-800/90 bg-[#111113]/90 px-3.5 py-1.5 text-[11px] text-zinc-400 backdrop-blur-sm sm:block">
              Arraste blocos da esquerda · Clique em um card para editar · Conecte pelas bolinhas
            </div>
          )}

          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            defaultEdgeOptions={{ interactionWidth: 24 }}
            onNodesChange={(changes) => {
              if (
                changes.getByType('position').length > 0 ||
                changes.getByType('remove').length > 0
              ) {
                setIsDirty(true);
              }
              onNodesChange(changes);
            }}
            onEdgesChange={(changes) => {
              if (changes.getByType('remove').length > 0) {
                setIsDirty(true);
              }
              onEdgesChange(changes);
            }}
            onConnect={onConnect}
            onInit={setRfInstance}
            onNodeClick={(_e, node) => {
              setEdgeMenu(null);
              setSelectedNodeId(node.id);
              setRightTab('inspector');
              setInspectorOpen(true);
            }}
            onPaneClick={() => {
              setEdgeMenu(null);
              setSelectedNodeId(null);
              setInspectorOpen(false);
            }}
            onEdgeContextMenu={(e, edge) => {
              e.preventDefault();
              setEdgeMenu({ id: edge.id, x: e.clientX, y: e.clientY });
            }}
            onMoveStart={() => setEdgeMenu(null)}
            fitView
            className="bg-[#09090b]"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#27272a" />
            <Controls position="top-left" className="!border-zinc-800 !bg-[#111113]" />
            <MiniMap
              className="!hidden !border-zinc-800 !bg-[#111113] lg:!block"
              nodeColor="#27272a"
              maskColor="rgba(9,9,11,0.75)"
            />
          </ReactFlow>

          {/* Edge Right-Click Context Menu */}
          {edgeMenu && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setEdgeMenu(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setEdgeMenu(null);
                }}
              />
              <div
                style={{ left: edgeMenu.x, top: edgeMenu.y }}
                className="fixed z-50 min-w-[160px] rounded-xl border border-zinc-800 bg-[#111114] p-1 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setEdges((eds) => eds.filter((ed) => ed.id !== edgeMenu.id));
                    setIsDirty(true);
                    setEdgeMenu(null);
                    notify('Conexão removida.');
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-400 transition hover:bg-rose-500/10"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Desconectar
                </button>
              </div>
            </>
          )}

          {/* Bottom Left Action Dock */}
          <div className="absolute bottom-4 left-4 z-30 flex items-center gap-2">
            {!showAddMenu && (
              <button
                type="button"
                onClick={() => setShowAddMenu(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 shadow-lg hover:bg-emerald-400"
              >
                <Plus className="h-4 w-4" />
                Blocos
              </button>
            )}

            <button
              type="button"
              onClick={autoOrganizeNodes}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#111113]/95 px-3 py-2 text-xs font-medium text-zinc-300 shadow-lg backdrop-blur-sm hover:border-zinc-700 hover:text-zinc-100"
              title="Organizar blocos automaticamente"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Organizar</span>
            </button>
          </div>
        </div>

        {/* Right Inspector / Simulator Drawer */}
        {inspectorOpen && (
          <aside className="flex w-[360px] max-w-[92vw] shrink-0 flex-col border-l border-zinc-800/80 bg-[#111113]">
            {/* Tabs */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2">
              <div className="flex gap-1 rounded-lg bg-[#09090b] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRightTab('inspector')}
                  className={`rounded-md px-3 py-1 font-medium transition ${
                    rightTab === 'inspector'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Configurar
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('simulator')}
                  className={`rounded-md px-3 py-1 font-medium transition ${
                    rightTab === 'simulator'
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Simulador
                </button>
              </div>

              <div className="flex items-center gap-1">
                {rightTab === 'inspector' && selectedNode && selectedNode.data.nodeType !== 'start' && (
                  <>
                    <button
                      type="button"
                      onClick={duplicateSelectedNode}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      title="Duplicar bloco"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Duplicar</span>
                    </button>
                    <button
                      type="button"
                      onClick={deleteSelectedNode}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10"
                      title="Excluir bloco"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Excluir</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInspectorOpen(false);
                    setSelectedNodeId(null);
                  }}
                  className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                  title="Fechar painel"
                  aria-label="Fechar painel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
              {rightTab === 'inspector' ? (
                selectedNode ? (
                  selectedNode.data.nodeType === 'start' ? (
                    <FunnelStartInspector
                      triggerType={triggerType}
                      triggerKey={triggerKey}
                      priority={priority}
                      productFilter={productFilter}
                      campaignId={campaignId}
                      webhookToken={webhookToken}
                      campaigns={campaigns}
                      remoteGroups={remoteGroups}
                      integrations={integrations}
                      integrationsStatus={integrationsStatus}
                      quietHoursEnabled={Boolean(selectedNode.data.quietHoursEnabled)}
                      quietStartHour={
                        typeof selectedNode.data.quietStartHour === 'number'
                          ? selectedNode.data.quietStartHour
                          : 8
                      }
                      quietEndHour={
                        typeof selectedNode.data.quietEndHour === 'number'
                          ? selectedNode.data.quietEndHour
                          : 21
                      }
                      excludeBuyers={Boolean(selectedNode.data.excludeBuyers)}
                      excludeTags={
                        Array.isArray(selectedNode.data.excludeTags)
                          ? selectedNode.data.excludeTags.map(String)
                          : typeof selectedNode.data.excludeTags === 'string'
                            ? selectedNode.data.excludeTags
                                .split(',')
                                .map((t) => t.trim())
                                .filter(Boolean)
                            : []
                      }
                      onChangeTriggerType={(next) => {
                        setTriggerType(next);
                        syncStartNodeData({
                          triggerType: next,
                          checkoutConnected,
                        });
                      }}
                      onChangeTriggerKey={(next, targetLabel) => {
                        setTriggerKey(next);
                        syncStartNodeData({
                          triggerKey: next,
                          ...(targetLabel !== undefined ? { triggerTargetLabel: targetLabel } : {}),
                        });
                      }}
                      onChangePriority={setPriority}
                      onChangeProductFilter={(next) => {
                        setProductFilter(next);
                        syncStartNodeData({ productFilter: next });
                      }}
                      onChangeCampaignId={(next) => {
                        setCampaignId(next);
                        syncStartNodeData({ campaignId: next || undefined });
                      }}
                      onChangeQuietHours={(patch) => syncStartNodeData(patch)}
                      onChangeExclusions={(patch) => syncStartNodeData(patch)}
                    />
                  ) : (
                    <FunnelBlockInspector
                      key={selectedNode.id}
                      nodeId={selectedNode.id}
                      data={selectedNode.data}
                      campaigns={campaigns}
                      funnelsList={funnelsList}
                      currentFunnelId={id}
                      onUpdateData={updateSelectedData}
                      onNotify={notify}
                    />
                  )
                ) : (
                  <p className="py-12 text-center text-xs text-zinc-500">
                    Clique em qualquer bloco no canvas para editar.
                  </p>
                )
              ) : (
                <FunnelSimulatorPanel
                  messages={simMessages}
                  simNodeId={simNodeId}
                  simInput={simInput}
                  simContext={simContext}
                  onChangeInput={setSimInput}
                  onChangeContext={setSimContext}
                  onSendReply={sendSimReply}
                  onRestart={startSimulation}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Live Executions Modal */}
      {execModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-5 shadow-2xl">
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
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/leads/${ex.contact.id}`}
                        className="block truncate font-medium text-zinc-100 hover:text-emerald-400"
                      >
                        {ex.contact.name || ex.contact.phone}
                      </Link>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {ex.contact.phone} · {formatExecutionStatus(ex.status)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {ex.status === 'paused' ? (
                        <button
                          type="button"
                          onClick={() => void handleExecutionAction(ex.id, 'resume')}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Play className="h-3 w-3" /> Retomar
                        </button>
                      ) : ex.status !== 'completed' && ex.status !== 'failed' && ex.status !== 'canceled' ? (
                        <button
                          type="button"
                          onClick={() => void handleExecutionAction(ex.id, 'pause')}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/20"
                        >
                          <Pause className="h-3 w-3" /> Pausar
                        </button>
                      ) : null}
                      {ex.status !== 'completed' && ex.status !== 'failed' && ex.status !== 'canceled' && (
                        <button
                          type="button"
                          onClick={() => void handleExecutionAction(ex.id, 'cancel')}
                          className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20"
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
      <ConfirmModal
        open={confirmLeaveOpen}
        title="Sair sem salvar?"
        description="Você tem alterações não salvas neste fluxo. Deseja sair mesmo assim?"
        confirmLabel="Sair sem salvar"
        variant="warning"
        onConfirm={() => {
          setConfirmLeaveOpen(false);
          router.push('/funnels');
        }}
        onCancel={() => setConfirmLeaveOpen(false)}
      />
    </div>
  );
}

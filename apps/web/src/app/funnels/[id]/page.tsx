'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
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
  const [active, setActive] = useState(true);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CustomNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [rightTab, setRightTab] = useState<'inspector' | 'simulator'>('inspector');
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
      setActive(res.funnel.active);
      const loadedNodes = res.funnel.nodes.map((n, idx) => ({
        id: n.id,
        type: 'custom' as const,
        position: n.position?.x === 250 ? { x: 60 + idx * 320, y: 140 } : n.position,
        data: { nodeType: n.type, label: n.label || n.type, ...n.data },
      }));
      setNodes(loadedNodes);
      setEdges(
        res.funnel.edges.map((e) => ({
          id: e.id,
          source: e.sourceNodeId,
          target: e.targetNodeId,
          sourceHandle: e.sourceHandle || undefined,
          animated: true,
          style: { stroke: '#10b981', strokeWidth: 2 },
        })),
      );
      if (loadedNodes[1]) setSelectedNodeId(loadedNodes[1].id);
    });
  }, [id, setNodes, setEdges]);

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) =>
        addEdge({ ...params, animated: true, style: { stroke: '#10b981', strokeWidth: 2 } }, eds),
      ),
    [setEdges],
  );

  function addBlock(nodeType: CustomNodeData['nodeType']) {
    const nid = `n_${Date.now().toString(36)}`;
    const defaults: Record<CustomNodeData['nodeType'], Partial<CustomNodeData>> = {
      start: { label: 'Início' },
      content: {
        label: 'Sequência 1x1',
        items: [
          { id: `i_${Date.now()}`, kind: 'text', text: '{Oi|Olá} {{nome}}! Tudo bem?' },
          { id: `i_${Date.now() + 1}`, kind: 'delay', seconds: 3 },
          { id: `i_${Date.now() + 2}`, kind: 'ptt', fileUrl: '' },
        ],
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
    };

    setNodes((nds) => [
      ...nds,
      {
        id: nid,
        type: 'custom',
        position: { x: 80 + nds.length * 320, y: 140 },
        data: { nodeType, label: defaults[nodeType].label || nodeType, ...defaults[nodeType] },
      },
    ]);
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
      ...(kind === 'ptt' || kind === 'image' ? { fileUrl: '' } : {}),
    };
    updateSelectedData('items', [...currentItems, newItem]);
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
        active,
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.data.nodeType === 'content' ? 'message' : n.data.nodeType,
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
    setRightTab('simulator');
    setSimMessages([]);
    const start = nodes.find((n) => n.data.nodeType === 'start') || nodes[0];
    if (start) advanceSimulator(start.id, []);
  }

  function advanceSimulator(
    nodeId: string,
    history: Array<{ from: 'bot' | 'user'; text: string }>,
    reply?: string,
  ) {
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
        } else if (item.kind === 'delay') {
          nextHistory.push({ from: 'bot', text: `✍️ [Digitando ${item.seconds || 3}s...]` });
        }
      }
    } else if (current.data.nodeType === 'message') {
      nextHistory.push({ from: 'bot', text: resolvePreviewSpintax(String(current.data.text || '')) });
    } else if (current.data.nodeType === 'audio') {
      nextHistory.push({ from: 'bot', text: '🎙️ [Áudio PTT gravado na hora]' });
    } else if (current.data.nodeType === 'delay') {
      nextHistory.push({ from: 'bot', text: `⏳ [Espera de ${current.data.seconds || 60}s]` });
    } else if (current.data.nodeType === 'tag') {
      nextHistory.push({ from: 'bot', text: `🏷️ [Tag aplicada: #${current.data.tag || 'lead'}]` });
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

    advanceSimulator(nextEdge.target, nextHistory);
  }

  function sendSimReply(e: React.FormEvent) {
    e.preventDefault();
    if (!simInput.trim() || !simNodeId) return;
    const reply = simInput.trim();
    const updatedHistory = [...simMessages, { from: 'user' as const, text: reply }];
    setSimInput('');
    const outgoing = edges.filter((ed) => ed.source === simNodeId);
    if (outgoing[0]) advanceSimulator(outgoing[0].target, updatedHistory, reply);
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

      {/* Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Left Palette — ManyChat / GHL style */}
        <aside className="w-60 border-r border-zinc-800/80 bg-[#0c0c0e] p-3.5 space-y-5 overflow-y-auto shrink-0">
          {[
            {
              group: 'Mensagens & Mídia',
              items: [
                { type: 'content' as const, label: 'Enviar Mensagem', desc: 'Texto, áudio, imagem', Icon: MessageSquare, color: 'text-sky-400 bg-sky-500/10 border-sky-500/20' },
                { type: 'menu' as const, label: 'Menu / Botões', desc: 'Opções interativas', Icon: ListChecks, color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20' },
              ],
            },
            {
              group: 'Lógica & Tempo',
              items: [
                { type: 'delay' as const, label: 'Espera Inteligente', desc: 'Delay + horário comercial', Icon: Clock, color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
                { type: 'wait_reply' as const, label: 'Aguardar Resposta', desc: 'Com saída de timeout', Icon: Hourglass, color: 'text-orange-400 bg-orange-500/10 border-orange-500/20' },
                { type: 'condition' as const, label: 'Condição Se / Senão', desc: 'Bifurcação por texto', Icon: GitBranch, color: 'text-rose-400 bg-rose-500/10 border-rose-500/20' },
                { type: 'randomizer' as const, label: 'Teste A/B', desc: 'Dividir tráfego (%)', Icon: Shuffle, color: 'text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/20' },
              ],
            },
            {
              group: 'CRM & Integrações',
              items: [
                { type: 'tag' as const, label: 'Aplicar Tag CRM', desc: 'Segmentar lead', Icon: Tag, color: 'text-teal-400 bg-teal-500/10 border-teal-500/20' },
                { type: 'subfunnel' as const, label: 'Conectar Fluxo', desc: 'Chamar outro funil', Icon: Link2, color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' },
                { type: 'webhook' as const, label: 'Webhook HTTP', desc: 'Enviar POST externo', Icon: Globe, color: 'text-zinc-300 bg-zinc-800 border-zinc-700' },
              ],
            },
          ].map((section) => (
            <div key={section.group} className="space-y-1.5">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {section.group}
              </div>
              {section.items.map(({ type, label, desc, Icon, color }) => (
                <button
                  key={type}
                  onClick={() => addBlock(type)}
                  className="group flex w-full items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-[#111113] p-2.5 text-left transition hover:border-emerald-500/40 hover:bg-zinc-900/80"
                >
                  <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${color}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-200 group-hover:text-white">
                      {label}
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">{desc}</p>
                  </div>
                  <Plus className="h-3.5 w-3.5 text-zinc-600 group-hover:text-emerald-400" />
                </button>
              ))}
            </div>
          ))}
        </aside>

        {/* Horizontal Dark Canvas */}
        <div className="flex-1 bg-[#09090b]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setRightTab('inspector');
            }}
            fitView
          >
            <Background gap={22} size={1} color="#27272a" />
            <MiniMap
              nodeColor="#27272a"
              maskColor="rgba(9, 9, 11, 0.78)"
              style={{
                backgroundColor: '#111113',
                border: '1px solid #27272a',
                borderRadius: 10,
              }}
            />
            <Controls />
          </ReactFlow>
        </div>

        {/* Right Inspector / Simulator */}
        <aside className="w-80 border-l border-zinc-800/80 bg-[#0c0c0e] p-4 flex flex-col overflow-y-auto shrink-0">
          <div className="mb-4 flex gap-1 rounded-lg bg-zinc-900 p-1">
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

          {rightTab === 'inspector' ? (
            selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase text-zinc-500">
                    {selectedNode.data.nodeType}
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

                {/* Multi-step Content Block Editor (BotConversa / DevFunil style) */}
                {selectedNode.data.nodeType === 'content' && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => addContentStep('text')}
                        className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        + Texto
                      </button>
                      <button
                        type="button"
                        onClick={() => addContentStep('ptt')}
                        className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        + Áudio PTT
                      </button>
                      <button
                        type="button"
                        onClick={() => addContentStep('delay')}
                        className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        + Digitando
                      </button>
                    </div>

                    {(selectedNode.data.items || []).map((item) => (
                      <div
                        key={item.id}
                        className="space-y-1.5 rounded-lg border border-zinc-800 bg-[#111113] p-2.5"
                      >
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{item.kind.toUpperCase()}</span>
                          <button
                            onClick={() => removeContentStep(item.id)}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            Remover
                          </button>
                        </div>
                        {item.kind === 'text' && (
                          <textarea
                            rows={3}
                            value={item.text || ''}
                            onChange={(e) => updateContentStep(item.id, { text: e.target.value })}
                            className="w-full rounded border border-zinc-800 bg-[#09090b] p-2 text-xs text-zinc-100"
                          />
                        )}
                        {item.kind === 'ptt' && (
                          <input
                            type="url"
                            value={item.fileUrl || ''}
                            onChange={(e) => updateContentStep(item.id, { fileUrl: e.target.value })}
                            placeholder="URL do áudio .ogg/.mp3"
                            className="w-full rounded border border-zinc-800 bg-[#09090b] px-2 py-1.5 text-xs text-zinc-100"
                          />
                        )}
                        {item.kind === 'delay' && (
                          <input
                            type="number"
                            min={1}
                            value={item.seconds || 3}
                            onChange={(e) =>
                              updateContentStep(item.id, { seconds: Number(e.target.value) })
                            }
                            className="w-full rounded border border-zinc-800 bg-[#09090b] px-2 py-1.5 text-xs text-zinc-100"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {(selectedNode.data.nodeType === 'message' || selectedNode.data.nodeType === 'menu') && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">Mensagem (Spintax + Variáveis)</label>
                    <textarea
                      rows={4}
                      value={selectedNode.data.text || ''}
                      onChange={(e) => updateSelectedData('text', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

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
                  <div>
                    <label className="text-xs font-medium text-zinc-400">Timeout sem resposta (segundos)</label>
                    <input
                      type="number"
                      min={30}
                      value={selectedNode.data.timeoutSeconds || 7200}
                      onChange={(e) => updateSelectedData('timeoutSeconds', Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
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

                {selectedNode.data.nodeType === 'condition' && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">Texto esperado (Ramo Sim)</label>
                    <input
                      type="text"
                      value={selectedNode.data.expectedReply || ''}
                      onChange={(e) => updateSelectedData('expectedReply', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

                {selectedNode.data.nodeType === 'tag' && (
                  <div>
                    <label className="text-xs font-medium text-zinc-400">Nome da Tag</label>
                    <input
                      type="text"
                      value={selectedNode.data.tag || ''}
                      onChange={(e) => updateSelectedData('tag', e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                )}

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
      </div>
    </div>
  );
}

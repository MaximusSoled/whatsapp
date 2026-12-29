'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Folder,
  FolderPlus,
  Plus,
  Copy,
  Trash2,
  GitBranch,
  Search,
  Sparkles,
  ExternalLink,
  Plug,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

interface FunnelSummary {
  id: string;
  name: string;
  folder: string;
  triggerType: string;
  triggerKey?: string | null;
  productFilter?: string | null;
  active: boolean;
  updatedAt: string;
  _count?: { nodes: number; executions: number };
}

const TRIGGER_LABELS: Record<string, { label: string; color: string }> = {
  keyword: { label: 'Palavra-chave', color: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  welcome: { label: 'Boas-vindas (1ª msg)', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  media_fallback: { label: 'Mídia (áudio/foto/PDF)', color: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  default_fallback: { label: 'Resposta Padrão', color: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
  group_join: { label: 'Entrou no Grupo', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  group_leave: { label: 'Saiu do Grupo', color: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  group_poll_vote: { label: 'Votou em enquete do grupo', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  checkout_pix: { label: 'PIX Pendente', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  checkout_abandoned: { label: 'Carrinho Abandonado', color: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  checkout_boleto: { label: 'Boleto Gerado', color: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  checkout_approved: { label: 'Compra Aprovada', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  checkout_refunded: { label: 'Reembolso / Chargeback', color: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  checkout_subscription_canceled: { label: 'Assinatura Cancelada', color: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  survey_completed: { label: 'Respondeu Pesquisa', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  link_clicked: { label: 'Clicou no Link', color: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  lead_score_threshold: { label: 'Lead Score atingido', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  tag_added: { label: 'Etiqueta adicionada', color: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
  stage_changed: { label: 'Etapa CRM Alterada', color: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  manual: { label: 'Manual / API', color: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
};

const PAYMENT_TRIGGERS = new Set([
  'checkout_pix',
  'checkout_abandoned',
  'checkout_boleto',
  'checkout_approved',
  'checkout_refunded',
  'checkout_subscription_canceled',
]);

type TemplateKey = 'blank' | 'welcome' | 'pix' | 'abandoned' | 'post_purchase' | 'meteoric_open';

export default function FunnelsDirectoryPage() {
  const router = useRouter();
  const [funnels, setFunnels] = useState<FunnelSummary[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [categoryTab, setCategoryTab] = useState<'all' | '1x1' | 'payment' | 'groups'>('all');
  const [customFolders, setCustomFolders] = useState<string[]>([
    'Geral',
    'Lançamento',
    'Recuperação Checkout',
    'Pós-Compra VIP',
  ]);
  const [newFolderName, setNewFolderName] = useState('');
  const [search, setSearch] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [newName, setNewName] = useState('');
  const [newFolder, setNewFolder] = useState('Geral');
  const [newTrigger, setNewTrigger] = useState('keyword');
  const [newTemplate, setNewTemplate] = useState<TemplateKey>('welcome');
  const [creatingFunnel, setCreatingFunnel] = useState(false);
  const [createError, setCreateError] = useState('');
  const [actionError, setActionError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deletingFunnel, setDeletingFunnel] = useState(false);

  async function loadFunnels() {
    const res = await apiFetch<{ funnels: FunnelSummary[] }>('/api/funnels');
    setFunnels(res.funnels);
    const dbFolders = Array.from(new Set(res.funnels.map((f) => f.folder || 'Geral')));
    setCustomFolders((prev) => Array.from(new Set([...prev, ...dbFolders])));
  }

  useEffect(() => {
    loadFunnels().catch((err) => {
      setActionError(err instanceof Error ? err.message : 'Erro ao carregar fluxos.');
    });
  }, []);

  useEffect(() => {
    if (!showCreateModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreateError('');
        setShowCreateModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCreateModal]);

  function handleAddFolder(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    setCustomFolders((prev) => Array.from(new Set([...prev, clean])));
    setSelectedFolder(clean);
    setNewFolderName('');
  }

  async function handleToggle(id: string) {
    setActionError('');
    try {
      await apiFetch(`/api/funnels/${id}/toggle`, { method: 'PATCH', body: JSON.stringify({}) });
      await loadFunnels();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao alternar status do funil.');
    }
  }

  async function handleDuplicate(id: string) {
    setActionError('');
    try {
      await apiFetch(`/api/funnels/${id}/duplicate`, { method: 'POST', body: JSON.stringify({}) });
      await loadFunnels();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao duplicar funil.');
    }
  }

  function handleDelete(id: string, name: string) {
    setDeleteTarget({ id, name });
  }

  async function confirmDeleteFunnel() {
    if (!deleteTarget) return;
    setDeletingFunnel(true);
    setActionError('');
    try {
      await apiFetch(`/api/funnels/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadFunnels();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao excluir funil.');
    } finally {
      setDeletingFunnel(false);
    }
  }

  async function handleCreateFunnel(e: React.FormEvent) {
    e.preventDefault();

    const templates: Record<
      TemplateKey,
      {
        defaultTrigger: string;
        nodes: Array<{ id: string; type: string; label: string; position: { x: number; y: number }; data: Record<string, unknown> }>;
        edges: Array<{ sourceNodeId: string; targetNodeId: string; sourceHandle: string | null }>;
      }
    > = {
      blank: {
        defaultTrigger: newTrigger,
        nodes: [
          { id: 'n_start', type: 'start', label: 'Início', position: { x: 60, y: 120 }, data: {} },
          { id: 'n_msg1', type: 'message', label: 'Mensagem 1', position: { x: 420, y: 120 }, data: { text: '{Oi|Olá} {{primeiro_nome}}!' } },
        ],
        edges: [{ sourceNodeId: 'n_start', targetNodeId: 'n_msg1', sourceHandle: null }],
      },
      welcome: {
        defaultTrigger: newTrigger,
        nodes: [
          { id: 'n_start', type: 'start', label: 'Gatilho Inicial', position: { x: 60, y: 120 }, data: {} },
          { id: 'n_msg1', type: 'message', label: 'Boas-vindas VIP', position: { x: 400, y: 120 }, data: { text: '{Oi|Olá} {{primeiro_nome}}! Que bom ter você por aqui.' } },
          { id: 'n_delay', type: 'delay', label: 'Espera 3 min', position: { x: 760, y: 120 }, data: { seconds: 180, windowStartHour: 8, windowEndHour: 21 } },
          { id: 'n_menu', type: 'menu', label: 'Pergunta de Qualificação', position: { x: 1120, y: 120 }, data: { text: 'Você já conhece nossa oferta principal?', choices: ['Sim, quero detalhes', 'Ainda não'], waitForReply: true } },
        ],
        edges: [
          { sourceNodeId: 'n_start', targetNodeId: 'n_msg1', sourceHandle: null },
          { sourceNodeId: 'n_msg1', targetNodeId: 'n_delay', sourceHandle: null },
          { sourceNodeId: 'n_delay', targetNodeId: 'n_menu', sourceHandle: null },
        ],
      },
      pix: {
        defaultTrigger: 'checkout_pix',
        nodes: [
          { id: 'n_start', type: 'start', label: 'PIX Pendente', position: { x: 60, y: 120 }, data: {} },
          { id: 'n_delay', type: 'delay', label: 'Espera 15 min', position: { x: 400, y: 120 }, data: { seconds: 900, windowStartHour: 8, windowEndHour: 22 } },
          {
            id: 'n_msg1',
            type: 'message',
            label: 'Lembrete + PIX Copia e Cola',
            position: { x: 760, y: 120 },
            data: {
              text: '{Oi|Olá} {{primeiro_nome}}! Vi que seu PIX de *{{valor}}* para *{{produto}}* ainda está pendente.\n\nPara facilitar, copie o código abaixo e pague pelo app do banco:',
            },
          },
          {
            id: 'n_msg2',
            type: 'message',
            label: 'Código PIX',
            position: { x: 1120, y: 120 },
            data: { text: '{{pix_copia_cola}}' },
          },
        ],
        edges: [
          { sourceNodeId: 'n_start', targetNodeId: 'n_delay', sourceHandle: null },
          { sourceNodeId: 'n_delay', targetNodeId: 'n_msg1', sourceHandle: null },
          { sourceNodeId: 'n_msg1', targetNodeId: 'n_msg2', sourceHandle: null },
        ],
      },
      abandoned: {
        defaultTrigger: 'checkout_abandoned',
        nodes: [
          { id: 'n_start', type: 'start', label: 'Carrinho Abandonado', position: { x: 60, y: 120 }, data: {} },
          { id: 'n_delay', type: 'delay', label: 'Espera 10 min', position: { x: 400, y: 120 }, data: { seconds: 600, windowStartHour: 8, windowEndHour: 21 } },
          {
            id: 'n_msg1',
            type: 'message',
            label: 'Resgate de Checkout',
            position: { x: 760, y: 120 },
            data: {
              text: '{Oi|Olá} {{primeiro_nome}}! Notei que você quase garantiu *{{produto}}* ({{valor}}).\n\nFicou alguma dúvida ou problema no pagamento? Se quiser retomar agora:\n{{checkout_url}}',
              waitForReply: true,
            },
          },
        ],
        edges: [
          { sourceNodeId: 'n_start', targetNodeId: 'n_delay', sourceHandle: null },
          { sourceNodeId: 'n_delay', targetNodeId: 'n_msg1', sourceHandle: null },
        ],
      },
      post_purchase: {
        defaultTrigger: 'checkout_approved',
        nodes: [
          { id: 'n_start', type: 'start', label: 'Compra Aprovada', position: { x: 60, y: 120 }, data: {} },
          {
            id: 'n_crm',
            type: 'tag',
            label: 'Atualizar CRM',
            position: { x: 400, y: 120 },
            data: {
              actions: [
                { type: 'add_tag', value: 'comprador-vip' },
                { type: 'set_stage', value: 'buyer' },
                { type: 'stop_other_funnels' },
              ],
            },
          },
          {
            id: 'n_msg1',
            type: 'message',
            label: 'Boas-vindas Pós-Compra',
            position: { x: 760, y: 120 },
            data: {
              text: 'Parabéns, {{primeiro_nome}}! Sua compra de *{{produto}}* ({{valor}}) via {{plataforma}} foi aprovada com sucesso.\n\nSeu acesso já está sendo liberado no e-mail cadastrado. Se precisar de qualquer suporte, é só me chamar aqui!',
            },
          },
        ],
        edges: [
          { sourceNodeId: 'n_start', targetNodeId: 'n_crm', sourceHandle: null },
          { sourceNodeId: 'n_crm', targetNodeId: 'n_msg1', sourceHandle: null },
        ],
      },
      meteoric_open: {
        defaultTrigger: newTrigger,
        nodes: [
          { id: 'n_start', type: 'start', label: 'Abertura Meteórica', position: { x: 60, y: 120 }, data: {} },
          {
            id: 'n_grp_open',
            type: 'group_action',
            label: 'Abrir Grupos + Aviso',
            position: { x: 400, y: 120 },
            data: {
              groupAction: 'send_message',
              text: 'CARRINHO ABERTO! O link com bônus está liberado apenas por hoje:\n\nhttps://seucheckout.com',
            },
          },
          {
            id: 'n_msg_pv',
            type: 'message',
            label: 'Link no Privado',
            position: { x: 760, y: 120 },
            data: { text: '{Oi|Olá} {{primeiro_nome}}! Acabamos de liberar o link oficial no seu privado.' },
          },
          {
            id: 'n_tag',
            type: 'tag',
            label: 'Tag Carrinho Aberto',
            position: { x: 1120, y: 120 },
            data: { actions: [{ type: 'add_tag', value: 'meteorico-aberto' }] },
          },
        ],
        edges: [
          { sourceNodeId: 'n_start', targetNodeId: 'n_grp_open', sourceHandle: null },
          { sourceNodeId: 'n_grp_open', targetNodeId: 'n_msg_pv', sourceHandle: null },
          { sourceNodeId: 'n_msg_pv', targetNodeId: 'n_tag', sourceHandle: null },
        ],
      },
    };

    const tpl = templates[newTemplate];
    setCreateError('');
    setCreatingFunnel(true);
    try {
      const res = await apiFetch<{ funnel: FunnelSummary }>('/api/funnels', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          folder: newFolder,
          triggerType: newTrigger,
          active: true,
          nodes: tpl.nodes,
          edges: tpl.edges,
        }),
      });

      setShowCreateModal(false);
      router.push(`/funnels/${res.funnel.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erro ao criar fluxo');
    } finally {
      setCreatingFunnel(false);
    }
  }

  const filtered = funnels.filter((f) => {
    const matchFolder = selectedFolder === 'ALL' || f.folder === selectedFolder;
    const matchSearch = !search || f.name.toLowerCase().includes(search.toLowerCase());
    const isGroupTrigger = f.triggerType === 'group_join' || f.triggerType === 'group_leave';
    const isPaymentTrigger = PAYMENT_TRIGGERS.has(f.triggerType);
    const matchCategory =
      categoryTab === 'all' ||
      (categoryTab === 'groups' && isGroupTrigger) ||
      (categoryTab === 'payment' && isPaymentTrigger) ||
      (categoryTab === '1x1' && !isGroupTrigger && !isPaymentTrigger);
    return matchFolder && matchSearch && matchCategory;
  });

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
            Fluxos &amp; Funis 1x1
          </h1>
          <p className="text-xs text-zinc-500">
            Organize seus fluxos de WhatsApp, recuperação de checkout e pós-compra em pastas.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href="/integrations"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900"
          >
            <Plug className="h-3.5 w-3.5 text-amber-400" />
            Integrações
          </Link>
          <button
            onClick={() => {
              setNewFolder(selectedFolder === 'ALL' ? 'Geral' : selectedFolder);
              setShowCreateModal(true);
            }}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" /> Criar Novo Fluxo
          </button>
        </div>
      </div>

      {/* Collapsible Essential 1x1 Flows Strip */}
      <details
        key={funnels.length >= 3 ? 'collapsed' : 'expanded'}
        open={funnels.length < 3}
        className="group rounded-2xl border border-zinc-800/80 bg-[#111113] p-4"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            Fluxos Essenciais (1 clique para criar)
          </span>
          <span className="text-[10px] font-medium normal-case text-zinc-500 group-open:hidden">
            Mostrar modelos
          </span>
          <span className="hidden text-[10px] font-medium normal-case text-zinc-500 group-open:inline">
            Recolher
          </span>
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(
            [
              {
                key: 'welcome' as TemplateKey,
                trigger: 'welcome',
                folder: 'Geral',
                title: 'Boas-vindas 1x1',
                desc: 'Saudação + pergunta de qualificação na 1ª mensagem',
                tag: '1ª mensagem',
              },
              {
                key: 'pix' as TemplateKey,
                trigger: 'checkout_pix',
                folder: 'Recuperação Checkout',
                title: 'Recuperar PIX',
                desc: 'Aguarda 15 min e reenvia valor + código copia e cola',
                tag: 'Checkout',
              },
              {
                key: 'abandoned' as TemplateKey,
                trigger: 'checkout_abandoned',
                folder: 'Recuperação Checkout',
                title: 'Carrinho Abandonado',
                desc: 'Resgate consultivo com link direto de pagamento',
                tag: 'Checkout',
              },
              {
                key: 'post_purchase' as TemplateKey,
                trigger: 'checkout_approved',
                folder: 'Pós-Compra VIP',
                title: 'Pós-Compra VIP',
                desc: 'Adiciona tag, para outros fluxos e dá boas-vindas',
                tag: 'Venda aprovada',
              },
            ]
          ).map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setNewTemplate(card.key);
                setNewTrigger(card.trigger);
                setNewFolder(card.folder);
                setNewName(card.title);
                setShowCreateModal(true);
              }}
              className="flex min-w-0 flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-left transition hover:border-emerald-500/40 hover:bg-emerald-500/[0.03]"
            >
              <div>
                <span className="inline-flex rounded border border-zinc-800 bg-[#111113] px-1.5 py-0.5 text-[10px] text-zinc-400">
                  {card.tag}
                </span>
                <p className="mt-2 truncate text-xs font-semibold text-zinc-100">{card.title}</p>
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-zinc-500">{card.desc}</p>
              </div>
              <span className="mt-3 text-[11px] font-medium text-emerald-400">Usar modelo →</span>
            </button>
          ))}
        </div>
      </details>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Folders Sidebar */}
        <div className="h-fit space-y-3 rounded-xl border border-zinc-800/80 bg-[#111113] p-4 lg:col-span-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Pastas / Campanhas
          </div>

          <div className="space-y-1">
            <button
              onClick={() => setSelectedFolder('ALL')}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                selectedFolder === 'ALL'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              <span className="flex items-center gap-2">
                <GitBranch className="h-3.5 w-3.5" /> Todos os Fluxos
              </span>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                {funnels.length}
              </span>
            </button>

            {customFolders.map((folder) => {
              const count = funnels.filter((f) => f.folder === folder).length;
              return (
                <button
                  key={folder}
                  onClick={() => setSelectedFolder(folder)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    selectedFolder === folder
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Folder className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{folder}</span>
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleAddFolder} className="flex gap-1.5 border-t border-zinc-800/80 pt-2">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Nova pasta..."
              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="shrink-0 rounded-lg bg-zinc-800 p-1.5 text-zinc-200 hover:bg-zinc-700"
              title="Criar Pasta"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {/* Right Flows Table */}
        <div className="min-w-0 space-y-4 lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-[#111113] p-1 text-xs">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: '1x1', label: 'WhatsApp 1x1' },
                  { id: 'payment', label: 'Pagamentos / Checkout' },
                  { id: 'groups', label: 'Grupos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    categoryTab === tab.id
                      ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border border-zinc-800/80 bg-[#111113] px-3.5 py-2">
              <Search className="h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar fluxo por nome..."
                className="w-full bg-transparent text-xs text-zinc-200 outline-none placeholder:text-zinc-600"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#111113] p-12 text-center">
              <Sparkles className="mx-auto h-7 w-7 text-emerald-500/70" />
              <h3 className="mt-3 text-sm font-medium text-zinc-200">
                Nenhum fluxo encontrado neste filtro
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Crie um fluxo do zero ou use um template pronto de PIX, Carrinho Abandonado ou Pós-Compra VIP.
              </p>
              <button
                onClick={() => setShowCreateModal(true)}
                className="mt-4 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                + Criar Primeiro Fluxo
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-[#111113]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-[11px] uppercase text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Fluxo</th>
                    <th className="px-4 py-2.5">Pasta</th>
                    <th className="px-4 py-2.5">Gatilho</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filtered.map((f) => {
                    const trig = TRIGGER_LABELS[f.triggerType] || TRIGGER_LABELS.manual;
                    return (
                      <tr key={f.id} className="hover:bg-zinc-900/40">
                        <td className="px-4 py-3">
                          <button
                            onClick={() => handleToggle(f.id)}
                            className={`relative inline-flex h-4 w-8 items-center rounded-full transition ${
                              f.active ? 'bg-emerald-500' : 'bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${
                                f.active ? 'translate-x-4' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/funnels/${f.id}`}
                            className="font-medium text-zinc-100 hover:text-emerald-400"
                          >
                            {f.name}
                          </Link>
                          <div className="text-[11px] text-zinc-500">
                            {f._count?.nodes || 0} blocos · {f._count?.executions || 0} execuções
                            {f.productFilter ? ` · Produto: ${f.productFilter}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
                            <Folder className="h-3 w-3 text-zinc-500" /> {f.folder}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${trig.color}`}>
                            {trig.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              href={`/funnels/${f.id}`}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
                            >
                              Editar <ExternalLink className="h-3 w-3" />
                            </Link>
                            <button
                              onClick={() => handleDuplicate(f.id)}
                              className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800"
                              title="Duplicar"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(f.id, f.name)}
                              className="rounded-md p-1.5 text-rose-400 hover:bg-rose-500/10"
                              title="Excluir"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Create Funnel Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setCreateError('');
              setShowCreateModal(false);
            }
          }}
        >
          <form
            onSubmit={handleCreateFunnel}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111113] p-6 shadow-2xl"
          >
            <h2 className="text-base font-semibold text-zinc-100">Novo Fluxo de Automação</h2>

            <div>
              <label className="text-xs font-medium text-zinc-400">Nome do Fluxo</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex: Recuperação PIX 15min"
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-zinc-400">Pasta / Campanha</label>
                <select
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                >
                  {customFolders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-400">Gatilho</label>
                <select
                  value={newTrigger}
                  onChange={(e) => setNewTrigger(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="keyword">Palavra-chave</option>
                  <option value="welcome">Boas-vindas (1ª msg)</option>
                  <option value="media_fallback">Mídia (áudio/foto/PDF)</option>
                  <option value="default_fallback">Resposta Padrão</option>
                  <option value="group_join">Entrou no Grupo</option>
                  <option value="group_leave">Saiu do Grupo</option>
                  <option value="checkout_pix">PIX Pendente</option>
                  <option value="checkout_abandoned">Carrinho Abandonado</option>
                  <option value="checkout_boleto">Boleto Gerado</option>
                  <option value="checkout_approved">Compra Aprovada</option>
                  <option value="checkout_refunded">Reembolso / Chargeback</option>
                  <option value="checkout_subscription_canceled">Assinatura Cancelada</option>
                  <option value="survey_completed">Respondeu Pesquisa</option>
                  <option value="lead_score_threshold">Lead Score atingido</option>
                  <option value="tag_added">Tag Adicionada</option>
                  <option value="stage_changed">Etapa CRM Alterada</option>
                  <option value="manual">Manual / API</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-zinc-400">Começar de um Modelo</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {(
                  [
                    ['welcome', 'Boas-vindas & Qualificação'],
                    ['pix', 'Recuperar PIX ({{valor}})'],
                    ['abandoned', 'Carrinho Abandonado'],
                    ['post_purchase', 'Pós-Compra VIP'],
                    ['meteoric_open', 'Abertura de Grupos'],
                    ['blank', 'Começar em Branco'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    onClick={() => {
                      setNewTemplate(key);
                      if (key === 'pix') setNewTrigger('checkout_pix');
                      else if (key === 'abandoned') setNewTrigger('checkout_abandoned');
                      else if (key === 'post_purchase') setNewTrigger('checkout_approved');
                      else if (key === 'welcome') setNewTrigger('welcome');
                      else if (key === 'meteoric_open') setNewTrigger('manual');
                    }}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                      newTemplate === key
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {createError && (
              <p className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {createError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCreateError('');
                  setShowCreateModal(false);
                }}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingFunnel}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {creatingFunnel ? 'Criando...' : 'Criar & Abrir Editor →'}
              </button>
            </div>
          </form>
        </div>
      )}

      {actionError && (
        <div className="fixed bottom-4 right-4 z-[85] flex max-w-md items-center gap-3 rounded-xl border border-rose-500/40 bg-[#141417] px-4 py-3 text-xs text-rose-300 shadow-2xl">
          <span>{actionError}</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setActionError('')}
            className="text-zinc-400 hover:text-zinc-100"
          >
            ✕
          </button>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Excluir fluxo "${deleteTarget?.name || ''}"?`}
        description="Todas as etapas e conexões deste fluxo serão removidas."
        confirmLabel="Excluir fluxo"
        loading={deletingFunnel}
        onConfirm={() => void confirmDeleteFunnel()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

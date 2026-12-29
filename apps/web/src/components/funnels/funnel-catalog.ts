import type { CustomNodeData } from './FunnelNodeCard';

export type TriggerCategory = 'whatsapp' | 'payment' | 'group' | 'crm';

export interface TriggerCatalogItem {
  id: string;
  label: string;
  shortDesc: string;
  category: TriggerCategory;
  badgeClass: string;
  requiresIntegration?: boolean;
  unlockedVariables?: string[];
}

export const TRIGGER_CATEGORIES: readonly { id: TriggerCategory; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp 1x1' },
  { id: 'payment', label: 'Pagamentos' },
  { id: 'group', label: 'Grupos' },
  { id: 'crm', label: 'CRM & API' },
] as const;

export const TRIGGER_CATALOG: readonly TriggerCatalogItem[] = [
  {
    id: 'keyword',
    label: 'Palavra-chave',
    shortDesc: 'Dispara quando o lead enviar uma das palavras definidas.',
    category: 'whatsapp',
    badgeClass: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'welcome',
    label: 'Boas-vindas (1ª msg)',
    shortDesc: 'Dispara na primeira mensagem recebida de um novo lead.',
    category: 'whatsapp',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'media_fallback',
    label: 'Mídia (áudio/foto/PDF)',
    shortDesc: 'Responde automaticamente quando o lead enviar arquivo ou áudio.',
    category: 'whatsapp',
    badgeClass: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  },
  {
    id: 'default_fallback',
    label: 'Resposta Padrão',
    shortDesc: 'Acionado quando nenhuma outra palavra-chave combinar.',
    category: 'whatsapp',
    badgeClass: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  },
  {
    id: 'checkout_pix',
    label: 'PIX Pendente',
    shortDesc: 'Quando um pedido gera PIX aguardando pagamento no checkout.',
    category: 'payment',
    badgeClass: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{valor}}', '{{pix_copia_cola}}', '{{plataforma}}', '{{codigo_pedido}}'],
  },
  {
    id: 'checkout_abandoned',
    label: 'Carrinho Abandonado',
    shortDesc: 'Quando o cliente preenche dados e sai sem finalizar o pagamento.',
    category: 'payment',
    badgeClass: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{valor}}', '{{checkout_url}}', '{{plataforma}}', '{{oferta}}'],
  },
  {
    id: 'checkout_boleto',
    label: 'Boleto Gerado',
    shortDesc: 'Envia lembrete e link direto assim que um boleto é emitido.',
    category: 'payment',
    badgeClass: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{valor}}', '{{link_boleto}}', '{{plataforma}}', '{{codigo_pedido}}'],
  },
  {
    id: 'checkout_approved',
    label: 'Compra Aprovada',
    shortDesc: 'Inicia boas-vindas VIP, entrega de acesso e para recuperações.',
    category: 'payment',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{valor}}', '{{metodo_pagamento}}', '{{parcelas}}', '{{plataforma}}', '{{codigo_pedido}}'],
  },
  {
    id: 'checkout_refunded',
    label: 'Reembolso / Chargeback',
    shortDesc: 'Encerra onboarding e aciona fluxo de retenção ou suporte.',
    category: 'payment',
    badgeClass: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{valor}}', '{{plataforma}}', '{{codigo_pedido}}'],
  },
  {
    id: 'checkout_subscription_canceled',
    label: 'Assinatura Cancelada',
    shortDesc: 'Dispara quando uma assinatura recorrente é cancelada ou atrasa.',
    category: 'payment',
    badgeClass: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
    requiresIntegration: true,
    unlockedVariables: ['{{produto}}', '{{oferta}}', '{{plataforma}}', '{{codigo_pedido}}'],
  },
  {
    id: 'group_join',
    label: 'Entrou no Grupo',
    shortDesc: 'Envia boas-vindas no privado quando alguém entra no grupo.',
    category: 'group',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'group_leave',
    label: 'Saiu do Grupo',
    shortDesc: 'Aciona mensagem de resgate quando um participante sai.',
    category: 'group',
    badgeClass: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  },
  {
    id: 'group_poll_vote',
    label: 'Votou em enquete do grupo',
    shortDesc: 'Chama no privado quem votar em uma enquete do grupo (ex.: enviar link pessoal).',
    category: 'group',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'survey_completed',
    label: 'Respondeu Pesquisa',
    shortDesc: 'Dispara quando o lead conclui a pesquisa (filtre por quente, morno ou frio).',
    category: 'crm',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    unlockedVariables: ['{{lead_score}}', '{{temperatura}}', '{{resumo_pesquisa}}'],
  },
  {
    id: 'link_clicked',
    label: 'Clicou no Link',
    shortDesc: 'Dispara quando o lead clica em um link rastreado enviado no fluxo.',
    category: 'crm',
    badgeClass: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'lead_score_threshold',
    label: 'Lead Score atingido',
    shortDesc: 'Dispara quando o lead atinge ou ultrapassa uma pontuação mínima.',
    category: 'crm',
    badgeClass: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    unlockedVariables: ['{{lead_score}}', '{{temperatura}}'],
  },
  {
    id: 'tag_added',
    label: 'Etiqueta Adicionada',
    shortDesc: 'Dispara quando o lead recebe uma etiqueta no CRM ou funil.',
    category: 'crm',
    badgeClass: 'border-teal-500/30 bg-teal-500/15 text-teal-300',
  },
  {
    id: 'stage_changed',
    label: 'Etapa CRM Alterada',
    shortDesc: 'Dispara quando o card muda de coluna no Kanban.',
    category: 'crm',
    badgeClass: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'manual',
    label: 'Manual / Webhook API',
    shortDesc: 'Iniciado manualmente na ficha do lead, subfunil ou webhook único.',
    category: 'crm',
    badgeClass: 'border-zinc-700 bg-zinc-800 text-zinc-300',
  },
];

export const TRIGGER_MAP = new Map(TRIGGER_CATALOG.map((t) => [t.id, t]));

export interface BlockCatalogItem {
  key: string;
  type: Exclude<CustomNodeData['nodeType'], 'start' | 'audio' | 'message'>;
  variant?: 'tags' | 'crm';
  category: 'communication' | 'logic' | 'crm' | 'groups_api';
  label: string;
  desc: string;
  accentClass: string;
}

export const BLOCK_CATEGORIES: readonly { id: BlockCatalogItem['category']; label: string }[] = [
  { id: 'communication', label: 'Comunicação' },
  { id: 'logic', label: 'Lógica & Tempo' },
  { id: 'crm', label: 'Etiquetas & CRM' },
  { id: 'groups_api', label: 'Grupos & API' },
] as const;

export const BLOCK_CATALOG: readonly BlockCatalogItem[] = [
  {
    key: 'content',
    type: 'content',
    category: 'communication',
    label: 'Bloco WhatsApp',
    desc: 'Texto, áudio, mídia e botões',
    accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  },
  {
    key: 'menu',
    type: 'menu',
    category: 'communication',
    label: 'Enquete / Botões',
    desc: 'Opções com caminhos',
    accentClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  },
  {
    key: 'delay',
    type: 'delay',
    category: 'logic',
    label: 'Espera Inteligente',
    desc: 'Seg, min, hrs ou dias',
    accentClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  },
  {
    key: 'wait_reply',
    type: 'wait_reply',
    category: 'logic',
    label: 'Capturar Resposta',
    desc: 'Salva resposta no CRM',
    accentClass: 'bg-orange-500/15 text-orange-400 border-orange-500/25',
  },
  {
    key: 'condition',
    type: 'condition',
    category: 'logic',
    label: 'Condição (Se/Senão)',
    desc: 'Desvia por regra',
    accentClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  },
  {
    key: 'randomizer',
    type: 'randomizer',
    category: 'logic',
    label: 'Teste A/B',
    desc: 'Divide tráfego (%)',
    accentClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
  },
  {
    key: 'end',
    type: 'end',
    category: 'logic',
    label: 'Fim do Fluxo',
    desc: 'Encerra para o lead',
    accentClass: 'bg-rose-500/15 text-rose-400 border-rose-500/25',
  },
  {
    key: 'tags',
    type: 'tag',
    variant: 'tags',
    category: 'crm',
    label: 'Etiquetas',
    desc: 'Aplicar ou remover',
    accentClass: 'bg-teal-500/15 text-teal-400 border-teal-500/25',
  },
  {
    key: 'crm',
    type: 'tag',
    variant: 'crm',
    category: 'crm',
    label: 'Ações CRM',
    desc: 'Etapa, score e campos',
    accentClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  },
  {
    key: 'subfunnel',
    type: 'subfunnel',
    category: 'crm',
    label: 'Outro Fluxo',
    desc: 'Encaminha para funil',
    accentClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
  },
  {
    key: 'group_action',
    type: 'group_action',
    category: 'groups_api',
    label: 'Ação em Grupos',
    desc: 'Aviso, abrir ou remover',
    accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  },
  {
    key: 'webhook',
    type: 'webhook',
    category: 'groups_api',
    label: 'Webhook Externo',
    desc: 'Envia dados via POST',
    accentClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  },
];

export const TAG_ACTION_TYPES = ['add_tag', 'remove_tag'] as const;

export const TAG_PRESETS = ['comprador', 'vip', 'reembolso', 'interessado'] as const;

export const TEMPERATURE_OPTIONS = [
  { value: 'hot', label: 'Quente', activeClass: 'border-rose-500/50 bg-rose-500/15 text-rose-300' },
  { value: 'warm', label: 'Morno', activeClass: 'border-amber-500/50 bg-amber-500/15 text-amber-300' },
  { value: 'cold', label: 'Frio', activeClass: 'border-sky-500/50 bg-sky-500/15 text-sky-300' },
] as const;

export const CRM_ACTION_OPTIONS = [
  { value: 'set_stage', label: 'Mover etapa no funil', hint: 'Atualiza a coluna no CRM' },
  { value: 'set_field', label: 'Preencher campo', hint: 'Salva valor personalizado no lead' },
  { value: 'clear_field', label: 'Limpar campo', hint: 'Remove valor salvo no lead' },
  { value: 'add_lead_score', label: 'Somar ou subtrair pontos', hint: 'Ajusta o Lead Score' },
  { value: 'set_temperature', label: 'Definir temperatura', hint: 'Quente, Morno ou Frio' },
  { value: 'remove_from_campaign_group', label: 'Remover lead de grupos', hint: 'Tira dos grupos da campanha' },
  { value: 'stop_other_funnels', label: 'Encerrar outros fluxos', hint: 'Cancela sequências paralelas' },
  { value: 'pause_bot', label: 'Pausar automação', hint: 'Passa para atendimento humano' },
  { value: 'notify_team', label: 'Avisar equipe', hint: 'Envia alerta no WhatsApp' },
] as const;

export const LEGACY_TAG_ACTION_OPTIONS = [
  { value: 'add_tag', label: 'Aplicar etiqueta', hint: 'Adiciona etiqueta ao lead' },
  { value: 'remove_tag', label: 'Remover etiqueta', hint: 'Retira etiqueta do lead' },
] as const;

export function inferTagNodeVariant(data: {
  variant?: unknown;
  actions?: unknown;
  tag?: unknown;
}): 'tags' | 'crm' {
  if (data.variant === 'tags') return 'tags';
  if (data.variant === 'crm') return 'crm';
  const actions = Array.isArray(data.actions)
    ? (data.actions as Array<{ type?: string }>)
    : [];
  if (actions.length === 0) {
    return data.tag ? 'tags' : 'crm';
  }
  const allTags = actions.every(
    (op) => op.type === 'add_tag' || op.type === 'remove_tag',
  );
  return allTags ? 'tags' : 'crm';
}

export const CRM_STAGES = [
  { id: 'new', label: 'Novo Lead' },
  { id: 'qualified', label: 'Qualificado / Grupo' },
  { id: 'pending_pay', label: 'PIX / Boleto' },
  { id: 'abandoned', label: 'Abandonou Checkout' },
  { id: 'buyer', label: 'Comprador' },
  { id: 'lost', label: 'Sem Interesse' },
] as const;

export interface VariableGroup {
  group: string;
  items: { token: string; label: string }[];
}

export const FUNNEL_VARIABLES: readonly VariableGroup[] = [
  {
    group: 'Lead & Score',
    items: [
      { token: '{{primeiro_nome}}', label: '1º Nome' },
      { token: '{{nome}}', label: 'Nome completo' },
      { token: '{{email}}', label: 'E-mail' },
      { token: '{{telefone}}', label: 'Telefone' },
      { token: '{{lead_score}}', label: 'Lead Score' },
      { token: '{{temperatura}}', label: 'Temperatura' },
      { token: '{{resumo_pesquisa}}', label: 'Resumo Pesquisa' },
      { token: '{{ultima_resposta}}', label: 'Última resposta' },
      { token: '{{ltv}}', label: 'LTV total' },
    ],
  },
  {
    group: 'Compra & Checkout',
    items: [
      { token: '{{produto}}', label: 'Produto' },
      { token: '{{valor}}', label: 'Valor (R$)' },
      { token: '{{plataforma}}', label: 'Plataforma' },
      { token: '{{metodo_pagamento}}', label: 'Método pgto' },
      { token: '{{parcelas}}', label: 'Parcelas' },
      { token: '{{codigo_pedido}}', label: 'Cód. pedido' },
      { token: '{{pix_copia_cola}}', label: 'PIX copia/cola' },
      { token: '{{link_boleto}}', label: 'Link boleto' },
      { token: '{{checkout_url}}', label: 'Link checkout' },
      { token: '{{oferta}}', label: 'Oferta' },
      { token: '{{cupom}}', label: 'Cupom' },
    ],
  },
];

export function formatDurationPtBr(seconds?: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s === 0) return '0s';
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const min = Math.round(s / 60);
    return `${min} min`;
  }
  if (s < 86400) {
    const hrs = Number((s / 3600).toFixed(1));
    return `${hrs}h`;
  }
  const days = Number((s / 86400).toFixed(1));
  if (days >= 365 && days % 365 === 0) {
    const years = days / 365;
    return `${days} dias (${years} ano${years === 1 ? '' : 's'})`;
  }
  return `${days} dia${days === 1 ? '' : 's'}`;
}

export interface IntegrationSummaryItem {
  id: string;
  name: string;
  webhookUrl: string;
  eventsCount: number;
  hasSecret: boolean;
  connected: boolean;
  enabled: boolean;
}

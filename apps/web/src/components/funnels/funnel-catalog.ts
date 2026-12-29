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
    shortDesc: 'Dispara quando o lead conclui a pesquisa (filtre por hot, warm ou cold).',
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
  type: Exclude<CustomNodeData['nodeType'], 'start' | 'audio' | 'message'>;
  category: 'communication' | 'logic' | 'crm' | 'groups_api';
  label: string;
  desc: string;
  accentClass: string;
}

export const BLOCK_CATEGORIES: readonly { id: BlockCatalogItem['category']; label: string }[] = [
  { id: 'communication', label: 'Comunicação' },
  { id: 'logic', label: 'Lógica & Tempo' },
  { id: 'crm', label: 'CRM & Ações' },
  { id: 'groups_api', label: 'Grupos & API' },
] as const;

export const BLOCK_CATALOG: readonly BlockCatalogItem[] = [
  {
    type: 'content',
    category: 'communication',
    label: 'Bloco WhatsApp',
    desc: 'Texto, áudio, imagem, vídeo, PDF, pausas e botões no mesmo card',
    accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  },
  {
    type: 'menu',
    category: 'communication',
    label: 'Enquete / Botões',
    desc: 'Opções clicáveis com caminhos diferentes por escolha',
    accentClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  },
  {
    type: 'delay',
    category: 'logic',
    label: 'Espera Inteligente',
    desc: 'Aguardar seg/min/hrs/dias com horário comercial e seg–sex',
    accentClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  },
  {
    type: 'wait_reply',
    category: 'logic',
    label: 'Capturar Resposta',
    desc: 'Aguarda o lead responder, valida (e-mail/CPF) e salva no CRM',
    accentClass: 'bg-orange-500/15 text-orange-400 border-orange-500/25',
  },
  {
    type: 'condition',
    category: 'logic',
    label: 'Condição (Se / Senão)',
    desc: 'Desvia por pontuação, pesquisa, compra, etiqueta, etapa ou resposta',
    accentClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
  },
  {
    type: 'randomizer',
    category: 'logic',
    label: 'Teste A/B',
    desc: 'Divide leads entre Caminho A e Caminho B por percentual',
    accentClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
  },
  {
    type: 'end',
    category: 'logic',
    label: 'Fim do Fluxo',
    desc: 'Para e encerra a execução do funil para este lead',
    accentClass: 'bg-rose-500/15 text-rose-400 border-rose-500/25',
  },
  {
    type: 'tag',
    category: 'crm',
    label: 'Etiquetas & Ações CRM',
    desc: 'Adicionar ou remover etiqueta, pontuação, temperatura e etapa',
    accentClass: 'bg-teal-500/15 text-teal-400 border-teal-500/25',
  },
  {
    type: 'subfunnel',
    category: 'crm',
    label: 'Conectar Outro Fluxo',
    desc: 'Encaminha o lead automaticamente para outro funil ativo',
    accentClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
  },
  {
    type: 'group_action',
    category: 'groups_api',
    label: 'Ação em Grupos',
    desc: 'Envia aviso, abre/fecha grupos ou remove comprador da campanha',
    accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
  },
  {
    type: 'webhook',
    category: 'groups_api',
    label: 'Webhook Externo',
    desc: 'Envia POST JSON com lead e dados de compra (n8n / Make / API)',
    accentClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
  },
];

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

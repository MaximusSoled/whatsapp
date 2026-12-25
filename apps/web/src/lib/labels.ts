export const EXECUTION_STATUS_LABELS: Record<string, string> = {
  completed: 'Concluído',
  running: 'Em andamento',
  waiting_reply: 'Aguardando resposta',
  waiting_delay: 'Próximo envio agendado',
  paused: 'Pausado',
  canceled: 'Cancelado',
  failed: 'Falhou',
};

export const INSTANCE_STATUS_LABELS: Record<string, string> = {
  connected: 'Conectado',
  qr_pending: 'Aguardando QR Code',
  disconnected: 'Desconectado',
};

export const BROADCAST_STATUS_LABELS: Record<string, string> = {
  draft: 'Rascunho',
  queued: 'Na fila',
  scheduled: 'Agendado',
  running: 'Enviando',
  paused: 'Pausado',
  completed: 'Concluído',
  failed: 'Falhou',
};

export const LEAD_EVENT_LABELS: Record<string, string> = {
  page_view: 'Visitou página',
  link_click: 'Clicou no link',
  group_join: 'Entrou no grupo',
  group_leave: 'Saiu do grupo',
  message_received: 'Enviou mensagem',
  funnel_started: 'Iniciou funil',
  funnel_completed: 'Concluiu funil',
  broadcast_sent: 'Disparo enviado',
  spam_removed: 'Removido pelo anti-spam',
  tag_added: 'Tag adicionada',
  stage_changed: 'Mudou de etapa',
  note_added: 'Nota interna',
  purchase_approved: 'Compra aprovada',
  pix_pending: 'PIX gerado',
  boleto_pending: 'Boleto gerado',
  abandoned_cart: 'Carrinho abandonado',
  purchase_refunded: 'Reembolso',
  subscription_canceled: 'Assinatura cancelada',
  funnel_webhook: 'Integração externa',
  checkout_event: 'Evento de checkout',
  survey_completed: 'Respondeu Pesquisa',
};

export function formatExecutionStatus(status?: string | null): string {
  if (!status) return 'Desconhecido';
  return EXECUTION_STATUS_LABELS[status] || status;
}

export function formatInstanceStatus(status?: string | null): string {
  if (!status) return 'Desconectado';
  return INSTANCE_STATUS_LABELS[status] || status;
}

export function formatBroadcastStatus(status?: string | null): string {
  if (!status) return 'Rascunho';
  return BROADCAST_STATUS_LABELS[status] || status;
}

export function formatLeadEventType(eventType?: string | null): string {
  if (!eventType) return 'Evento';
  return LEAD_EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ');
}

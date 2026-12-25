export type CrmStage = 'new' | 'qualified' | 'pending_pay' | 'abandoned' | 'buyer' | 'lost';

export interface KanbanColumnDef {
  id: CrmStage;
  label: string;
  accent: string;
  dot: string;
  emptyHint: string;
}

export const KANBAN_COLUMNS: KanbanColumnDef[] = [
  {
    id: 'new',
    label: 'Novo Lead',
    accent: 'border-t-zinc-500',
    dot: 'bg-zinc-400',
    emptyHint: 'Arraste um lead aqui',
  },
  {
    id: 'qualified',
    label: 'Qualificado / Grupo',
    accent: 'border-t-sky-500',
    dot: 'bg-sky-400',
    emptyHint: 'Leads em grupo ou pesquisa',
  },
  {
    id: 'pending_pay',
    label: 'PIX / Boleto',
    accent: 'border-t-amber-500',
    dot: 'bg-amber-400',
    emptyHint: 'Aguardando pagamento',
  },
  {
    id: 'abandoned',
    label: 'Abandonou Checkout',
    accent: 'border-t-orange-500',
    dot: 'bg-orange-400',
    emptyHint: 'Carrinhos para recuperar',
  },
  {
    id: 'buyer',
    label: 'Comprador',
    accent: 'border-t-emerald-500',
    dot: 'bg-emerald-400',
    emptyHint: 'Compras aprovadas',
  },
  {
    id: 'lost',
    label: 'Sem Interesse',
    accent: 'border-t-rose-500',
    dot: 'bg-rose-400',
    emptyHint: 'Desqualificados / reembolso',
  },
];

const VALID_STAGES = new Set<CrmStage>([
  'new',
  'qualified',
  'pending_pay',
  'abandoned',
  'buyer',
  'lost',
]);

export function resolveLeadStage(contact: {
  ltvCents?: number | null;
  tags?: string[] | null;
  customFields?: Record<string, unknown> | null;
  events?: Array<{ eventType: string }> | null;
}): CrmStage {
  const cfStage = contact.customFields?.crmStage;
  if (cfStage === 'in_funnel') {
    return 'qualified';
  }
  if (typeof cfStage === 'string' && VALID_STAGES.has(cfStage as CrmStage)) {
    return cfStage as CrmStage;
  }

  const tags = (contact.tags || []).map((t) => t.toLowerCase());
  const eventTypes = (contact.events || []).map((e) => e.eventType);

  if (
    (contact.ltvCents || 0) > 0 ||
    tags.includes('comprador') ||
    eventTypes.includes('purchase_approved')
  ) {
    return 'buyer';
  }
  if (
    tags.includes('reembolso') ||
    tags.includes('assinatura-cancelada') ||
    tags.includes('sem-interesse')
  ) {
    return 'lost';
  }
  if (
    tags.includes('pix-pendente') ||
    tags.includes('boleto-pendente') ||
    eventTypes.includes('pix_pending') ||
    eventTypes.includes('boleto_pending')
  ) {
    return 'pending_pay';
  }
  if (tags.includes('carrinho-abandonado') || eventTypes.includes('abandoned_cart')) {
    return 'abandoned';
  }
  if (
    tags.includes('lead-quente') ||
    eventTypes.includes('survey_completed') ||
    eventTypes.includes('group_join')
  ) {
    return 'qualified';
  }
  return 'new';
}

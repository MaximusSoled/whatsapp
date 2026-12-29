import { isValidHttpUrl } from '../../lib/url-safety.js';
import { extractTrackingParams, type TrackingParams } from '../leads/tracking.service.js';

export type PaymentPlatformId =
  | 'hotmart'
  | 'kiwify'
  | 'ticto'
  | 'eduzz'
  | 'hubla'
  | 'greenn'
  | 'kirvano'
  | 'cakto'
  | 'braip'
  | 'generic';

export type CheckoutEventType =
  | 'abandoned_cart'
  | 'pix_pending'
  | 'boleto_pending'
  | 'purchase_approved'
  | 'purchase_refunded'
  | 'subscription_canceled'
  | 'unknown';

export interface PaymentPlatformMeta {
  id: PaymentPlatformId;
  name: string;
  shortDesc: string;
  category: 'Infoprodutos' | 'Checkout & Assinaturas' | 'Personalizado';
  secretFieldLabel: string;
  secretHeaderHint: string;
  supportedEvents: CheckoutEventType[];
  setupSteps: string[];
}

export interface NormalizedCheckoutEvent {
  eventType: CheckoutEventType;
  provider: PaymentPlatformId;
  providerLabel: string;
  phone: string;
  name?: string;
  email?: string;
  productName?: string;
  offerName?: string;
  amountCents?: number;
  amountFormatted?: string;
  paymentMethod?: string;
  installments?: number;
  transactionId?: string;
  statusLabel: string;
  coupon?: string;
  pixCode?: string;
  boletoUrl?: string;
  checkoutUrl?: string;
  tracking?: TrackingParams;
}

const ALL_EVENTS: CheckoutEventType[] = [
  'purchase_approved',
  'pix_pending',
  'boleto_pending',
  'abandoned_cart',
  'purchase_refunded',
  'subscription_canceled',
];

export const PAYMENT_PLATFORMS: readonly PaymentPlatformMeta[] = [
  {
    id: 'hotmart',
    name: 'Hotmart',
    shortDesc: 'Webhook v2.0 com suporte a Hottok, PIX, boleto, abandono e assinaturas.',
    category: 'Infoprodutos',
    secretFieldLabel: 'Hottok da Hotmart',
    secretHeaderHint: 'Enviado no header X-Hotmart-Hottok ou no campo hottok.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Hotmart → Ferramentas → Webhook (API e Notificações).',
      'Clique em "+ Cadastrar Webhook" e escolha o produto (ou todos).',
      'Cole a URL do Webhook acima e selecione a versão 2.0.0.',
      'Marque: Compra Aprovada, Aguardando Pagamento, Boleto Impresso, Abandono, Reembolso e Assinatura Cancelada.',
      'Copie o Hottok da aba "Autenticação" e salve aqui para validar os envios.',
    ],
  },
  {
    id: 'kiwify',
    name: 'Kiwify',
    shortDesc: 'Captura PIX gerado, boleto, carrinho abandonado, vendas e UTMs da Kiwify.',
    category: 'Infoprodutos',
    secretFieldLabel: 'Token da Kiwify',
    secretHeaderHint: 'Informe como ?token=SEU_TOKEN na URL ou header x-webhook-secret.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Kiwify → Apps → Webhooks → Criar Webhook.',
      'Dê o nome "ZapLaunch" e cole a URL do Webhook acima.',
      'Se configurar token de segurança aqui, adicione ?token=SEU_TOKEN ao final da URL.',
      'Marque os eventos: PIX gerado, Boleto gerado, Carrinho abandonado, Compra aprovada, Reembolso e Assinatura cancelada.',
      'Clique em "Testar" ou use o simulador ao lado para conferir no CRM.',
    ],
  },
  {
    id: 'ticto',
    name: 'Ticto',
    shortDesc: 'Extrai telefone estruturado (DDI/DDD/número), centavos, PIX e oferta.',
    category: 'Infoprodutos',
    secretFieldLabel: 'Token de Segurança Ticto',
    secretHeaderHint: 'Aceito em ?token=..., header x-webhook-secret ou campo token.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Ticto → Configurações → Integrações → Webhooks.',
      'Adicione um novo webhook apontando para a URL acima.',
      'Selecione os eventos de Carrinho Abandonado, Aguardando Pagamento, Compra Aprovada, Reembolso e Cancelamento.',
      'Se usar token de validação, configure o mesmo valor abaixo.',
      'Salve e faça um envio de teste para confirmar a chegada do evento.',
    ],
  },
  {
    id: 'eduzz',
    name: 'Eduzz',
    shortDesc: 'Compatível com Webhook clássico (trans_status) e eventos Eduzz v2.',
    category: 'Infoprodutos',
    secretFieldLabel: 'Token / API Key Eduzz',
    secretHeaderHint: 'Aceito em ?token=..., header apikey ou campo api_key.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Eduzz → Órbita / MyEduzz → Integrações → Webhook.',
      'Crie uma nova URL de notificação com o endereço acima.',
      'Habilite faturas pagas, faturas abertas (PIX/Boleto), abandono e reembolsos.',
      'Salve o token secreto aqui se desejar validação estrita.',
    ],
  },
  {
    id: 'hubla',
    name: 'Hubla',
    shortDesc: 'Ideal para comunidades, grupos pagos, recorrência e assinaturas.',
    category: 'Checkout & Assinaturas',
    secretFieldLabel: 'Token de Autenticação Hubla',
    secretHeaderHint: 'Enviado no header x-hubla-token ou x-webhook-secret.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Hubla → Configurações → Integrações → Webhooks.',
      'Adicione a URL acima e copie o Token de Webhook gerado pela Hubla.',
      'Cole o token no campo abaixo para proteger o endpoint.',
      'Ative os eventos de fatura paga, fatura criada, abandono, reembolso e cancelamento.',
    ],
  },
  {
    id: 'greenn',
    name: 'Greenn',
    shortDesc: 'Sincroniza vendas, PIX copia e cola, boleto e status de assinatura.',
    category: 'Checkout & Assinaturas',
    secretFieldLabel: 'Token Greenn',
    secretHeaderHint: 'Aceito em ?secret=..., header x-webhook-secret ou Bearer.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Greenn → Integrações → Webhooks.',
      'Cadastre a URL acima e selecione os produtos desejados.',
      'Ative: Venda Paga, Aguardando Pagamento, Abandono e Reembolso.',
      'Opcionalmente, defina um segredo e envie via ?secret=SEU_SEGREDO.',
    ],
  },
  {
    id: 'kirvano',
    name: 'Kirvano',
    shortDesc: 'Suporta valores formatados em R$, PIX gerado, boleto e reembolsos.',
    category: 'Checkout & Assinaturas',
    secretFieldLabel: 'Token Kirvano',
    secretHeaderHint: 'Aceito em security-token, x-webhook-secret ou ?token=....',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Kirvano → Integrações → Webhooks → Criar.',
      'Cole a URL do Webhook acima.',
      'Marque Compra Aprovada, PIX Gerado, Boleto Gerado, Abandono, Reembolso e Cancelamento.',
      'Se configurar token de segurança, preencha o mesmo valor abaixo.',
    ],
  },
  {
    id: 'cakto',
    name: 'Cakto',
    shortDesc: 'Captura checkout, QR Code PIX, boleto, reembolso e chargeback.',
    category: 'Checkout & Assinaturas',
    secretFieldLabel: 'Secret Cakto',
    secretHeaderHint: 'Aceito em x-webhook-secret, ?secret=... ou campo secret.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Cakto → Integrações → Webhooks.',
      'Informe a URL acima e selecione todos os eventos de venda e abandono.',
      'Adicione o segredo abaixo caso sua conta Cakto utilize assinatura de token.',
    ],
  },
  {
    id: 'braip',
    name: 'Braip',
    shortDesc: 'Mapeia códigos trans_status_code, método de pagamento e valor em centavos.',
    category: 'Infoprodutos',
    secretFieldLabel: 'Chave / Token Braip',
    secretHeaderHint: 'Aceito em ?token=..., x-webhook-secret ou campo basic_authentication.',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Acesse Braip → Ferramentas → Postback / Webhooks.',
      'Crie um postback apontando para a URL acima.',
      'Selecione Aguardando Pagamento, Pagamento Aprovado, Cancelada/Reembolso e Abandono.',
      'Salve a chave de autenticação abaixo se ativar na Braip.',
    ],
  },
  {
    id: 'generic',
    name: 'Webhook Genérico (JSON)',
    shortDesc: 'Para n8n, Make, Zapier, WooCommerce, Yampi, Appmax ou checkout próprio.',
    category: 'Personalizado',
    secretFieldLabel: 'Segredo do Webhook (x-webhook-secret)',
    secretHeaderHint: 'Envie no header x-webhook-secret, Authorization: Bearer ou ?secret=....',
    supportedEvents: ALL_EVENTS,
    setupSteps: [
      'Configure seu checkout/n8n/Make para enviar um POST JSON para a URL acima.',
      'Envie os campos: event, telefone (ou phone), nome, email, produto, valor (ou valor_centavos).',
      'Campos extras suportados: pix_copia_cola, link_boleto, checkout_url, codigo_pedido, metodo_pagamento, parcelas, oferta, cupom.',
      'Use o header x-webhook-secret se definir um segredo abaixo.',
    ],
  },
];

export const PAYMENT_PLATFORM_MAP = new Map<PaymentPlatformId, PaymentPlatformMeta>(
  PAYMENT_PLATFORMS.map((p) => [p.id, p]),
);

export const EVENT_STATUS_LABELS: Record<CheckoutEventType, string> = {
  abandoned_cart: 'Carrinho Abandonado',
  pix_pending: 'PIX Pendente',
  boleto_pending: 'Boleto Gerado',
  purchase_approved: 'Compra Aprovada',
  purchase_refunded: 'Reembolsada',
  subscription_canceled: 'Assinatura Cancelada',
  unknown: 'Evento de Checkout',
};

export function resolvePlatformId(raw: string): PaymentPlatformId {
  const clean = raw.trim().toLowerCase() as PaymentPlatformId;
  return PAYMENT_PLATFORM_MAP.has(clean) ? clean : 'generic';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstNonEmpty(...values: unknown[]): string | undefined {
  for (const val of values) {
    if (val === undefined || val === null) continue;
    const str = String(val).trim();
    if (str) return str;
  }
  return undefined;
}

function safeOptionalHttpUrl(raw: unknown): string | undefined {
  const s = firstNonEmpty(raw);
  if (!s) return undefined;
  return isValidHttpUrl(s) ? s : undefined;
}

export function formatCentsBRL(cents?: number): string | undefined {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) return undefined;
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Parses a monetary value into integer centavos respecting explicit unit rules.
 * Never uses magic `< 1000` thresholds that break products >= R$ 1.000,00.
 */
export function parseBrlToCents(raw: unknown, defaultUnit: 'reais' | 'cents'): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return undefined;
    return defaultUnit === 'cents' ? Math.round(raw) : Math.round(raw * 100);
  }

  const rawStr = String(raw).trim();
  if (!rawStr) return undefined;

  // Detect formatted currency / decimal strings (e.g. "R$ 1.497,00", "497,90", "1497.50")
  const hasCurrencySymbol = /R\$|BRL/i.test(rawStr);
  const cleaned = rawStr.replace(/[^\d.,-]/g, '');
  if (!cleaned) return undefined;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    const normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : undefined;
  }

  if (hasComma) {
    const parsed = Number(cleaned.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : undefined;
  }

  if (hasDot) {
    const parts = cleaned.split('.');
    // If single dot with 1-2 decimal digits -> decimal reais (e.g. "1497.00" or "99.9")
    if (parts.length === 2 && parts[1].length <= 2) {
      const parsed = Number(cleaned);
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : undefined;
    }
    // Otherwise thousands dot separator (e.g. "1.497")
    const parsed = Number(cleaned.replace(/\./g, ''));
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return hasCurrencySymbol || defaultUnit === 'reais' ? Math.round(parsed * 100) : Math.round(parsed);
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  if (hasCurrencySymbol || defaultUnit === 'reais') return Math.round(parsed * 100);
  return Math.round(parsed);
}

/**
 * Normalizes phone numbers from string or Ticto structured objects ({ ddi, ddd, number }).
 */
export function normalizeBrPhone(raw: unknown, ddiHint?: unknown): string {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const ddi = String(obj.ddi ?? ddiHint ?? '55').replace(/\D/g, '');
    const ddd = String(obj.ddd ?? '').replace(/\D/g, '');
    const num = String(obj.number ?? obj.phone ?? '').replace(/\D/g, '');
    const combined = `${ddi}${ddd}${num}`;
    return combined.length >= 8 ? combined : '';
  }

  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits || digits.length < 8) return '';

  const ddiDigits = String(ddiHint ?? '').replace(/\D/g, '');
  if (ddiDigits && !digits.startsWith(ddiDigits) && digits.length <= 11) {
    return `${ddiDigits}${digits}`;
  }

  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

function normalizePaymentMethodLabel(raw?: string): string | undefined {
  if (!raw) return undefined;
  const low = raw.trim().toLowerCase();
  if (low === '1' || low.includes('boleto') || low.includes('billet') || low.includes('bank_slip')) {
    return 'Boleto';
  }
  if (low === '5' || low.includes('pix')) return 'PIX';
  if (low === '2' || low.includes('credit') || low.includes('cartao') || low.includes('cartão') || low.includes('card')) {
    return 'Cartão de Crédito';
  }
  if (low.includes('debit') || low.includes('débito')) return 'Cartão de Débito';
  if (low.includes('paypal')) return 'PayPal';
  if (low.includes('two_cards') || low.includes('dois_cartoes')) return 'Dois Cartões';
  return raw.trim();
}

function parseInstallments(raw: unknown): number | undefined {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1 || num > 48) return undefined;
  return Math.round(num);
}

function classifyGenericEvent(rawEvent: string, paymentMethod?: string): CheckoutEventType {
  const ev = rawEvent.toLowerCase();
  const pm = (paymentMethod || '').toLowerCase();

  if (
    ev.includes('refund') ||
    ev.includes('chargeback') ||
    ev.includes('chargedback') ||
    ev.includes('protest') ||
    ev.includes('reembols') ||
    ev.includes('estorn')
  ) {
    return 'purchase_refunded';
  }
  if (
    ev.includes('subscription_cancel') ||
    ev.includes('subscription.cancel') ||
    ev.includes('assinatura_cancel') ||
    ev.includes('canceled_subscription') ||
    ev.includes('subscription_late')
  ) {
    return 'subscription_canceled';
  }
  if (
    ev.includes('expired') ||
    ev.includes('expirado') ||
    ev.includes('canceled') ||
    ev.includes('cancelled') ||
    ev.includes('cancelad') ||
    ev.includes('refused') ||
    ev.includes('recusad') ||
    ev.includes('declined') ||
    ev.includes('failed') ||
    ev.includes('falh')
  ) {
    return 'unknown';
  }
  if (
    ev.includes('abandon') ||
    ev.includes('out_of_shopping_cart') ||
    ev.includes('shopping_cart') ||
    /(^|[^a-z])cart([^a-z]|$)/.test(ev)
  ) {
    return 'abandoned_cart';
  }
  if (ev.includes('pix') && !ev.includes('paid') && !ev.includes('approv')) {
    return 'pix_pending';
  }
  if ((ev.includes('boleto') || ev.includes('billet') || ev.includes('bank_slip')) && !ev.includes('paid') && !ev.includes('approv')) {
    return 'boleto_pending';
  }
  if (ev.includes('waiting_payment') || ev.includes('waiting') || ev.includes('delayed') || ev.includes('pending') || ev.includes('invoice.created') || ev.includes('invoice_open')) {
    if (pm.includes('boleto') || pm.includes('billet') || pm.includes('bank_slip')) return 'boleto_pending';
    if (pm.includes('pix')) return 'pix_pending';
    return 'unknown';
  }
  if (
    ev.includes('approv') ||
    ev.includes('paid') ||
    ev.includes('complete') ||
    ev.includes('succeeded') ||
    ev.includes('authorized') ||
    ev.includes('compra_aprovada') ||
    ev.includes('venda_aprovada')
  ) {
    return 'purchase_approved';
  }
  return 'unknown';
}

function buildResult(
  provider: PaymentPlatformId,
  partial: Omit<NormalizedCheckoutEvent, 'provider' | 'providerLabel' | 'statusLabel' | 'amountFormatted'>,
): NormalizedCheckoutEvent {
  const meta = PAYMENT_PLATFORM_MAP.get(provider) || PAYMENT_PLATFORM_MAP.get('generic')!;
  return {
    ...partial,
    provider,
    providerLabel: meta.name,
    amountFormatted: formatCentsBRL(partial.amountCents),
    statusLabel: EVENT_STATUS_LABELS[partial.eventType],
  };
}

function normalizeHotmart(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const data = asRecord(body.data);
  const buyer = asRecord(data.buyer);
  const product = asRecord(data.product);
  const purchase = asRecord(data.purchase);
  const payment = asRecord(purchase.payment);
  const price = asRecord(purchase.price);
  const offer = asRecord(purchase.offer);
  const origin = asRecord(purchase.origin);

  const rawEvent = firstNonEmpty(body.event, purchase.status, data.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(firstNonEmpty(payment.type, payment.method));
  let eventType = classifyGenericEvent(rawEvent, paymentMethod);
  const upperEv = rawEvent.toUpperCase();
  if (upperEv === 'PURCHASE_OUT_OF_SHOPPING_CART') eventType = 'abandoned_cart';
  else if (upperEv === 'PURCHASE_BILLET_PRINTED') eventType = 'boleto_pending';
  else if (upperEv === 'PURCHASE_APPROVED' || upperEv === 'PURCHASE_COMPLETE') eventType = 'purchase_approved';
  else if (upperEv === 'PURCHASE_REFUNDED' || upperEv === 'PURCHASE_CHARGEBACK' || upperEv === 'PURCHASE_PROTEST') {
    eventType = 'purchase_refunded';
  } else if (upperEv === 'SUBSCRIPTION_CANCELLATION') eventType = 'subscription_canceled';

  const phoneRaw = firstNonEmpty(buyer.checkout_phone, buyer.phone);
  const phone = normalizeBrPhone(phoneRaw, buyer.checkout_phone_code);
  const amountCents = parseBrlToCents(price.value ?? purchase.original_offer_price ?? data.price, 'reais');
  const tracking = extractTrackingParams({
    ...body,
    ...origin,
    src: origin.src || origin.xcod || origin.sck,
    utm_source: origin.sck || origin.src,
  });

  return buildResult('hotmart', {
    eventType,
    phone,
    name: firstNonEmpty(buyer.name),
    email: firstNonEmpty(buyer.email),
    productName: firstNonEmpty(product.name),
    offerName: firstNonEmpty(offer.name, offer.code),
    amountCents,
    paymentMethod,
    installments: parseInstallments(payment.installments_number),
    transactionId: firstNonEmpty(purchase.transaction, body.id),
    coupon: firstNonEmpty(asRecord(purchase.coupon).code, offer.coupon_code),
    pixCode: firstNonEmpty(payment.pix_code, payment.pix_qrcode),
    boletoUrl: safeOptionalHttpUrl(payment.billet_url || payment.boleto_url),
    checkoutUrl: safeOptionalHttpUrl(data.checkout_url || purchase.checkout_url),
    tracking,
  });
}

function normalizeKiwify(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const customer = asRecord(body.Customer);
  const product = asRecord(body.Product);
  const commissions = asRecord(body.Commissions);
  const trackingRaw = asRecord(body.TrackingParameters);

  const rawEvent = firstNonEmpty(body.webhook_event_type, body.order_status, body.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(firstNonEmpty(body.payment_method));
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(firstNonEmpty(customer.mobile, customer.phone, body.phone));
  const amountCents =
    parseBrlToCents(commissions.charge_amount ?? body.order_amount, 'cents') ??
    parseBrlToCents(body.product_base_price, 'cents');

  const tracking = extractTrackingParams({
    ...body,
    ...trackingRaw,
    utm_source: trackingRaw.utm_source || trackingRaw.src,
    utm_campaign: trackingRaw.utm_campaign || trackingRaw.sck,
  });

  return buildResult('kiwify', {
    eventType,
    phone,
    name: firstNonEmpty(customer.full_name, customer.first_name, customer.name),
    email: firstNonEmpty(customer.email),
    productName: firstNonEmpty(product.product_name, product.name),
    offerName: firstNonEmpty(asRecord(body.Subscription).plan_name, body.offer_name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(body.installments),
    transactionId: firstNonEmpty(body.order_id, body.order_ref),
    coupon: firstNonEmpty(body.coupon_code),
    pixCode: firstNonEmpty(body.pix_code, body.pix_qrcode),
    boletoUrl: safeOptionalHttpUrl(body.boleto_URL || body.boleto_url || body.billet_url),
    checkoutUrl: safeOptionalHttpUrl(body.checkout_link || body.checkout_url),
    tracking,
  });
}

function normalizeTicto(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const customer = asRecord(body.customer);
  const item = asRecord(body.item);
  const order = asRecord(body.order);
  const payment = asRecord(body.payment);
  const trackingRaw = asRecord(body.tracking);

  const rawEvent = firstNonEmpty(body.status, body.event) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(payment.payment_method, body.payment_method),
  );
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(customer.phone ?? customer.cellphone ?? body.phone);
  const amountCents =
    parseBrlToCents(order.paid_amount ?? item.amount ?? body.paid_amount, 'cents');

  const tracking = extractTrackingParams({
    ...body,
    ...trackingRaw,
    utm_source: trackingRaw.utm_source || trackingRaw.src,
    utm_campaign: trackingRaw.utm_campaign || trackingRaw.sck,
  });

  return buildResult('ticto', {
    eventType,
    phone,
    name: firstNonEmpty(customer.name),
    email: firstNonEmpty(customer.email),
    productName: firstNonEmpty(item.product_name, asRecord(body.product).name),
    offerName: firstNonEmpty(item.offer_name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(payment.installments ?? order.installments),
    transactionId: firstNonEmpty(order.hash, order.id, body.transaction_id),
    coupon: firstNonEmpty(item.coupon_code, order.coupon),
    pixCode: firstNonEmpty(payment.pix_qr_code, payment.pix_code),
    boletoUrl: safeOptionalHttpUrl(payment.billet_url || payment.boleto_url),
    checkoutUrl: safeOptionalHttpUrl(item.offer_url || body.checkout_url),
    tracking,
  });
}

function normalizeEduzz(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const data = asRecord(body.data);
  const buyer = asRecord(data.buyer);
  const items = Array.isArray(data.items) ? (data.items as unknown[]) : [];
  const firstItem = asRecord(items[0]);
  const price = asRecord(data.price);
  const payment = asRecord(data.payment);

  const statusCode = firstNonEmpty(body.trans_status, data.status);
  const rawEvent = firstNonEmpty(body.event, body.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(body.trans_paymentmethod, payment.method, data.payment_method),
  );

  let eventType = classifyGenericEvent(rawEvent, paymentMethod);
  if (eventType === 'unknown' && statusCode) {
    if (statusCode === '3') eventType = 'purchase_approved';
    else if (statusCode === '1') {
      eventType = paymentMethod === 'Boleto' ? 'boleto_pending' : 'pix_pending';
    } else if (statusCode === '4' || statusCode === '7') eventType = 'purchase_refunded';
  }

  const phone = normalizeBrPhone(
    firstNonEmpty(body.cus_cel, body.cus_tel, buyer.cellphone, buyer.phone),
  );
  const amountCents = parseBrlToCents(body.trans_value ?? price.value ?? data.total, 'reais');
  const tracking = extractTrackingParams({
    ...body,
    ...asRecord(data.utm),
    ...asRecord(body.utm),
  });

  return buildResult('eduzz', {
    eventType,
    phone,
    name: firstNonEmpty(body.cus_name, buyer.name),
    email: firstNonEmpty(body.cus_email, buyer.email),
    productName: firstNonEmpty(body.pro_name, firstItem.name, data.product_name),
    offerName: firstNonEmpty(body.offer_name, firstItem.offer_name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(body.trans_installments ?? payment.installments),
    transactionId: firstNonEmpty(body.trans_cod, data.id),
    coupon: firstNonEmpty(body.coupon_code, data.coupon),
    pixCode: firstNonEmpty(body.pix_qrcode, body.pix_code, payment.pix_code),
    boletoUrl: safeOptionalHttpUrl(body.billet_url || payment.billet_url || body.boleto_url),
    checkoutUrl: safeOptionalHttpUrl(body.checkout_url || data.checkout_url),
    tracking,
  });
}

function normalizeHubla(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const ev = asRecord(body.event);
  const payer = asRecord(ev.payer);
  const user = asRecord(ev.user);
  const products = Array.isArray(ev.products) ? (ev.products as unknown[]) : [];
  const firstProd = asRecord(products[0]);

  const rawEvent =
    firstNonEmpty(body.type, ev.status, typeof body.event === 'string' ? body.event : undefined) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(ev.paymentMethod, ev.payment_method),
  );
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(
    firstNonEmpty(ev.userPhone, payer.phone, user.phone, ev.phone),
  );
  const amountCents = parseBrlToCents(ev.totalAmount ?? ev.amount, 'cents');
  const tracking = extractTrackingParams({ ...body, ...ev, ...asRecord(ev.utm) });

  return buildResult('hubla', {
    eventType,
    phone,
    name: firstNonEmpty(ev.userName, payer.name, user.name),
    email: firstNonEmpty(ev.userEmail, payer.email, user.email),
    productName: firstNonEmpty(ev.productName, firstProd.name),
    offerName: firstNonEmpty(firstProd.offerName, ev.offerName),
    amountCents,
    paymentMethod,
    installments: parseInstallments(ev.installments),
    transactionId: firstNonEmpty(ev.invoiceId, ev.transactionId),
    coupon: firstNonEmpty(ev.couponCode, ev.coupon),
    pixCode: firstNonEmpty(ev.pixCode, ev.pixQrCode),
    boletoUrl: safeOptionalHttpUrl(ev.boletoUrl || ev.bankSlipUrl),
    checkoutUrl: safeOptionalHttpUrl(ev.checkoutUrl || ev.invoiceUrl),
    tracking,
  });
}

function normalizeGreenn(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const client = asRecord(body.client);
  const product = asRecord(body.product);
  const sale = asRecord(body.sale);

  const rawEvent = firstNonEmpty(body.event, body.currentStatus, sale.status, body.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(firstNonEmpty(sale.method, body.payment_method));
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(firstNonEmpty(client.cellphone, client.phone, body.phone));
  const amountCents = parseBrlToCents(sale.amount ?? body.amount, 'reais');
  const tracking = extractTrackingParams({ ...body, ...sale, ...asRecord(sale.tracking) });

  return buildResult('greenn', {
    eventType,
    phone,
    name: firstNonEmpty(client.name),
    email: firstNonEmpty(client.email),
    productName: firstNonEmpty(product.name),
    offerName: firstNonEmpty(product.offer_name, sale.offer),
    amountCents,
    paymentMethod,
    installments: parseInstallments(sale.installments),
    transactionId: firstNonEmpty(sale.id, body.sale_id),
    coupon: firstNonEmpty(sale.coupon),
    pixCode: firstNonEmpty(sale.qrcode, sale.pix_code),
    boletoUrl: safeOptionalHttpUrl(sale.boleto_url || sale.billet_url),
    checkoutUrl: safeOptionalHttpUrl(sale.checkout_url || body.checkout_url),
    tracking,
  });
}

function normalizeKirvano(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const customer = asRecord(body.customer);
  const payment = asRecord(body.payment);
  const products = Array.isArray(body.products) ? (body.products as unknown[]) : [];
  const firstProd = asRecord(products[0]);

  const rawEvent = firstNonEmpty(body.event, body.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(body.payment_method, payment.method),
  );
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(firstNonEmpty(customer.phone_number, customer.phone));
  const amountCents = parseBrlToCents(body.total_price ?? firstProd.price, 'reais');
  const tracking = extractTrackingParams({ ...body, ...asRecord(body.utm) });

  return buildResult('kirvano', {
    eventType,
    phone,
    name: firstNonEmpty(customer.name),
    email: firstNonEmpty(customer.email),
    productName: firstNonEmpty(firstProd.name, body.product_name),
    offerName: firstNonEmpty(firstProd.offer_name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(payment.installments ?? body.installments),
    transactionId: firstNonEmpty(body.sale_id, body.checkout_id),
    coupon: firstNonEmpty(body.coupon),
    pixCode: firstNonEmpty(payment.qrcode, payment.pix_code),
    boletoUrl: safeOptionalHttpUrl(payment.link || payment.digitable_line),
    checkoutUrl: safeOptionalHttpUrl(body.checkout_url),
    tracking,
  });
}

function normalizeCakto(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const data = asRecord(body.data);
  const customer = asRecord(data.customer);
  const product = asRecord(data.product);
  const offer = asRecord(data.offer);
  const pix = asRecord(data.pix);
  const boleto = asRecord(data.boleto);

  const rawEvent = firstNonEmpty(body.event, data.status, body.status) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(data.paymentMethod, data.payment_method),
  );
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(firstNonEmpty(customer.phone, body.phone));
  const amountCents = parseBrlToCents(data.amount ?? body.amount, 'reais');
  const tracking = extractTrackingParams({ ...body, ...data, ...asRecord(data.utm) });

  return buildResult('cakto', {
    eventType,
    phone,
    name: firstNonEmpty(customer.name),
    email: firstNonEmpty(customer.email),
    productName: firstNonEmpty(product.name),
    offerName: firstNonEmpty(offer.name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(data.installments),
    transactionId: firstNonEmpty(data.id, data.refId),
    coupon: firstNonEmpty(data.coupon),
    pixCode: firstNonEmpty(pix.qrCode, pix.pix_code),
    boletoUrl: safeOptionalHttpUrl(boleto.boletoUrl || boleto.url),
    checkoutUrl: safeOptionalHttpUrl(data.checkoutUrl || data.checkout_url),
    tracking,
  });
}

function normalizeBraip(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const rawEvent = firstNonEmpty(body.type, body.trans_status, body.event) || '';
  const statusCode = firstNonEmpty(body.trans_status_code);
  const paymentMethod = normalizePaymentMethodLabel(firstNonEmpty(body.trans_payment));

  let eventType = classifyGenericEvent(rawEvent, paymentMethod);
  if (rawEvent.toUpperCase() === 'ABANDONO') eventType = 'abandoned_cart';
  else if (eventType === 'unknown' && statusCode) {
    if (statusCode === '2') eventType = 'purchase_approved';
    else if (statusCode === '1') {
      eventType = paymentMethod === 'Boleto' ? 'boleto_pending' : 'pix_pending';
    } else if (statusCode === '4' || statusCode === '5' || statusCode === '7') {
      eventType = 'purchase_refunded';
    }
  }

  const phone = normalizeBrPhone(firstNonEmpty(body.client_cel, body.phone));
  const amountCents = parseBrlToCents(body.trans_value ?? body.trans_paid_value, 'cents');
  const tracking = extractTrackingParams({ ...body, src: body.tracking_code || body.src });

  return buildResult('braip', {
    eventType,
    phone,
    name: firstNonEmpty(body.client_name),
    email: firstNonEmpty(body.client_email),
    productName: firstNonEmpty(body.product_name),
    offerName: firstNonEmpty(body.plan_name),
    amountCents,
    paymentMethod,
    installments: parseInstallments(body.trans_installments),
    transactionId: firstNonEmpty(body.trans_key, body.id),
    coupon: firstNonEmpty(body.coupon_code),
    pixCode: firstNonEmpty(body.trans_payment_line, body.pix_code),
    boletoUrl: safeOptionalHttpUrl(body.trans_payment_url || body.boleto_url),
    checkoutUrl: safeOptionalHttpUrl(body.checkout_url),
    tracking,
  });
}

function normalizeGeneric(body: Record<string, unknown>): NormalizedCheckoutEvent {
  const data = Object.keys(asRecord(body.data)).length > 0 ? asRecord(body.data) : body;
  const buyer =
    Object.keys(asRecord(data.buyer)).length > 0
      ? asRecord(data.buyer)
      : Object.keys(asRecord(data.Customer)).length > 0
        ? asRecord(data.Customer)
        : Object.keys(asRecord(data.customer)).length > 0
          ? asRecord(data.customer)
          : data;
  const product =
    Object.keys(asRecord(data.product)).length > 0
      ? asRecord(data.product)
      : asRecord(data.Product);
  const purchase =
    Object.keys(asRecord(data.purchase)).length > 0 ? asRecord(data.purchase) : data;
  const payment =
    Object.keys(asRecord(purchase.payment)).length > 0 ? asRecord(purchase.payment) : purchase;
  const priceObj = asRecord(purchase.price);

  const rawEvent =
    firstNonEmpty(
      body.event,
      body.status,
      body.webhook_event_type,
      body.trans_status,
      data.event,
      data.status,
    ) || '';
  const paymentMethod = normalizePaymentMethodLabel(
    firstNonEmpty(
      data.metodo_pagamento,
      data.payment_method,
      payment.type,
      payment.method,
      body.payment_method,
    ),
  );
  const eventType = classifyGenericEvent(rawEvent, paymentMethod);

  const phone = normalizeBrPhone(
    buyer.checkout_phone ??
      buyer.phone ??
      buyer.mobile ??
      buyer.celular ??
      data.telefone ??
      data.whatsapp ??
      data.phone ??
      body.phone ??
      body.telefone ??
      body.whatsapp,
  );

  const amountCents =
    parseBrlToCents(data.valor_centavos ?? data.amount_cents ?? body.valor_centavos ?? body.amount_cents, 'cents') ??
    parseBrlToCents(
      priceObj.value ??
        data.valor ??
        purchase.value ??
        data.amount ??
        data.price ??
        body.valor ??
        body.amount ??
        body.price,
      'reais',
    );

  const trackingSource = {
    ...body,
    ...data,
    ...asRecord(data.tracking),
    ...asRecord(purchase.tracking),
  };
  const tracking = extractTrackingParams(trackingSource);

  return buildResult('generic', {
    eventType,
    phone,
    name: firstNonEmpty(buyer.name, buyer.full_name, data.nome, data.name, body.nome, body.name),
    email: firstNonEmpty(buyer.email, data.email, body.email),
    productName: firstNonEmpty(
      product.name,
      product.product_name,
      data.produto,
      data.product_name,
      body.produto,
      body.product_name,
    ),
    offerName: firstNonEmpty(data.oferta, data.offer_name, body.oferta),
    amountCents,
    paymentMethod,
    installments: parseInstallments(data.parcelas ?? payment.installments ?? body.parcelas),
    transactionId: firstNonEmpty(
      data.codigo_pedido,
      data.transaction_id,
      data.order_id,
      purchase.transaction,
      body.codigo_pedido,
      body.transaction_id,
      body.order_id,
    ),
    coupon: firstNonEmpty(data.cupom, data.coupon, body.cupom, body.coupon),
    pixCode: firstNonEmpty(
      payment.pix_qrcode,
      payment.pix_code,
      data.pix_copia_cola,
      body.pix_copia_cola,
    ),
    boletoUrl: safeOptionalHttpUrl(
      payment.billet_url || payment.boleto_url || data.link_boleto || body.link_boleto,
    ),
    checkoutUrl: safeOptionalHttpUrl(
      data.checkout_url || data.checkoutUrl || payment.checkout_url || body.checkout_url,
    ),
    tracking,
  });
}

export function normalizeCheckoutPayload(
  provider: string,
  body: Record<string, unknown>,
): NormalizedCheckoutEvent {
  const id = resolvePlatformId(provider);
  switch (id) {
    case 'hotmart':
      return normalizeHotmart(body);
    case 'kiwify':
      return normalizeKiwify(body);
    case 'ticto':
      return normalizeTicto(body);
    case 'eduzz':
      return normalizeEduzz(body);
    case 'hubla':
      return normalizeHubla(body);
    case 'greenn':
      return normalizeGreenn(body);
    case 'kirvano':
      return normalizeKirvano(body);
    case 'cakto':
      return normalizeCakto(body);
    case 'braip':
      return normalizeBraip(body);
    default:
      return normalizeGeneric(body);
  }
}

export function extractWebhookCandidateTokens(
  headers: Record<string, string | string[] | undefined>,
  query: Record<string, unknown>,
  body: Record<string, unknown>,
): string[] {
  const candidates: string[] = [];
  const headerKeys = [
    'x-webhook-secret',
    'x-hotmart-hottok',
    'x-hubla-token',
    'security-token',
    'apikey',
  ];
  for (const key of headerKeys) {
    const val = headers[key];
    if (typeof val === 'string' && val.trim()) {
      candidates.push(val.trim());
    }
  }

  const authHeader = headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const tok = authHeader.slice(7).trim();
    if (tok) candidates.push(tok);
  }

  for (const qKey of ['secret', 'token']) {
    const val = query[qKey];
    if (typeof val === 'string' && val.trim()) {
      candidates.push(val.trim());
    }
  }

  for (const bKey of ['hottok', 'token', 'api_key', 'secret', 'basic_authentication']) {
    const val = body[bKey];
    if (typeof val === 'string' && val.trim()) {
      candidates.push(val.trim());
    }
  }

  return candidates;
}

export interface SimulationInput {
  eventType: Exclude<CheckoutEventType, 'unknown'>;
  phone: string;
  name?: string;
  email?: string;
  productName?: string;
  amountReais?: number;
}

export function buildSimulatedCheckoutPayload(
  provider: string,
  input: SimulationInput,
): Record<string, unknown> {
  const id = resolvePlatformId(provider);
  const name = input.name?.trim() || 'Maria Silva (Teste)';
  const email = input.email?.trim() || 'maria.teste@exemplo.com';
  const productName = input.productName?.trim() || 'Mentoria Escala Pro';
  const amountReais =
    typeof input.amountReais === 'number' && Number.isFinite(input.amountReais) && input.amountReais > 0
      ? input.amountReais
      : 497;
  const amountCents = Math.round(amountReais * 100);
  const txId = `SIM-${id.toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const cleanPhone = normalizeBrPhone(input.phone) || '5511999999999';
  const pixCode = '00020126580014BR.GOV.BCB.PIX0136zaplaunch-simulado-pix-teste5204000053039865802BR';
  const boletoUrl = 'https://boleto.exemplo.com/simulado.pdf';
  const checkoutUrl = 'https://pay.exemplo.com/mentoria-escala-pro';

  const hotmartEventMap: Record<Exclude<CheckoutEventType, 'unknown'>, string> = {
    purchase_approved: 'PURCHASE_APPROVED',
    pix_pending: 'PURCHASE_WAITING_PAYMENT',
    boleto_pending: 'PURCHASE_BILLET_PRINTED',
    abandoned_cart: 'PURCHASE_OUT_OF_SHOPPING_CART',
    purchase_refunded: 'PURCHASE_REFUNDED',
    subscription_canceled: 'SUBSCRIPTION_CANCELLATION',
  };

  if (id === 'hotmart') {
    return {
      event: hotmartEventMap[input.eventType],
      data: {
        buyer: { name, email, checkout_phone: cleanPhone },
        product: { name: productName },
        purchase: {
          transaction: txId,
          price: { value: amountReais },
          offer: { code: 'OFFER-SIM', name: 'Oferta Principal' },
          payment: {
            type: input.eventType === 'boleto_pending' ? 'BILLET' : input.eventType === 'pix_pending' ? 'PIX' : 'CREDIT_CARD',
            installments_number: input.eventType === 'purchase_approved' ? 12 : 1,
            pix_code: input.eventType === 'pix_pending' ? pixCode : undefined,
            billet_url: input.eventType === 'boleto_pending' ? boletoUrl : undefined,
          },
          origin: { sck: 'simulador_zaplaunch', src: 'meta_ads' },
        },
        checkout_url: checkoutUrl,
      },
    };
  }

  if (id === 'kiwify') {
    const kiwifyMap: Record<Exclude<CheckoutEventType, 'unknown'>, string> = {
      purchase_approved: 'order_approved',
      pix_pending: 'pix_created',
      boleto_pending: 'billet_created',
      abandoned_cart: 'cart_abandoned',
      purchase_refunded: 'order_refunded',
      subscription_canceled: 'subscription_canceled',
    };
    return {
      webhook_event_type: kiwifyMap[input.eventType],
      order_id: txId,
      payment_method: input.eventType === 'boleto_pending' ? 'boleto' : input.eventType === 'pix_pending' ? 'pix' : 'credit_card',
      installments: input.eventType === 'purchase_approved' ? 12 : 1,
      Customer: { full_name: name, email, mobile: cleanPhone },
      Product: { product_name: productName },
      Commissions: { charge_amount: amountCents },
      pix_code: input.eventType === 'pix_pending' ? pixCode : undefined,
      boleto_URL: input.eventType === 'boleto_pending' ? boletoUrl : undefined,
      checkout_link: checkoutUrl,
      TrackingParameters: { utm_source: 'meta_ads', utm_campaign: 'simulador' },
    };
  }

  if (id === 'ticto') {
    const tictoMap: Record<Exclude<CheckoutEventType, 'unknown'>, string> = {
      purchase_approved: 'authorized',
      pix_pending: 'waiting_payment',
      boleto_pending: 'waiting_payment',
      abandoned_cart: 'abandoned_cart',
      purchase_refunded: 'refunded',
      subscription_canceled: 'subscription_canceled',
    };
    const ddi = cleanPhone.slice(0, 2) || '55';
    const ddd = cleanPhone.slice(2, 4) || '11';
    const num = cleanPhone.slice(4) || '999999999';
    return {
      status: tictoMap[input.eventType],
      customer: { name, email, phone: { ddi, ddd, number: num } },
      item: { product_name: productName, offer_name: 'Oferta VIP', amount: amountCents },
      order: { hash: txId, paid_amount: amountCents },
      payment: {
        payment_method: input.eventType === 'boleto_pending' ? 'bank_slip' : input.eventType === 'pix_pending' ? 'pix' : 'credit_card',
        installments: 12,
        pix_qr_code: input.eventType === 'pix_pending' ? pixCode : undefined,
        billet_url: input.eventType === 'boleto_pending' ? boletoUrl : undefined,
      },
      tracking: { utm_source: 'instagram', utm_campaign: 'simulador' },
      checkout_url: checkoutUrl,
    };
  }

  return {
    event: input.eventType,
    telefone: cleanPhone,
    nome: name,
    email,
    produto: productName,
    valor: amountReais,
    codigo_pedido: txId,
    metodo_pagamento: input.eventType === 'boleto_pending' ? 'boleto' : input.eventType === 'pix_pending' ? 'pix' : 'credit_card',
    parcelas: input.eventType === 'purchase_approved' ? 12 : 1,
    oferta: 'Oferta Principal',
    pix_copia_cola: input.eventType === 'pix_pending' ? pixCode : undefined,
    link_boleto: input.eventType === 'boleto_pending' ? boletoUrl : undefined,
    checkout_url: checkoutUrl,
    utm_source: 'simulador_zaplaunch',
  };
}

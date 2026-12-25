import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { timingSafeStringEqual } from '../../lib/crypto.js';
import { findContactByBrPhone } from '../../lib/phone-utils.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { cancelFunnelExecutionJobs, startFunnelExecution } from '../funnels/funnel-engine.js';
import { trackLeadEvent } from '../leads/tracking.service.js';
import {
  EVENT_STATUS_LABELS,
  extractWebhookCandidateTokens,
  normalizeCheckoutPayload,
  resolvePlatformId,
  type CheckoutEventType,
  type NormalizedCheckoutEvent,
} from './checkout-platforms.js';
import {
  claimTransactionKey,
  getIntegrationConfig,
  getIntegrationSecret,
  recordIntegrationEvent,
} from './integrations.service.js';

export { normalizeCheckoutPayload } from './checkout-platforms.js';

interface PurchaseRecord {
  id: string;
  transactionId?: string;
  provider: string;
  providerLabel: string;
  eventType: CheckoutEventType;
  status: string;
  productName?: string;
  offerName?: string;
  amountCents?: number;
  amountFormatted?: string;
  paymentMethod?: string;
  installments?: number;
  coupon?: string;
  pixCode?: string;
  boletoUrl?: string;
  checkoutUrl?: string;
  isSimulation?: boolean;
  updatedAt: string;
}

const MAX_PURCHASES_HISTORY = 50;

const CHECKOUT_ENV_SECRETS = [
  'CHECKOUT_WEBHOOK_SECRET',
  'HOTMART_HOTTOK',
  'KIWIFY_WEBHOOK_SECRET',
  'TICTO_WEBHOOK_SECRET',
  'EDUZZ_WEBHOOK_SECRET',
  'HUBLA_WEBHOOK_SECRET',
];

const warnedProviders = new Set<string>();

function slugifyTag(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mergeMetadata(
  existing: unknown,
  patch: Record<string, unknown>,
): Prisma.InputJsonValue {
  const base = { ...asRecord(existing) };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      base[k] = v;
    }
  }
  return base as Prisma.InputJsonValue;
}

function safeOptionalHttpUrl(raw: unknown): string | undefined {
  const s = String(raw || '').trim();
  if (!s) return undefined;
  return isValidHttpUrl(s) ? s : undefined;
}

function resolveStagePatch(
  eventType: CheckoutEventType,
  currentStage: string | undefined,
): string | undefined {
  if (eventType === 'purchase_approved') return 'buyer';
  if (eventType === 'pix_pending' || eventType === 'boleto_pending') {
    return currentStage === 'buyer' ? undefined : 'pending_pay';
  }
  if (eventType === 'abandoned_cart') {
    if (currentStage === 'buyer' || currentStage === 'pending_pay') return undefined;
    return 'abandoned';
  }
  return undefined;
}

function computeAutoTags(
  existingTags: string[],
  eventType: CheckoutEventType,
  productName?: string,
): { nextTags: string[]; addedTags: string[] } {
  let tags = [...existingTags];
  const addedTags: string[] = [];

  const add = (tag: string) => {
    const clean = tag.trim();
    if (!clean) return;
    if (!tags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      tags.push(clean);
      addedTags.push(clean);
    }
  };
  const remove = (tag: string) => {
    tags = tags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
  };

  if (eventType === 'purchase_approved') {
    add('comprador');
    if (productName) {
      const slug = slugifyTag(productName);
      if (slug) add(`produto:${slug}`);
    }
    remove('pix-pendente');
    remove('boleto-pendente');
    remove('carrinho-abandonado');
  } else if (eventType === 'pix_pending') {
    add('pix-pendente');
  } else if (eventType === 'boleto_pending') {
    add('boleto-pendente');
  } else if (eventType === 'abandoned_cart') {
    add('carrinho-abandonado');
  } else if (eventType === 'purchase_refunded') {
    add('reembolso');
  } else if (eventType === 'subscription_canceled') {
    add('assinatura-cancelada');
  }

  return { nextTags: tags, addedTags };
}

export interface ProcessCheckoutResult {
  received: boolean;
  ignored?: boolean;
  duplicate?: boolean;
  reason?: string;
  provider: string;
  providerLabel?: string;
  eventType: CheckoutEventType;
  contactId?: string;
  contactName?: string;
  funnelsTriggered: number;
  normalized?: NormalizedCheckoutEvent;
}

export async function processCheckoutEvent(options: {
  provider: string;
  body: Record<string, unknown>;
  triggerFunnels?: boolean;
  isSimulation?: boolean;
}): Promise<ProcessCheckoutResult> {
  const providerId = resolvePlatformId(options.provider);
  const triggerFunnels = options.triggerFunnels !== false;
  const isSimulation = Boolean(options.isSimulation);

  const normalized = normalizeCheckoutPayload(providerId, options.body);

  if (!normalized.phone) {
    await recordIntegrationEvent({
      provider: providerId,
      eventType: normalized.eventType,
      status: 'ignored',
      productName: normalized.productName,
      amountCents: normalized.amountCents,
      amountFormatted: normalized.amountFormatted,
      transactionId: normalized.transactionId,
      funnelsTriggered: 0,
      isSimulation,
      reason: 'missing_phone',
    });
    return {
      received: false,
      ignored: true,
      reason: 'missing_phone',
      provider: providerId,
      providerLabel: normalized.providerLabel,
      eventType: normalized.eventType,
      funnelsTriggered: 0,
    };
  }

  const existingContact = await findContactByBrPhone(normalized.phone);

  const existingMeta = asRecord(existingContact?.metadata);
  const existingCustom = asRecord(existingContact?.customFields);
  const existingPurchases = Array.isArray(existingMeta.purchases)
    ? (existingMeta.purchases as PurchaseRecord[])
    : [];

  // Idempotency / deduplication per (provider, eventType, transactionId)
  let isDuplicate = false;
  if (normalized.transactionId && normalized.eventType !== 'unknown') {
    const alreadyInHistory = existingPurchases.some(
      (p) =>
        p.transactionId === normalized.transactionId &&
        p.provider === providerId &&
        p.eventType === normalized.eventType,
    );
    const claimed = await claimTransactionKey(
      `${providerId}:${normalized.eventType}:${normalized.transactionId}`,
    );
    if (alreadyInHistory || !claimed) {
      isDuplicate = true;
    }
  }

  const nowIso = new Date().toISOString();
  const nextPurchases = [...existingPurchases];
  if (normalized.eventType !== 'unknown' || normalized.productName || normalized.amountCents) {
    const newRecord: PurchaseRecord = {
      id: crypto.randomUUID(),
      transactionId: normalized.transactionId,
      provider: providerId,
      providerLabel: normalized.providerLabel,
      eventType: normalized.eventType,
      status: EVENT_STATUS_LABELS[normalized.eventType],
      productName: normalized.productName,
      offerName: normalized.offerName,
      amountCents: normalized.amountCents,
      amountFormatted: normalized.amountFormatted,
      paymentMethod: normalized.paymentMethod,
      installments: normalized.installments,
      coupon: normalized.coupon,
      pixCode: normalized.pixCode,
      boletoUrl: normalized.boletoUrl,
      checkoutUrl: normalized.checkoutUrl,
      isSimulation: isSimulation || undefined,
      updatedAt: nowIso,
    };

    const existingIdx = normalized.transactionId
      ? nextPurchases.findIndex(
          (p) => p.transactionId === normalized.transactionId && p.provider === providerId,
        )
      : -1;

    if (existingIdx >= 0) {
      nextPurchases[existingIdx] = { ...nextPurchases[existingIdx], ...newRecord, id: nextPurchases[existingIdx].id };
    } else {
      nextPurchases.unshift(newRecord);
    }
  }

  const cappedPurchases = nextPurchases.slice(0, MAX_PURCHASES_HISTORY);

  const nextMetadata = mergeMetadata(existingMeta, {
    lastProvider: providerId,
    plataforma: normalized.providerLabel,
    produto: normalized.productName,
    valor: normalized.amountFormatted,
    valor_centavos: normalized.amountCents,
    status_pagamento: normalized.statusLabel,
    metodo_pagamento: normalized.paymentMethod,
    parcelas: normalized.installments !== undefined ? String(normalized.installments) : undefined,
    codigo_pedido: normalized.transactionId,
    oferta: normalized.offerName,
    cupom: normalized.coupon,
    pix_copia_cola: normalized.pixCode,
    link_boleto: normalized.boletoUrl,
    checkout_url: normalized.checkoutUrl,
    purchases: cappedPurchases,
  });

  const currentStage =
    typeof existingCustom.crmStage === 'string' ? existingCustom.crmStage : undefined;
  const nextStage = resolveStagePatch(normalized.eventType, currentStage);
  const nextCustomFields = nextStage
    ? ({ ...existingCustom, crmStage: nextStage } as Prisma.InputJsonValue)
    : existingContact?.customFields
      ? (existingCustom as Prisma.InputJsonValue)
      : undefined;

  const { nextTags, addedTags } = computeAutoTags(
    existingContact?.tags || [],
    normalized.eventType,
    normalized.productName,
  );

  // Decrement LTV cleanly on non-duplicate refund
  let refundLtvUpdate: { ltvCents: number } | undefined;
  if (
    !isDuplicate &&
    normalized.eventType === 'purchase_refunded' &&
    normalized.amountCents &&
    existingContact
  ) {
    refundLtvUpdate = {
      ltvCents: Math.max(0, (existingContact.ltvCents || 0) - normalized.amountCents),
    };
  }

  const contact = existingContact
    ? await prisma.contact.update({
        where: { id: existingContact.id },
        data: {
          ...(normalized.name ? { name: normalized.name } : {}),
          ...(normalized.email ? { email: normalized.email } : {}),
          tags: nextTags,
          metadata: nextMetadata,
          ...(nextCustomFields !== undefined ? { customFields: nextCustomFields } : {}),
          ...(refundLtvUpdate || {}),
        },
      })
    : await prisma.contact.create({
        data: {
          phone: normalized.phone,
          name: normalized.name,
          email: normalized.email,
          origin: `checkout_${providerId}`,
          tags: nextTags,
          metadata: nextMetadata,
          ...(nextCustomFields !== undefined ? { customFields: nextCustomFields } : {}),
        },
      });

  const suffix = [
    normalized.productName,
    normalized.amountFormatted,
    isSimulation ? 'simulado' : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  const eventTitles: Record<CheckoutEventType, string> = {
    abandoned_cart: `Abandonou checkout (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    pix_pending: `Gerou PIX (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    boleto_pending: `Gerou Boleto (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    purchase_approved: `Compra aprovada (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    purchase_refunded: `Reembolso / Chargeback (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    subscription_canceled: `Assinatura cancelada (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
    unknown: `Evento checkout (${normalized.providerLabel})${suffix ? ` — ${suffix}` : ''}`,
  };

  await trackLeadEvent({
    contactId: contact.id,
    phone: normalized.phone,
    name: normalized.name,
    email: normalized.email,
    origin: `checkout_${providerId}`,
    eventType: normalized.eventType === 'unknown' ? 'checkout_event' : normalized.eventType,
    title: isDuplicate ? `[Reenvio] ${eventTitles[normalized.eventType]}` : eventTitles[normalized.eventType],
    ltvAddCents:
      !isDuplicate && normalized.eventType === 'purchase_approved'
        ? normalized.amountCents
        : undefined,
    tracking: normalized.tracking,
    metadata: {
      provider: providerId,
      plataforma: normalized.providerLabel,
      productName: normalized.productName,
      offerName: normalized.offerName,
      amountCents: normalized.amountCents,
      amountFormatted: normalized.amountFormatted,
      paymentMethod: normalized.paymentMethod,
      installments: normalized.installments,
      transactionId: normalized.transactionId,
      coupon: normalized.coupon,
      duplicate: isDuplicate || undefined,
      isSimulation: isSimulation || undefined,
    },
  });

  // Stop active recovery/onboarding funnels on terminal lifecycle events
  if (
    triggerFunnels &&
    (normalized.eventType === 'purchase_approved' ||
      normalized.eventType === 'purchase_refunded' ||
      normalized.eventType === 'subscription_canceled')
  ) {
    const activeExecs = await prisma.funnelExecution.findMany({
      where: {
        contactId: contact.id,
        status: { in: ['running', 'waiting_delay', 'waiting_reply', 'paused'] },
      },
      select: { id: true },
    });
    if (activeExecs.length > 0) {
      await prisma.funnelExecution.updateMany({
        where: { id: { in: activeExecs.map((e) => e.id) } },
        data: { status: 'canceled' },
      });
      await Promise.all(activeExecs.map((e) => cancelFunnelExecutionJobs(e.id)));
    }
  }

  let funnelsTriggered = 0;
  if (triggerFunnels && !isDuplicate) {
    const triggerMap: Record<CheckoutEventType, string> = {
      abandoned_cart: 'checkout_abandoned',
      pix_pending: 'checkout_pix',
      boleto_pending: 'checkout_boleto',
      purchase_approved: 'checkout_approved',
      purchase_refunded: 'checkout_refunded',
      subscription_canceled: 'checkout_subscription_canceled',
      unknown: '',
    };

    const triggerType = triggerMap[normalized.eventType];
    if (triggerType) {
      const funnels = await prisma.funnel.findMany({
        where: { active: true, triggerType },
      });
      for (const funnel of funnels) {
        if (
          funnel.productFilter &&
          !(normalized.productName || '').toLowerCase().includes(funnel.productFilter.toLowerCase())
        ) {
          continue;
        }
        const exec = await startFunnelExecution(funnel.id, contact.id);
        if (exec) funnelsTriggered += 1;
      }
    }

    // Trigger CRM stage/tag automation funnels if stage changed or tags added
    const { triggerFunnelsByEvent } = await import('../funnels/funnel-engine.js');
    if (nextStage && nextStage !== currentStage) {
      funnelsTriggered += await triggerFunnelsByEvent('stage_changed', contact.id, nextStage, 1);
    }
    for (const tag of addedTags) {
      funnelsTriggered += await triggerFunnelsByEvent('tag_added', contact.id, tag, 1);
    }
  }

  await recordIntegrationEvent({
    provider: providerId,
    eventType: normalized.eventType,
    status: isDuplicate ? 'duplicate' : 'processed',
    phone: normalized.phone,
    contactId: contact.id,
    contactName: contact.name || normalized.name,
    productName: normalized.productName,
    amountCents: normalized.amountCents,
    amountFormatted: normalized.amountFormatted,
    transactionId: normalized.transactionId,
    funnelsTriggered,
    isSimulation,
  });

  return {
    received: true,
    duplicate: isDuplicate || undefined,
    provider: providerId,
    providerLabel: normalized.providerLabel,
    eventType: normalized.eventType,
    contactId: contact.id,
    contactName: contact.name || normalized.name,
    funnelsTriggered,
    normalized,
  };
}

export async function checkoutWebhookRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/checkout/:provider', async (request, reply) => {
    const { provider } = request.params as { provider: string };
    const providerId = resolvePlatformId(provider);
    const body = (request.body || {}) as Record<string, unknown>;
    const query = (request.query || {}) as Record<string, unknown>;

    const cfg = await getIntegrationConfig(providerId);
    if (cfg.enabled === false) {
      await recordIntegrationEvent({
        provider: providerId,
        eventType: 'unknown',
        status: 'ignored',
        funnelsTriggered: 0,
        reason: 'integration_disabled',
      });
      return reply.code(200).send({ ignored: true, reason: 'integration_disabled' });
    }

    // Collect configured secret (Redis per-platform override OR env vars)
    const configuredSecrets: string[] = [];
    const perPlatformSecret = await getIntegrationSecret(providerId);
    if (perPlatformSecret) {
      configuredSecrets.push(perPlatformSecret);
    }
    for (const envName of CHECKOUT_ENV_SECRETS) {
      const val = (process.env[envName] || '').trim();
      if (val) configuredSecrets.push(val);
    }

    if (configuredSecrets.length > 0) {
      const candidates = extractWebhookCandidateTokens(
        request.headers as Record<string, string | string[] | undefined>,
        query,
        body,
      );
      const matched = candidates.some((candidate) =>
        configuredSecrets.some((expected) => timingSafeStringEqual(candidate, expected)),
      );
      if (!matched) {
        request.log.warn({ provider: providerId, url: request.url }, 'Rejected checkout webhook with invalid secret');
        await recordIntegrationEvent({
          provider: providerId,
          eventType: 'unknown',
          status: 'unauthorized',
          funnelsTriggered: 0,
          reason: 'invalid_secret',
        });
        return reply.code(401).send({ error: 'Token de webhook inválido' });
      }
    } else if (!warnedProviders.has(providerId)) {
      warnedProviders.add(providerId);
      request.log.warn(
        { provider: providerId },
        'Checkout webhook secret not configured; configure it in /integrations or env var to enforce authentication',
      );
    }

    const result = await processCheckoutEvent({
      provider: providerId,
      body,
      triggerFunnels: true,
      isSimulation: false,
    });

    if (result.ignored) {
      return reply.code(200).send({ ignored: true, reason: result.reason });
    }

    return reply.code(200).send({
      received: true,
      provider: result.provider,
      eventType: result.eventType,
      duplicate: result.duplicate,
      funnelsTriggered: result.funnelsTriggered,
    });
  });

  // Webhook único isolado por Funil (padrão DevFunil: /api/webhooks/funnel/:token)
  app.post('/api/webhooks/funnel/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const funnel = await prisma.funnel.findUnique({ where: { webhookToken: token } });
    if (!funnel || !funnel.active) {
      return reply.code(404).send({ error: 'Funil não encontrado ou inativo' });
    }

    const body = (request.body || {}) as Record<string, unknown>;
    const normalized = normalizeCheckoutPayload('generic', body);
    const rawPhone = normalized.phone;
    if (!rawPhone) {
      return reply.code(400).send({ error: 'Telefone/WhatsApp não encontrado no payload' });
    }

    const existingContact = await findContactByBrPhone(rawPhone);

    const nextMetadata = mergeMetadata(existingContact?.metadata, {
      lastProvider: 'funnel_webhook',
      plataforma: 'Webhook do Funil',
      produto: normalized.productName,
      valor: normalized.amountFormatted,
      valor_centavos: normalized.amountCents,
      status_pagamento: normalized.statusLabel,
      metodo_pagamento: normalized.paymentMethod,
      parcelas: normalized.installments !== undefined ? String(normalized.installments) : undefined,
      codigo_pedido: normalized.transactionId,
      oferta: normalized.offerName,
      cupom: normalized.coupon,
      pix_copia_cola: normalized.pixCode,
      link_boleto: normalized.boletoUrl || safeOptionalHttpUrl(body.link_boleto),
      checkout_url: normalized.checkoutUrl || safeOptionalHttpUrl(body.checkout_url || body.checkoutUrl),
    });

    const contact = existingContact
      ? await prisma.contact.update({
          where: { id: existingContact.id },
          data: {
            ...(normalized.name ? { name: normalized.name } : {}),
            ...(normalized.email ? { email: normalized.email } : {}),
            lastEventAt: new Date(),
            metadata: nextMetadata,
          },
        })
      : await prisma.contact.create({
          data: {
            phone: rawPhone,
            name: normalized.name,
            email: normalized.email,
            origin: 'funnel_webhook',
            metadata: nextMetadata,
          },
        });

    await trackLeadEvent({
      contactId: contact.id,
      phone: rawPhone,
      name: normalized.name,
      email: normalized.email,
      origin: 'funnel_webhook',
      eventType: normalized.eventType === 'unknown' ? 'funnel_webhook' : normalized.eventType,
      title: `Webhook do funil "${funnel.name}"${normalized.productName ? ` — ${normalized.productName}` : ''}`,
      tracking: normalized.tracking,
      metadata: {
        funnelId: funnel.id,
        funnelName: funnel.name,
        productName: normalized.productName,
        amountCents: normalized.amountCents,
        amountFormatted: normalized.amountFormatted,
        transactionId: normalized.transactionId,
      },
    });

    const exec = await startFunnelExecution(funnel.id, contact.id);
    return reply.code(200).send({
      received: true,
      funnelId: funnel.id,
      contactId: contact.id,
      executionId: exec?.id || null,
    });
  });
}

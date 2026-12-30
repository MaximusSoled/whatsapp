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

const CHECKOUT_PROVIDER_ENV_MAP: Record<string, string> = {
  hotmart: 'HOTMART_HOTTOK',
  kiwify: 'KIWIFY_WEBHOOK_SECRET',
  ticto: 'TICTO_WEBHOOK_SECRET',
  eduzz: 'EDUZZ_WEBHOOK_SECRET',
  hubla: 'HUBLA_WEBHOOK_SECRET',
  greenn: 'GREENN_WEBHOOK_SECRET',
  kirvano: 'KIRVANO_WEBHOOK_SECRET',
  cakto: 'CAKTO_WEBHOOK_SECRET',
  braip: 'BRAIP_WEBHOOK_SECRET',
};

export function getExpectedEnvSecretNames(providerId: string): string[] {
  const key = String(providerId || '').trim().toLowerCase();
  const specific = CHECKOUT_PROVIDER_ENV_MAP[key];
  return specific ? [specific, 'CHECKOUT_WEBHOOK_SECRET'] : ['CHECKOUT_WEBHOOK_SECRET'];
}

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
  if (eventType === 'purchase_refunded' || eventType === 'subscription_canceled') {
    return currentStage === 'buyer' ? 'lost' : undefined;
  }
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
    remove('comprador');
  } else if (eventType === 'subscription_canceled') {
    add('assinatura-cancelada');
    remove('comprador');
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CHECKOUT_RECOVERY_TRIGGERS = new Set([
  'checkout_abandoned',
  'checkout_pix',
  'checkout_boleto',
  'link_clicked',
]);

/**
 * Pure decision function determining whether a terminal checkout event
 * (`purchase_approved`, `purchase_refunded`, `subscription_canceled`) should
 * cancel an active funnel execution — prevents cross-project and cross-product kills.
 */
export function shouldCancelFunnelOnCheckoutEvent(params: {
  funnelProjectId?: string | null;
  funnelTriggerType: string;
  funnelProductFilter?: string | null;
  eventProjectId?: string | null;
  eventProductName?: string | null;
}): boolean {
  const {
    funnelProjectId,
    funnelTriggerType,
    funnelProductFilter,
    eventProjectId,
    eventProductName,
  } = params;

  // Never cancel executions belonging to a different client/project
  if (eventProjectId && funnelProjectId !== eventProjectId) {
    return false;
  }
  if (funnelProjectId && !eventProjectId) {
    return false;
  }

  // Only auto-cancel checkout/link recovery flows (not unrelated post-sale or group onboarding flows)
  if (!CHECKOUT_RECOVERY_TRIGGERS.has(funnelTriggerType)) {
    return false;
  }

  // If the recovery funnel targets a specific product, only cancel when the event matches it
  const cleanFilter = (funnelProductFilter || '').trim().toLowerCase();
  if (cleanFilter) {
    const cleanEventProduct = (eventProductName || '').trim().toLowerCase();
    if (!cleanEventProduct || !cleanEventProduct.includes(cleanFilter)) {
      return false;
    }
  }

  return true;
}

export async function processCheckoutEvent(options: {
  provider: string;
  body: Record<string, unknown>;
  triggerFunnels?: boolean;
  isSimulation?: boolean;
  projectId?: string | null;
  projectSlug?: string | null;
}): Promise<ProcessCheckoutResult> {
  const providerId = resolvePlatformId(options.provider);
  const triggerFunnels = options.triggerFunnels !== false;
  const isSimulation = Boolean(options.isSimulation);

  const normalized = normalizeCheckoutPayload(providerId, options.body);

  // Resolve explicit projectId/slug (never crashes on invalid UUID — 56dff81)
  let explicitProjectId: string | null = null;
  if (options.projectId && UUID_REGEX.test(options.projectId.trim())) {
    const found = await prisma.project.findUnique({
      where: { id: options.projectId.trim() },
      select: { id: true },
    });
    if (found) explicitProjectId = found.id;
  } else if (options.projectSlug?.trim()) {
    const found = await prisma.project.findUnique({
      where: { slug: options.projectSlug.trim().toLowerCase() },
      select: { id: true },
    });
    if (found) explicitProjectId = found.id;
  }

  // Find existing contact by phone first, or fall back to email strictly within the same project
  let existingContact = normalized.phone
    ? await findContactByBrPhone(normalized.phone)
    : null;

  if (!existingContact && normalized.email) {
    const emailCandidate = await prisma.contact.findFirst({
      where: {
        email: { equals: normalized.email.trim(), mode: 'insensitive' },
        ...(explicitProjectId ? { projectId: explicitProjectId } : {}),
      },
      orderBy: { updatedAt: 'desc' },
    });
    if (emailCandidate) {
      existingContact = emailCandidate;
    }
  }

  const effectivePhone = normalized.phone || existingContact?.phone || '';
  if (!effectivePhone) {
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

  // Prevent cross-project writes when Contact.phone matches a different project
  if (
    explicitProjectId &&
    existingContact?.projectId &&
    existingContact.projectId !== explicitProjectId
  ) {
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
      reason: 'cross_project_contact',
    });
    return {
      received: false,
      ignored: true,
      reason: 'cross_project_contact',
      provider: providerId,
      providerLabel: normalized.providerLabel,
      eventType: normalized.eventType,
      funnelsTriggered: 0,
    };
  }

  let resolvedProjectId = explicitProjectId ?? existingContact?.projectId ?? null;
  if (!resolvedProjectId) {
    const defaultProj = await prisma.project.findFirst({
      where: { isDefault: true },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    resolvedProjectId = defaultProj?.id ?? null;
  }

  const existingMeta = asRecord(existingContact?.metadata);
  const existingCustom = asRecord(existingContact?.customFields);
  const existingPurchases = Array.isArray(existingMeta.purchases)
    ? (existingMeta.purchases as PurchaseRecord[])
    : [];

  // Idempotency / deduplication per (provider, eventType, transactionId)
  let isDuplicate = false;
  if (!isSimulation && normalized.transactionId && normalized.eventType !== 'unknown') {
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
          projectId: resolvedProjectId,
          phone: effectivePhone,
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
    phone: effectivePhone,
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

  // Stop ONLY matching recovery funnels in the same project/product on terminal lifecycle events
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
      select: {
        id: true,
        funnel: {
          select: {
            projectId: true,
            triggerType: true,
            productFilter: true,
          },
        },
      },
    });
    const toCancel = activeExecs.filter((ex) =>
      shouldCancelFunnelOnCheckoutEvent({
        funnelProjectId: ex.funnel.projectId,
        funnelTriggerType: ex.funnel.triggerType,
        funnelProductFilter: ex.funnel.productFilter,
        eventProjectId: resolvedProjectId,
        eventProductName: normalized.productName,
      }),
    );
    if (toCancel.length > 0) {
      await prisma.funnelExecution.updateMany({
        where: { id: { in: toCancel.map((e) => e.id) } },
        data: { status: 'canceled' },
      });
      await Promise.all(toCancel.map((e) => cancelFunnelExecutionJobs(e.id)));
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
        where: {
          active: true,
          triggerType,
          ...(resolvedProjectId ? { projectId: resolvedProjectId } : {}),
        },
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

    // Trigger CRM stage/tag automation funnels strictly within the same project
    const { triggerFunnelsByEvent } = await import('../funnels/funnel-engine.js');
    if (nextStage && nextStage !== currentStage) {
      funnelsTriggered += await triggerFunnelsByEvent('stage_changed', contact.id, nextStage, 1, {
        projectId: resolvedProjectId,
      });
    }
    for (const tag of addedTags) {
      funnelsTriggered += await triggerFunnelsByEvent('tag_added', contact.id, tag, 1, {
        projectId: resolvedProjectId,
      });
    }

    // Optional post-purchase invite to the explicitly configured Students/VIP campaign (same project only, NO-04/MUST-16)
    if (normalized.eventType === 'purchase_approved' && resolvedProjectId && !isSimulation) {
      try {
        const recentCampaignEvent = await prisma.leadEvent.findFirst({
          where: {
            contactId: contact.id,
            eventType: { in: ['group_join', 'link_click', 'survey_completed'] },
          },
          orderBy: { createdAt: 'desc' },
          select: { metadata: true },
        });
        const evMeta = asRecord(recentCampaignEvent?.metadata);
        const sourceCampaignId = typeof evMeta.campaignId === 'string' ? evMeta.campaignId : null;
        if (sourceCampaignId) {
          const sourceCampaign = await prisma.campaign.findFirst({
            where: { id: sourceCampaignId, projectId: resolvedProjectId },
            include: { instance: true },
          });
          const cfg = asRecord(sourceCampaign?.autoProvisionConfig);
          const studentCampaignId =
            typeof cfg.postPurchaseInviteCampaignId === 'string'
              ? cfg.postPurchaseInviteCampaignId.trim()
              : '';
          if (sourceCampaign && studentCampaignId && studentCampaignId !== sourceCampaign.id) {
            const studentCampaign = await prisma.campaign.findFirst({
              where: { id: studentCampaignId, projectId: resolvedProjectId },
              include: { redirectLinks: { take: 1 } },
            });
            const slug = studentCampaign?.redirectLinks[0]?.slug;
            let inviteInst =
              sourceCampaign.instance?.status === 'connected' ? sourceCampaign.instance : null;
            if (!inviteInst && Array.isArray(cfg.backupInstanceIds) && cfg.backupInstanceIds.length > 0) {
              const explicitBackupIds = cfg.backupInstanceIds
                .map((id) => (typeof id === 'string' ? id.trim() : ''))
                .filter(Boolean);
              if (explicitBackupIds.length > 0) {
                const backups = await prisma.instance.findMany({
                  where: {
                    id: { in: explicitBackupIds },
                    projectId: resolvedProjectId,
                    status: 'connected',
                  },
                });
                inviteInst =
                  explicitBackupIds.map((id) => backups.find((b) => b.id === id)).find(Boolean) ||
                  null;
              }
            }
            if (studentCampaign && slug && inviteInst) {
              const { getProvider } = await import('../../providers/provider.factory.js');
              const { renderMessageTemplate } = await import('../../lib/text-utils.js');
              const webOrigin = (process.env.WEB_URL || 'https://zap.fluxohub.tech').replace(/\/+$/, '');
              const inviteUrl = `${webOrigin}/g/${slug}`;
              const rawTpl =
                typeof cfg.postPurchaseInviteText === 'string' && cfg.postPurchaseInviteText.trim()
                  ? cfg.postPurchaseInviteText.trim()
                  : '🎉 Parabéns pela sua inscrição, {{primeiro_nome}}!\n\nEntre agora no grupo exclusivo de alunas:\n{{link_grupo}}';
              const text = renderMessageTemplate(rawTpl, {
                nome: contact.name || 'aluna',
                primeiro_nome: (contact.name || 'aluna').split(/\s+/)[0],
                link_grupo: inviteUrl,
                campanha: studentCampaign.name,
                produto: normalized.productName || '',
              });
              const prov = getProvider(inviteInst.provider);
              await prov
                .sendText(inviteInst.apiToken, { to: effectivePhone, text })
                .catch(() => {});
            }
          }
        }
      } catch {
        // Non-blocking post-purchase invite
      }
    }
  }

  await recordIntegrationEvent({
    provider: providerId,
    eventType: normalized.eventType,
    status: isDuplicate ? 'duplicate' : 'processed',
    phone: effectivePhone,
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

    // Validate optional ?projectId= strictly as UUID (56dff81)
    const rawProjectId = typeof query.projectId === 'string' ? query.projectId.trim() : '';
    if (rawProjectId && !UUID_REGEX.test(rawProjectId)) {
      return reply.code(400).send({ error: 'Identificador de projeto inválido.' });
    }
    const rawProjectSlug = typeof query.project === 'string' ? query.project.trim() : '';

    // Collect configured secret (Redis per-platform override OR env vars)
    const configuredSecrets: string[] = [];
    const perPlatformSecret = await getIntegrationSecret(providerId);
    if (perPlatformSecret) {
      configuredSecrets.push(perPlatformSecret);
    }
    for (const envName of getExpectedEnvSecretNames(providerId)) {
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
        request.log.warn({ provider: providerId }, 'Rejected checkout webhook with invalid secret');
        await recordIntegrationEvent({
          provider: providerId,
          eventType: 'unknown',
          status: 'unauthorized',
          funnelsTriggered: 0,
          reason: 'invalid_secret',
        });
        return reply.code(401).send({ error: 'Token de webhook inválido' });
      }
    } else if (process.env.STRICT_WEBHOOK_AUTH === 'true') {
      request.log.error(
        { provider: providerId },
        'Rejected checkout webhook because STRICT_WEBHOOK_AUTH=true and no secret is configured',
      );
      await recordIntegrationEvent({
        provider: providerId,
        eventType: 'unknown',
        status: 'unauthorized',
        funnelsTriggered: 0,
        reason: 'missing_secret_strict',
      });
      return reply.code(401).send({ error: 'Token de webhook não configurado' });
    } else if (!warnedProviders.has(providerId)) {
      warnedProviders.add(providerId);
      request.log.warn(
        { provider: providerId },
        'Checkout webhook secret not configured; configure it in /integrations or env var to enforce authentication (or set STRICT_WEBHOOK_AUTH=true to fail closed)',
      );
    }

    const result = await processCheckoutEvent({
      provider: providerId,
      body,
      triggerFunnels: true,
      isSimulation: false,
      projectId: rawProjectId || null,
      projectSlug: rawProjectSlug || null,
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
    if (
      existingContact &&
      funnel.projectId &&
      existingContact.projectId &&
      existingContact.projectId !== funnel.projectId
    ) {
      return reply.code(409).send({
        error: 'Este telefone já pertence a outro cliente/projeto.',
      });
    }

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
            projectId: funnel.projectId ?? undefined,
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

import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { isValidHttpUrl } from '../../lib/url-safety.js';
import { startFunnelExecution } from '../funnels/funnel-engine.js';
import {
  extractTrackingParams,
  trackLeadEvent,
  type TrackingParams,
} from '../leads/tracking.service.js';
import { verifyWebhookSecret } from './webhook-auth.js';

type CheckoutEventType =
  | 'abandoned_cart'
  | 'pix_pending'
  | 'boleto_pending'
  | 'purchase_approved'
  | 'unknown';

interface NormalizedCheckoutEvent {
  eventType: CheckoutEventType;
  phone: string;
  name?: string;
  email?: string;
  productName?: string;
  amountCents?: number;
  pixCode?: string;
  boletoUrl?: string;
  checkoutUrl?: string;
  tracking?: TrackingParams;
}

function safeOptionalHttpUrl(raw: unknown): string | undefined {
  const s = String(raw || '').trim();
  if (!s) return undefined;
  return isValidHttpUrl(s) ? s : undefined;
}

export function normalizeCheckoutPayload(
  provider: string,
  body: Record<string, unknown>,
): NormalizedCheckoutEvent {
  const rawEvent = String(
    body.event || body.status || body.webhook_event_type || body.trans_status || '',
  ).toLowerCase();

  let eventType: CheckoutEventType = 'unknown';
  if (rawEvent.includes('abandon') || rawEvent.includes('cart')) {
    eventType = 'abandoned_cart';
  } else if (rawEvent.includes('pix') || rawEvent.includes('waiting_payment')) {
    eventType = 'pix_pending';
  } else if (rawEvent.includes('boleto') || rawEvent.includes('billet')) {
    eventType = 'boleto_pending';
  } else if (
    rawEvent.includes('approv') ||
    rawEvent.includes('paid') ||
    rawEvent.includes('complete') ||
    rawEvent.includes('compra_aprovada')
  ) {
    eventType = 'purchase_approved';
  }

  const data = (body.data as Record<string, unknown>) || body;
  const buyer =
    (data.buyer as Record<string, unknown>) ||
    (data.Customer as Record<string, unknown>) ||
    (data.customer as Record<string, unknown>) ||
    data;

  const rawPhone = String(
    buyer.checkout_phone ||
      buyer.phone ||
      buyer.mobile ||
      buyer.celular ||
      data.phone ||
      '',
  );
  const phone = rawPhone.replace(/\D/g, '');
  const name = String(buyer.name || buyer.full_name || data.name || '').trim() || undefined;
  const email = String(buyer.email || data.email || '').trim() || undefined;

  const product = (data.product as Record<string, unknown>) || (data.Product as Record<string, unknown>);
  const productName = String(product?.name || product?.product_name || data.product_name || '').trim() || undefined;

  const purchase = (data.purchase as Record<string, unknown>) || data;
  const payment = (purchase.payment as Record<string, unknown>) || purchase;
  const priceObj = (purchase.price as Record<string, unknown>) || {};
  const rawValue = Number(priceObj.value || purchase.value || data.amount || data.price || 0);
  const amountCents = rawValue > 0 ? Math.round(rawValue < 1000 ? rawValue * 100 : rawValue) : undefined;

  const trackingSource = (data.tracking as Record<string, unknown>) || (purchase.tracking as Record<string, unknown>) || data;
  const tracking = extractTrackingParams({ ...body, ...data, ...trackingSource });

  return {
    eventType,
    phone,
    name,
    email,
    productName,
    amountCents,
    pixCode: String(payment.pix_qrcode || payment.pix_code || data.pix_copia_cola || '') || undefined,
    boletoUrl: safeOptionalHttpUrl(payment.billet_url || payment.boleto_url || data.link_boleto),
    checkoutUrl: safeOptionalHttpUrl(data.checkout_url || payment.checkout_url),
    tracking,
  };
}

function mergeMetadata(
  existing: unknown,
  patch: Record<string, unknown>,
): Prisma.InputJsonValue {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      base[k] = v;
    }
  }
  return base as Prisma.InputJsonValue;
}

export async function checkoutWebhookRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/checkout/:provider', async (request, reply) => {
    if (
      !verifyWebhookSecret(request, reply, [
        'CHECKOUT_WEBHOOK_SECRET',
        'HOTMART_HOTTOK',
        'KIWIFY_WEBHOOK_SECRET',
      ])
    ) {
      return;
    }

    const { provider } = request.params as { provider: string };
    const body = (request.body || {}) as Record<string, unknown>;
    const normalized = normalizeCheckoutPayload(provider, body);

    if (!normalized.phone) {
      return reply.code(200).send({ ignored: true, reason: 'missing_phone' });
    }

    const existingContact = await prisma.contact.findUnique({
      where: { phone: normalized.phone },
      select: { metadata: true },
    });

    const nextMetadata = mergeMetadata(existingContact?.metadata, {
      lastProvider: provider,
      produto: normalized.productName,
      pix_copia_cola: normalized.pixCode,
      link_boleto: normalized.boletoUrl,
      checkout_url: normalized.checkoutUrl,
    });

    const contact = await prisma.contact.upsert({
      where: { phone: normalized.phone },
      update: {
        ...(normalized.name ? { name: normalized.name } : {}),
        ...(normalized.email ? { email: normalized.email } : {}),
        metadata: nextMetadata,
      },
      create: {
        phone: normalized.phone,
        name: normalized.name,
        email: normalized.email,
        origin: `checkout_${provider}`,
        metadata: nextMetadata,
      },
    });

    const eventTitles: Record<CheckoutEventType, string> = {
      abandoned_cart: `Abandonou checkout (${provider})`,
      pix_pending: `Gerou PIX (${provider})`,
      boleto_pending: `Gerou Boleto (${provider})`,
      purchase_approved: `Compra aprovada (${provider})${normalized.productName ? ` — ${normalized.productName}` : ''}`,
      unknown: `Evento checkout (${provider})`,
    };

    await trackLeadEvent({
      contactId: contact.id,
      phone: normalized.phone,
      name: normalized.name,
      email: normalized.email,
      origin: `checkout_${provider}`,
      eventType: normalized.eventType === 'unknown' ? 'checkout_event' : normalized.eventType,
      title: eventTitles[normalized.eventType],
      ltvAddCents: normalized.eventType === 'purchase_approved' ? normalized.amountCents : undefined,
      tracking: normalized.tracking,
      metadata: {
        provider,
        productName: normalized.productName,
        amountCents: normalized.amountCents,
      },
    });

    // Regra de Ouro DevFunil: Compra aprovada para automaticamente funis de recuperação em andamento e limpa fila
    if (normalized.eventType === 'purchase_approved') {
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
          data: { status: 'completed' },
        });
        const { cancelFunnelExecutionJobs } = await import('../funnels/funnel-engine.js');
        await Promise.all(activeExecs.map((e) => cancelFunnelExecutionJobs(e.id)));
      }
    }

    const triggerMap: Record<CheckoutEventType, string> = {
      abandoned_cart: 'checkout_abandoned',
      pix_pending: 'checkout_pix',
      boleto_pending: 'checkout_boleto',
      purchase_approved: 'checkout_approved',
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
        await startFunnelExecution(funnel.id, contact.id);
      }
    }

    return reply.code(200).send({
      received: true,
      provider,
      eventType: normalized.eventType,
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
    const rawPhone =
      normalized.phone ||
      String(body.phone || body.telefone || body.whatsapp || '').replace(/\D/g, '');
    if (!rawPhone) {
      return reply.code(400).send({ error: 'Telefone/WhatsApp não encontrado no payload' });
    }

    const existingContact = await prisma.contact.findUnique({
      where: { phone: rawPhone },
      select: { metadata: true },
    });

    const nextMetadata = mergeMetadata(existingContact?.metadata, {
      produto: normalized.productName || (body.produto ? String(body.produto) : undefined),
      pix_copia_cola: normalized.pixCode || (body.pix_copia_cola ? String(body.pix_copia_cola) : undefined),
      link_boleto: normalized.boletoUrl || safeOptionalHttpUrl(body.link_boleto),
      checkout_url: normalized.checkoutUrl || safeOptionalHttpUrl(body.checkout_url || body.checkoutUrl),
    });

    const contact = await prisma.contact.upsert({
      where: { phone: rawPhone },
      update: {
        ...(normalized.name ? { name: normalized.name } : {}),
        ...(normalized.email ? { email: normalized.email } : {}),
        lastEventAt: new Date(),
        metadata: nextMetadata,
      },
      create: {
        phone: rawPhone,
        name: normalized.name || (body.nome ? String(body.nome) : undefined),
        email: normalized.email,
        origin: 'funnel_webhook',
        metadata: nextMetadata,
      },
    });

    const exec = await startFunnelExecution(funnel.id, contact.id);
    return reply.code(200).send({ received: true, funnelId: funnel.id, executionId: exec?.id || null });
  });
}

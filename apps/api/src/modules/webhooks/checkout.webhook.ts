import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { startFunnelExecution } from '../funnels/funnel-engine.js';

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
  productName?: string;
  pixCode?: string;
  boletoUrl?: string;
  checkoutUrl?: string;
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

  const product = (data.product as Record<string, unknown>) || (data.Product as Record<string, unknown>);
  const productName = String(product?.name || product?.product_name || data.product_name || '').trim() || undefined;

  const purchase = (data.purchase as Record<string, unknown>) || data;
  const payment = (purchase.payment as Record<string, unknown>) || purchase;

  return {
    eventType,
    phone,
    name,
    productName,
    pixCode: String(payment.pix_qrcode || payment.pix_code || data.pix_copia_cola || '') || undefined,
    boletoUrl: String(payment.billet_url || payment.boleto_url || data.link_boleto || '') || undefined,
    checkoutUrl: String(data.checkout_url || payment.checkout_url || '') || undefined,
  };
}

export async function checkoutWebhookRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/checkout/:provider', async (request, reply) => {
    const { provider } = request.params as { provider: string };
    const body = (request.body || {}) as Record<string, unknown>;
    const normalized = normalizeCheckoutPayload(provider, body);

    if (!normalized.phone) {
      return reply.code(200).send({ ignored: true, reason: 'missing_phone' });
    }

    const contact = await prisma.contact.upsert({
      where: { phone: normalized.phone },
      update: {
        ...(normalized.name ? { name: normalized.name } : {}),
        metadata: {
          lastProvider: provider,
          produto: normalized.productName,
          pix_copia_cola: normalized.pixCode,
          link_boleto: normalized.boletoUrl,
          checkout_url: normalized.checkoutUrl,
        },
      },
      create: {
        phone: normalized.phone,
        name: normalized.name,
        metadata: {
          lastProvider: provider,
          produto: normalized.productName,
          pix_copia_cola: normalized.pixCode,
          link_boleto: normalized.boletoUrl,
          checkout_url: normalized.checkoutUrl,
        },
      },
    });

    // Regra de Ouro DevFunil: Compra aprovada para automaticamente funis de recuperação em andamento
    if (normalized.eventType === 'purchase_approved') {
      await prisma.funnelExecution.updateMany({
        where: {
          contactId: contact.id,
          status: { in: ['running', 'waiting_delay', 'waiting_reply'] },
        },
        data: { status: 'completed' },
      });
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
        await startFunnelExecution(funnel.id, contact.id);
      }
    }

    return reply.code(200).send({
      received: true,
      provider,
      eventType: normalized.eventType,
    });
  });
}

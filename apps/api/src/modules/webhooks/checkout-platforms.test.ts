import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatCentsBRL,
  normalizeBrPhone,
  normalizeCheckoutPayload,
  parseBrlToCents,
} from './checkout-platforms.js';
import {
  listIntegrations,
  listWebhookLogs,
  recordIntegrationEvent,
  updateIntegrationConfig,
  type IntegrationStorage,
} from './integrations.service.js';
import { getExpectedEnvSecretNames, shouldCancelFunnelOnCheckoutEvent } from './checkout.webhook.js';
import { buildEvolutionDedupeKey } from './evolution.webhook.js';

function createMemoryStorage(): IntegrationStorage {
  const map = new Map<string, string>();
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => {
      map.set(k, v);
    },
    setNxEx: async (k, v) => {
      if (map.has(k)) return false;
      map.set(k, v);
      return true;
    },
  };
}

describe('CheckoutPlatforms', () => {
  it('parses BRL amounts accurately without breaking values >= R$ 1.000,00', () => {
    assert.equal(parseBrlToCents(49.9, 'reais'), 4990);
    assert.equal(parseBrlToCents(497, 'reais'), 49700);
    assert.equal(parseBrlToCents(1497, 'reais'), 149700);
    assert.equal(parseBrlToCents('R$ 1.497,00', 'reais'), 149700);
    assert.equal(parseBrlToCents('R$ 297,00', 'cents'), 29700);
    assert.equal(parseBrlToCents(49700, 'cents'), 49700);
    assert.equal(parseBrlToCents('1497.50', 'cents'), 149750);
    assert.match(formatCentsBRL(149700) || '', /1\.497,00/);
  });

  it('normalizes Brazilian phone strings and Ticto structured phone objects', () => {
    assert.equal(normalizeBrPhone('(11) 98765-4321'), '5511987654321');
    assert.equal(normalizeBrPhone('5511987654321'), '5511987654321');
    assert.equal(normalizeBrPhone({ ddi: '55', ddd: '67', number: '99630-7507' }), '5567996307507');
  });

  it('normalizes Hotmart v2 payloads (approved >= 1000, PIX, abandoned, refunded)', () => {
    const approved = normalizeCheckoutPayload('hotmart', {
      event: 'PURCHASE_APPROVED',
      data: {
        buyer: { name: 'Ana Paula', email: 'ana@x.com', checkout_phone: '11999998888' },
        product: { name: 'Formação Elite' },
        purchase: {
          transaction: 'HP123456',
          price: { value: 1497 },
          offer: { code: 'OFF1', name: 'Lote 1' },
          payment: { type: 'CREDIT_CARD', installments_number: 12 },
          origin: { sck: 'meta_stories' },
        },
      },
    });
    assert.equal(approved.eventType, 'purchase_approved');
    assert.equal(approved.amountCents, 149700);
    assert.equal(approved.phone, '5511999998888');
    assert.equal(approved.transactionId, 'HP123456');
    assert.equal(approved.installments, 12);
    assert.equal(approved.paymentMethod, 'Cartão de Crédito');
    assert.equal(approved.tracking?.utmSource, 'meta_stories');

    const pix = normalizeCheckoutPayload('hotmart', {
      event: 'PURCHASE_WAITING_PAYMENT',
      data: {
        buyer: { checkout_phone: '5511911112222' },
        product: { name: 'Formação Elite' },
        purchase: {
          price: { value: 497 },
          payment: { type: 'PIX', pix_code: '000201PIX' },
        },
      },
    });
    assert.equal(pix.eventType, 'pix_pending');
    assert.equal(pix.pixCode, '000201PIX');

    const refunded = normalizeCheckoutPayload('hotmart', {
      event: 'PURCHASE_REFUNDED',
      data: {
        buyer: { checkout_phone: '5511911112222' },
        purchase: { price: { value: 497 } },
      },
    });
    assert.equal(refunded.eventType, 'purchase_refunded');

    const abandoned = normalizeCheckoutPayload('hotmart', {
      event: 'PURCHASE_OUT_OF_SHOPPING_CART',
      data: { buyer: { checkout_phone: '5511911112222' } },
    });
    assert.equal(abandoned.eventType, 'abandoned_cart');
  });

  it('normalizes Kiwify, Ticto, Eduzz, Hubla, Greenn, Kirvano, Cakto, Braip and Generic payloads', () => {
    const kiwify = normalizeCheckoutPayload('kiwify', {
      webhook_event_type: 'pix_created',
      order_id: 'KW-1',
      payment_method: 'pix',
      Customer: { full_name: 'Carlos', mobile: '11988887777', email: 'c@x.com' },
      Product: { product_name: 'Curso Zap' },
      Commissions: { charge_amount: 29700 },
      pix_code: 'KW-PIX',
      TrackingParameters: { utm_source: 'google' },
    });
    assert.equal(kiwify.eventType, 'pix_pending');
    assert.equal(kiwify.amountCents, 29700);
    assert.equal(kiwify.tracking?.utmSource, 'google');

    const ticto = normalizeCheckoutPayload('ticto', {
      status: 'authorized',
      customer: { name: 'Bia', phone: { ddi: '55', ddd: '21', number: '977776666' } },
      item: { product_name: 'Mentoria VIP', amount: 199700 },
      order: { hash: 'TCT-99', paid_amount: 199700 },
      payment: { payment_method: 'credit_card', installments: 6 },
    });
    assert.equal(ticto.eventType, 'purchase_approved');
    assert.equal(ticto.phone, '5521977776666');
    assert.equal(ticto.amountCents, 199700);

    const eduzz = normalizeCheckoutPayload('eduzz', {
      trans_status: '3',
      cus_cel: '11966665555',
      pro_name: 'Eduzz Master',
      trans_value: 350.5,
      trans_cod: 'EDZ-77',
    });
    assert.equal(eduzz.eventType, 'purchase_approved');
    assert.equal(eduzz.amountCents, 35050);

    const hubla = normalizeCheckoutPayload('hubla', {
      type: 'invoice.payment_succeeded',
      event: {
        userPhone: '11955554444',
        productName: 'Comunidade Pro',
        totalAmount: 9700,
        invoiceId: 'HBL-1',
      },
    });
    assert.equal(hubla.eventType, 'purchase_approved');
    assert.equal(hubla.amountCents, 9700);

    const greenn = normalizeCheckoutPayload('greenn', {
      currentStatus: 'waiting_payment',
      client: { name: 'Leo', cellphone: '11944443333' },
      product: { name: 'Greenn Pack' },
      sale: { id: 'GR-1', amount: 197, method: 'PIX', qrcode: 'GR-PIX' },
    });
    assert.equal(greenn.eventType, 'pix_pending');
    assert.equal(greenn.amountCents, 19700);

    const kirvano = normalizeCheckoutPayload('kirvano', {
      event: 'SALE_APPROVED',
      customer: { name: 'Mari', phone_number: '11933332222' },
      products: [{ name: 'Kirvano Fit' }],
      total_price: 'R$ 297,00',
      sale_id: 'KRV-1',
    });
    assert.equal(kirvano.eventType, 'purchase_approved');
    assert.equal(kirvano.amountCents, 29700);

    const cakto = normalizeCheckoutPayload('cakto', {
      event: 'pix_gerado',
      data: {
        id: 'CK-1',
        customer: { name: 'Dani', phone: '11922221111' },
        product: { name: 'Cakto Guide' },
        amount: 47,
        pix: { qrCode: 'CK-PIX' },
      },
    });
    assert.equal(cakto.eventType, 'pix_pending');
    assert.equal(cakto.amountCents, 4700);

    const braip = normalizeCheckoutPayload('braip', {
      trans_status_code: '2',
      trans_payment: '5',
      client_cel: '11911110000',
      product_name: 'Braip Box',
      trans_value: 29900,
      trans_key: 'BRP-1',
    });
    assert.equal(braip.eventType, 'purchase_approved');
    assert.equal(braip.paymentMethod, 'PIX');
    assert.equal(braip.amountCents, 29900);

    const generic = normalizeCheckoutPayload('generic', {
      event: 'compra_aprovada',
      telefone: '67996307507',
      nome: 'Ivaldo',
      produto: 'ZapLaunch Pro',
      valor: '1.297,00',
      codigo_pedido: 'GEN-1',
    });
    assert.equal(generic.eventType, 'purchase_approved');
    assert.equal(generic.phone, '5567996307507');
    assert.equal(generic.amountCents, 129700);
  });

  it('never classifies pix_expired, boleto_expired, cartao_recusado, or pending credit card as recovery triggers', () => {
    const pixExp = normalizeCheckoutPayload('generic', {
      event: 'pix_expired',
      phone: '11999999999',
    });
    assert.equal(pixExp.eventType, 'unknown');

    const boletoExp = normalizeCheckoutPayload('generic', {
      event: 'boleto_expired',
      phone: '11999999999',
    });
    assert.equal(boletoExp.eventType, 'unknown');

    const cardRefused = normalizeCheckoutPayload('generic', {
      event: 'compra_cartao_recusado',
      phone: '11999999999',
    });
    assert.equal(cardRefused.eventType, 'unknown');

    const cardPending = normalizeCheckoutPayload('generic', {
      event: 'waiting_payment',
      payment_method: 'credit_card',
      phone: '11999999999',
    });
    assert.equal(cardPending.eventType, 'unknown');

    const hublaObj = normalizeCheckoutPayload('hubla', {
      event: { status: 'pix_expired', userPhone: '11999999999' },
    });
    assert.equal(hublaObj.eventType, 'unknown');
  });
});

describe('IntegrationsService', () => {
  it('masks saved secrets, increments counters, and caps webhook logs at 60', async () => {
    const storage = createMemoryStorage();

    await updateIntegrationConfig('hotmart', { secret: 'super-secret-hottok-9876', enabled: true }, storage);
    const view = await listIntegrations('https://api.fluxohub.tech', storage);
    const hotmart = view.platforms.find((p) => p.id === 'hotmart')!;

    assert.equal(hotmart.hasSecret, true);
    assert.equal(hotmart.secretHint, '•••9876');
    assert.equal(hotmart.connected, true);
    assert.equal('secret' in hotmart, false);
    assert.equal(hotmart.webhookUrl, 'https://api.fluxohub.tech/api/webhooks/checkout/hotmart');

    for (let i = 0; i < 65; i++) {
      await recordIntegrationEvent(
        {
          provider: 'hotmart',
          eventType: 'purchase_approved',
          status: 'processed',
          productName: `Produto ${i}`,
          funnelsTriggered: 1,
        },
        storage,
      );
    }

    const after = await listIntegrations('https://api.fluxohub.tech', storage);
    assert.equal(after.platforms.find((p) => p.id === 'hotmart')!.eventsCount, 65);
    assert.equal(after.summary.totalEvents, 65);

    const logs = await listWebhookLogs('hotmart', 100, storage);
    assert.equal(logs.length, 60);
    assert.equal(logs[0].productName, 'Produto 64');
  });
});

describe('shouldCancelFunnelOnCheckoutEvent', () => {
  it('never cancels executions belonging to another project', () => {
    assert.equal(
      shouldCancelFunnelOnCheckoutEvent({
        funnelProjectId: 'proj-b',
        funnelTriggerType: 'checkout_abandoned',
        eventProjectId: 'proj-a',
        eventProductName: 'Produto A',
      }),
      false,
    );
  });

  it('cancels only recovery flows matching project and optional productFilter', () => {
    assert.equal(
      shouldCancelFunnelOnCheckoutEvent({
        funnelProjectId: 'proj-a',
        funnelTriggerType: 'checkout_abandoned',
        funnelProductFilter: 'Desafio 21',
        eventProjectId: 'proj-a',
        eventProductName: 'Desafio 21 Dias Emagrecimento',
      }),
      true,
    );
    assert.equal(
      shouldCancelFunnelOnCheckoutEvent({
        funnelProjectId: 'proj-a',
        funnelTriggerType: 'checkout_pix',
        funnelProductFilter: 'Mentoria',
        eventProjectId: 'proj-a',
        eventProductName: 'Desafio 21 Dias Emagrecimento',
      }),
      false,
    );
    assert.equal(
      shouldCancelFunnelOnCheckoutEvent({
        funnelProjectId: 'proj-a',
        funnelTriggerType: 'group_join',
        eventProjectId: 'proj-a',
        eventProductName: 'Desafio 21 Dias',
      }),
      false,
    );
  });
});

describe('getExpectedEnvSecretNames & webhookUrl projectId', () => {
  it('maps each checkout provider strictly to its own env var plus global fallback', () => {
    assert.deepEqual(getExpectedEnvSecretNames('hotmart'), [
      'HOTMART_HOTTOK',
      'CHECKOUT_WEBHOOK_SECRET',
    ]);
    assert.deepEqual(getExpectedEnvSecretNames('kiwify'), [
      'KIWIFY_WEBHOOK_SECRET',
      'CHECKOUT_WEBHOOK_SECRET',
    ]);
    assert.equal(getExpectedEnvSecretNames('kiwify').includes('HOTMART_HOTTOK'), false);
    assert.deepEqual(getExpectedEnvSecretNames('generic'), ['CHECKOUT_WEBHOOK_SECRET']);
  });

  it('appends ?projectId= only when explicitly provided to listIntegrations', async () => {
    const storage = createMemoryStorage();
    const globalView = await listIntegrations('https://api.fluxohub.tech', storage);
    assert.equal(
      globalView.platforms.find((p) => p.id === 'hotmart')!.webhookUrl,
      'https://api.fluxohub.tech/api/webhooks/checkout/hotmart',
    );
    const scopedView = await listIntegrations('https://api.fluxohub.tech', storage, 'proj-123');
    assert.equal(
      scopedView.platforms.find((p) => p.id === 'hotmart')!.webhookUrl,
      'https://api.fluxohub.tech/api/webhooks/checkout/hotmart?projectId=proj-123',
    );
  });
});

describe('buildEvolutionDedupeKey', () => {
  it('distinguishes messages.upsert vs messages.update and distinct payloads for the same messageId (ad5ce0e)', () => {
    const upsertKey = buildEvolutionDedupeKey('messages.upsert', 'MSG_123', {
      message: { conversation: 'oi' },
    });
    const updateKey = buildEvolutionDedupeKey('messages.update', 'MSG_123', {
      message: { conversation: 'oi' },
    });
    const pollVoteA = buildEvolutionDedupeKey('messages.update', 'MSG_123', {
      update: { pollUpdates: [{ vote: { selectedOptions: ['Opção A'] } }] },
    });
    const pollVoteB = buildEvolutionDedupeKey('messages.update', 'MSG_123', {
      update: { pollUpdates: [{ vote: { selectedOptions: ['Opção B'] } }] },
    });
    const dupUpsert = buildEvolutionDedupeKey('MESSAGES.UPSERT', 'MSG_123', {
      message: { conversation: 'oi' },
    });

    assert.notEqual(upsertKey, updateKey);
    assert.notEqual(pollVoteA, pollVoteB);
    assert.equal(upsertKey, dupUpsert);
  });
});

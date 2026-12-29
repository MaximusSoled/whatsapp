import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeQuietHoursDelayMs,
  computeSmartDelayMs,
  evaluateConditionNode,
  formatMenuFallbackText,
  normalizeExclusionTags,
  pickRandomizerHandle,
  resolveNextNodeId,
  shouldExcludeContactFromFunnel,
} from './funnel-engine.js';
import {
  formatPixMessages,
  generateShortCode,
  isLinkPreviewBot,
  isValidShortCode,
  signTrackedLinkUrl,
  verifyTrackedLinkToken,
} from '../redirector/link-tracker.js';

describe('FunnelEngine', () => {
  it('routes condition node to true or false handle based on replyText', () => {
    const node = {
      id: 'cond_1',
      type: 'condition',
      data: { expectedReply: 'sim' },
    };
    const edges = [
      { sourceNodeId: 'cond_1', targetNodeId: 'node_yes', sourceHandle: 'true' },
      { sourceNodeId: 'cond_1', targetNodeId: 'node_no', sourceHandle: 'false' },
    ];

    assert.equal(resolveNextNodeId(node, edges, 'Sim, quero!'), 'node_yes');
    assert.equal(resolveNextNodeId(node, edges, 'Agora não'), 'node_no');
  });

  it('does not cross-route wait_reply timeout into replied handle or vice versa', () => {
    const waitNode = { id: 'w1', type: 'wait_reply', data: {} };
    const onlyReplied = [
      { sourceNodeId: 'w1', targetNodeId: 'node_replied', sourceHandle: 'replied' },
    ];
    const onlyTimeout = [
      { sourceNodeId: 'w1', targetNodeId: 'node_timeout', sourceHandle: 'timeout' },
    ];

    assert.equal(resolveNextNodeId(waitNode, onlyReplied, undefined, 'timeout'), null);
    assert.equal(resolveNextNodeId(waitNode, onlyTimeout, 'oi', 'replied'), null);
    assert.equal(resolveNextNodeId(waitNode, onlyReplied, 'oi', 'replied'), 'node_replied');
    assert.equal(resolveNextNodeId(waitNode, onlyTimeout, undefined, 'timeout'), 'node_timeout');
  });

  it('does not cross-route condition true/false branches when matching handle is missing (NO-07)', () => {
    const condNode = { id: 'c1', type: 'condition', data: { expectedReply: 'sim' } };
    const onlyTrue = [{ sourceNodeId: 'c1', targetNodeId: 'yes', sourceHandle: 'true' }];
    assert.equal(resolveNextNodeId(condNode, onlyTrue, 'nao', undefined, false), null);
    assert.equal(resolveNextNodeId(condNode, onlyTrue, 'sim', undefined, true), 'yes');
  });

  it('evaluates clicked_link and replied_ever behavioral rules without lead score', () => {
    const contact = {
      name: 'Carlos',
      tags: [],
      customFields: {
        clickedLinks: [{ label: 'form-diagnostico', url: 'https://zap.fluxohub.tech/p/demo', at: '2026-12-27T00:00:00Z' }],
        lastClickedLink: 'form-diagnostico',
        lastReplyText: 'Quero saber o valor',
        lastReplyAt: '2026-12-27T01:00:00Z',
      },
    };

    assert.equal(
      evaluateConditionNode(
        { id: 'c1', type: 'condition', data: { rules: [{ field: 'clicked_link', operator: 'contains', value: 'form-diagnostico' }] } },
        contact,
        {},
      ),
      true,
    );
    assert.equal(
      evaluateConditionNode(
        { id: 'c2', type: 'condition', data: { rules: [{ field: 'clicked_link', operator: 'not_contains', value: 'checkout-anual' }] } },
        contact,
        {},
      ),
      true,
    );
    assert.equal(
      evaluateConditionNode(
        { id: 'c3', type: 'condition', data: { rules: [{ field: 'replied_ever', operator: 'is_true' }] } },
        contact,
        {},
      ),
      true,
    );
    assert.equal(
      evaluateConditionNode(
        { id: 'c4', type: 'condition', data: { rules: [{ field: 'replied_ever', operator: 'is_true' }] } },
        { tags: [], customFields: {} },
        {},
      ),
      false,
    );
  });

  it('signs and verifies HMAC tracked links and rejects tampering or javascript URLs', () => {
    const secret = 'test-secret-key-for-hmac-unit-tests';
    const url = signTrackedLinkUrl(
      { u: 'https://zap.fluxohub.tech/p/pesquisa-meteorico-maximus', c: 'c-123', l: 'form-diagnostico', f: 'f-1' },
      { secret, baseUrl: 'https://zap.fluxohub.tech' },
    );
    const parsed = new URL(url);
    const t = parsed.searchParams.get('t') || '';
    const s = parsed.searchParams.get('s') || '';
    const verified = verifyTrackedLinkToken(t, s, secret);
    assert.ok(verified);
    assert.equal(verified?.c, 'c-123');
    assert.equal(verified?.l, 'form-diagnostico');
    assert.equal(verifyTrackedLinkToken(t, 'tampered_sig', secret), null);
    assert.equal(verifyTrackedLinkToken(t, s, 'other-secret'), null);

    const jsUrl = signTrackedLinkUrl({ u: 'javascript:alert(1)' }, { secret, baseUrl: 'https://zap.fluxohub.tech' });
    assert.equal(jsUrl.includes('/api/track-link'), false);
  });

  it('formats Evolution v2-safe 2-message PIX instructions with isolated copy key', () => {
    const res = formatPixMessages(
      {
        pixKeyType: 'email',
        pixKey: 'pagamentos@exemplo.com',
        pixName: 'Maximus Ltda',
        pixAmount: 'R$ 297,00',
      },
      (tpl) => tpl,
    );
    assert.match(res.header, /Maximus Ltda/);
    assert.match(res.header, /R\$ 297,00/);
    assert.match(res.header, /E-mail/);
    assert.equal(res.copyKey, 'pagamentos@exemplo.com');
  });

  it('generates valid 7-char base62 short codes and rejects unsafe codes', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateShortCode(7);
      assert.equal(code.length, 7);
      assert.match(code, /^[0-9A-Za-z]{7}$/);
      assert.equal(isValidShortCode(code), true);
      seen.add(code);
    }
    assert.equal(seen.size, 20);
    assert.equal(isValidShortCode('ab'), false);
    assert.equal(isValidShortCode('../etc'), false);
    assert.equal(isValidShortCode('bad code!'), false);
  });

  it('filters WhatsApp/Meta and Evolution node preview crawlers without blocking real user browsers', () => {
    assert.equal(isLinkPreviewBot('WhatsApp/2.24.20 A'), true);
    assert.equal(isLinkPreviewBot('facebookexternalhit/1.1'), true);
    assert.equal(isLinkPreviewBot('TelegramBot (like TwitterBot)'), true);
    assert.equal(isLinkPreviewBot('node'), true);
    assert.equal(isLinkPreviewBot('undici'), true);
    assert.equal(
      isLinkPreviewBot('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'),
      false,
    );
    assert.equal(
      isLinkPreviewBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36'),
      false,
    );
    assert.equal(isLinkPreviewBot(undefined), false);
  });

  it('evaluates rich purchase, LTV, CRM stage, UTM, and AND/OR rules', () => {
    const buyerContact = {
      name: 'Maria Silva',
      email: 'maria@exemplo.com',
      tags: ['vip', 'comprador'],
      ltvCents: 149700,
      utmSource: 'meta_ads',
      customFields: { crmStage: 'buyer', plano: 'Pro' },
      metadata: { produto: 'Mentoria Escala Pro', plataforma: 'Hotmart' },
    };

    assert.equal(
      evaluateConditionNode(
        {
          id: 'c1',
          type: 'condition',
          data: {
            combinator: 'AND',
            rules: [
              { field: 'is_buyer', operator: 'is_true' },
              { field: 'ltv_reais', operator: 'gte', value: '1000' },
              { field: 'produto', operator: 'contains', value: 'mentoria' },
              { field: 'plataforma', operator: 'equals', value: 'hotmart' },
              { field: 'crm_stage', operator: 'equals', value: 'buyer' },
              { field: 'utm_source', operator: 'equals', value: 'meta_ads' },
            ],
          },
        },
        buyerContact,
        {},
      ),
      true,
    );

    assert.equal(
      evaluateConditionNode(
        {
          id: 'c2',
          type: 'condition',
          data: {
            combinator: 'AND',
            rules: [
              { field: 'ltv_reais', operator: 'lt', value: '500' },
            ],
          },
        },
        buyerContact,
        {},
      ),
      false,
    );

    assert.equal(
      evaluateConditionNode(
        {
          id: 'c3',
          type: 'condition',
          data: {
            combinator: 'OR',
            rules: [
              { field: 'email', operator: 'not_filled' },
              { field: 'last_reply', operator: 'not_contains', value: 'cancelar' },
            ],
          },
        },
        buyerContact,
        { lastReply: 'Quero saber mais!' },
      ),
      true,
    );
  });

  it('shifts Smart Delay to next allowed window hour when falling at night', () => {
    // 23:00 BRT = 02:00 UTC next day
    const lateNightUtc = new Date('2026-12-05T02:00:00Z');
    const delayMs = computeSmartDelayMs(3600, 8, 21, lateNightUtc, -3);
    // 23:00 BRT + 1h = 00:00 BRT -> shifted to 08:00 BRT (9h from 23:00 BRT)
    assert.equal(delayMs, 9 * 3600 * 1000);
  });

  it('shifts Smart Delay over weekend to Monday 08:00 BRT when skipWeekends is true', () => {
    // Friday 2026-12-04 20:00 BRT = 2026-12-04 23:00 UTC
    // +12h -> Saturday 2026-12-05 08:00 BRT -> shifted to Monday 2026-12-07 08:00 BRT (60h total)
    const fridayNightUtc = new Date('2026-12-04T23:00:00Z');
    const delayMs = computeSmartDelayMs(12 * 3600, 8, 20, fridayNightUtc, -3, true);
    assert.equal(delayMs, 60 * 3600 * 1000);
  });

  it('picks randomizer A/B handle deterministically by threshold', () => {
    assert.equal(pickRandomizerHandle(50, 0.2), 'path_a');
    assert.equal(pickRandomizerHandle(50, 0.8), 'path_b');
  });

  it('formats numbered menu fallback for mobile compatibility', () => {
    const formatted = formatMenuFallbackText('Escolha:', ['Comprar', 'Dúvidas']);
    assert.match(formatted, /1️⃣ Comprar/);
    assert.match(formatted, /2️⃣ Dúvidas/);
  });

  it('defers outbound steps during quiet hours and sends immediately inside allowed window', () => {
    // 14:00 BRT = 17:00 UTC -> inside [08, 21) -> delay 0
    assert.equal(computeQuietHoursDelayMs(8, 21, new Date('2026-12-28T17:00:00Z'), -3), 0);
    // 23:00 BRT = 02:00 UTC next day -> waits 9h until 08:00 BRT
    assert.equal(
      computeQuietHoursDelayMs(8, 21, new Date('2026-12-29T02:00:00Z'), -3),
      9 * 3600 * 1000,
    );
    // 06:30 BRT = 09:30 UTC -> waits 1h30m until 08:00 BRT
    assert.equal(
      computeQuietHoursDelayMs(8, 21, new Date('2026-12-28T09:30:00Z'), -3),
      90 * 60 * 1000,
    );
  });

  it('excludes buyers and contacts with blocked tags cleanly (case-insensitive)', () => {
    assert.deepEqual(normalizeExclusionTags(' Comprador , vip, , VIP '), ['comprador', 'vip']);
    assert.deepEqual(normalizeExclusionTags(['Reembolso', '  ', 'VIP']), ['reembolso', 'vip']);

    // excludeBuyers blocks tag "comprador" (any case), crmStage "buyer", and ltvCents > 0
    assert.equal(
      shouldExcludeContactFromFunnel(['Lead-Quente', 'COMPRADOR'], 'lead', { excludeBuyers: true }).excluded,
      true,
    );
    assert.equal(
      shouldExcludeContactFromFunnel(['lead-quente'], 'buyer', { excludeBuyers: true }).excluded,
      true,
    );
    assert.equal(
      shouldExcludeContactFromFunnel(['lead-quente'], 'pending_pay', { excludeBuyers: true }, 19700).excluded,
      true,
    );
    assert.equal(
      shouldExcludeContactFromFunnel(['lead-quente'], 'pending_pay', { excludeBuyers: true }, 0).excluded,
      false,
    );
    assert.equal(
      shouldExcludeContactFromFunnel(['lead-quente'], 'pending_pay', { excludeBuyers: true }).excluded,
      false,
    );

    // excludeTags blocks matching tags and lets clean contacts pass
    assert.equal(
      shouldExcludeContactFromFunnel(['vip', 'interessado'], 'new', {
        excludeTags: 'reembolso, VIP',
      }).matchedTag,
      'vip',
    );
    assert.equal(
      shouldExcludeContactFromFunnel(['interessado'], 'new', {
        excludeBuyers: false,
        excludeTags: ['comprador', 'reembolso'],
      }).excluded,
      false,
    );
  });
});

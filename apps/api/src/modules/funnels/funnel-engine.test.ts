import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeSmartDelayMs,
  evaluateConditionNode,
  formatMenuFallbackText,
  pickRandomizerHandle,
  resolveNextNodeId,
} from './funnel-engine.js';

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
});

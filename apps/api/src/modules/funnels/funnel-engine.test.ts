import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeSmartDelayMs,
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

  it('shifts Smart Delay to next allowed window hour when falling at night', () => {
    // 23:00 BRT = 02:00 UTC next day
    const lateNightUtc = new Date('2026-12-05T02:00:00Z');
    const delayMs = computeSmartDelayMs(3600, 8, 21, lateNightUtc, -3);
    // 23:00 BRT + 1h = 00:00 BRT -> shifted to 08:00 BRT (9h from 23:00 BRT)
    assert.equal(delayMs, 9 * 3600 * 1000);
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

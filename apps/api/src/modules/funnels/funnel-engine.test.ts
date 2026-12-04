import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatMenuFallbackText, resolveNextNodeId } from './funnel-engine.js';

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

  it('formats numbered menu fallback for mobile compatibility', () => {
    const formatted = formatMenuFallbackText('Escolha:', ['Comprar', 'Dúvidas']);
    assert.match(formatted, /1️⃣ Comprar/);
    assert.match(formatted, /2️⃣ Dúvidas/);
  });
});

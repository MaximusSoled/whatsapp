import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveTemperature,
  EVENT_SCORE_DELTAS,
  getTemperatureLabelPt,
} from './lead-scoring.service.js';

describe('lead-scoring.service', () => {
  it('derives hot, warm, and cold temperatures from score thresholds', () => {
    assert.equal(deriveTemperature(85), 'hot');
    assert.equal(deriveTemperature(70), 'hot');
    assert.equal(deriveTemperature(50), 'warm');
    assert.equal(deriveTemperature(35), 'warm');
    assert.equal(deriveTemperature(20), 'cold');
    assert.equal(deriveTemperature(0), 'cold');
  });

  it('defines positive deltas for engagement/purchases and negative for leave/refund', () => {
    assert.ok(EVENT_SCORE_DELTAS.purchase_approved > EVENT_SCORE_DELTAS.link_click);
    assert.ok(EVENT_SCORE_DELTAS.group_leave < 0);
    assert.ok(EVENT_SCORE_DELTAS.purchase_refunded < 0);
  });

  it('translates temperature labels cleanly to PT-BR', () => {
    assert.equal(getTemperatureLabelPt('hot'), 'Quente');
    assert.equal(getTemperatureLabelPt('warm'), 'Morno');
    assert.equal(getTemperatureLabelPt('cold'), 'Frio');
    assert.equal(getTemperatureLabelPt(null), '');
  });
});

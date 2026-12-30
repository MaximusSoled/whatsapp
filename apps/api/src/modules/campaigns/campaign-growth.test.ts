import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInstanceHealth,
  computeConversionInsights,
  extractRevenueCents,
  getBrtHour,
  resolveAbVariant,
  selectRetargetCandidates,
} from './campaign-growth.js';

describe('campaign-growth helpers', () => {
  it('assigns A to odd groups and B to even groups deterministically', () => {
    assert.equal(resolveAbVariant(1, 0), 'A');
    assert.equal(resolveAbVariant(2, 1), 'B');
    assert.equal(resolveAbVariant(0, 0), 'A');
    assert.equal(resolveAbVariant(0, 1), 'B');
  });

  it('converts UTC timestamps to BRT (UTC-3) hours', () => {
    // 23:15 UTC -> 20:15 BRT
    assert.equal(getBrtHour(new Date('2026-12-30T23:15:00.000Z')), 20);
    // 01:30 UTC -> 22:30 BRT (previous day)
    assert.equal(getBrtHour(new Date('2026-12-30T01:30:00.000Z')), 22);
  });

  it('extracts revenue cents safely from cents, numbers, or BRL strings', () => {
    assert.equal(extractRevenueCents({ amountCents: 29700 }), 29700);
    assert.equal(extractRevenueCents({ amount: 1497.5 }), 149750);
    assert.equal(extractRevenueCents({ amount: 'R$ 1.297,00' }), 129700);
    assert.equal(extractRevenueCents({ amount: 0 }), 0);
    assert.equal(extractRevenueCents(null), 0);
  });

  it('computes conversion funnel rates, best messages/hours BRT, and A/B winner', () => {
    const insights = computeConversionInsights({
      entryClicks: 100,
      joins: 60,
      shortLinks: [
        { code: 'a1', label: 'Abertura Carrinho · pay.test', clickCount: 18, metadata: { abVariant: 'A', groupId: 'g1' } },
        { code: 'b1', label: 'Abertura Carrinho · pay.test', clickCount: 30, metadata: { abVariant: 'B', groupId: 'g2' } },
        { code: 'c1', label: 'Últimas Horas · pay.test', clickCount: 10, metadata: { groupId: 'g1' } },
      ],
      events: [
        { eventType: 'link_click', contactId: 'c1', createdAt: new Date('2026-12-30T23:10:00.000Z'), metadata: null },
        { eventType: 'link_click', contactId: 'c2', createdAt: new Date('2026-12-30T23:40:00.000Z'), metadata: null },
        { eventType: 'group_join', contactId: 'c1', createdAt: new Date('2026-12-30T22:00:00.000Z'), metadata: null },
        { eventType: 'purchase_approved', contactId: 'c1', createdAt: new Date('2026-12-30T23:55:00.000Z'), metadata: { amountCents: 49700 } },
      ],
    });

    assert.equal(insights.checkoutClicks, 58);
    assert.equal(insights.checkoutLeads, 2);
    assert.equal(insights.purchases, 1);
    assert.equal(insights.revenueCents, 49700);
    assert.equal(insights.clickToJoinRate, 60);
    assert.equal(insights.bestHours[0]?.hour, 20);
    assert.equal(insights.abComparison?.winner, 'B');
    assert.equal(insights.abComparison?.variantA.clicks, 18);
    assert.equal(insights.abComparison?.variantB.clicks, 30);
    assert.equal(insights.bestMessages[0]?.label, 'Abertura Carrinho');
    assert.equal(insights.bestMessages[0]?.variant, 'B');
  });

  it('filters retarget candidates strictly excluding buyers (ltvCents > 0 or tag) and active funnel executions', () => {
    const contacts = [
      { id: 'c1', phone: '5511999990001', name: 'Ana', tags: [], ltvCents: 0, customFields: { leadTemperature: 'hot' } },
      { id: 'c2', phone: '5511999990002', name: 'Bia', tags: ['comprador'], ltvCents: 0, customFields: { leadTemperature: 'hot' } },
      { id: 'c3', phone: '5511999990003', name: 'Cris', tags: [], ltvCents: 29700, customFields: { leadTemperature: 'hot' } },
      { id: 'c4', phone: '5511999990004', name: 'Dani', tags: [], ltvCents: 0, customFields: { leadTemperature: 'hot' } },
    ];

    const res = selectRetargetCandidates({
      segment: 'clicked_not_bought',
      excludeBuyers: true,
      joinedContactIds: new Set(['c1', 'c2', 'c3', 'c4']),
      leftContactIds: new Set(),
      surveyedContactIds: new Set(),
      clickedCheckoutContactIds: new Set(['c1', 'c2', 'c3', 'c4']),
      purchasedContactIds: new Set(),
      activeInFunnelContactIds: new Set(['c4']),
      contacts,
    });

    assert.deepEqual(res.eligible.map((c) => c.id), ['c1']);
    assert.equal(res.skippedBuyers, 2);
    assert.equal(res.skippedAlreadyActive, 1);
    assert.equal(res.cappedCount, 0);
  });

  it('classifies instance health correctly', () => {
    assert.equal(
      classifyInstanceHealth({ status: 'disconnected', dailyUsed: 0, dailyLimit: 300, sent24h: 0, failed24h: 0 }).healthStatus,
      'critical',
    );
    assert.equal(
      classifyInstanceHealth({ status: 'connected', dailyUsed: 280, dailyLimit: 300, sent24h: 100, failed24h: 0 }).healthStatus,
      'warning',
    );
    assert.equal(
      classifyInstanceHealth({ status: 'connected', dailyUsed: 20, dailyLimit: 300, sent24h: 8, failed24h: 2 }).healthStatus,
      'warning',
    );
    assert.equal(
      classifyInstanceHealth({ status: 'connected', dailyUsed: 40, dailyLimit: 300, sent24h: 40, failed24h: 1 }).healthStatus,
      'healthy',
    );
  });
});

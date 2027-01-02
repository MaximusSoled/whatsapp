import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  clampBlockDelaySec,
  getScheduleTrafficCounts,
  isScheduleExpired,
  normalizeScheduleBlocks,
} from './scheduler-enhancements.js';

describe('isScheduleExpired', () => {
  const nowMs = Date.parse('2026-12-27T12:00:00.000Z');

  it('returns true when expiresAt is in the past', () => {
    assert.equal(isScheduleExpired('2026-12-27T11:59:59.999Z', nowMs), true);
    assert.equal(isScheduleExpired('2026-01-01T00:00:00.000Z', nowMs), true);
  });

  it('returns false when expiresAt is in the future or equal to now', () => {
    assert.equal(isScheduleExpired('2026-12-27T12:00:00.000Z', nowMs), false);
    assert.equal(isScheduleExpired('2026-12-27T12:00:00.001Z', nowMs), false);
    assert.equal(isScheduleExpired('2027-01-01T00:00:00.000Z', nowMs), false);
  });

  it('safely ignores null, undefined, empty, non-string, and malformed values', () => {
    assert.equal(isScheduleExpired(null, nowMs), false);
    assert.equal(isScheduleExpired(undefined, nowMs), false);
    assert.equal(isScheduleExpired('', nowMs), false);
    assert.equal(isScheduleExpired('   ', nowMs), false);
    assert.equal(isScheduleExpired('not-a-date', nowMs), false);
    assert.equal(isScheduleExpired(1234567890, nowMs), false);
    assert.equal(isScheduleExpired({}, nowMs), false);
  });
});

describe('clampBlockDelaySec', () => {
  it('defaults to 2 for missing or non-finite values', () => {
    assert.equal(clampBlockDelaySec(undefined), 2);
    assert.equal(clampBlockDelaySec(null), 2);
    assert.equal(clampBlockDelaySec('5'), 2);
    assert.equal(clampBlockDelaySec(Number.NaN), 2);
    assert.equal(clampBlockDelaySec(Number.POSITIVE_INFINITY), 2);
  });

  it('rounds finite numbers and clamps them to [1, 15]', () => {
    assert.equal(clampBlockDelaySec(-10), 1);
    assert.equal(clampBlockDelaySec(0), 1);
    assert.equal(clampBlockDelaySec(1), 1);
    assert.equal(clampBlockDelaySec(3.4), 3);
    assert.equal(clampBlockDelaySec(3.6), 4);
    assert.equal(clampBlockDelaySec(15), 15);
    assert.equal(clampBlockDelaySec(99), 15);
  });
});

describe('normalizeScheduleBlocks', () => {
  it('falls back to legacy text payload when blocks is absent or empty', () => {
    const blocks = normalizeScheduleBlocks({
      messageType: 'text',
      text: 'Olá {{grupo}}',
      mentionAll: true,
    });
    assert.deepEqual(blocks, [
      {
        type: 'text',
        text: 'Olá {{grupo}}',
        fileUrl: '',
        fileName: undefined,
        choices: [],
        mentionAll: true,
        delaySec: 2,
      },
    ]);

    const fromEmpty = normalizeScheduleBlocks({
      blocks: [],
      text: 'Fallback',
    });
    assert.equal(fromEmpty.length, 1);
    assert.equal(fromEmpty[0].type, 'text');
    assert.equal(fromEmpty[0].text, 'Fallback');
  });

  it('falls back to legacy media payload preserving fileUrl and trimmed fileName', () => {
    const blocks = normalizeScheduleBlocks({
      messageType: 'document',
      text: 'Confira o PDF',
      fileUrl: '  /api/uploads/12345678-1234-1234-1234-1234567890ab.pdf  ',
      fileName: '  guia.pdf  ',
    });
    assert.deepEqual(blocks, [
      {
        type: 'document',
        text: 'Confira o PDF',
        fileUrl: '/api/uploads/12345678-1234-1234-1234-1234567890ab.pdf',
        fileName: 'guia.pdf',
        choices: [],
        mentionAll: false,
        delaySec: 2,
      },
    ]);
  });

  it('falls back to legacy poll and maps legacy menu to poll', () => {
    const pollBlocks = normalizeScheduleBlocks({
      messageType: 'poll',
      text: 'Qual horário?',
      choices: ['  Manhã ', '', 'Tarde', 'Noite'],
    });
    assert.equal(pollBlocks[0].type, 'poll');
    assert.deepEqual(pollBlocks[0].choices, ['Manhã', 'Tarde', 'Noite']);

    const menuBlocks = normalizeScheduleBlocks({
      messageType: 'menu',
      text: 'Escolha uma opção',
      choices: Array.from({ length: 15 }, (_, i) => `Opção ${i + 1}`),
    });
    assert.equal(menuBlocks[0].type, 'poll');
    assert.equal(menuBlocks[0].choices.length, 12);
  });

  it('normalizes multi-block arrays, clamps delays, inherits mentionAll when undefined, and caps at 8', () => {
    const rawBlocks = [
      { type: 'text', text: 'Bloco 1', delaySec: 0 },
      { type: 'image', text: 'Legenda', fileUrl: 'https://example.com/a.jpg', mentionAll: false, delaySec: 25 },
      { type: 'poll', text: 'Enquete', choices: [' Sim ', '', 'Não'], delaySec: 4.6 },
      { type: 'invalid_type', text: 'Fallback para texto' },
      null,
      { type: 'audio', fileUrl: 'https://example.com/a.ogg' },
      { type: 'ptt', fileUrl: 'https://example.com/v.ogg' },
      { type: 'video', fileUrl: 'https://example.com/v.mp4' },
      { type: 'text', text: 'Bloco 9 (ignorado)' },
    ];

    const blocks = normalizeScheduleBlocks({ mentionAll: true, blocks: rawBlocks });
    assert.equal(blocks.length, 7); // 8 sliced, 1 null skipped
    assert.equal(blocks[0].type, 'text');
    assert.equal(blocks[0].mentionAll, true);
    assert.equal(blocks[0].delaySec, 1);

    assert.equal(blocks[1].type, 'image');
    assert.equal(blocks[1].mentionAll, false);
    assert.equal(blocks[1].delaySec, 15);

    assert.equal(blocks[2].type, 'poll');
    assert.deepEqual(blocks[2].choices, ['Sim', 'Não']);
    assert.equal(blocks[2].delaySec, 5);

    assert.equal(blocks[3].type, 'text');
    assert.equal(blocks[3].text, 'Fallback para texto');

    const cappedAtEight = normalizeScheduleBlocks({
      blocks: Array.from({ length: 12 }, (_, i) => ({ type: 'text', text: `B${i + 1}` })),
    });
    assert.equal(cappedAtEight.length, 8);
    assert.equal(cappedAtEight[7].text, 'B8');
  });
});

describe('getScheduleTrafficCounts', () => {
  it('returns pending count for pending and processing without executionReport', () => {
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'pending', targetGroupCount: 5 }),
      { pending: 5, delivered: 0, failed: 0 },
    );
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'processing', targetGroupCount: 3 }),
      { pending: 3, delivered: 0, failed: 0 },
    );
  });

  it('returns delivered for done and failed for failed without executionReport', () => {
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'done', targetGroupCount: 4 }),
      { pending: 0, delivered: 4, failed: 0 },
    );
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'failed', targetGroupCount: 4 }),
      { pending: 0, delivered: 0, failed: 4 },
    );
  });

  it('uses executionReport counts for partial and expired results', () => {
    assert.deepEqual(
      getScheduleTrafficCounts({
        status: 'done',
        targetGroupCount: 5,
        executionReport: { delivered: 3, failed: 2 },
      }),
      { pending: 0, delivered: 3, failed: 2 },
    );
    assert.deepEqual(
      getScheduleTrafficCounts({
        status: 'failed',
        targetGroupCount: 4,
        executionReport: { delivered: 0, failed: 4 },
      }),
      { pending: 0, delivered: 0, failed: 4 },
    );
    assert.deepEqual(
      getScheduleTrafficCounts({
        status: 'processing',
        targetGroupCount: 5,
        executionReport: { delivered: 2, failed: 1 },
      }),
      { pending: 5, delivered: 2, failed: 1 },
    );
  });

  it('guards against negative targets and unknown statuses', () => {
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'pending', targetGroupCount: -3 }),
      { pending: 0, delivered: 0, failed: 0 },
    );
    assert.deepEqual(
      getScheduleTrafficCounts({ status: 'unknown', targetGroupCount: 10 }),
      { pending: 0, delivered: 0, failed: 0 },
    );
  });
});

import {
  extractTrackableUrls,
  normalizeAudioToPtt,
  shouldRewriteUrlForTracking,
} from './scheduler-enhancements.js';

describe('MUST-18 audio -> ptt & safe group URL tracking', () => {
  it('always coerces audio to ptt in normalizeAudioToPtt and normalizeScheduleBlocks', () => {
    assert.equal(normalizeAudioToPtt('audio'), 'ptt');
    assert.equal(normalizeAudioToPtt('ptt'), 'ptt');
    assert.equal(normalizeAudioToPtt('image'), 'image');

    const blocks = normalizeScheduleBlocks({
      blocks: [{ type: 'audio', fileUrl: '/api/uploads/voice.ogg' }],
    });
    assert.equal(blocks[0].type, 'ptt');

    const legacy = normalizeScheduleBlocks({
      messageType: 'audio',
      fileUrl: '/api/uploads/voice.ogg',
    });
    assert.equal(legacy[0].type, 'ptt');
  });

  it('prevents double-shortening and skips internal/WhatsApp links', () => {
    const own = 'https://zap.fluxohub.tech';
    assert.equal(shouldRewriteUrlForTracking('https://pay.hotmart.com/X123', own), true);
    assert.equal(shouldRewriteUrlForTracking('https://zap.fluxohub.tech/l/AbC1234', own), false);
    assert.equal(shouldRewriteUrlForTracking('https://zap.fluxohub.tech/g/meu-grupo', own), false);
    assert.equal(shouldRewriteUrlForTracking('https://zap.fluxohub.tech/p/pesquisa', own), false);
    assert.equal(shouldRewriteUrlForTracking('https://chat.whatsapp.com/ABC123', own), false);
    assert.equal(shouldRewriteUrlForTracking('https://wa.me/5511999999999', own), false);
    assert.equal(shouldRewriteUrlForTracking('https://other.site/l/abc1234', own), false);
    assert.equal(shouldRewriteUrlForTracking('javascript:alert(1)', own), false);

    const urls = extractTrackableUrls(
      'Garanta aqui: https://pay.hotmart.com/X123! Grupo: https://zap.fluxohub.tech/g/vip e https://wa.me/5511999999999.',
      own,
    );
    assert.deepEqual(urls, ['https://pay.hotmart.com/X123']);
  });
});

import {
  computeDisconnectedActionIds,
  collectDownstreamStandaloneActionIds,
  prepareDuplicatedCampaignFlow,
  shouldEnqueueOnCanvasSync,
  computeNextRecurrenceDate,
  isScheduleHeldByCanvasOrPause,
  resolveTargetGroupsByFilter,
  wouldCreateRelativeCycle,
} from './scheduler-enhancements.js';

describe('isScheduleHeldByCanvasOrPause & resolveTargetGroupsByFilter', () => {
  it('holds execution when disconnected or paused', () => {
    assert.equal(isScheduleHeldByCanvasOrPause({ disconnected: true }), true);
    assert.equal(isScheduleHeldByCanvasOrPause({ targetFilter: 'paused' }), true);
    assert.equal(isScheduleHeldByCanvasOrPause({ disconnected: false, targetFilter: 'inherit' }), false);
    assert.equal(isScheduleHeldByCanvasOrPause({}), false);
  });

  it('filters groups deterministically by sortOrder for only_first, only_open, paused, and retryGroupIds', () => {
    const groups = [
      { id: 'g2', sortOrder: 2, isClosed: false },
      { id: 'g1', sortOrder: 1, isClosed: true },
      { id: 'g3', sortOrder: 3, isClosed: false },
    ];
    assert.deepEqual(
      resolveTargetGroupsByFilter({ groups, targetFilter: 'only_first' }).map((g) => g.id),
      ['g1'],
    );
    assert.deepEqual(
      resolveTargetGroupsByFilter({ groups, targetFilter: 'only_open' }).map((g) => g.id),
      ['g2', 'g3'],
    );
    assert.deepEqual(
      resolveTargetGroupsByFilter({ groups, targetFilter: 'paused' }),
      [],
    );
    assert.deepEqual(
      resolveTargetGroupsByFilter({ groups, targetGroupIds: ['g3', 'g2'], targetFilter: 'only_first' }).map((g) => g.id),
      ['g2'],
    );
    assert.deepEqual(
      resolveTargetGroupsByFilter({ groups, retryGroupIds: ['g3'], targetFilter: 'paused' }).map((g) => g.id),
      ['g3'],
    );
  });
});

describe('computeNextRecurrenceDate (BRT UTC-3)', () => {
  it('skips weekend correctly for Friday 22:00 BRT (01:00 UTC Saturday)', () => {
    // 2027-01-02T01:00:00Z === Friday 2027-01-01 22:00 BRT
    const friNightBrt = new Date('2027-01-02T01:00:00.000Z');
    const next = computeNextRecurrenceDate(friNightBrt, 'weekdays');
    assert.ok(next);
    // Should land on Monday 2027-01-04 22:00 BRT === 2027-01-05T01:00:00Z
    assert.equal(next.toISOString(), '2027-01-05T01:00:00.000Z');
  });

  it('honors custom weekdays subset in BRT', () => {
    // 2027-01-04T12:00:00Z === Monday 09:00 BRT (day 1)
    const mon = new Date('2027-01-04T12:00:00.000Z');
    const next = computeNextRecurrenceDate(mon, 'weekly', [3, 5]); // Wed, Fri
    assert.ok(next);
    assert.equal(next.toISOString(), '2027-01-06T12:00:00.000Z'); // Wednesday
  });

  it('returns null for non-recurring rules', () => {
    assert.equal(computeNextRecurrenceDate(new Date(), 'none'), null);
    assert.equal(computeNextRecurrenceDate(new Date(), null), null);
  });
});

describe('wouldCreateRelativeCycle & computeDisconnectedActionIds', () => {
  it('detects self, direct, and indirect cycles', () => {
    const map = new Map<string, string>([
      ['b', 'a'],
      ['c', 'b'],
    ]);
    assert.equal(wouldCreateRelativeCycle('a', 'a', map), true);
    assert.equal(wouldCreateRelativeCycle('a', 'b', map), true);
    assert.equal(wouldCreateRelativeCycle('a', 'c', map), true);
    assert.equal(wouldCreateRelativeCycle('d', 'c', map), false);
  });

  it('treats timer nodes as natural roots, ignores legacy campaign edges, and tracks timer->action disconnects', () => {
    const actions = [
      { id: 'a1', scheduledFor: new Date('2027-01-05T12:00:00.000Z') },
      { id: 'a2', scheduledFor: new Date('2027-01-05T15:00:00.000Z') },
    ];
    assert.equal(
      computeDisconnectedActionIds({ actions, removedDefaultEdges: [], customEdges: [] }).size,
      0,
    );
    // Legacy def_camp__ entries are safely ignored so existing campaigns never break (NO-09)
    assert.equal(
      computeDisconnectedActionIds({
        actions,
        removedDefaultEdges: ['def_camp__timer_a1'],
        customEdges: [],
      }).size,
      0,
    );
    // Disconnecting timer_a1 -> action_a1 marks only a1 as disconnected while timer_a2 -> action_a2 stays active
    const disc = computeDisconnectedActionIds({
      actions,
      removedDefaultEdges: ['def_timer_a1__action_a1'],
      customEdges: [],
    });
    assert.deepEqual(Array.from(disc), ['a1']);

    const recon = computeDisconnectedActionIds({
      actions,
      removedDefaultEdges: ['def_timer_a1__action_a1'],
      customEdges: [{ from: 'timer_a1', to: 'action_a1' }],
    });
    assert.equal(recon.size, 0);
  });

  it('keeps standaloneAction disconnected until explicitly linked from any timer or connected action', () => {
    const actions = [
      { id: 't1', scheduledFor: new Date('2027-01-05T12:00:00.000Z') },
      { id: 'a_solo', scheduledFor: new Date('2027-01-05T15:00:00.000Z'), standaloneAction: true },
    ];
    const disc = computeDisconnectedActionIds({ actions, removedDefaultEdges: [], customEdges: [] });
    assert.deepEqual(Array.from(disc), ['a_solo']);

    const linked = computeDisconnectedActionIds({
      actions,
      removedDefaultEdges: [],
      customEdges: [{ from: 'timer_t1', to: 'action_a_solo' }],
    });
    assert.equal(linked.size, 0);
  });

  it('allows standaloneTimer to activate linked standaloneAction directly without campaign wire', () => {
    const actions = [
      { id: 'leg1', scheduledFor: new Date('2027-01-05T12:00:00.000Z') },
      { id: 't_solo', scheduledFor: new Date('2027-01-05T13:00:00.000Z'), standaloneTimer: true },
      { id: 'wa_solo', scheduledFor: new Date('2027-01-05T13:00:00.000Z'), standaloneAction: true },
    ];
    const disc = computeDisconnectedActionIds({ actions, removedDefaultEdges: [], customEdges: [] });
    assert.deepEqual(Array.from(disc).sort(), ['t_solo', 'wa_solo']);

    const linked = computeDisconnectedActionIds({
      actions,
      removedDefaultEdges: [],
      customEdges: [{ from: 'timer_t_solo', to: 'action_wa_solo' }],
    });
    // t_solo itself remains a bare timer (no action_t_solo), while wa_solo is now connected!
    assert.deepEqual(Array.from(linked), ['t_solo']);
  });

  it('never enqueues past, paused, disconnected, or expired schedules on canvas sync', () => {
    const now = Date.parse('2026-12-30T07:00:00.000Z');
    const future = new Date('2026-12-31T12:00:00.000Z');
    const past = new Date('2026-12-27T12:00:00.000Z');

    assert.equal(
      shouldEnqueueOnCanvasSync({ shouldDisconnect: false, targetFilter: 'inherit', scheduledFor: future, now }),
      true,
    );
    assert.equal(
      shouldEnqueueOnCanvasSync({ shouldDisconnect: false, targetFilter: 'inherit', scheduledFor: past, now }),
      false,
    );
    assert.equal(
      shouldEnqueueOnCanvasSync({ shouldDisconnect: false, targetFilter: 'paused', scheduledFor: future, now }),
      false,
    );
    assert.equal(
      shouldEnqueueOnCanvasSync({ shouldDisconnect: true, targetFilter: 'inherit', scheduledFor: future, now }),
      false,
    );
    assert.equal(
      shouldEnqueueOnCanvasSync({
        shouldDisconnect: false,
        targetFilter: 'inherit',
        expiresAt: '2026-12-29T00:00:00.000Z',
        scheduledFor: future,
        now,
      }),
      false,
    );
  });

  it('collects only downstream pending standaloneAction nodes and handles cycles', () => {
    const actions = [
      { id: 'wa', status: 'pending', standaloneAction: true },
      { id: 'abrir', status: 'pending', standaloneAction: true },
      { id: 'fechar', status: 'pending', standaloneAction: true },
      { id: 'legacy', status: 'pending', standaloneAction: false },
      { id: 'sent', status: 'done', standaloneAction: true },
    ];
    const customEdges = [
      { from: 'timer_t1', to: 'action_wa' },
      { from: 'action_wa', to: 'action_abrir' },
      { from: 'action_abrir', to: 'action_fechar' },
      { from: 'action_fechar', to: 'action_wa' }, // cycle
      { from: 'timer_t1', to: 'action_legacy' },
      { from: 'timer_t1', to: 'action_sent' },
    ];
    assert.deepEqual(
      collectDownstreamStandaloneActionIds({
        sourceNodeId: 'timer_t1',
        customEdges,
        actions,
      }),
      ['wa', 'abrir', 'fechar'],
    );
  });
});

describe('prepareDuplicatedCampaignFlow', () => {
  it('shifts BRT dates preserving exact HH:mm, strips old group/report metadata, and remaps canvasState without campaign', () => {
    // Day 1: 2026-12-01 20:00 BRT === 2026-12-01T23:00:00.000Z
    // Day 3: 2026-12-03 09:30 BRT === 2026-12-03T12:30:00.000Z
    const sourceActions = [
      {
        id: 'old_t1',
        actionType: 'send_message',
        scheduledFor: new Date('2026-12-01T23:00:00.000Z'),
        recurrenceRule: 'none',
        payload: {
          standaloneTimer: true,
          disconnected: true,
          targetFilter: 'paused',
          expiresAt: '2026-12-02T01:00:00.000Z',
        },
      },
      {
        id: 'old_a1',
        actionType: 'send_message',
        scheduledFor: new Date('2026-12-03T12:30:00.000Z'),
        recurrenceRule: 'none',
        payload: {
          standaloneAction: true,
          disconnected: false,
          targetFilter: 'inherit',
          text: 'Aula 1',
          relativeToId: 'old_t1',
          targetGroupIds: ['grp_old_1', 'grp_old_2'],
          retryGroupIds: ['grp_old_1'],
          executionReport: { total: 2, delivered: 2, failed: 0 },
        },
      },
    ];
    const idMap = new Map<string, string>([
      ['old_t1', 'new_t1'],
      ['old_a1', 'new_a1'],
    ]);

    const res = prepareDuplicatedCampaignFlow({
      sourceActions,
      idMap,
      newStartDateBrt: '2027-02-10', // +71 days from 2026-12-01
      startPaused: true,
      nowIso: '2027-01-02T12:00:00.000Z',
      sourceCanvasState: {
        positions: {
          campaign: { x: 24, y: 120 },
          timer_old_t1: { x: 80, y: 76 },
          action_old_a1: { x: 315, y: 76 },
        },
        customEdges: [
          { id: 'ce_camp', from: 'campaign', to: 'timer_old_t1' },
          { id: 'ce_1', from: 'timer_old_t1', to: 'action_old_a1' },
        ],
        removedDefaultEdges: ['def_camp__timer_old_t1', 'def_timer_old_a1__action_old_a1'],
        notes: [{ id: 'n1', x: 100, y: 300, text: 'Checklist' }],
      },
    });

    // Day 1 moves to 2027-02-10 20:00 BRT === 2027-02-10T23:00:00.000Z
    assert.equal(res.actions[0].id, 'new_t1');
    assert.equal(res.actions[0].scheduledFor.toISOString(), '2027-02-10T23:00:00.000Z');
    assert.equal(res.actions[0].payload.expiresAt, '2027-02-11T01:00:00.000Z');

    // Day 3 (+2 days) moves to 2027-02-12 09:30 BRT === 2027-02-12T12:30:00.000Z
    assert.equal(res.actions[1].id, 'new_a1');
    assert.equal(res.actions[1].scheduledFor.toISOString(), '2027-02-12T12:30:00.000Z');
    assert.equal(res.actions[1].payload.relativeToId, 'new_t1');
    assert.equal(res.actions[1].payload.targetFilter, 'paused'); // safe startPaused
    assert.equal('targetGroupIds' in res.actions[1].payload, false);
    assert.equal('retryGroupIds' in res.actions[1].payload, false);
    assert.equal('executionReport' in res.actions[1].payload, false);

    assert.ok(res.canvasState);
    assert.equal('campaign' in res.canvasState!.positions, false);
    assert.deepEqual(res.canvasState!.positions, {
      timer_new_t1: { x: 80, y: 76 },
      action_new_a1: { x: 315, y: 76 },
    });
    assert.deepEqual(res.canvasState!.customEdges, [
      { id: 'ce_dup_2', from: 'timer_new_t1', to: 'action_new_a1' },
    ]);
    assert.deepEqual(res.canvasState!.removedDefaultEdges, ['def_timer_new_a1__action_new_a1']);
    assert.deepEqual(res.canvasState!.notes, [{ id: 'n1', x: 100, y: 300, text: 'Checklist' }]);
  });
});

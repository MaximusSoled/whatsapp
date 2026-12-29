import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canResumeFunnelExecution,
  getBrtDateKey,
  instanceDailyKey,
} from './daily-limit.js';

describe('daily-limit (BRT reset & resume guards)', () => {
  it('computes BRT (UTC-3) date key across UTC midnight boundary (21:00+ BRT)', () => {
    // 2026-12-29 01:30 UTC is still 2026-12-28 22:30 BRT
    assert.equal(getBrtDateKey(new Date('2026-12-29T01:30:00Z')), '2026-12-28');
    // 2026-12-29 03:00 UTC is 2026-12-29 00:00 BRT
    assert.equal(getBrtDateKey(new Date('2026-12-29T03:00:00Z')), '2026-12-29');
    assert.equal(
      instanceDailyKey('inst-1', new Date('2026-12-29T02:59:59Z')),
      'instance_daily:inst-1:2026-12-28',
    );
  });

  it('blocks resuming completed or canceled funnel executions', () => {
    assert.equal(canResumeFunnelExecution('paused'), true);
    assert.equal(canResumeFunnelExecution('failed'), true);
    assert.equal(canResumeFunnelExecution('completed'), false);
    assert.equal(canResumeFunnelExecution('canceled'), false);
    assert.equal(canResumeFunnelExecution('running'), false);
  });
});

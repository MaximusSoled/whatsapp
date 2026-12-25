import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAutoProvisionConfig,
  resolveGroupAdminPhones,
  shouldTriggerAutoProvision,
} from './auto-provision.service.js';

describe('auto-provision.service', () => {
  it('defaults backupInstanceIds and adminPhones to empty arrays (strict opt-in)', () => {
    const cfg = parseAutoProvisionConfig(null);
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.bufferThresholdPct, 80);
    assert.equal(cfg.maxAutoGroups, 50);
    assert.deepEqual(cfg.backupInstanceIds, []);
    assert.deepEqual(cfg.adminPhones, []);
  });

  it('triggers auto-provision at 80% buffer only when <= 1 available group remains', () => {
    const cfg = { enabled: true, bufferThresholdPct: 80, maxAutoGroups: 50 };

    // Below 80% -> no trigger
    assert.equal(
      shouldTriggerAutoProvision([{ memberCount: 700, clickCount: 500, isFull: false }], 1000, 1800, cfg),
      false,
    );

    // At 80% members -> trigger!
    assert.equal(
      shouldTriggerAutoProvision([{ memberCount: 800, clickCount: 200, isFull: false }], 1000, 1800, cfg),
      true,
    );

    // At 80% clicks -> trigger!
    assert.equal(
      shouldTriggerAutoProvision([{ memberCount: 100, clickCount: 1440, isFull: false }], 1000, 1800, cfg),
      true,
    );

    // Already has a healthy spare group behind -> do NOT trigger
    assert.equal(
      shouldTriggerAutoProvision(
        [
          { memberCount: 950, clickCount: 1700, isFull: false },
          { memberCount: 0, clickCount: 0, isFull: false },
        ],
        1000,
        1800,
        cfg,
      ),
      false,
    );

    // Emergency: all full -> trigger!
    assert.equal(
      shouldTriggerAutoProvision([{ memberCount: 1000, clickCount: 1800, isFull: true }], 1000, 1800, cfg),
      true,
    );

    // Respects maxAutoGroups cap
    assert.equal(
      shouldTriggerAutoProvision(
        [{ memberCount: 1000, clickCount: 1800, isFull: true }],
        1000,
        1800,
        { enabled: true, bufferThresholdPct: 80, maxAutoGroups: 1 },
      ),
      false,
    );
  });

  it('deduplicates explicit backup admin phones and excludes creator phone', () => {
    const admins = resolveGroupAdminPhones({
      primaryInstancePhone: '5511999990001',
      backupInstances: [{ phoneNumber: '(11) 99999-0002' }, { phoneNumber: null }],
      explicitAdminPhones: ['11999990003', '5511999990002'],
      creatorPhone: '5511999990001',
    });

    assert.deepEqual(admins, ['5511999990002', '5511999990003']);
  });
});

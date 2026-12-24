import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AZA_CLIENTS,
  findAzaClient,
  getActiveAdAccountIds,
  getActiveAzaGroupJids,
  getAzaMonitorSettings,
  getAzaWhitelist,
  removeAzaClient,
  updateAzaClient,
  updateAzaMonitorSettings,
  upsertAzaClient,
  type WhitelistStorage,
} from './aza-whitelist.service.js';

function createMemoryStorage(): WhitelistStorage {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('aza-whitelist.service (flexible dynamic whitelist)', () => {
  it('seeds default 17 official clients on first read', async () => {
    const storage = createMemoryStorage();
    const list = await getAzaWhitelist(true, storage);
    assert.equal(list.length, DEFAULT_AZA_CLIENTS.length);
    const activeJids = await getActiveAzaGroupJids(storage);
    assert.equal(activeJids.size, 17);
  });

  it('allows adding new client groups, toggling active state, and removing groups dynamically', async () => {
    const storage = createMemoryStorage();
    await getAzaWhitelist(true, storage);

    const added = await upsertAzaClient(
      {
        groupJid: '120363999999999999@g.us',
        name: 'Clínica Nova Era',
        groupName: 'AZA | Clínica Nova Era',
        adAccountId: '987654321',
        crm: 'Kinbox',
      },
      storage,
    );

    assert.equal(added.adAccountId, 'act_987654321');
    assert.equal(added.active, true);

    const found = await findAzaClient('nova era', storage);
    assert.equal(found?.groupJid, '120363999999999999@g.us');

    const activeAccounts = await getActiveAdAccountIds(storage);
    assert.equal(activeAccounts.has('act_987654321'), true);

    // Pause monitoring without deleting
    await updateAzaClient('120363999999999999@g.us', { active: false }, storage);
    const activeAfterPause = await getActiveAzaGroupJids(storage);
    assert.equal(activeAfterPause.has('120363999999999999@g.us'), false);

    // Remove completely
    const removed = await removeAzaClient('120363999999999999@g.us', storage);
    assert.equal(removed, true);
    const allAfterRemove = await getAzaWhitelist(true, storage);
    assert.equal(allAfterRemove.length, 17);
  });

  it('persists custom AZA monitor alert settings', async () => {
    const storage = createMemoryStorage();
    const updated = await updateAzaMonitorSettings(
      {
        alertGroupName: 'OPERACAO AZA ALERTAS',
        nonUrgentWaitMinutes: 20,
        businessIntervalMinutes: 30,
      },
      storage,
    );

    assert.equal(updated.alertGroupName, 'OPERACAO AZA ALERTAS');
    assert.equal(updated.nonUrgentWaitMinutes, 20);
    assert.equal(updated.businessIntervalMinutes, 30);

    const reloaded = await getAzaMonitorSettings(storage);
    assert.equal(reloaded.alertGroupName, 'OPERACAO AZA ALERTAS');
    assert.equal(reloaded.nonUrgentWaitMinutes, 20);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { selectNextAvailableGroup } from './redirector.service.js';

describe('Redirector selectNextAvailableGroup', () => {
  it('picks the lowest sortOrder group that is not full by members or clicks', () => {
    const selected = selectNextAvailableGroup([
      { id: 'g2', inviteUrl: 'https://chat.whatsapp.com/2', memberCount: 100, maxMembers: 1000, clickCount: 500, maxClicks: 1800, isFull: false, sortOrder: 2 },
      { id: 'g1', inviteUrl: 'https://chat.whatsapp.com/1', memberCount: 500, maxMembers: 1000, clickCount: 1800, maxClicks: 1800, isFull: false, sortOrder: 1 },
      { id: 'g3', inviteUrl: 'https://chat.whatsapp.com/3', memberCount: 10, maxMembers: 1000, clickCount: 20, maxClicks: 1800, isFull: false, sortOrder: 3 },
    ]);

    assert.equal(selected?.id, 'g2');
  });

  it('returns null when all groups are full', () => {
    const selected = selectNextAvailableGroup([
      { id: 'g1', inviteUrl: 'https://chat.whatsapp.com/1', memberCount: 1000, maxMembers: 1000, clickCount: 1200, maxClicks: 1800, isFull: true, sortOrder: 1 },
      { id: 'g2', inviteUrl: 'https://chat.whatsapp.com/2', memberCount: 1000, maxMembers: 1000, clickCount: 1500, maxClicks: 1800, isFull: false, sortOrder: 2 },
    ]);

    assert.equal(selected, null);
  });
});

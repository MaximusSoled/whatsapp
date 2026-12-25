import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyIdentityPatchToGroup,
  formatGroupNameFromTemplate,
} from './group-identity.service.js';

describe('group-identity.service', () => {
  it('preserves real sortOrder when formatting subsets with {{numero}}', () => {
    const name4 = formatGroupNameFromTemplate(
      '🔴 AO VIVO | {{campanha}} #{{numero}}',
      { name: 'VIP Maio #04', sortOrder: 4 },
      'VIP Maio',
      1,
    );
    const name7 = formatGroupNameFromTemplate(
      '🔴 AO VIVO | {{campanha}} #{{numero}}',
      { name: 'VIP Maio #07', sortOrder: 7 },
      'VIP Maio',
      2,
    );

    assert.equal(name4, '🔴 AO VIVO | VIP Maio #04');
    assert.equal(name7, '🔴 AO VIVO | VIP Maio #07');
  });

  it('supports {{nome_atual}} without appending duplicate numbering', () => {
    const updated = formatGroupNameFromTemplate(
      '[CARRINHO ABERTO] {{nome_atual}}',
      { name: 'Imersão #05', sortOrder: 5 },
      'Imersão',
      1,
    );
    assert.equal(updated, '[CARRINHO ABERTO] Imersão #05');
  });

  it('appends real sortOrder for legacy plain prefixes without placeholders', () => {
    const updated = formatGroupNameFromTemplate(
      '[ABERTO] VIP Abril',
      { name: 'VIP Abril #04', sortOrder: 4 },
      'VIP Abril',
      1,
    );
    assert.equal(updated, '[ABERTO] VIP Abril #04');
  });

  it('truncates long titles safely at WhatsApp 100-char limit', () => {
    const longTemplate = 'A'.repeat(140) + ' #{{numero}}';
    const result = formatGroupNameFromTemplate(
      longTemplate,
      { name: 'Grupo', sortOrder: 2 },
      'Campanha',
      1,
    );
    assert.equal(result.length, 100);
  });

  it('applies composite bundle fields in exact sequence and persists DB updates', async () => {
    const calls: string[] = [];
    let persisted: { id: string; data: { name?: string; isClosed?: boolean } } | null = null;

    const mockProvider = {
      async updateGroupName(_token: string, jid: string, name: string) {
        calls.push(`name:${jid}:${name}`);
      },
      async updateGroupDescription(_token: string, jid: string, desc: string) {
        calls.push(`desc:${jid}:${desc}`);
      },
      async updateGroupPhoto(_token: string, jid: string, source: string) {
        calls.push(`photo:${jid}:${source}`);
      },
      async setGroupAnnounce(_token: string, jid: string, close: boolean) {
        calls.push(`access:${jid}:${close ? 'close' : 'open'}`);
      },
      async sendText(_token: string, payload: { to: string; text: string }) {
        calls.push(`msg:${payload.to}:${payload.text}`);
        return { messageId: 'mock-1' };
      },
    };

    const result = await applyIdentityPatchToGroup({
      provider: mockProvider,
      token: 'tok',
      group: { id: 'g3', groupJid: '123@g.us', name: 'Turma #03', sortOrder: 3, isClosed: true },
      campaignName: 'Imersão Pro',
      fallbackIndex: 1,
      patch: {
        nameTemplate: '🔴 AO VIVO | {{campanha}} #{{numero}}',
        description: 'Link da aula no grupo {{grupo}}',
        groupAccess: 'open',
        followUpText: 'Começou no {{grupo}}!',
      },
      resolvedPhotoSource: 'https://cdn.exemplo.com/capa.jpg',
      onPersistGroupUpdate: async (id, data) => {
        persisted = { id, data };
        calls.push(`db:${id}:${data.name}:${data.isClosed}`);
      },
    });

    assert.deepEqual(result.stepsApplied, ['rename', 'description', 'photo', 'open', 'message']);
    assert.equal(result.newName, '🔴 AO VIVO | Imersão Pro #03');
    assert.equal(result.newIsClosed, false);
    assert.deepEqual(persisted, {
      id: 'g3',
      data: { name: '🔴 AO VIVO | Imersão Pro #03', isClosed: false },
    });
    assert.deepEqual(calls, [
      'name:123@g.us:🔴 AO VIVO | Imersão Pro #03',
      'desc:123@g.us:Link da aula no grupo 🔴 AO VIVO | Imersão Pro #03',
      'photo:123@g.us:https://cdn.exemplo.com/capa.jpg',
      'access:123@g.us:open',
      'db:g3:🔴 AO VIVO | Imersão Pro #03:false',
      'msg:123@g.us:Começou no 🔴 AO VIVO | Imersão Pro #03!',
    ]);
  });
});

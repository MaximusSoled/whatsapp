import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { EvolutionProvider } from './evolution.provider.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('EvolutionProvider mentionsEveryOne', () => {
  it('sends mentionsEveryOne: true (and never mentions: all) for @g.us text and media', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      });
      return new Response(JSON.stringify({ key: { id: 'msg_1' } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const provider = new EvolutionProvider();

    await provider.sendText('inst-test', {
      to: '120363000000000000@g.us',
      text: 'Aviso importante!',
      mentions: 'all',
    });

    await provider.sendMedia('inst-test', {
      to: '120363000000000000@g.us',
      type: 'image',
      fileUrl: 'https://example.com/banner.jpg',
      caption: 'Confira!',
      mentions: 'all',
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].body.mentionsEveryOne, true);
    assert.equal('mentions' in calls[0].body, false);
    assert.equal(calls[1].body.mentionsEveryOne, true);
    assert.equal('mentions' in calls[1].body, false);
  });

  it('does not send mentionsEveryOne on 1x1 private chats', async () => {
    const calls: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {});
      return new Response(JSON.stringify({ key: { id: 'msg_2' } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const provider = new EvolutionProvider();
    await provider.sendText('inst-test', {
      to: '5511999999999',
      text: 'Oi!',
      mentions: 'all',
    });

    assert.equal(calls.length, 1);
    assert.equal('mentionsEveryOne' in calls[0], false);
    assert.equal('mentions' in calls[0], false);
  });
});

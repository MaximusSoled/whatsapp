import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { UazapiProvider } from './uazapi.provider.js';

describe('UazapiProvider', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    mock.restoreAll();
  });

  it('connect returns qr_pending and qrcode when not yet connected', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          connected: false,
          instance: { qrcode: 'data:image/png;base64,FAKEQR', paircode: 'ABCD-1234', status: 'connecting' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    const provider = new UazapiProvider({ baseUrl: 'https://mock.uazapi.com' });
    const result = await provider.connect('inst-token-123');

    assert.equal(result.status, 'qr_pending');
    assert.equal(result.qrcode, 'data:image/png;base64,FAKEQR');
    assert.equal(result.paircode, 'ABCD-1234');
  });

  it('getStatus returns connected when loggedIn is true', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status: { connected: true, loggedIn: true },
          instance: { status: 'connected', owner: '5511999999999' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    const provider = new UazapiProvider({ baseUrl: 'https://mock.uazapi.com' });
    const status = await provider.getStatus('inst-token-123');

    assert.equal(status.status, 'connected');
    assert.equal(status.phoneNumber, '5511999999999');
  });

  it('sendText sends payload with token header', async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedHeaders = (init?.headers as Record<string, string>) || {};
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ messageid: 'msg-001' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const provider = new UazapiProvider({ baseUrl: 'https://mock.uazapi.com' });
    const res = await provider.sendText('inst-token-123', {
      to: '5511999999999',
      text: 'Olá!',
      delayMs: 1200,
    });

    assert.equal(res.messageId, 'msg-001');
    assert.equal(capturedHeaders.token, 'inst-token-123');
    assert.equal(capturedBody.number, '5511999999999');
    assert.equal(capturedBody.text, 'Olá!');
    assert.equal(capturedBody.delay, 1200);
  });
});

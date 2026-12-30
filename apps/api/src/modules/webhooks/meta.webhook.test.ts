import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  decodeMetaCredentials,
  encodeMetaCredentials,
} from '../../providers/meta-cloud.provider.js';
import { extractMetaMessageText, verifyMetaSignature } from './meta.webhook.js';

describe('MetaCloudProvider credentials & Meta webhook helpers', () => {
  it('encodes and decodes per-instance Meta Cloud credentials without losing wabaId', () => {
    const encoded = encodeMetaCredentials({
      accessToken: 'EAAB_test_token',
      phoneNumberId: '123456789',
      wabaId: '987654321',
    });
    const decoded = decodeMetaCredentials(encoded);
    assert.equal(decoded.accessToken, 'EAAB_test_token');
    assert.equal(decoded.phoneNumberId, '123456789');
    assert.equal(decoded.wabaId, '987654321');
  });

  it('falls back to legacy raw accessToken + fallback phoneNumberId', () => {
    const decoded = decodeMetaCredentials('EAAB_legacy_token', '555000111');
    assert.equal(decoded.accessToken, 'EAAB_legacy_token');
    assert.equal(decoded.phoneNumberId, '555000111');
    assert.equal(decoded.wabaId, undefined);
  });

  it('verifies X-Hub-Signature-256 strictly using timing-safe HMAC', () => {
    const secret = 'test_app_secret_123';
    const rawBody = Buffer.from('{"object":"whatsapp_business_account"}', 'utf8');
    const validSig = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

    assert.equal(verifyMetaSignature(rawBody, validSig, secret), true);
    assert.equal(verifyMetaSignature(rawBody, 'sha256=deadbeef', secret), false);
    assert.equal(verifyMetaSignature(rawBody, undefined, secret), false);
  });

  it('extracts text from text, button, and interactive replies as well as media flags', () => {
    assert.deepEqual(
      extractMetaMessageText({ type: 'text', text: { body: 'Quero saber mais' } }),
      { text: 'Quero saber mais', hasMedia: false },
    );
    assert.deepEqual(
      extractMetaMessageText({
        type: 'interactive',
        interactive: { type: 'button_reply', button_reply: { id: 'btn_1', title: 'Sim, quero' } },
      }),
      { text: 'Sim, quero', hasMedia: false },
    );
    assert.deepEqual(
      extractMetaMessageText({ type: 'audio' }),
      { text: '', hasMedia: true },
    );
  });
});

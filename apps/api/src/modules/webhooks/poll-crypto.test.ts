import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  decryptPollVoteOption,
  decryptPollVoteWithDiagnostics,
  encryptPollVoteForTest,
  extractPollSecretBase64,
  normalizeJidForCrypto,
  toByteBuffer,
} from './poll-crypto.js';

describe('poll-crypto', () => {
  it('normalizes multi-device suffixes without altering JID domain', () => {
    assert.equal(normalizeJidForCrypto('5511995140592:12@s.whatsapp.net'), '5511995140592@s.whatsapp.net');
    assert.equal(normalizeJidForCrypto('86328926560256:77@lid'), '86328926560256@lid');
    assert.equal(normalizeJidForCrypto('556796307507@s.whatsapp.net'), '556796307507@s.whatsapp.net');
  });

  it('extracts 32-byte messageSecret from base64, Buffer, or protobuf byte map', () => {
    const raw = crypto.randomBytes(32);
    const b64 = raw.toString('base64');
    assert.equal(
      extractPollSecretBase64({ message: { messageContextInfo: { messageSecret: b64 } } }),
      b64,
    );
    const byteMap = Object.fromEntries(Array.from(raw.entries()).map(([i, v]) => [String(i), v]));
    assert.equal(
      extractPollSecretBase64({ message: { messageContextInfo: { messageSecret: byteMap } } }),
      b64,
    );
    assert.equal(extractPollSecretBase64({ message: { messageContextInfo: { messageSecret: 'short' } } }), undefined);
    assert.equal(toByteBuffer({ type: 'Buffer', data: Array.from(raw) })?.equals(raw), true);
  });

  it('decrypts encrypted poll votes for PNxPN and LIDxPN (Baileys #2342)', () => {
    const secret = crypto.randomBytes(32);
    const pollMsgId = '3EB0123456789ABCDEF';
    const choices = ['Quero fechar agora', 'Quero entender melhor', 'Só estou pesquisando'];

    // Case 1: PN x PN
    const enc1 = encryptPollVoteForTest({
      selectedOption: 'Quero fechar agora',
      messageSecret: secret,
      pollMsgId,
      pollCreatorJid: '5511995140592:4@s.whatsapp.net',
      voterJid: '556796307507:2@s.whatsapp.net',
    });
    const res1 = decryptPollVoteOption({
      ...enc1,
      messageSecret: secret,
      pollMsgId,
      pollCreatorCandidates: ['5511995140592@s.whatsapp.net'],
      voterCandidates: ['556796307507@s.whatsapp.net'],
      choices,
    });
    assert.equal(res1?.matchedChoice, 'Quero fechar agora');

    // Case 2: LID creator x PN voter with UTF-8 accents
    const enc2 = encryptPollVoteForTest({
      selectedOption: 'Só estou pesquisando',
      messageSecret: secret,
      pollMsgId,
      pollCreatorJid: '86328926560256:77@lid',
      voterJid: '556796307507@s.whatsapp.net',
    });
    const res2 = decryptPollVoteOption({
      ...enc2,
      messageSecret: secret,
      pollMsgId,
      pollCreatorCandidates: ['5511995140592@s.whatsapp.net', '86328926560256:77@lid'],
      voterCandidates: ['999999999@lid', '556796307507@s.whatsapp.net'],
      choices,
    });
    assert.equal(res2?.matchedChoice, 'Só estou pesquisando');
  });

  it('returns null on tampered payload or unmatched option hash (NO-07)', () => {
    const secret = crypto.randomBytes(32);
    const pollMsgId = '3EB0ABCDEF123456';
    const enc = encryptPollVoteForTest({
      selectedOption: 'Opção Inexistente',
      messageSecret: secret,
      pollMsgId,
      pollCreatorJid: '5511995140592@s.whatsapp.net',
      voterJid: '556796307507@s.whatsapp.net',
    });

    // Unmatched choice hash -> null
    assert.equal(
      decryptPollVoteOption({
        ...enc,
        messageSecret: secret,
        pollMsgId,
        pollCreatorCandidates: ['5511995140592@s.whatsapp.net'],
        voterCandidates: ['556796307507@s.whatsapp.net'],
        choices: ['Sim', 'Não'],
      }),
      null,
    );

    // Tampered ciphertext -> null + gcm_auth_failed
    const tampered = Buffer.from(enc.encPayload);
    tampered[0] ^= 0xff;
    const tamperedDiag = decryptPollVoteWithDiagnostics({
      encPayload: tampered,
      encIv: enc.encIv,
      messageSecret: secret,
      pollMsgId,
      pollCreatorCandidates: ['5511995140592@s.whatsapp.net'],
      voterCandidates: ['556796307507@s.whatsapp.net'],
      choices: ['Opção Inexistente'],
    });
    assert.equal(tamperedDiag.status, 'gcm_auth_failed');
    assert.equal(tamperedDiag.result, null);
  });

  it('decrypts PNxLID and LIDxLID when all normalized event JIDs are supplied to both sides', () => {
    const secret = crypto.randomBytes(32);
    const pollMsgId = '3EB0LIDTEST999';
    const choices = ['Quero fechar agora', 'Quero entender melhor', 'Só estou pesquisando'];
    const allJids = ['5511995140592@s.whatsapp.net', '556796307507@s.whatsapp.net', '12345678901234@lid'];

    const pnLid = encryptPollVoteForTest({
      selectedOption: 'Quero fechar agora',
      messageSecret: secret,
      pollMsgId,
      pollCreatorJid: '5511995140592@s.whatsapp.net',
      voterJid: '12345678901234@lid',
    });
    const diag1 = decryptPollVoteWithDiagnostics({
      ...pnLid,
      messageSecret: secret,
      pollMsgId,
      pollCreatorCandidates: allJids,
      voterCandidates: allJids,
      choices,
    });
    assert.equal(diag1.status, 'ok');
    assert.equal(diag1.result?.matchedChoice, 'Quero fechar agora');

    const mismatch = decryptPollVoteWithDiagnostics({
      ...pnLid,
      messageSecret: secret,
      pollMsgId,
      pollCreatorCandidates: allJids,
      voterCandidates: allJids,
      choices: ['Outra opção'],
    });
    assert.equal(mismatch.status, 'hash_mismatch');
    assert.equal(mismatch.result, null);
    assert.equal(mismatch.hashesCount, 1);
  });
});

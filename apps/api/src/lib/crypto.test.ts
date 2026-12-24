import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateSecureToken,
  hashPassword,
  normalizeLower,
  normalizeText,
  timingSafeStringEqual,
  verifyPasswordHash,
} from './crypto.js';

describe('crypto security helpers', () => {
  it('timingSafeStringEqual matches identical strings and rejects mismatches of any length', () => {
    assert.equal(timingSafeStringEqual('super_secret_123', 'super_secret_123'), true);
    assert.equal(timingSafeStringEqual('super_secret_123', 'super_secret_124'), false);
    assert.equal(timingSafeStringEqual('short', 'much_longer_secret_value'), false);
    assert.equal(timingSafeStringEqual('', ''), true);
    assert.equal(timingSafeStringEqual('', 'a'), false);
  });

  it('hashPassword and verifyPasswordHash verify valid passwords with unique random salts', () => {
    const h1 = hashPassword('MyStrongPassword!2026');
    const h2 = hashPassword('MyStrongPassword!2026');

    assert.notEqual(h1, h2);
    assert.ok(h1.startsWith('scrypt$'));
    assert.equal(verifyPasswordHash('MyStrongPassword!2026', h1), true);
    assert.equal(verifyPasswordHash('MyStrongPassword!2026', h2), true);
    assert.equal(verifyPasswordHash('WrongPassword', h1), false);
    assert.equal(verifyPasswordHash('MyStrongPassword!2026', 'invalid_format'), false);
  });

  it('generateSecureToken produces high-entropy hex strings', () => {
    const t1 = generateSecureToken(32);
    const t2 = generateSecureToken(32);
    assert.equal(t1.length, 64);
    assert.match(t1, /^[0-9a-f]{64}$/);
    assert.notEqual(t1, t2);
  });

  it('normalizes Portuguese diacritics consistently', () => {
    assert.equal(normalizeText('Clínica Capilar Ação'), 'CLINICA CAPILAR ACAO');
    assert.equal(normalizeLower('  Novofio Jundiaí  '), 'novofio jundiai');
  });
});

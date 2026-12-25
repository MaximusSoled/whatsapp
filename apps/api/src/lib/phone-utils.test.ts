import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrPhoneVariants,
  matchesKeywordList,
  normalizeBrPhone,
} from './phone-utils.js';

describe('phone-utils', () => {
  it('normalizes Brazilian numbers with +55, trunk 0, or WhatsApp JID suffix', () => {
    assert.equal(normalizeBrPhone('+55 (11) 99876-5432'), '5511998765432');
    assert.equal(normalizeBrPhone('011998765432'), '5511998765432');
    assert.equal(normalizeBrPhone('21988887777'), '5521988887777');
    assert.equal(normalizeBrPhone('556796307507@s.whatsapp.net'), '556796307507');
    assert.equal(normalizeBrPhone(''), '');
  });

  it('generates both 8-digit and 9-digit BR variants', () => {
    const v9 = buildBrPhoneVariants('(11) 99888-7766');
    assert.ok(v9.includes('5511998887766'));
    assert.ok(v9.includes('551198887766'));

    const v8 = buildBrPhoneVariants('556796307507');
    assert.ok(v8.includes('556796307507'));
    assert.ok(v8.includes('5567996307507'));
  });

  it('matches comma-separated keywords case-insensitively', () => {
    assert.equal(matchesKeywordList('Olá, qual o preço?', 'quero, preço, vip'), true);
    assert.equal(matchesKeywordList('QUERO participar!', 'quero, preço, vip'), true);
    assert.equal(matchesKeywordList('Bom dia tudo bem', 'quero, preço, vip'), false);
    assert.equal(matchesKeywordList('quero', 'quero'), true);
    assert.equal(matchesKeywordList('quero', ' , '), false);
  });
});

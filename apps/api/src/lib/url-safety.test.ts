import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeExternalUrl,
  isPrivateOrReservedIp,
  isTrustedRedirectTarget,
  isValidHttpUrl,
} from './url-safety.js';

describe('url-safety (SSRF & Open Redirect defenses)', () => {
  it('blocks private, loopback, link-local, metadata, and Docker IP ranges', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.5',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '::1',
      'fc00::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
      '64:ff9b::127.0.0.1',
      '2002:7f00:1::',
      '2001:0000::1',
      '2001:db8::1',
      '100::1',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it('allows public routable IPs', () => {
    assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
    assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
    assert.equal(isPrivateOrReservedIp('2001:4860:4860::8888'), false);
  });

  it('assertSafeExternalUrl blocks internal hostnames, non-HTTPS, and metadata IPs', async () => {
    const dangerous = [
      'http://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/admin',
      'https://localhost:3333/health',
      'https://redis:6379/',
      'https://postgres:5432/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'http://example.com/webhook',
    ];
    for (const url of dangerous) {
      await assert.rejects(() => assertSafeExternalUrl(url, { skipDnsLookup: true }), `Expected ${url} to reject`);
    }

    const ok = await assertSafeExternalUrl('https://hooks.example.com/zap', { skipDnsLookup: true });
    assert.equal(ok.hostname, 'hooks.example.com');
  });

  it('isValidHttpUrl rejects javascript: and data: schemes', () => {
    assert.equal(isValidHttpUrl('https://chat.whatsapp.com/Abc123'), true);
    assert.equal(isValidHttpUrl('http://example.com'), true);
    assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
    assert.equal(isValidHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  });

  it('isTrustedRedirectTarget prevents open redirects to arbitrary attacker domains', () => {
    const allowed = ['https://example.com/fallback'];
    assert.equal(isTrustedRedirectTarget('https://chat.whatsapp.com/InviteCode123', allowed), true);
    assert.equal(isTrustedRedirectTarget('https://example.com/fallback', allowed), true);
    assert.equal(isTrustedRedirectTarget('https://evil-phishing.com/steal', allowed), false);
    assert.equal(isTrustedRedirectTarget('javascript:alert(1)', allowed), false);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractDeclaredMime, matchesMagicBytes, MIME_TO_EXT } from './uploads.routes.js';

describe('uploads security validation', () => {
  it('blocks HTML, SVG, and JS MIME types from allowlist', () => {
    assert.equal(MIME_TO_EXT['text/html'], undefined);
    assert.equal(MIME_TO_EXT['image/svg+xml'], undefined);
    assert.equal(MIME_TO_EXT['application/javascript'], undefined);
    assert.equal(MIME_TO_EXT['image/jpeg'], '.jpg');
    assert.equal(MIME_TO_EXT['application/pdf'], '.pdf');
  });

  it('validates real magic bytes for JPEG, PNG, PDF, OGG, and WebP', () => {
    assert.equal(matchesMagicBytes('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])), true);
    assert.equal(matchesMagicBytes('image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])), true);
    assert.equal(matchesMagicBytes('application/pdf', Buffer.from('%PDF-1.7\n')), true);
    assert.equal(matchesMagicBytes('audio/ogg', Buffer.from('OggS\x00\x02')), true);
    assert.equal(matchesMagicBytes('image/webp', Buffer.from('RIFF\x00\x00\x00\x00WEBP')), true);
  });

  it('rejects HTML/script content spoofed as image/jpeg or image/png', () => {
    const spoofedHtml = Buffer.from('<html><script>alert(1)</script></html>');
    assert.equal(matchesMagicBytes('image/jpeg', spoofedHtml), false);
    assert.equal(matchesMagicBytes('image/png', spoofedHtml), false);
    assert.equal(matchesMagicBytes('application/pdf', spoofedHtml), false);
  });

  it('extracts normalized MIME from explicit field or data URI', () => {
    assert.equal(extractDeclaredMime('data:image/png;base64,iVBORw=='), 'image/png');
    assert.equal(extractDeclaredMime('AAAA', 'audio/ogg; codecs=opus'), 'audio/ogg');
    assert.equal(extractDeclaredMime('AAAA'), null);
  });
});

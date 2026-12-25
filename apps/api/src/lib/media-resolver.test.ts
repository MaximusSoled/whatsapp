import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAllowedMediaRef, resolveMediaForProvider } from './media-resolver.js';

describe('media-resolver', () => {
  it('allows valid internal upload paths and http(s) URLs', () => {
    assert.equal(
      isAllowedMediaRef('/api/uploads/550e8400-e29b-41d4-a716-446655440000.png'),
      true,
    );
    assert.equal(isAllowedMediaRef('https://cdn.example.com/banner.jpg'), true);
    assert.equal(isAllowedMediaRef('http://example.com/audio.ogg'), true);
  });

  it('rejects path traversal, invalid filenames, and dangerous schemes', () => {
    assert.equal(isAllowedMediaRef('/api/uploads/../../etc/passwd'), false);
    assert.equal(isAllowedMediaRef('/api/uploads/not-a-uuid.png'), false);
    assert.equal(isAllowedMediaRef('javascript:alert(1)'), false);
    assert.equal(isAllowedMediaRef('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isAllowedMediaRef('   '), false);
  });

  it('strips data URI prefix and extracts mimeType', async () => {
    const resolved = await resolveMediaForProvider('data:image/png;base64,iVBORw0KGgo=');
    assert.equal(resolved.source, 'iVBORw0KGgo=');
    assert.equal(resolved.mimeType, 'image/png');
  });

  it('passes external HTTPS URLs through unchanged', async () => {
    const url = 'https://cdn.example.com/video.mp4';
    const resolved = await resolveMediaForProvider(url);
    assert.equal(resolved.source, url);
    assert.equal(resolved.mimeType, undefined);
  });

  it('rejects missing local upload files with an error', async () => {
    await assert.rejects(
      () =>
        resolveMediaForProvider(
          '/api/uploads/00000000-0000-0000-0000-000000000000.png',
        ),
    );
  });
});
